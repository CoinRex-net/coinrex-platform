#!/usr/bin/env python3
"""Manual, fail-closed release orchestration. No SSH, Git writes, DDL or DNS."""
import argparse
from contextlib import contextmanager
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import shutil
import stat
import subprocess
import sys
import uuid

GATES = ('php84', 'mariadb1011', 'node22240', 'nginx', 'cloudpanel',
         'auth', 'coinrex', 'wallet', 'api', 'websocket', 'downloads', 'disabled_features')
SERVICES = ('coinrex-realtime', 'coinrex-rexlink')
RUNTIME_PATHS = ('.env', '.env.local', 'uploads', 'assets/uploads',
                 'devhub/projects/logos', 'cache', 'cache/sessions', 'devhub/logs')


class Refusal(RuntimeError):
    pass


def require(condition, message):
    if not condition:
        raise Refusal(message)


def digest(path):
    value = hashlib.sha256()
    with Path(path).open('rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            value.update(chunk)
    return value.hexdigest()


def secure_file(path, private=False):
    path = Path(path)
    require(path.is_file() and not path.is_symlink(), 'A regular protected file is required.')
    info = path.stat()
    require(info.st_uid == 0, 'Control files must be owned by root.')
    require(not info.st_mode & (0o077 if private else 0o022), 'Control file permissions are unsafe.')


def atomic_json(path, value):
    path = Path(path)
    temporary = path.with_name(path.name + '.' + uuid.uuid4().hex)
    with temporary.open('x', encoding='utf8') as stream:
        os.chmod(temporary, 0o600)
        json.dump(value, stream, indent=2)
        stream.write('\n')
    os.replace(temporary, path)


class Operator:
    def __init__(self, config, runner=None, testing=False):
        self.config = config
        self.testing = testing
        self.root = Path(config['release_root']).resolve()
        self.shared = Path(config['shared_root']).resolve()
        self.live = Path(config['live_link'])
        self.state = Path(config['state_root']).resolve()
        self.runner = runner or self.run
        require(self.root.is_dir() and self.shared.is_dir(), 'Existing release/shared roots required.')
        require(self.live.is_symlink(), 'Use a verified existing live selector; none is created automatically.')
        require(self.live.resolve().parent == self.root, 'Live selector must identify a release in release_root.')
        if not testing:
            require(os.name == 'posix' and os.geteuid() == 0, 'Activation requires Linux root.')
            require(self.root == Path('/home/coinrex/releases') and self.shared == Path('/home/coinrex/shared'), 'Unexpected production roots.')
            require(self.live.parent == Path('/home/coinrex'), 'Unexpected live selector location.')
            require(self.state.is_relative_to('/root') and not self.state.is_relative_to(self.root), 'State must be private and outside releases.')
        require(config.get('apk_policy') == 'preserve-existing', 'This release cannot deploy a new APK.')
        require(tuple(config.get('services', SERVICES)) == SERVICES, 'Unexpected application services.')
        require(set(config.get('smoke_hosts', {})) == {'main', 'wallet'} or testing, 'Readiness must check both production hosts.')

    @staticmethod
    def run(command, env=None):
        try:
            result = subprocess.run(command, check=True, capture_output=True, text=True,
                                    timeout=1800, env={**os.environ, **(env or {})})
        except (subprocess.SubprocessError, OSError):
            raise Refusal('A required command failed; inspect protected service logs.') from None
        return result.stdout

    @contextmanager
    def locked(self):
        # Native Linux advisory lock; no deployment action can overlap another.
        import fcntl
        self.state.mkdir(mode=0o700, parents=True, exist_ok=True)
        if not self.testing:
            info = self.state.stat()
            require(info.st_uid == 0 and not info.st_mode & 0o077, 'State root must be root-owned mode 700.')
        descriptor = os.open(self.state / 'operator.lock', os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
        try:
            try:
                fcntl.flock(descriptor, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except OSError:
                raise Refusal('Another release operation is running; lock unavailable.') from None
            yield
        finally:
            os.close(descriptor)

    def candidate(self, release, sha):
        release = Path(release).resolve()
        require(len(sha) == 40 and all(c in '0123456789abcdef' for c in sha), 'A full approved SHA is required.')
        require(release.parent == self.root and release != self.live.resolve(), 'Candidate must be a separate prepared release.')
        require((release / '.prepared').is_file() and not (release / 'PRIVATE_ONLY').exists(), 'Candidate is not an approved clean release.')
        require((release / 'COMMIT').read_text().strip() == sha, 'Candidate commit mismatch.')
        require((release / 'app').is_dir() and (release / 'web').is_dir(), 'Candidate app/web layout missing.')
        return release

    def config_inventory(self):
        paths = self.config.get('nginx_files', [])
        require(paths, 'Explicit active Nginx files are required.')
        result = []
        for value in paths:
            original = Path(value)
            target = original.resolve()
            require(target.is_file(), 'An active Nginx file is missing.')
            if not self.testing:
                require(original.is_relative_to('/etc/nginx') and target.is_relative_to('/etc/nginx'), 'Nginx path escapes /etc/nginx.')
                secure_file(target)
            if target not in result:
                result.append(target)
        return result

    def nginx_hash(self):
        rendered = self.runner(self.config.get('nginx_dump', ['nginx', '-T']))
        return hashlib.sha256(rendered.encode()).hexdigest()

    def apk_inventory(self, release):
        directory = Path(release) / 'app/wallet/apk'
        require(not directory.is_symlink() or directory.exists(), 'Existing APK link is broken.')
        if not directory.exists():
            return {'directory': None, 'files': {}}
        target = directory.resolve()
        require(target.is_dir(), 'APK location is not a directory.')
        files = {}
        for artifact in sorted(target.glob('*.apk')):
            require(artifact.is_file() and not artifact.is_symlink(), 'APK payload links require separate review.')
            files[artifact.name] = digest(artifact)
        return {'directory': str(target), 'files': files}

    def snapshot(self):
        self.state.mkdir(mode=0o700, parents=True, exist_ok=True)
        if not self.testing:
            info = self.state.stat()
            require(info.st_uid == 0 and not info.st_mode & 0o077, 'State root must be root-owned mode 700.')
        previous = self.live.resolve()
        hook = self.config.get('backup_command')
        require(isinstance(hook, list) and hook, 'Existing verified backup command is required.')
        output = self.runner(hook, {'COINREX_BACKUP_RELEASE_LINK': str(self.live)})
        try:
            receipt = json.loads(output)
        except (ValueError, TypeError):
            raise Refusal('Backup command must return a JSON receipt.') from None
        require(receipt.get('status') == 'PASS' and receipt.get('release') == str(previous), 'Backup did not cover the selected production release.')
        backup = Path(receipt.get('backup', ''))
        require(backup.is_absolute() and backup.is_dir(), 'Backup destination is missing.')
        require(not backup.is_relative_to(self.root) and not backup.is_relative_to(self.shared), 'Backup is inside an application tree.')
        for name in ('database.sql.gz.enc', 'application.tar.gz.enc', 'manifest.json'):
            require((backup / name).is_file() and (backup / name).stat().st_size > 0, 'Encrypted backup set is incomplete.')
        folder = self.state / (dt.datetime.now(dt.timezone.utc).strftime('%Y%m%dT%H%M%SZ') + '-' + uuid.uuid4().hex[:8])
        folder.mkdir(mode=0o700)
        configs = []
        for number, source in enumerate(self.config_inventory()):
            saved = folder / f'nginx-{number}.conf'
            shutil.copyfile(source, saved)
            os.chmod(saved, 0o600)
            info = source.stat()
            configs.append({'path': str(source), 'saved': saved.name, 'sha256': digest(saved),
                            'mode': stat.S_IMODE(info.st_mode), 'uid': info.st_uid, 'gid': info.st_gid})
        manifest = {'live_link': str(self.live), 'previous': str(previous), 'configs': configs,
                    'apk': self.apk_inventory(previous), 'backup': str(backup), 'nginx_before': self.nginx_hash()}
        atomic_json(folder / 'snapshot.json', manifest)
        return folder

    def load_snapshot(self, folder):
        folder = Path(folder).resolve()
        require(folder.parent == self.state.resolve(), 'Snapshot is outside the private state root.')
        if not self.testing:
            secure_file(folder / 'snapshot.json', private=True)
        value = json.loads((folder / 'snapshot.json').read_text())
        require(value['live_link'] == str(self.live), 'Snapshot belongs to a different selector.')
        require(Path(value['previous']).parent == self.root, 'Snapshot previous release escapes release root.')
        require({entry['path'] for entry in value['configs']} == {str(p) for p in self.config_inventory()}, 'Configured Nginx file set changed.')
        for entry in value['configs']:
            saved = folder / entry['saved']
            require(saved.parent == folder and digest(saved) == entry['sha256'], 'Snapshot integrity check failed.')
        return folder, value

    def attach(self, release, sha, folder):
        release = self.candidate(release, sha)
        _, snapshot = self.load_snapshot(folder)
        require(str(self.live.resolve()) == snapshot['previous'], 'Live selector changed since snapshot.')
        bindings = self.config.get('shared_bindings', {})
        require('.env' in bindings, 'Existing protected environment binding is required.')
        self.preserve_bindings(snapshot, bindings)
        names = [Path(name) for name in bindings]
        require(not any(a != b and b.is_relative_to(a) for a in names for b in names), 'Shared bindings must not overlap.')
        for relative, target_value in bindings.items():
            relative = Path(relative)
            require(not relative.is_absolute() and '..' not in relative.parts, 'Unsafe shared binding name.')
            require(str(relative).replace('\\', '/') in RUNTIME_PATHS, 'Unreviewed shared binding.')
            target = Path(target_value).resolve()
            require(target.is_relative_to(self.shared) and target.exists(), 'Shared binding escapes existing shared data.')
            link = release / 'app' / relative
            if link.is_symlink() and link.resolve() == target:
                continue
            require(not link.exists() and not link.is_symlink(), 'Candidate binding conflicts with packaged source.')
            require(link.parent.resolve().is_relative_to(release / 'app'), 'Binding parent escapes candidate app.')
            missing_parents = []
            parent = link.parent
            while not parent.exists():
                missing_parents.append(parent)
                parent = parent.parent
            link.parent.mkdir(mode=0o750, parents=True, exist_ok=True)
            link.symlink_to(target, target_is_directory=target.is_dir())
            if not self.testing:
                owner = (release / 'app').stat()
                for parent in missing_parents:
                    os.chown(parent, owner.st_uid, owner.st_gid)
                os.lchown(link, owner.st_uid, owner.st_gid)
        apk = release / 'app/wallet/apk'
        existing = snapshot['apk']['directory']
        if existing:
            target = Path(existing)
            require(target.is_relative_to(self.shared) or target.is_relative_to(self.root), 'Existing APK storage is outside reviewed roots.')
            if not (apk.is_symlink() and apk.resolve() == target):
                require(not apk.exists() and not apk.is_symlink(), 'Candidate contains an APK payload; refusing replacement.')
                apk.symlink_to(target, target_is_directory=True)
                if not self.testing:
                    owner = (release / 'app').stat()
                    os.lchown(apk, owner.st_uid, owner.st_gid)
        require(self.apk_inventory(release) == snapshot['apk'], 'APK location/content changed; separate release required.')
        atomic_json(release / 'RUNTIME_DEPENDENCIES.json', {'apk': snapshot['apk'], 'previous': snapshot['previous']})
        atomic_json(Path(folder) / 'candidate.json', {'release': str(release), 'commit': sha})

    def preserve_bindings(self, snapshot, bindings):
        # Check at attachment AND activation; a later config edit must not
        # silently select different credentials or drop an upload directory.
        previous = Path(snapshot['previous']) / 'app'
        for relative in RUNTIME_PATHS:
            old = previous / relative
            covered = any(relative != parent and Path(relative).is_relative_to(Path(parent))
                          and (previous / parent).is_symlink()
                          and (previous / parent).resolve() == Path(target).resolve()
                          for parent, target in bindings.items())
            if covered:
                continue
            if old.is_symlink():
                require(relative in bindings and Path(bindings[relative]).resolve() == old.resolve(),
                        'Existing runtime binding is omitted or changed: ' + relative)
            elif old.is_file() or (old.is_dir() and any(p.name not in ('.gitkeep', '.htaccess') for p in old.iterdir())):
                raise Refusal('Existing runtime data needs a reviewed shared-storage inventory: ' + relative)

    def validate(self, release, sha, folder, receipt_path):
        release = self.candidate(release, sha)
        folder, snapshot = self.load_snapshot(folder)
        require(str(self.live.resolve()) == snapshot['previous'], 'Live selector changed since snapshot.')
        self.preserve_bindings(snapshot, self.config.get('shared_bindings', {}))
        require(self.apk_inventory(release) == snapshot['apk'], 'Existing APK content or storage changed.')
        receipt_path = Path(receipt_path)
        if not self.testing:
            secure_file(receipt_path, private=True)
        receipt = json.loads(receipt_path.read_text())
        require(receipt.get('commit') == sha and receipt.get('release') == str(release), 'Staging receipt identifies a different candidate.')
        require(receipt.get('snapshot') == str(folder), 'Staging receipt identifies a different snapshot.')
        source_manifest = release / 'SOURCE_SHA256'
        require(source_manifest.is_file() and receipt.get('source_manifest_sha256') == digest(source_manifest), 'Staged source manifest changed.')
        require(bool(source_manifest.read_text().strip()), 'Source manifest is empty.')
        link_manifest = release / 'SOURCE_LINKS'
        require(link_manifest.is_file() and receipt.get('source_links_sha256') == digest(link_manifest), 'Staged source link manifest changed.')
        expected_links = {}
        for line in link_manifest.read_text().splitlines():
            relative, target = line.split(' -> ', 1)
            expected_links[Path(relative).as_posix()] = target
        expected_files = set()
        for line in source_manifest.read_text().splitlines():
            expected, relative = line.split('  ', 1)
            expected_files.add(Path(relative).as_posix())
            target = release / 'app' / relative
            require(target.resolve().is_relative_to(release / 'app') and target.is_file(), 'Unsafe or missing source manifest entry.')
            require(digest(target) == expected, 'Candidate source changed after validation.')
        actual_files = set()
        actual_links = {}
        runtime_links = dict(self.config.get('shared_bindings', {}))
        if snapshot['apk']['directory']:
            runtime_links['wallet/apk'] = snapshot['apk']['directory']
        for parent, directories, names in os.walk(release / 'app', followlinks=False):
            for name in directories + names:
                item = Path(parent) / name
                if item.is_symlink():
                    relative = item.relative_to(release / 'app').as_posix()
                    if relative in runtime_links:
                        require(item.resolve() == Path(runtime_links[relative]).resolve(), 'Runtime link changed after staging.')
                    else:
                        actual_links[relative] = os.readlink(item)
            directories[:] = [name for name in directories if not (Path(parent) / name).is_symlink()]
            for name in names:
                item = Path(parent) / name
                if not item.is_symlink():
                    actual_files.add(item.relative_to(release / 'app').as_posix())
        require(actual_files == expected_files, 'Candidate file set changed after staging.')
        require(actual_links == expected_links, 'Candidate link set changed after staging.')
        stamp = dt.datetime.fromisoformat(receipt['checked_at']).astimezone(dt.timezone.utc)
        age = (dt.datetime.now(dt.timezone.utc) - stamp).total_seconds()
        require(0 <= age <= 86400, 'Staging receipt must be current (under 24 hours).')
        require(all(receipt.get('gates', {}).get(name) is True for name in GATES), 'A required staging gate has not passed.')
        require(receipt.get('nginx_sha256') == self.nginx_hash(), 'Rendered Nginx changed after staging review.')
        env = release / 'app/.env'
        require(env.is_symlink() and env.resolve().is_relative_to(self.shared), 'Candidate must use existing protected shared environment.')
        if not self.testing:
            info = env.stat()
            require(not info.st_mode & 0o077, 'Environment must not be group/world readable.')
        self.runner(self.config.get('nginx_test', ['nginx', '-t']))
        return release, folder, snapshot

    def pointer(self, target):
        owner = self.live.lstat()
        temporary = self.live.with_name(self.live.name + '.next-' + uuid.uuid4().hex)
        temporary.symlink_to(target, target_is_directory=True)
        if not self.testing:
            os.lchown(temporary, owner.st_uid, owner.st_gid)
        os.replace(temporary, self.live)

    def control(self, verb):
        self.runner(['systemctl', verb, *SERVICES])

    def reload(self):
        self.runner(self.config.get('nginx_test', ['nginx', '-t']))
        self.runner(self.config.get('nginx_reload', ['systemctl', 'reload', 'nginx']))
        self.runner(['systemctl', 'reload', 'php8.4-fpm'])

    def health(self):
        hook = self.config.get('health_command')
        require(isinstance(hook, list) and hook, 'Private readiness/smoke command is required.')
        result = json.loads(self.runner(hook))
        require(result.get('status') == 'PASS' and result.get('release') == str(self.live.resolve()), 'Application readiness failed or selected release mismatch.')
        for service in SERVICES:
            self.runner(['systemctl', 'is-active', '--quiet', service])

    def rollback(self, folder):
        folder, snapshot = self.load_snapshot(folder)
        previous = Path(snapshot['previous'])
        require((previous / 'app').is_dir() and (previous / 'web').is_dir(), 'Previous release is missing.')
        pending = folder / 'candidate.json'
        allowed = {str(previous)}
        if pending.is_file():
            allowed.add(json.loads(pending.read_text())['release'])
        require(str(self.live.resolve()) in allowed, 'Another release has replaced this candidate; refusing stale rollback.')
        self.control('stop')
        self.pointer(previous)
        for entry in snapshot['configs']:
            target = Path(entry['path'])
            temporary = target.with_name(target.name + '.restore-' + uuid.uuid4().hex)
            shutil.copyfile(folder / entry['saved'], temporary)
            os.chmod(temporary, entry['mode'])
            if not self.testing:
                os.chown(temporary, entry['uid'], entry['gid'])
            os.replace(temporary, target)
        self.reload()
        self.control('start')
        self.health()
        atomic_json(folder / 'rollback.json', {'status': 'PASS', 'release': str(previous)})

    def activate(self, release, sha, folder, receipt_path, approval):
        require(approval == sha, 'Explicit --approve must match the full candidate SHA.')
        release, folder, snapshot = self.validate(release, sha, folder, receipt_path)
        require(self.config.get('health_command'), 'Readiness command is required before activation.')
        # Mark recovery necessary BEFORE stopping services; partial stops count.
        try:
            self.control('stop')
            self.pointer(release)
            self.reload()
            self.control('start')
            self.health()
            atomic_json(folder / 'activation.json', {'status': 'PASS', 'commit': sha, 'release': str(release), 'apk': snapshot['apk']})
        except (Exception, KeyboardInterrupt):
            try:
                self.rollback(folder)
            except (Exception, KeyboardInterrupt):
                raise Refusal('Activation and automatic rollback failed. Services may be stopped; follow the private recovery runbook.') from None
            raise Refusal('Activation failed; previous release and configurations restored.') from None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--config', required=True)
    parser.add_argument('action', choices=['plan', 'snapshot', 'attach', 'validate', 'activate', 'rollback'])
    parser.add_argument('--release')
    parser.add_argument('--sha')
    parser.add_argument('--snapshot')
    parser.add_argument('--receipt')
    parser.add_argument('--approve')
    args = parser.parse_args()
    secure_file(args.config, private=True)
    operator = Operator(json.loads(Path(args.config).read_text()))
    if args.action == 'plan':
        print(json.dumps({'status': 'PLAN', 'previous': str(operator.live.resolve()), 'apk_policy': 'preserve-existing', 'mutation': False}))
    elif args.action == 'snapshot':
        with operator.locked():
            print(json.dumps({'status': 'PASS', 'snapshot': str(operator.snapshot())}))
    elif args.action == 'rollback':
        require(args.snapshot and args.approve == 'rollback', 'Rollback requires --snapshot and --approve rollback.')
        with operator.locked():
            operator.rollback(args.snapshot)
        print(json.dumps({'status': 'PASS', 'action': 'rollback'}))
    else:
        require(args.release and args.sha and args.snapshot, 'Candidate, SHA and snapshot are required.')
        if args.action == 'attach':
            with operator.locked():
                operator.attach(args.release, args.sha, args.snapshot)
        else:
            require(args.receipt, 'Protected staging receipt is required.')
            if args.action == 'validate':
                operator.validate(args.release, args.sha, args.snapshot, args.receipt)
            else:
                with operator.locked():
                    operator.activate(args.release, args.sha, args.snapshot, args.receipt, args.approve)
        print(json.dumps({'status': 'PASS', 'action': args.action}))


if __name__ == '__main__':
    try:
        main()
    except (Exception, KeyboardInterrupt) as error:
        print(str(error) if isinstance(error, Refusal) else 'Release operation failed; inspect protected state.', file=sys.stderr)
        sys.exit(1)

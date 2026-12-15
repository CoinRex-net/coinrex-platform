"""Fault-injection tests: only synthetic files, fake commands and temp selectors."""
import datetime as dt
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest import mock
import subprocess

SPEC = importlib.util.spec_from_file_location('coinrex_release', Path(__file__).resolve().parents[1] / 'scripts/vps/release.py')
release = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(release)


class ReleaseTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='coinrex-release-test-')
        self.addCleanup(self.temp.cleanup)
        self.base = Path(self.temp.name).resolve()
        if os.name == 'nt':
            self.windows_links()
        self.root = self.base / 'releases'
        self.shared = self.base / 'shared'
        self.root.mkdir()
        self.shared.mkdir()
        (self.shared / 'production.env').write_text('SYNTHETIC_FIXTURE_ONLY=1\n')
        self.previous = self.root / 'previous'
        self.candidate = self.root / 'candidate'
        self.sha = 'a' * 40
        for folder in (self.previous, self.candidate):
            (folder / 'app/wallet').mkdir(parents=True)
            (folder / 'web').mkdir()
        (self.candidate / '.prepared').touch()
        (self.candidate / 'COMMIT').write_text(self.sha)
        source = self.candidate / 'app/source.php'
        source.write_text('<?php // synthetic fixture\n')
        (self.candidate / 'SOURCE_SHA256').write_text(release.digest(source) + '  ./source.php\n')
        (self.candidate / 'SOURCE_LINKS').write_text('')
        apk = self.previous / 'app/wallet/apk'
        apk.mkdir()
        (apk / 'existing.apk').write_bytes(b'EXISTING_SYNTHETIC_APK')
        self.live = self.base / 'live'
        self.live.symlink_to(self.previous, target_is_directory=True)
        self.nginx = self.base / 'site.conf'
        self.nginx.write_text('old protected configuration')
        self.backup = self.base / 'encrypted-backup'
        self.backup.mkdir()
        for name in ('database.sql.gz.enc', 'application.tar.gz.enc', 'manifest.json'):
            (self.backup / name).write_text('SYNTHETIC_BACKUP_FIXTURE')
        self.commands = []
        self.fail_once = None
        self.rendered = 'reviewed rendered config'
        config = {'release_root': str(self.root), 'shared_root': str(self.shared),
                  'live_link': str(self.live), 'state_root': str(self.base / 'state'),
                  'apk_policy': 'preserve-existing', 'nginx_files': [str(self.nginx)],
                  'backup_command': ['fixture-backup'], 'health_command': ['fixture-health'],
                  'shared_bindings': {'.env': str(self.shared / 'production.env')}}
        self.operator = release.Operator(config, self.run_command, testing=True)
        self.snapshot = self.operator.snapshot()
        self.operator.attach(self.candidate, self.sha, self.snapshot)
        self.receipt = self.base / 'receipt.json'
        self.refresh_receipt()

    def windows_links(self):
        # Windows lacks unprivileged file symlinks here. This adapter uses
        # junctions/hardlinks only inside our synthetic temp tree. Linux CI
        # exercises the unchanged real POSIX symlink/rename implementation.
        original_check = Path.is_symlink
        original_resolve = Path.resolve
        original_unlink = Path.unlink
        original_replace = os.replace
        links = {}

        def link(current, target, target_is_directory=False):
            if target_is_directory:
                subprocess.run(['node', '-e', "require('fs').symlinkSync(process.argv[1],process.argv[2],'junction')", str(target), str(current)], check=True, capture_output=True)
            else:
                os.link(target, current)
                links[str(current)] = Path(target)

        def check(current):
            return original_check(current) or current.is_junction() or str(current) in links

        def resolve(current, strict=False):
            return original_resolve(links.get(str(current), current), strict=strict)

        def unlink(current, missing_ok=False):
            if current.is_junction():
                os.rmdir(current)
            else:
                links.pop(str(current), None)
                original_unlink(current, missing_ok=missing_ok)

        def replace(source, target):
            if Path(source).is_junction() and Path(target).is_junction():
                os.rmdir(target)
            original_replace(source, target)

        for target, value in [('pathlib.Path.symlink_to', link), ('pathlib.Path.is_symlink', check),
                              ('pathlib.Path.resolve', resolve), ('pathlib.Path.unlink', unlink), ('os.replace', replace)]:
            patch = mock.patch(target, value)
            patch.start()
            self.addCleanup(patch.stop)

    def run_command(self, command, env=None):
        self.commands.append(command)
        if self.fail_once and command == self.fail_once:
            self.fail_once = None
            raise release.Refusal('Synthetic injected failure')
        if command == ['fixture-backup']:
            return json.dumps({'status': 'PASS', 'release': str(self.previous), 'backup': str(self.backup)})
        if command == ['fixture-health']:
            return json.dumps({'status': 'PASS', 'release': str(self.live.resolve())})
        if command == ['nginx', '-T']:
            return self.rendered
        return ''

    def refresh_receipt(self, **updates):
        value = {'commit': self.sha, 'release': str(self.candidate), 'snapshot': str(self.snapshot),
                 'checked_at': dt.datetime.now(dt.timezone.utc).isoformat(),
                 'nginx_sha256': self.operator.nginx_hash(),
                 'source_manifest_sha256': release.digest(self.candidate / 'SOURCE_SHA256'),
                 'source_links_sha256': release.digest(self.candidate / 'SOURCE_LINKS'),
                 'gates': dict.fromkeys(release.GATES, True)}
        value.update(updates)
        self.receipt.write_text(json.dumps(value))

    def activate(self):
        self.operator.activate(self.candidate, self.sha, self.snapshot, self.receipt, self.sha)

    def assert_not_stopped(self):
        self.assertFalse(any(c[:2] == ['systemctl', 'stop'] for c in self.commands))

    def test_activate_preserves_existing_apk_and_shared_bytes(self):
        old = (self.shared / 'production.env').read_bytes()
        self.activate()
        self.assertEqual(self.live.resolve(), self.candidate)
        self.assertEqual((self.candidate / 'app/wallet/apk').resolve(), self.previous / 'app/wallet/apk')
        self.assertEqual((self.shared / 'production.env').read_bytes(), old)
        self.assertEqual((self.candidate / 'app/wallet/apk/existing.apk').read_bytes(), b'EXISTING_SYNTHETIC_APK')

    def test_readiness_failure_automatically_restores_previous(self):
        self.nginx.write_text('new config')
        self.fail_once = ['fixture-health']
        with self.assertRaisesRegex(release.Refusal, 'previous release'):
            self.activate()
        self.assertEqual(self.live.resolve(), self.previous)
        self.assertEqual(self.nginx.read_text(), 'old protected configuration')
        self.assertTrue((self.snapshot / 'rollback.json').is_file())

    def test_partial_stop_failure_also_recovers(self):
        self.fail_once = ['systemctl', 'stop', *release.SERVICES]
        with self.assertRaisesRegex(release.Refusal, 'previous release'):
            self.activate()
        self.assertEqual(self.live.resolve(), self.previous)
        self.assertIn(['systemctl', 'start', *release.SERVICES], self.commands)

    def test_reload_failure_recovers_without_touching_database(self):
        self.fail_once = ['systemctl', 'reload', 'nginx']
        with self.assertRaises(release.Refusal):
            self.activate()
        self.assertEqual(self.live.resolve(), self.previous)
        self.assertFalse(any('mariadb' in ' '.join(c) or 'restore-database' in ' '.join(c) for c in self.commands))

    def test_false_staging_gate_prevents_mutation(self):
        self.refresh_receipt(gates={**dict.fromkeys(release.GATES, True), 'disabled_features': False})
        with self.assertRaises(release.Refusal):
            self.activate()
        self.assert_not_stopped()

    def test_expired_receipt_prevents_mutation(self):
        self.refresh_receipt(checked_at=(dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=2)).isoformat())
        with self.assertRaises(release.Refusal):
            self.activate()
        self.assert_not_stopped()

    def test_source_changes_invalidate_receipt(self):
        (self.candidate / 'app/source.php').write_text('changed after staging')
        with self.assertRaisesRegex(release.Refusal, 'source changed'):
            self.activate()
        self.assert_not_stopped()

    def test_nginx_changes_invalidate_receipt(self):
        self.rendered = 'configuration changed after staging'
        with self.assertRaisesRegex(release.Refusal, 'Nginx changed'):
            self.activate()
        self.assert_not_stopped()

    def test_apk_changes_require_separate_release(self):
        (self.previous / 'app/wallet/apk/existing.apk').write_bytes(b'CHANGED')
        with self.assertRaisesRegex(release.Refusal, 'APK'):
            self.activate()
        self.assert_not_stopped()

    def test_no_new_or_existing_apk_does_not_block_code_release(self):
        # Recreate the fixture with no prior APK directory, never touch a real one.
        (self.candidate / 'app/wallet/apk').unlink()
        (self.previous / 'app/wallet/apk/existing.apk').unlink()
        (self.previous / 'app/wallet/apk').rmdir()
        self.snapshot = self.operator.snapshot()
        self.operator.attach(self.candidate, self.sha, self.snapshot)
        self.refresh_receipt()
        self.activate()
        self.assertEqual(self.live.resolve(), self.candidate)

    def test_wrong_approval_prevents_mutation(self):
        with self.assertRaises(release.Refusal):
            self.operator.activate(self.candidate, self.sha, self.snapshot, self.receipt, 'not-approved')
        self.assert_not_stopped()

    def test_wrong_commit_prevents_mutation(self):
        (self.candidate / 'COMMIT').write_text('b' * 40)
        with self.assertRaises(release.Refusal):
            self.activate()
        self.assert_not_stopped()

    def test_incomplete_backup_refuses_snapshot(self):
        (self.backup / 'database.sql.gz.enc').unlink()
        with self.assertRaisesRegex(release.Refusal, 'incomplete'):
            self.operator.snapshot()

    def test_tampered_snapshot_cannot_restore_config(self):
        (self.snapshot / 'nginx-0.conf').write_text('tampered')
        with self.assertRaisesRegex(release.Refusal, 'integrity'):
            self.operator.rollback(self.snapshot)
        self.assert_not_stopped()

    def test_outside_state_snapshot_is_rejected(self):
        with self.assertRaises(release.Refusal):
            self.operator.load_snapshot(self.base)

    def test_private_working_snapshot_cannot_activate(self):
        (self.candidate / 'PRIVATE_ONLY').touch()
        with self.assertRaises(release.Refusal):
            self.activate()
        self.assert_not_stopped()

    def test_extra_source_file_invalidates_receipt(self):
        (self.candidate / 'app/unreviewed.php').write_text('unreviewed addition')
        with self.assertRaisesRegex(release.Refusal, 'file set changed'):
            self.activate()
        self.assert_not_stopped()

    def test_preflight_nginx_failure_does_not_stop_services(self):
        self.fail_once = ['nginx', '-t']
        with self.assertRaises(release.Refusal):
            self.activate()
        self.assert_not_stopped()

    def test_start_failure_recovers(self):
        self.fail_once = ['systemctl', 'start', *release.SERVICES]
        with self.assertRaisesRegex(release.Refusal, 'previous release'):
            self.activate()
        self.assertEqual(self.live.resolve(), self.previous)

    def test_fpm_reload_failure_recovers(self):
        self.fail_once = ['systemctl', 'reload', 'php8.4-fpm']
        with self.assertRaisesRegex(release.Refusal, 'previous release'):
            self.activate()
        self.assertEqual(self.live.resolve(), self.previous)

    def test_one_inactive_node_service_fails_activation(self):
        self.fail_once = ['systemctl', 'is-active', '--quiet', 'coinrex-rexlink']
        with self.assertRaisesRegex(release.Refusal, 'previous release'):
            self.activate()
        self.assertEqual(self.live.resolve(), self.previous)

    def test_failed_rollback_is_reported_as_failed(self):
        original = self.operator.runner
        def unhealthy(command, env=None):
            if command == ['fixture-health']:
                raise release.Refusal('Injected persistent failure')
            return original(command, env)
        self.operator.runner = unhealthy
        with self.assertRaisesRegex(release.Refusal, 'automatic rollback failed'):
            self.activate()
        self.assertFalse((self.snapshot / 'rollback.json').exists())

    def test_stale_snapshot_cannot_overwrite_later_release(self):
        later = self.root / 'later-release'
        (later / 'app').mkdir(parents=True)
        (later / 'web').mkdir()
        self.operator.pointer(later)
        with self.assertRaisesRegex(release.Refusal, 'stale rollback'):
            self.operator.rollback(self.snapshot)
        self.assertEqual(self.live.resolve(), later)
        self.assert_not_stopped()

    def test_unreviewed_link_invalidates_staging(self):
        (self.candidate / 'app/leak').symlink_to(self.shared, target_is_directory=True)
        with self.assertRaisesRegex(release.Refusal, 'link set changed'):
            self.activate()
        self.assert_not_stopped()

    def test_overlapping_bindings_cannot_write_through_to_shared(self):
        self.operator.config['shared_bindings'] = {'.env': str(self.shared / 'production.env'),
                                                  'cache': str(self.shared),
                                                  'cache/sessions': str(self.shared)}
        with self.assertRaisesRegex(release.Refusal, 'must not overlap'):
            self.operator.attach(self.candidate, self.sha, self.snapshot)
        self.assertFalse((self.shared / 'sessions').exists())

    def test_success_journal_failure_also_rolls_back(self):
        original = release.atomic_json
        def fail_journal(path, value):
            if Path(path).name == 'activation.json':
                raise OSError('Synthetic disk failure')
            original(path, value)
        with mock.patch.object(release, 'atomic_json', fail_journal):
            with self.assertRaisesRegex(release.Refusal, 'previous release'):
                self.activate()
        self.assertEqual(self.live.resolve(), self.previous)

    def test_existing_upload_binding_cannot_be_omitted(self):
        uploads = self.shared / 'uploads'
        uploads.mkdir()
        (self.previous / 'app/uploads').symlink_to(uploads, target_is_directory=True)
        with self.assertRaisesRegex(release.Refusal, 'runtime binding'):
            self.operator.attach(self.candidate, self.sha, self.snapshot)
        self.assertFalse((self.candidate / 'app/uploads').exists())

    def test_existing_environment_cannot_be_rebound(self):
        (self.previous / 'app/.env').symlink_to(self.shared / 'production.env')
        wrong = self.shared / 'wrong.env'
        wrong.write_text('SYNTHETIC_WRONG_ENV=1')
        self.operator.config['shared_bindings']['.env'] = str(wrong)
        with self.assertRaisesRegex(release.Refusal, 'runtime binding'):
            self.operator.attach(self.candidate, self.sha, self.snapshot)

    def test_post_staging_environment_rebind_is_rejected(self):
        (self.previous / 'app/.env').symlink_to(self.shared / 'production.env')
        wrong = self.shared / 'wrong.env'
        wrong.write_text('SYNTHETIC_WRONG_ENV=1')
        (self.candidate / 'app/.env').unlink()
        (self.candidate / 'app/.env').symlink_to(wrong)
        self.operator.config['shared_bindings']['.env'] = str(wrong)
        with self.assertRaisesRegex(release.Refusal, 'runtime binding'):
            self.activate()
        self.assert_not_stopped()

    def test_operator_interrupt_after_switch_recovers_previous(self):
        with mock.patch.object(self.operator, 'health', side_effect=[KeyboardInterrupt(), None]):
            with self.assertRaisesRegex(release.Refusal, 'previous release'):
                self.activate()
        self.assertEqual(self.live.resolve(), self.previous)
        self.assertTrue((self.snapshot / 'rollback.json').exists())

    @unittest.skipUnless(os.name == 'posix', 'Native POSIX locking is exercised in Linux CI')
    def test_concurrent_operator_is_refused(self):
        with self.operator.locked():
            with self.assertRaisesRegex(release.Refusal, 'lock unavailable'):
                with self.operator.locked():
                    self.fail('A second operator acquired an exclusive lock')


if __name__ == '__main__':
    unittest.main()

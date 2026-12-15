#!/usr/bin/env python3
"""Root-only encrypted local rollback backup; offsite transport is a separate step."""
import datetime
import gzip
import hashlib
import hmac
import json
import os
from pathlib import Path
import runpy
import secrets
import subprocess
import sys
import tarfile

os.umask(0o077)
if os.geteuid() != 0:
    raise SystemExit('Run the existing backup job as root')
current = Path(os.environ.get('COINREX_BACKUP_RELEASE_LINK', '/home/coinrex/private-current'))
if not current.is_symlink() or current.resolve().parent != Path('/home/coinrex/releases') or not (current.resolve() / 'app').is_dir():
    raise SystemExit('A verified release selector is required')
ns = runpy.run_path('/root/coinrex-migration/phase3/restore-database.py')
db = ns['Database']()
root = Path('/root/coinrex-backups')
root.mkdir(mode=0o700, exist_ok=True)
key_file = root / 'backup.key'
if not key_file.exists():
    key_file.write_text(secrets.token_hex(48))
    os.chmod(key_file, 0o600)
key = key_file.read_text().strip()
stamp = datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ')
target = root / stamp
target.mkdir(mode=0o700)
plain = target / 'database.sql.gz'
with gzip.open(plain, 'wb') as stream:
    stream.write(db.command(program='mariadb-dump', database='coinrex_prod', extra=['--single-transaction', '--quick', '--skip-lock-tables', '--no-tablespaces', '--hex-blob', '--routines', '--triggers', '--events']).encode())
env = os.environ.copy()
env['COINREX_BACKUP_PASSPHRASE'] = key
encrypted = target / 'database.sql.gz.enc'
p = subprocess.run(['openssl', 'enc', '-aes-256-cbc', '-pbkdf2', '-iter', '200000', '-salt', '-pass', 'env:COINREX_BACKUP_PASSPHRASE', '-in', str(plain), '-out', str(encrypted)], env=env, capture_output=True)
if p.returncode:
    raise SystemExit('Backup encryption failed; diagnostics withheld')
ciphertext = encrypted.read_bytes()
manifest = {'created_utc': stamp, 'database': 'coinrex_prod', 'encrypted_bytes': len(ciphertext), 'sha256': hashlib.sha256(ciphertext).hexdigest(), 'hmac_sha256': hmac.new(key.encode(), ciphertext, hashlib.sha256).hexdigest(), 'inventory': ns['inventory'](db, 'coinrex_prod')}
manifest['release'] = str(current.resolve())
if current.exists():
    archive_path = target / 'application.tar.gz'
    def selected(member):
        if any(part in ('node_modules', 'vendor', '.git') for part in Path(member.name).parts):
            return None
        return member
    with tarfile.open(archive_path, 'w:gz', compresslevel=1, dereference=False) as archive:
        archive.add(current.resolve() / 'app', arcname='app', filter=selected)
        archive.add('/home/coinrex/shared', arcname='shared', filter=selected)
        # A code-only release can retain APKs through a previous-release link.
        # Preserve that runtime dependency inside the encrypted backup as well.
        existing_apk = current.resolve() / 'app/wallet/apk'
        if existing_apk.is_dir():
            archive.add(existing_apk.resolve(), arcname='runtime-apk', filter=selected)
        for name in ['COMMIT', 'SOURCE_PATCH', 'DEPENDENCY_SHA256', 'PRIVATE_ONLY']:
            source = current.resolve() / name
            if source.is_file():
                archive.add(source, arcname='release/' + name)
        for source in Path('/etc/systemd/system').glob('coinrex-*'):
            if source.is_file():
                archive.add(source, arcname='configuration/systemd/' + source.name)
        private_configuration = Path('/home/coinrex/.local/state/coinrex-migration/phase3')
        for name in ['private-nginx.conf', 'private-app-locations.conf', 'test-app-locations.conf', 'mime.types', 'fastcgi_params', 'wait-service.py']:
            source = private_configuration / name
            if source.is_file():
                archive.add(source, arcname='configuration/private-nginx/' + name)
    encrypted_app = target / 'application.tar.gz.enc'
    p = subprocess.run(['openssl', 'enc', '-aes-256-cbc', '-pbkdf2', '-iter', '200000', '-salt', '-pass', 'env:COINREX_BACKUP_PASSPHRASE', '-in', str(archive_path), '-out', str(encrypted_app)], env=env, capture_output=True)
    if p.returncode:
        raise SystemExit('Application backup encryption failed; diagnostics withheld')
    digest = hashlib.sha256()
    authentication = hmac.new(key.encode(), digestmod=hashlib.sha256)
    with encrypted_app.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(block)
            authentication.update(block)
    manifest['application'] = {'encrypted_bytes': encrypted_app.stat().st_size, 'sha256': digest.hexdigest(), 'hmac_sha256': authentication.hexdigest(), 'dependencies': 'reinstall from backed-up lockfiles', 'symlinks': 'review and rebind through the release workflow during restoration'}
    archive_path.unlink()
(target / 'manifest.json').write_text(json.dumps(manifest, indent=2))
plain.unlink()  # Only this newly generated private intermediate is removed.
(root / 'latest').write_text(str(target))
print(json.dumps({'status': 'PASS', 'release': manifest['release'], 'backup': str(target), 'database_encrypted_bytes': len(ciphertext), 'application_encrypted_bytes': manifest.get('application', {}).get('encrypted_bytes', 0)}))

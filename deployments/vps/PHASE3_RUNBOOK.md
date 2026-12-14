# Private restoration runbook — 13 December 2026

Public traffic is not activated. The CloudPanel public document root still contains its original placeholder. DNS still points `coinrex.xyz` to `109.94.209.214`, with `www` a CNAME to `coinrex.xyz`; no AAAA answer was observed. The proposed later A-record target is `135.126.197.205`. Keep existing MX/TXT records and the www alias. DNS approval does not bypass the production-secret and public-routing gates below.

## Open the private sites

Run in local PowerShell and leave it running:

```powershell
ssh -N -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -i "$env:USERPROFILE\.ssh\coinrex_vps" -L 127.0.0.1:19443:127.0.0.1:19443 -L 127.0.0.1:19444:127.0.0.1:19444 root@135.126.197.205
```

The migration session may already have those local ports open. Do not start a second tunnel on occupied ports. `https://localhost:19443/` browses the restored data with a SELECT-only account and rejects POST requests. `https://localhost:19444/` is the separate synthetic test environment. Its login credentials are in `C:\Users\Laptop Land\.coinrex-private\migration-20261213\private-test-accounts.json`, protected for the Windows user and SYSTEM only. Never use production account credentials on the synthetic site. The private localhost certificate is self-signed; it is separate from public TLS.

## Deployment and environments

The release is `/home/coinrex/releases/20261213T134904Z-05f4e84ef8a1`. `/home/coinrex/private-current` selects it; this is a private pointer, not the public CloudPanel document root. `SOURCE_PATCH`, `SOURCE_SHA256`, `COMMIT` and dependency hashes record the reviewed working snapshot. Candidate preparation was explicitly authorized without committing; no Git commit or push occurred. Other existing local work remains in the local checkout.

Only allowlisted entry points/public trees are reachable from `web/`; source, dependencies, SQL and environment files stay in private paths. Private Nginx runs as coinrex in a separate instance and preserves CloudPanel's public configuration. Its configuration is under `/home/coinrex/.local/state/coinrex-migration/phase3`; PHP uses the verified CloudPanel PHP 8.4 pool at 127.0.0.1:19001.

Private secrets and runtime data are under `/home/coinrex/shared`, mode 700, with environment/credential files mode 600. Private preview keys were generated only after explicit authorization. The original Windows `.env` was not modified: its CSRF/encryption values are placeholders. `production.env.incomplete` has the dedicated production database connection but no replacement production authentication/encryption keys. Do not activate it until real keys or an explicitly reviewed rotation plan exist. On-chain claims are disabled until contract metadata and signing configuration are verified. Presale/investment routes are denied at Nginx, with corresponding environment controls disabled.

`COINREX_AUTO_SCHEMA=false` disables legacy PHP request-time schema initialization. Node validates existing schema in production and has `REXLINK_AUTO_MIGRATE=false`; do not grant application DDL privileges. PHP/Node background jobs are disabled for private preview. `COINREX_MAIL_DELIVERY_ENABLED=false` prevents application mail even though external SMTP TLS/authentication was verified. No messages were sent.

## Database isolation

`coinrex_prod` contains the restored 71 tables / 134,723 rows. `coinrex_app` has SELECT, INSERT, UPDATE, DELETE only; `coinrex_preview` has SELECT only. Both accounts are scoped to 127.0.0.1 and that schema. Credentials are stored privately and registered with CloudPanel; do not print them or put them in shell arguments.

`coinrex_test_20261213` was created from schema only, with zero production rows. PHPUnit and HTTP/pairing tests use synthetic records there. Rehearsal and backup-proof schemas are retained privately; no production schema was recreated or destructively migrated. All production-table checksums still match the untouched rehearsal after testing.

## Services and resource limits

```bash
systemctl status coinrex-private-nginx coinrex-realtime coinrex-rexlink coinrex-rexlink-test
systemctl status coinrex-backup.timer
```

The private services run as coinrex, restart on failure and are enabled at boot. Readiness checks precede active-state success. Ports 19443/19444, 8081/8082, 18083/18084 bind only to 127.0.0.1 and have no public UFW allowance. Service filesystem protections keep code/configuration read-only while allowing designated logs/cache paths. Limits are 160 MiB for realtime, 224 MiB per RexLink instance and 96 MiB for private Nginx. PHP remains two ondemand workers, each capped at 256 MiB. These limits and smoke-test samples do not replace a representative concurrency/load test.

The existing CloudPanel public Nginx configuration uses root workers; this was not changed globally. The private application instead uses the unprivileged instance. Review the public worker policy before public application activation.

## Backups, restoration and rollback

`coinrex-backup.timer` schedules encrypted database/application backups at 03:30 UTC plus up to 15 minutes of jitter (08:30–08:45 Pakistan time). `/root/coinrex-backups` is outside the document root. AES-256-CBC with PBKDF2 (200,000 iterations), SHA-256 and a separate HMAC protect the snapshots. The generated backup key is stored separately as a mode-600 root file. No old snapshots are automatically deleted; monitor disk usage and establish retention after recurring offsite synchronization is configured.

The verified snapshot is `/root/coinrex-backups/20261213T141337Z`: encrypted database and application/shared-data archives plus a manifest. A separately captured configuration sidecar records systemd/private-Nginx configuration for this snapshot. Future runs include these configuration files in the application archive directly. Dependencies are recovered from lockfiles, not copied dependency directories. A protected Windows off-VPS copy and separate backup-key escrow are being verified; consult the final Phase 3 report for completion status. Recurring unattended offsite transport still needs a durable destination independent of this laptop.

For restoration, authenticate ciphertext HMAC/hash before decryption, then import the database into a uniquely named empty target with a scoped importer. Never import over an occupied target or use `recreate_db.sql`. Restore regular application/shared files into a private staging tree; inspect and rebind recorded symlinks through the release workflow. Restore tests verified all 71 database table checksums and 1,998 regular application/shared files; six links were recorded without following them into live paths. Keep original encrypted archives and their separate key.

For a private code rollback, stop the affected private services, select a previously verified private release, attach its reviewed shared configuration, validate Nginx/FPM, then start services and wait for health checks. Keep `/home/coinrex/shared` intact. To withdraw this private deployment, stop its four private services; CloudPanel's public placeholder is independent. Do not automatically roll back the database after future writes; use a separately reviewed recovery point.

## Gates before public activation

1. Resolve real production security keys or approve a key-rotation plan; preserve any required existing signing/encryption continuity.
2. Recover or explicitly accept the five unresolved upload references and review the private UI. Missing files are not replaced with invented data.
3. Decide the on-chain claim deployment metadata/signing plan; claims and presale remain disabled.
4. Configure recurring offsite backup transport/key escrow policy and representative resource/load monitoring.
5. Review and approve source changes; no commit/push is automatic.
6. Prepare the backed-up public CloudPanel route switch, production environment and trusted TLS issuance plan. Run final health checks privately first.
7. Obtain explicit approval for DNS/public activation. Then change only the approved A record, preserve www/MX/TXT, observe existing four-hour TTL/caching, and issue Let's Encrypt only when routing is ready.

No public activation, DNS changes, investment/presale activation or production notifications were performed in Phase 3.

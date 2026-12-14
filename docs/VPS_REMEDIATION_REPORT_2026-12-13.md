# CoinRex VPS remediation and dependency verification — 13 December 2026

Phase 1 remediation is applied except for the separately diagnosed Postfix issue. Production dependency audits pass. The complete development dependency audit still fails. Deployment preparation is drafted and tested in isolation; no application release or production traffic was activated.

## Applied configuration changes

| Status | Action | Result |
| --- | --- | --- |
| PASS | Configuration backup | Original UFW configuration, Nginx site file and PHP 8.5 pool saved under `/root/coinrex-migration/20261213T075616Z`, mode-700 parent. CloudPanel PHP metadata separately backed up privately under `/home/clp/.coinrex-migration`. |
| PASS | tmux | Installed tmux 3.4 and its libevent dependency; no existing packages upgraded. Persistent `coinrex-migration` session created as coinrex with private task scripts/results under `~/.local/state/coinrex-migration`. |
| PASS | CloudPanel restriction | Deleted public UFW `8433:8443/tcp` allowance for IPv4 and IPv6. Default incoming deny and SSH/HTTP/HTTPS allowances retained. CloudPanel's own listener remains available for SSH forwarding. |
| PASS | Tunnel verification | Loopback-only Windows tunnel `127.0.0.1:18443 → 127.0.0.1:8443` returned HTTP 302 before and after restriction. Direct external TCP 8443 timed out. The initial local tunnel process later ended; a new tunnel with keepalives was established and again verified at HTTP 302. IPv6 firewall rules were inspected; no independent external IPv6 connection probe was performed. |
| PASS | PHP 8.4 site | Verified syntax for 256 tracked PHP files and Composer's production platform requirements before switching. CloudPanel's native entity manager and Nginx vhost generator now record/use PHP 8.4, pool port 19001, memory_limit 256M. Existing CloudPanel routing, certificate and proxy structure preserved. |
| PASS | PHP pool sizing | Ondemand, max_children 2, idle timeout 10s, max_requests 300, backlog 128, request_terminate_timeout 120s, pool-level memory ceiling 256M. Original PHP 8.5 site pool retained as `.conf.disabled-migration`; both FPM configurations validated and services reloaded. Other CloudPanel pools left unchanged. |
| PASS | Resource check | Host has 1,967 MiB RAM and 2,047 MiB swap, rather than the requested description's 1 GB swap. Final sample: 1,174 MiB available RAM, 106 MiB swap used. These are idle/verification samples, not load-test capacity estimates. |
| FAIL | Postfix service | Installed package has missing `/etc/postfix/post-install`, `postfix-files` and `postfix-script`; journal reports queue/integrity failures. No reinstall, removal, repair or service disable was performed. |
| PASS | SMTP requirement diagnosis | Application explicitly uses authenticated PHPMailer SMTP with TLS/SMTPS. Local Postfix is unnecessary for that path. OTP delivery remains pending protected SMTP configuration and a delivery test. |
| PASS | Post-change health | Fresh SSH authentications succeed; password and keyboard-interactive authentication remain disabled. SSH, Nginx, PHP 8.4/8.5-FPM, MariaDB and Fail2Ban active. Nginx/FPM validation passes. Live placeholder returns HTTPS 200. No Node services or temporary test Nginx listener remain running. |

The self-signed website certificate is expected and unchanged. Local HTTPS probes bypassed certificate verification explicitly; they do not establish publicly trusted TLS. DNS, Let's Encrypt, presale activation and public application-service ports were not changed.

## Dependency changes and audits

Dependency operations ran as coinrex, mostly in tmux. Existing manifest/lockfile versions and the initial remote diff were backed up privately before changes. No forced upgrades or install lifecycle scripts were used. Ethers and dotenv were moved from development to production dependencies because runtime code requires them. The existing Solidity compiler remains pinned at 0.8.24.

| Package | Verified version |
| --- | --- |
| express | 5.3.0 |
| proxy-addr | 2.0.8 |
| body-parser | 2.4.0 |
| mysql2 | 3.26.6 |
| qs | 6.17.2 |
| ws | 8.23.2 |
| ethers | 6.17.0 |
| dotenv | 16.6.1 |
| hardhat, development only | 2.30.0 |
| dompdf/dompdf | 3.1.6 |
| phpmailer/phpmailer | 7.5.0 |
| squizlabs/php_codesniffer, development lock | 3.13.6 |

Ethers 6.17.0 pins ws 8.21.0. A scoped `overrides.ethers.ws=^8.23.2` applies the compatible ws patch. npm initially retained its stale nested package despite an accepted override; clean lock resolution and clean installation corrected it. Final `npm ls --all` succeeds, Ethers resolves patched ws, and Hardhat's separate ws 7.5.15 remains development-only.

| Status | Verification | Actual result |
| --- | --- | --- |
| PASS | Production npm audit | Zero vulnerabilities, both in the repository and a fresh `npm ci --omit=dev --ignore-scripts` validation copy; local production audit also exits 0. Initial production audit had five findings, including one critical. |
| FAIL | Full npm development audit | 18 findings: 13 low, 3 moderate, 2 high; zero critical. Initial full audit had 37. A final private compatible-only `npm audit fix --package-lock-only --ignore-scripts` trial still reports 18. Remaining chains include Hardhat/Ethers v5/elliptic, solc/tmp and Mocha/serialization/glob tooling. Full resolution needs separately reviewed tooling/compiler or transitive compatibility changes; no Hardhat 3/plugin major migration was forced. |
| PASS | Composer installed audit | No advisories. |
| PASS | Composer complete lock audit | No advisories, including development packages. Initial lock audit flagged PHP_CodeSniffer, now patched within 3.x. |
| PASS | Composer validation and production platform | Strict validation and PHP 8.4 platform checks exit 0. |
| PASS | Node syntax | Realtime and RexLink npm syntax scripts pass remotely and locally. |
| PASS | Server RexLink suite | 10/10 pass after remediation; also pass with only production Node packages installed in the private validation copy. |
| PASS | Expanded local RexLink suite | 64/64 pass; zero skipped or failed. Existing locally modified npm scripts were preserved. |
| PASS | Contract compatibility | 9 contract tests pass using the pinned compiler; Hardhat also ran 14 JavaScript checks successfully. This used the local Hardhat test network, not a public-chain deployment. |
| PASS | PHP unit compatibility | Private validation installation: PHPUnit 10.5.63 on PHP 8.4.28, 75 tests, 176 assertions; 60 pass, 15 database-dependent tests skipped. No production database was used. |
| PENDING | PHP database-dependent coverage | Skipped tests and full application flows require a restored schema and isolated test database. They are not counted as passed integration tests. |

`package.json`, `package-lock.json` and `composer.lock` fixes were synchronized locally. The local RexLink script changes and all unrelated working changes were preserved. Original local files are backed up under ignored `.tmp/vps-migration-20261213/before-local-sync`; no commits or pushes occurred. Composer lockfile now contains valid JSON; Git still displays its diff as binary relative to the original tracked file. The pre-existing remote Composer upgrades were preserved.

## Database and deployment preparation

| Status | Item | Result |
| --- | --- | --- |
| PASS | Database inventory | Managed CloudPanel authentication used without displaying or persisting credentials. Only information_schema, mysql, performance_schema and sys are present. No application schema or production import exists. |
| PENDING | Database hardening | MariaDB still listens on all interfaces, blocked externally by observed UFW rules; local_infile ON and require_secure_transport OFF. No database-server settings were changed in this scope. Review loopback binding and importer needs before production. |
| PASS | Backup identification | `Downloads/realer02_coinrex.sql`, 33,481,680 bytes, SHA-256 `be3996b7ed42748ffef081e567e3ba02b42426cad74739f8ca7137f74542efe0`. Read-only scan printed metadata only. Source header is MariaDB 10.11.20-MariaDB-log, not MySQL 8.0. |
| PASS | Static compatibility inventory | 71 tables, InnoDB, MariaDB-supported collations. No MySQL 0900 collations, GTID_PURGED, global settings or DROP statements detected. Static inventory is not a successful restoration. |
| PASS | Restoration plan | `deployments/vps/RESTORE_PLAN.md` prepares a private rehearsal, integrity checks, separate importer/runtime identities, least privileges, upload restoration and offsite backup validation. No SQL imported and no database created or destroyed. |
| PASS | Release preparation draft | `prepare-release.sh` requires coinrex, a clean checkout and an approved main-branch commit. It builds a private app plus an allowlisted web tree, installs production packages, runs gates, and never switches live paths. Bash syntax passes. Full release creation awaits commit approval and remaining prerequisites. |
| PASS | Nginx draft checks | Draft syntax passes. A temporary loopback-only fixture passed 15 routing/security probes, plus two existing-file upload checks: PHP upload denied; a double-extension upload served statically with sandbox/nosniff. Test server stopped afterward. These tests do not establish full application/proxy equivalence. |
| PENDING | Node deployment prerequisites | Realtime WebSocket bind host currently defaults to all interfaces. RexLink startup attempts CREATE/ALTER operations. Prepare reviewed loopback binding, schema-validation-only startup, proxy trust, secrets and resource-limited service units before activation. Neither service was started. |
| PENDING | Production readiness | SQL rehearsal/import, uploads/runtime backup, protected environment and SMTP settings, dedicated DB user, session hardening, offsite backup/restore proof, presale-state verification and end-to-end functionality remain outstanding. |

Deployment drafts are also staged outside htdocs under `/home/coinrex/.local/state/coinrex-migration/deployment-preparation`. No automatic production workflow was enabled. No release was activated, and no production data was overwritten.

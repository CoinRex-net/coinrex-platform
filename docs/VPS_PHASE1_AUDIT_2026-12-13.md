# CoinRex VPS Phase 1 audit — 13 December 2026

Scope: read-only inspection of 135.126.197.205 using the existing SSH key. Application inspection ran as `coinrex`; operating-system checks ran as root. No secrets were printed or copied. No server configuration, application code, database, DNS, firewall, or production traffic changes were made.

PASS means the stated check passed; it does not imply the server is ready for production.

| Status | Check | Observed result |
| --- | --- | --- |
| PASS | SSH | Existing key authenticates successfully. Password and keyboard-interactive authentication disabled; root permits key authentication. SSH socket active and enabled at boot. |
| PASS | Base system | Ubuntu 24.04.5 LTS, kernel 6.8.0-155-generic. Clock synchronized. No reboot-required marker. Cached APT listing showed no upgrades; package indexes were not refreshed. |
| PASS | Capacity | 1,967 MiB RAM; approximately 1,105 MiB available at first sample. 2,047 MiB swap, unused. Root filesystem 38 GB, 7.7 GB used, 28 GB available. Actual swap is 2 GB rather than the supplied 1 GB. |
| PASS | Core services | Nginx, MariaDB, PHP 8.4-FPM, Fail2Ban, cron and CloudPanel agent active. |
| PASS | Firewall and brute-force protection | UFW active, default incoming deny. Fail2Ban SSH jail active; two historical bans reported. |
| FAIL | CloudPanel tunnel-only access | Nginx listens on all interfaces on 8443; UFW publicly permits TCP 8433–8443 for IPv4 and IPv6. Tunnel-only restriction is not implemented. External reachability was not independently probed. |
| FAIL | Local mail service | `postfix@-.service` failed. Journal reports missing `/etc/postfix/postfix-files`, inability to create queue directories and failed integrity check. Application SMTP and OTP delivery remain untested. |
| PASS | CloudPanel configuration syntax | CloudPanel 2.5.4-3+clp-noble; Nginx configuration and PHP 8.4-FPM configuration validation passed. Nginx warns that certificate issuer information for OCSP stapling is absent. |
| FAIL | Trusted production TLS | Current site certificate is self-signed, CN coinrex.xyz, valid 13 December 2026 through 13 December 2027. Local HTTPS returned 200 only with certificate verification bypassed for the placeholder probe. HTTP returned 301. |
| FAIL | Intended PHP version and pool capacity | Site upstream is 127.0.0.1:20001, served by PHP 8.5-FPM, although CLI is PHP 8.4.28. Site pool uses ondemand, max_children=250, idle timeout 10s and max_requests=100. Worker limit requires sizing for this 2 GB host. |
| PENDING | PHP application hardening | Active PHP 8.5 defaults: expose_php Off, display_errors Off, log_errors On, memory_limit 768M, upload/post limits 100M. Session strict mode disabled; HttpOnly/SameSite defaults unset. Session path specifies `0;777;/var/lib/php/sessions`. No matching pool overrides found. Application-level overrides and actual session-directory permissions still need inspection. |
| PASS | Site separation | Repository is `/home/coinrex/coinrex-platform`; public root is `/home/coinrex/htdocs/coinrex.xyz`. Both owned by coinrex, mode 770. Document root contains only a 31-byte index.php placeholder. Repository has not been blindly copied into the web root. |
| PENDING | Nginx application routing/security | CloudPanel frontend proxies to port 8080 and backend uses index.php fallback. Static extension list includes zip/map; dotfile deny rule covers ht/svn/git. Application-specific routing, sensitive-file restrictions and upload protections have not been implemented or fully audited. Keep repository and backups outside public root. |
| PASS | Installed application tooling | Node 22.24.0, npm 10.9.9, PHP CLI 8.4.28, Composer 2.11.4. vendor and node_modules present. |
| PENDING | Dependency remediation | Server main matches its cached origin/main at 05f4e84; no fetch performed. Only composer.lock is modified. Installed Dompdf v3.1.6 and PHPMailer v7.5.0 match the modified lock. Relative to HEAD: Dompdf 3.1.5→3.1.6, PHPMailer 7.0.2→7.5.0, masterminds/html5 2.10.0→2.13.0, sabberworm/php-css-parser 9.3.0→9.5.0, thecodingmachine/safe removed. No changes committed or synchronized locally. |
| PENDING | Node dependency security | Lock contains express 5.2.1, body-parser 2.3.0, mysql2 3.22.5, proxy-addr 2.0.7, qs 6.15.3, top-level ws 8.18.0, ethers nested ws 8.17.1 and hardhat nested ws 7.5.11. Version inventory alone does not establish security. Current audits, platform checks, syntax checks and RexLink tests remain for Phase 2. |
| PENDING | Application environment and services | No .env at repository root, realtime/.env or rexlink-service/.env. uploads, cache and devhub/logs absent in repository. No matching Node systemd services or pm2 executable found, and no listening Node services observed. Other environment injection methods remain unverified. |
| PENDING | MariaDB access and binding | MariaDB 10.11.14 active, listening on all IPv4/IPv6 interfaces on 3306. UFW has no 3306 allow rule. Root login without a password was denied; no authentication changes attempted. Database inventory, grants, bind configuration and restoration remain unverified. |
| PENDING | Offsite backups | Two CloudPanel cron lines mention backups. This does not prove a configured remote destination, successful backup, retention or restore capability. Systemd timers do not establish application backups. |
| PENDING | Disconnect-safe operations | tmux absent; cached package candidate 3.4-1ubuntu0.3. screen available but no coinrex screen sessions. No installations or long-running operations started. |

Additional listeners include FTP 21, internal Nginx 8080 and Varnish 6081 on all interfaces. None has a UFW allow rule in the observed policy. PHP pools, Redis and Memcached bind to loopback. This is a host-level inspection, not an external firewall penetration test.

Some multiline SSH commands ended with a Windows CRLF artifact (`bash: ... '\\r': command not found`) after completing their substantive checks. Their overall exit status is not treated as a successful aggregate check. Nginx/PHP validation and denied database authentication are reported separately above.

## Proposed next actions

1. Install tmux without upgrading existing packages, then establish a detached coinrex session and use it for long-running checks.
2. Run Phase 2 security audits and required compatibility/tests as coinrex; preserve existing local and remote changes. Prepare compatible dependency fixes for review. Obtain approval before commits or pushes.
3. Prepare a backed-up CloudPanel access restriction; verify SSH tunneling works before removing public 8433–8443 firewall rules. Obtain approval before applying sensitive changes.
4. Prepare CloudPanel-supported PHP version alignment and conservative pool sizing; validate before any reload. Obtain approval before applying.
5. Continue deployment and database planning without schema recreation, DNS changes or production traffic activation. Keep presale disabled; its current application setting has not yet been verified.

Production readiness: PENDING. Authentication, OTP, application modules, APIs, RexLink, WebSockets, database integrity and offsite restoration have not passed end-to-end testing.

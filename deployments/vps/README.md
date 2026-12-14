# CoinRex VPS deployment preparation

Historical migration baseline. Current combined release scope, APK-preservation policy, test results and guarded activation instructions are in `docs/UNIFIED_RELEASE_REVIEW.md` and `docs/UNIFIED_RELEASE_RUNBOOK.md`. Do not treat historical readiness notes below as current production verification.

These files are drafts for a manual deployment. No live deployment or GitHub automatic production deployment is enabled. Review and approval of a commit are required before `prepare-release.sh` can prepare that commit.

## Verified baseline

CloudPanel remains authoritative for the site configuration. It now records PHP 8.4, pool port 19001 and memory_limit 256M. The ondemand pool has two workers, 10-second idle timeout, 300 requests per worker, backlog 128 and request termination after 120 seconds. The original PHP 8.5 pool was retained as a disabled configuration, and the original site/firewall files are backed up privately on the VPS. Re-measure PHP RSS, MariaDB usage, Node heaps and latency under representative load before increasing concurrency; swap is not worker capacity.

Public CloudPanel firewall allowances were removed for IPv4/IPv6. Access from Windows uses:

```powershell
ssh -N -o ExitOnForwardFailure=yes -i "$env:USERPROFILE\.ssh\coinrex_vps" -L 127.0.0.1:18443:127.0.0.1:8443 root@135.126.197.205
```

Open `https://127.0.0.1:18443/`; its existing certificate warning is expected. The tunnel listener must stay on 127.0.0.1. For persistent server work, attach as coinrex with `tmux attach -t coinrex-migration`.

## Release layout and gates

`prepare-release.sh` runs as coinrex, requires a clean checkout and an approved full commit SHA reachable from cached origin/main, and prepares `/home/coinrex/releases/<timestamp>-<sha>/app` plus an allowlisted `web` directory. Fetch and verify main explicitly before choosing the SHA. Existing uncommitted security fixes deliberately prevent the script from proceeding until reviewed; it never commits or pushes.

The full source remains under private `app/`. Only selected entry points and public trees are linked from `web/`. Composer and npm install production dependencies only; install scripts are disabled. Security audits, PHP lint and Node/RexLink checks must pass. Contract development dependencies and their unresolved advisories never enter the prepared production installation.

Shared `.env`, `.env.local`, uploads, assets/uploads, devhub/projects/logos, cache/sessions and runtime logs must be inventoried and attached separately. Store them outside releases under a protected shared directory. Never overwrite or delete them during preparation or rollback. Keep environment files mode 600 and session storage mode 700, owned by coinrex. Account for public assets, tracked download handlers and any required private download payload separately; do not expose raw wallet APK directories.

The draft Nginx locations translate the inspected root, wallet, downloads and API v1 Apache rules. Merge them before generic static/PHP regex locations in both applicable CloudPanel servers; do not replace the CloudPanel vhost wholesale. Preserve TLS and forwarded HTTPS settings, validate with `nginx -t`, and test forbidden paths, missing assets, blog URLs, APIs and upload execution denial using a private candidate virtual host. Add the existing security headers at server scope. Syntax validation alone does not prove route equivalence.

## Node service prerequisites

Do not start either service against production yet. Configure RexLink on 127.0.0.1:18083, realtime events on 127.0.0.1:8082, and WebSockets on loopback port 8081. `realtime/server.js` currently lacks a configurable WebSocket bind host and must gain a reviewed loopback binding before startup. The RexLink startup schema creation/alteration must be disabled or replaced with validation for production. Check Express proxy trust before relying on forwarded client IPs; trust only the actual loopback proxy.

Prepare separate systemd units as coinrex with explicit Node 22 paths, WorkingDirectory pointing at the reviewed current app, protected EnvironmentFile, Restart=on-failure, conservative restart delay, memory/heap limits and resource monitoring. Keep all service ports closed in UFW. Do not enable units or publish proxy paths until schema, secret, session-sharing, RPC and authentication prerequisites pass. Production-required Ethers is now in dependencies; its ws patch override is intentional and must remain in the lockfile.

External authenticated SMTP is required for OTP/password reset. No local Postfix repair or installation is needed for this code path. Its failed unit remains a separately documented host issue; email delivery is pending protected SMTP configuration and an explicitly authorized delivery test.

## Manual activation and rollback

After the restoration plan passes, attach shared data, verify disabled presale controls and run private end-to-end authentication/OTP, projects, reviews, DevHub, rewards, admin, API, RexLink and signed WebSocket tests. Capture a database backup and a previous-release/configuration manifest first. Review the private release and approve production routing explicitly before changing the document root or a current symlink. DNS and Let's Encrypt changes remain separately gated by readiness and explicit traffic approval.

For a code rollback, select the recorded prior release, restore its validated vhost/upstream configuration and reload only after checks pass. Keep shared data intact. Do not restore an old database automatically after new writes; database rollback requires a reviewed point-in-time plan. Configure offsite backup retention and prove restoration before considering the deployment complete.

After a verified manual deployment, prepare a separate GitHub workflow with manual dispatch, a protected production environment, concurrency control, least-privilege deployment identity, approved SHA verification, backups, health checks and rollback. No push-triggered production automation should be enabled before that manual deployment passes.

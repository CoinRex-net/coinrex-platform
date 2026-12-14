# Unified CoinRex release: manual preparation, automated guarded activation

This supersedes the APK gate and separate migration/SEO commit scopes in the earlier SEO review/runbook. It does not authorize any VPS operation. No SSH, commit, push or deployment is performed by local verification.

## Release policy

- Commit the paths in `deployments/release/files.txt` plus the index removals in `deployments/release/deletions.txt`. The generated proposed archive contains migration hardening, required PHP/Node modules, dependencies and SEO together.
- **No APK payload ships in the source archive.** No new APK is approved. Code deployment preserves the prior production APK directory as a runtime link (or preserves its absence), including exact existing file hashes. It never copies over or deletes a production APK. A later APK release requires explicit approval and a separately verified SHA-256.
- Existing environment/keys, database rows, runtime files, TLS, DNS and disabled-feature controls remain intact. No schema migration runs automatically. Wallet table-creation now honors `COINREX_AUTO_SCHEMA=false`; necessary schemas must be verified before traffic switches.
- Existing cPanel deployment is opt-in via `COINREX_ENABLE_LEGACY_CPANEL_DEPLOY=1`; default is refusal. GitHub CI only tests; it has no deployment job.

## Local proposed commit and archive

Run with Node 22.24.0:

```powershell
node scripts/release-audit.cjs --proposed
```

This builds an isolated Git index under ignored `.tmp/unified-release`, creates a tree object and source tar archive, checks the complete proposed diff, scans source for sensitive paths/token forms, and verifies relative Node dependency closure. It does **not** create a commit or stage source in the real index. The real index contains only the four explicitly authorized runtime-log/APK removals until the user chooses to stage source.

Inspect `.tmp/unified-release/review.json` and `proposed-diff.patch` privately. `review.json` records the exact proposed tree, changed paths, file hashes and clean export path. It is generated evidence, not a file to commit. After source edits, regenerate it; never reuse a stale export as evidence for new source.

After review the user can stage the exact source list using:

```powershell
$releaseFiles = Get-Content deployments/release/files.txt
git add -- $releaseFiles
git diff --cached --check
git diff --cached --stat
git diff --cached
```

The log/APK removals have already been authorized and staged without deleting local copies. Do not add unrelated changes or force-add ignored files. Commit/push remain separate explicit user actions.

## VPS inputs that must be established, not guessed

Local records establish private `app/` + allowlisted `web/`, shared data under `/home/coinrex/shared`, PHP 8.4-FPM at 127.0.0.1:19001, RexLink 18083, realtime events 8082 and WS 8081. They do not prove the current public release selector/vhost filenames. `private-current` is documented for private preview only.

Before installing tooling, inspect the actual rendered Nginx and systemd configurations privately. Identify the existing production selector, both public document roots, application backend and Node WorkingDirectory paths. Both sites/services must actually use that selector. If production still uses a placeholder/hard-coded release, complete a separately approved routing migration first; do not invent a `current` link.

Copy the reviewed `release.py` and `smoke.py` to `/usr/local/lib/coinrex-release/`, root owned and not group/world writable. Keep `release.py` beside `smoke.py`. Install the reviewed updated backup helper into its **existing** `/root/coinrex-migration/phase3/backup-production.py` location only after backing it up; preserve its private restore helper and backup keys. The updated helper accepts `COINREX_BACKUP_RELEASE_LINK`, confirms coverage in its JSON receipt, and includes any previous-release APK runtime dependency in its encrypted archive. An old helper without release coverage metadata is intentionally refused.

Create `/root/coinrex-release.json` from `deployments/vps/release-config.example.json`, mode 600, root owned. Replace every placeholder using the inspected architecture. It contains paths/commands only, no secret values. Add every existing shared binding required by the app: `.env`, optional `.env.local`, uploads, assets/uploads, DevHub logos/logs and cache/session layout. No environment file is copied or overwritten. Keep environment mode 600, shared parents/session storage appropriately protected. Do not put the live configuration/receipt into Git.

Use the actual Nginx instance commands: the public CloudPanel instance and private preview instance differ. The example targets public `nginx.service`; adapt `nginx_dump`, `nginx_test` and `nginx_reload` only after verifying which instance owns production. Preserve CloudPanel PHP_VALUE/upstream/TLS/proxy headers and both-layer WS forwarding.

## Manual operator sequence (not executed by the assistant)

1. After explicit commit/push approval, fetch main as coinrex and select the full approved SHA. Require a clean server checkout. Run the existing preparer:

```bash
cd /home/coinrex/coinrex-platform
git fetch origin main
test -z "$(git status --porcelain)"
bash deployments/vps/prepare-release.sh APPROVED_FULL_40_CHARACTER_SHA
```

It requires Node 22.24.0, locked production dependencies and audits, schema/service/SEO tests, PHP 8.4 lint, synthetic rollback tests, and `git archive` with no runtime logs/credentials/APKs. It creates a separate candidate without switching traffic. It hashes the complete installed app/dependency file set into `SOURCE_SHA256` and records packaged links in `SOURCE_LINKS`; do not edit them to hide later changes. Private-working-tree mode is not permitted for production activation.

2. As root, record a read-only plan and take the snapshot **before editing active vhosts**. The snapshot invokes the existing encrypted backup job and requires its receipt to cover the selected production release. It captures only the explicitly configured Nginx files outside document roots; no private response output is printed.

```bash
python3 /usr/local/lib/coinrex-release/release.py --config /root/coinrex-release.json plan
python3 /usr/local/lib/coinrex-release/release.py --config /root/coinrex-release.json snapshot
```

Record the emitted snapshot path, candidate path from the preparer, and approved SHA. **Before binding production runtime data, complete the synthetic staging rehearsal in step 3.** After that isolated staging host/pool/services are stopped and their temporary candidate runtime links are detached, attach production runtime data and preserve the prior APK location:

```bash
python3 /usr/local/lib/coinrex-release/release.py --config /root/coinrex-release.json attach \
  --release CANDIDATE_ABSOLUTE_PATH --sha APPROVED_FULL_SHA --snapshot SNAPSHOT_ABSOLUTE_PATH
```

Attachment refuses conflicts and escaping paths. No artifact replacement is allowed. If the existing APK is physically inside an older release, `RUNTIME_DEPENDENCIES.json` records that retained dependency: never garbage-collect that older release while the runtime link depends on it. If no APK exists, code release is allowed without inventing availability or changing the existing download switch.

3. Rehearse on a loopback-only staging vhost using the separate synthetic database and the candidate **before production attachment**. Use a separate protected synthetic environment, isolated staging PHP pool and Node test units/ports; do not route staged writes through production's FPM pool or service units. Do not switch the public selector. Keep mail/background jobs/claims and presale/investment disabled. Preserve `COINREX_AUTO_SCHEMA=false` and `REXLINK_AUTO_MIGRATE=false`; no application DDL privileges. After rehearsal, stop the staging pool/services before changing any candidate runtime links; detach only the reviewed temporary links, never their shared targets. Then perform the production `attach` command in step 2. The tool deliberately refuses conflicting bindings rather than overwriting them. No contact/login/download tests that write data may run against the attached production environment. Use only read-only production schema/config inspection afterward. Read-only schema checks must confirm required tables/columns, including wallet downloads/contact storage. The idempotent SQL migrations in this release require a separate reviewed maintenance identity if missing; the deploy tool never runs them.

4. Merge the reviewed Nginx snippets into the correct application/backend layer, retaining source/raw-APK denies and upload sandboxing at **both** layers that can serve static files. Preserve `/api/v1`, PHP aliases, `/rexlink-node/` prefix stripping and `/realtime-ws` upgrades. Test the rendered candidate and actual final production configurations with the appropriate `nginx -t`; never replace whole CloudPanel vhosts with a fragment. The prior files remain in the snapshot for rollback.

5. Perform the staging checklist below. Complete `/root/coinrex-staging.json` from `staging-receipt.example.json`, mode 600 root owned, with only gates actually passed. Record the exact candidate SHA/path, snapshot path, UTC timestamp and SHA-256 hashes of both `SOURCE_SHA256` and `SOURCE_LINKS`. Record the SHA-256 of `nginx -T` **stdout** (stderr is not part of this digest); keep its output private because it can contain environment values. The receipt expires after 24 hours. A receipt is evidence from operator validation, not generated by setting every boolean true without testing.

```bash
python3 /usr/local/lib/coinrex-release/release.py --config /root/coinrex-release.json validate \
  --release CANDIDATE_ABSOLUTE_PATH --sha APPROVED_FULL_SHA --snapshot SNAPSHOT_ABSOLUTE_PATH \
  --receipt /root/coinrex-staging.json
```

6. **Stop until explicit activation approval.** Use the site's established PHP traffic drain/maintenance procedure before the pointer switch. A native Linux exclusive lock serializes mutation commands. With approval, the tool stops the two Node services, atomically switches the existing selector, validates/reloads Nginx and FPM, starts the services, and checks HTTP/WS health and each service individually. Operational failures, including writing the success journal, trigger restoration of the prior selector and captured Nginx files. Both shared data and databases remain untouched.

```bash
python3 /usr/local/lib/coinrex-release/release.py --config /root/coinrex-release.json activate \
  --release CANDIDATE_ABSOLUTE_PATH --sha APPROVED_FULL_SHA --snapshot SNAPSHOT_ABSOLUTE_PATH \
  --receipt /root/coinrex-staging.json --approve APPROVED_FULL_SHA
```

7. For an explicitly approved manual rollback:

```bash
python3 /usr/local/lib/coinrex-release/release.py --config /root/coinrex-release.json rollback \
  --snapshot SNAPSHOT_ABSOLUTE_PATH --approve rollback
```

The tool refuses a stale snapshot if another release has since replaced this candidate. If automatic recovery itself fails, it reports that failure explicitly; inspect root-private state/service logs and use the earlier manual runbook for recovery. It never restores an old database after user writes, deletes APKs, changes DNS, rotates keys or rewrites TLS. Keep snapshots and all runtime-dependent releases until the existing retention policy explicitly permits cleanup.

## Staging validation checklist (requires VPS access/approval)

- PHP CLI/FPM 8.4, required extensions and production Composer platform checks. Run PHP lint and `php8.4 tests/seo-validation.php` with DOM/PDO SQLite for the fixture tests.
- MariaDB 10.11: use SELECT-only schema inspection; confirm restored records/grants unchanged, published/draft blog sitemap behavior, wallet tables and optional cloud table. No schema recreation/import. Apply any missing additive schema only through separate approval/backup.
- Node 22.24.0: locked production install/audit, service syntax/tests, production schema metadata validation, loopback binds, safe proxy/origin configuration and existing shared signing/encryption continuity.
- Both sites: public 200/canonicals/social/JSON-LD, independent robots/XML responses, real missing-route 404s, source/secret/APK path denial, authenticated dashboards/admin, contact POST on synthetic data, and unchanged feature flags.
- API aliases, `/api/v1`, Node prefix stripping, pairing/approval flows and public WebSocket 101/authentication. `smoke.py` performs read-only HTTP/WS checks; application auth flows require synthetic staged accounts separately.
- Existing APK directory/hash inventory unchanged. Test streaming/range routing with synthetic staged bytes; do not create production download-counter entries just for deployment health checks. A new APK is not a gate for this code-only release.
- Actual production presale/investment controls remain disabled; source guards reject the known endpoints for all methods. Confirm service environment overrides too. Do not enable claims, mail delivery or background jobs as an SEO side effect.
- Rendered CloudPanel frontend/backend and private staging instance syntax, root/symlink permissions, upload sandbox headers, trusted HTTPS/ACME unchanged, resource limits/readiness and rollback rehearsal.

## Separate APK release later

Preserved legacy source copy is under ignored `.tmp/unified-release/preserved-artifacts/`; it is not an approved artifact. When an APK is explicitly approved later, verify its exact bytes using `Get-FileHash -Algorithm SHA256` locally and `sha256sum` on the server against the approved digest before any distribution. That task requires its own backup, artifact-selection, endpoint/range and physical-device checks. Do not fold it into this release or change current production APKs now.

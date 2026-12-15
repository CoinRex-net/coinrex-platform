# Manual SEO release and rollback

Historical procedure. Use `UNIFIED_RELEASE_RUNBOOK.md`: existing APKs are preserved, no newly approved APK is required, and migration/SEO source is reviewed together.

This is an operator runbook, not an automatic deployment script. No commands in this document were run against a VPS during the SEO review. See `SEO_PRECOMMIT_REVIEW_2026-12-14.md` for the current NO-GO gates.

## Architecture and required inputs

The local migration records describe `/home/coinrex/releases/<timestamp>-<sha>/{app,web}`, protected runtime data in `/home/coinrex/shared`, PHP 8.4-FPM at `127.0.0.1:19001`, RexLink at `127.0.0.1:18083`, realtime events at `127.0.0.1:8082`, and WebSockets at `127.0.0.1:8081`. `web/` contains allowlisted links into private `app/`. PHP includes must resolve into `app/`; never copy the entire repository into htdocs.

**`/home/coinrex/private-current` is the only selector documented in the available records. It selects a private preview, not necessarily either production host. The current public selector and rendered public vhosts are not available locally. Do not assume `/home/coinrex/current` exists.** If the public vhost still serves a placeholder or hard-coded release, stop: establishing production routing is a separate migration activation, not this routine SEO release.

Before continuing the operator must identify:

- `LIVE_LINK`: the existing absolute symlink that BOTH public document roots and relevant systemd WorkingDirectory paths already use. Verify this against the actual rendered configuration. For a private-only rehearsal, `/home/coinrex/private-current` may be selected explicitly; this does not update production.
- `APPROVED_SHA`: the reviewed full 40-character commit on fetched main, including required migration fixes/dependencies. An SEO-only commit based on the current HEAD is insufficient.
- `APK_SHARED`: existing private shared directory containing the approved APK; `EXPECTED_APK_SHA256`: its approved selected artifact's digest. Do not guess a version or restore an arbitrary binary from Git history.
- `CONFIG_FILES`: actual active CloudPanel frontend/backend vhost files, any includes being replaced, and the two service unit files if changed. Do not guess their filenames or modify unrelated sites.

These inputs are deliberately not filled with invented production values. All subsequent blocks assume them set and reviewed in the same operator shell. No secrets belong in shell arguments, terminal transcripts or this repository.

## 1. Record and back up (root)

Use an existing authenticated administrative session. Keep session transcripts and configuration output private. Run these validations before mutations:

```bash
set -Eeuo pipefail
umask 077
: "${LIVE_LINK:?Set the verified existing production selector}"
: "${APPROVED_SHA:?Set the reviewed full commit SHA}"
[[ $APPROVED_SHA =~ ^[0-9a-f]{40}$ ]]
[[ $LIVE_LINK == /home/coinrex/* && -L $LIVE_LINK ]]
PREVIOUS=$(readlink -f -- "$LIVE_LINK")
[[ $PREVIOUS == /home/coinrex/releases/* && -d $PREVIOUS/app && -d $PREVIOUS/web ]]
REVIEW_DIR="/root/coinrex-seo-rollbacks/$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -m 700 -p -- "$REVIEW_DIR"
printf '%s\n' "$LIVE_LINK" > "$REVIEW_DIR/live-link"
printf '%s\n' "$PREVIOUS" > "$REVIEW_DIR/previous-release"
nginx -T > "$REVIEW_DIR/nginx-before.conf" 2> "$REVIEW_DIR/nginx-before.stderr"
systemctl cat coinrex-rexlink coinrex-realtime > "$REVIEW_DIR/units-before.txt"
printf '%s\n' "$APPROVED_SHA" > "$REVIEW_DIR/approved-commit"
```

Populate `CONFIG_FILES` with the verified real files, then preserve them without following unreviewed paths. For example, `CONFIG_FILES=(/etc/nginx/sites-enabled/ACTUAL_MAIN_FILE /etc/nginx/sites-enabled/ACTUAL_WALLET_FILE)` must be replaced with real paths before use; this example is not executable configuration.

```bash
: "${CONFIG_FILES:?Set the reviewed configuration file array}"
for conf in "${CONFIG_FILES[@]}"; do
  [[ -f $conf && $conf == /etc/nginx/* ]]
  cp -a --parents -- "$conf" "$REVIEW_DIR/"
  resolved_conf=$(readlink -f -- "$conf")
  [[ $resolved_conf == /etc/nginx/* && -f $resolved_conf ]]
  cp -a --parents -- "$resolved_conf" "$REVIEW_DIR/"
  printf '%s\0%s\0' "$conf" "$resolved_conf" >> "$REVIEW_DIR/config-paths.nul"
done
```

Run the **existing verified encrypted backup job**, not a database restore/import command. Confirm its latest success, application/shared archive, integrity manifest, separate key escrow and available disk space. The locally documented backup helper archives `private-current`, so it must not be assumed to back up a different public selector. If those differ, explicitly back up the recorded production `PREVIOUS/app`, shared runtime data and configs through the established encrypted backup process before proceeding. Do not print credentials, dump SQL to the checkout or replace backup keys. Do not run the restoration scripts for an SEO deployment.

## 2. Prepare the approved candidate (coinrex)

Run in a coinrex shell; the repository must be clean. The operator performs any fetch only after their reviewed commit has been pushed.

```bash
set -Eeuo pipefail
umask 027
cd /home/coinrex/coinrex-platform
git fetch origin main
[[ -z $(git status --porcelain) ]]
[[ $(git rev-parse "$APPROVED_SHA^{commit}") == "$APPROVED_SHA" ]]
git merge-base --is-ancestor "$APPROVED_SHA" origin/main
./deployments/vps/prepare-release.sh "$APPROVED_SHA"
RELEASE=$(cat /home/coinrex/.local/state/coinrex-migration/phase3/release-path)
[[ $RELEASE == /home/coinrex/releases/* && -f $RELEASE/.prepared && ! -e $RELEASE/PRIVATE_ONLY ]]
[[ $(cat "$RELEASE/COMMIT") == "$APPROVED_SHA" ]]
APP="$RELEASE/app"
```

Never use `--private-working-tree` for a public release. The preparation script installs locked production dependencies, audits them and runs migration/service gates. Preserve its behavior. It does not attach shared data or switch live paths.

Attach **the existing reviewed runtime symlinks** from the previous release, not copies of environment files. Inventory them privately first. For each existing link below, verify the resolved target is in `/home/coinrex/shared/`; abort on unexpected destinations or candidate conflicts. Use the actual previous release recorded in step 1:

```bash
: "${PREVIOUS:?Use the recorded previous release}"
for relative in .env .env.local uploads assets/uploads devhub/projects/logos cache devhub/logs; do
  old="$PREVIOUS/app/$relative"
  [[ ! -L $old ]] || {
    target=$(readlink -f -- "$old")
    [[ $target == /home/coinrex/shared/* && -e $target ]]
    [[ ! -e $APP/$relative && ! -L $APP/$relative ]]
    mkdir -p -- "$(dirname -- "$APP/$relative")"
    ln -s -- "$target" "$APP/$relative"
  }
done
```

This loop intentionally aborts rather than replacing an existing candidate directory. If the previous release uses a different shared layout (for example a `cache/sessions` link instead of a `cache` link), use the privately reviewed link inventory to reproduce that layout. Verify required environment links exist. Keep mode-600 secrets and mode-700 sessions/shared parents; do not chmod the shared tree recursively. Preserve `COINREX_AUTO_SCHEMA=false`, `REXLINK_AUTO_MIGRATE=false`, disabled presale/investment/claims controls, existing signing/encryption keys, origins and loopback bindings. Do not enable email/background jobs as part of SEO.

## 3. Attach and verify the approved APK (coinrex)

The current Git HEAD tracks an old unversioned APK even though it is deleted in the working tree. `git archive` can resurrect it if that deletion is omitted. Keep APK artifacts out of this SEO commit and attach only the separately approved shared artifact directory.

```bash
: "${APK_SHARED:?Set the existing approved shared APK directory}"
: "${EXPECTED_APK_SHA256:?Set the approved artifact digest}"
[[ $APK_SHARED == /home/coinrex/shared/* && -d $APK_SHARED ]]
[[ $EXPECTED_APK_SHA256 =~ ^[0-9a-f]{64}$ ]]
if [[ -e $APP/wallet/apk || -L $APP/wallet/apk ]]; then
  [[ ! -e $RELEASE/packaged-apk ]]
  mv -- "$APP/wallet/apk" "$RELEASE/packaged-apk"
fi
ln -s -- "$APK_SHARED" "$APP/wallet/apk"
export EXPECTED_APK_SHA256
php8.4 -r 'require $argv[1]."/wallet/includes/config.php"; $i=walletApkInfo(); if (!$i["exists"] || !hash_equals(getenv("EXPECTED_APK_SHA256"), hash_file("sha256",$i["path"]))) {fwrite(STDERR,"Approved APK selection failed\n"); exit(1);}' "$APP"
```

The moved packaged directory is retained privately in the new release for inspection. Do not expose `app/`, `packaged-apk/`, `/apk/` or `/wallet/apk/`. Only the existing `download.php` handler may stream a release file. If no approved APK is available, stop rollout or obtain a separate decision about the existing download switch; do not silently change it.

## 4. Merge Nginx and rehearse privately

CloudPanel's public TLS/HTTP server proxies to its app backend on 8080 in the documented baseline. The private preview uses a separate Nginx instance. Keep that distinction: replacing a public `location /` proxy with backend `try_files` can bypass the app architecture.

- Merge `deployments/seo/security.nginx.conf` guards **before generic PHP/static regex locations** in both relevant public/backend layers. Preserve upload sandbox blocks and all existing headers. Replace equivalent guards, not duplicate locations.
- Merge `coinrex.nginx.conf` and `wallet.nginx.conf` in **application backend servers only**. Keep frontend `proxy_pass`, forwarded HTTPS, HTTP/2, TLS paths, ACME, www/HTTPS rules and CloudPanel PHP_VALUE settings. Main root selects `web/`; wallet root selects `web/wallet/`. Keep FastCGI pointed at `127.0.0.1:19001`, with existing `SCRIPT_FILENAME`/realpath settings and symlink access permissions.
- Preserve `/api/rex-signer/` compatibility rewrites, `/api/v1/` dispatch, `/rexlink-node/` prefix stripping to 18083 and `/realtime-ws` upgrade to 8081. Both proxy layers must retain HTTP/1.1 Upgrade/Connection forwarding. Do not expose service ports in UFW or alter Node bindings.
- Retain disabled presale/investment routes for every method. Keep PHP/API noindex headers and add Node proxy noindex only to existing header lists without dropping other security headers.
- No blanket caching of PHP responses, APIs, authentication, contact POSTs or APK metrics. Do not overwrite the actual CloudPanel vhosts with these snippets.

Use an existing loopback-only staging vhost against the candidate and synthetic writable data (or read-only preview where applicable). Do not repoint the public selector for rehearsal. Preserve the current private configuration and synthetic environment. Validate PHP 8.4 and Node 22 **on the VPS/staging toolchain**, not the Windows versions used for local tests:

```bash
php8.4 -v
node --version  # must be v22.x for the documented service deployment
find "$APP" -path "$APP/vendor" -prune -o -path "$APP/node_modules" -prune -o -type f -name '*.php' -print0 |
  xargs -0 -r -n 1 php8.4 -l > "$RELEASE/seo-php84-lint.log"
cd "$APP"
php8.4 tests/seo-validation.php  # requires CLI DOM + PDO SQLite for synthetic tests
npm run realtime:check
npm run rexlink:check
node --test test/rexlink-production-schema.test.js
sudo nginx -t
```

Run `nginx -t` on the separate private instance configuration too if that is the staging host; `sudo nginx -t` alone validates the default public instance only. Test actual MariaDB 10.11 schema with a SELECT-only staging/preview account, including published/draft blog sitemap filtering; do not grant DDL or initialize tables. Do not install missing extensions automatically during the release.

Before activation verify: homepage/explicit-index normalization without loops; correct crawler content types; unknown paths 404; secrets/source/raw APK 403/404; full APK attachment bytes, `bytes=10-19` 206, unsatisfiable range 416 and nosniff/noindex; auth/admin gates; contact POST; pairing and `/api/v1` routes; WebSocket 101; SMTP/keys unchanged; sale/investment and claims still disabled. Validate both hosts. The streaming handler's pre-existing suffix/multipart Range edge cases are outside the tested basic range cases; do not claim complete HTTP Range conformance.

## 5. Activate only after explicit operator GO (root/coinrex as appropriate)

Stop here while the review is NO-GO. After gates pass, use the **existing** verified selector and backed-up merged configurations. Quiesce the two affected Node services for the pointer change; use the site's established maintenance/drain procedure for live PHP traffic. Keep shared data and database services running.

```bash
sudo systemctl stop coinrex-rexlink coinrex-realtime
[[ -L $LIVE_LINK && $(readlink -f -- "$LIVE_LINK") == "$PREVIOUS" ]]
[[ $RELEASE == /home/coinrex/releases/* && -f $RELEASE/.prepared ]]
NEXT_LINK="${LIVE_LINK}.seo-next"
[[ ! -e $NEXT_LINK && ! -L $NEXT_LINK ]]
ln -s -- "$RELEASE" "$NEXT_LINK"
mv -T -- "$NEXT_LINK" "$LIVE_LINK"
sudo nginx -t
sudo systemctl reload nginx
sudo systemctl reload php8.4-fpm
sudo systemctl start coinrex-realtime coinrex-rexlink
sudo systemctl is-active --quiet coinrex-realtime coinrex-rexlink
```

Use the actual Nginx unit/config for a private-only rehearsal; never reload the public unit to activate the private instance accidentally. Node startup must pass readiness checks, not just `is-active`. Verify HTTPS/API/WS health and all SEO endpoints through the actual hosts. If any command or check fails after the pointer change, execute rollback immediately; this runbook has no automatic error trap that silently mutates production.

Do not modify DNS, TLS certificates, MariaDB settings/grants, feature records or service environment files for an SEO update. If those are needed, return to migration readiness rather than folding them into this release.

## 6. Rollback (operator, no database restore)

Read the recorded selector/previous release and config backups. The current shared state belongs to users and must remain intact.

```bash
set -Eeuo pipefail
umask 077
: "${REVIEW_DIR:?Set the recorded private rollback directory}"
LIVE_LINK=$(cat "$REVIEW_DIR/live-link")
PREVIOUS=$(cat "$REVIEW_DIR/previous-release")
[[ $LIVE_LINK == /home/coinrex/* && -L $LIVE_LINK ]]
[[ $PREVIOUS == /home/coinrex/releases/* && -d $PREVIOUS/app && -d $PREVIOUS/web ]]
sudo systemctl stop coinrex-rexlink coinrex-realtime
ROLLBACK_LINK="${LIVE_LINK}.seo-rollback"
[[ ! -e $ROLLBACK_LINK && ! -L $ROLLBACK_LINK ]]
ln -s -- "$PREVIOUS" "$ROLLBACK_LINK"
mv -T -- "$ROLLBACK_LINK" "$LIVE_LINK"
```

Restore **only the configuration files recorded for this release** from the private copies. Preserve symlink-versus-target structure; do not replace `/etc/nginx` wholesale or restore stale certificates. As root:

```bash
while IFS= read -r -d '' conf; do
  [[ $conf == /etc/nginx/* && ( -f $REVIEW_DIR$conf || -L $REVIEW_DIR$conf ) ]]
  restore_next="${conf}.seo-restore"
  [[ ! -e $restore_next && ! -L $restore_next ]]
  cp -aT -- "$REVIEW_DIR$conf" "$restore_next"
  mv -T -- "$restore_next" "$conf"
done < <(sort -zu "$REVIEW_DIR/config-paths.nul")
```

If units changed, restore their recorded files and run `systemctl daemon-reload`; the SEO changes themselves do not require unit edits.

```bash
sudo nginx -t
sudo systemctl reload nginx
sudo systemctl reload php8.4-fpm
sudo systemctl start coinrex-realtime coinrex-rexlink
sudo systemctl is-active --quiet coinrex-realtime coinrex-rexlink
```

Recheck prior-release HTTP/API/WS functionality and record rollback completion. Do not restore an old database after user writes, remove shared files, rotate keys, delete releases, change DNS or re-enable disabled features. Retain candidate logs and backups privately for diagnosis.

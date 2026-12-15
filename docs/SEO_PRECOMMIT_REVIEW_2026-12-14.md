# Final SEO pre-commit review — 14 December 2026

Historical checkpoint, superseded by `UNIFIED_RELEASE_REVIEW.md`. Its separate-commit and new-APK blockers no longer describe the unified code-only scope.

**Recommendation: NO-GO for a blanket commit/push of this working tree or for production activation.** The SEO implementation passes its local tests after the Nginx corrections described below. A scoped SEO commit can be approved after the user reviews/stages its explicit file list, and the migration prerequisites are included in a separately reviewed base commit. No staging, commit, push, SSH connection or deployment was performed during this review.

## Blocking findings

1. **Migration fixes are not in the current Git HEAD.** PHP auto-schema opt-outs, the mail/background switches, loopback Node bindings, production schema-validation-only startup, disabled claims, dependency fixes and supporting new modules are still working-tree changes. An archive of an SEO-only commit on the current HEAD would omit those protections. `rexlink-service/server.js` also references new untracked network/backup modules. Do not commit that changed file without its required modules/tests and the separately reviewed migration scope. Preserve both manifests/lockfiles together.
2. **The commit contents are not yet defined.** The index is empty; unrelated sponsor/TaskHub UI changes, project submission changes, image binaries, extra app directories, SQL migrations and the APK deletion coexist with SEO. Do not use `git add .`, `git add -A` or a broad commit. `deployments/seo/commit-files.txt` is the exact proposed SEO allowlist, not a staging action or approval of other work.
3. **Public release routing is not known from local records.** The most recent local migration runbook documents `private-current` and private test ports, while older notes describe a public placeholder. It does not prove the current public selector or rendered CloudPanel vhosts. The corrected snippets pass a representative two-layer fixture, but a final test of the actual backed-up public/private configurations is required. Do not assume a `/home/coinrex/current` pointer or overwrite a CloudPanel vhost.
4. **Approved APK selection is unresolved.** The local unversioned APK is deleted, but HEAD still tracks it. Omitting the deletion from an SEO commit means `git archive` restores that legacy artifact in a new release. Route security passes, but artifact identity/availability cannot be approved. Bind an approved hash-verified shared artifact directory during release preparation; do not commit an APK, weaken raw-file denies or silently change download controls.
5. **Exact platform validation remains partly blocked.** The official PHP 8.4.28 Windows archive was downloaded and matched its published SHA-256, but cannot execute with this machine's installed Microsoft C runtime (14.31; PHP build requires 14.44). No system runtime was installed or changed. Local PHP tests ran on 8.2.12. The installed local MariaDB binary is 10.4.32, not production 10.11; no application database was opened. Run PHP 8.4-FPM/MariaDB 10.11 staging checks from the release runbook before deployment. Nginx Windows tests do not certify Linux FPM, symlink permissions, TLS or the rendered CloudPanel configuration.
6. **Existing tracked log files need separate hygiene review.** `.codex/logs/coinrex-realtime.log` and `.codex/logs/rexlink-node.log` are already tracked baseline files, not new SEO additions. Ignore rules do not remove tracked files or erase history. They are excluded from the proposed SEO scope and denied by dotfile guards; separately inspect them privately, remove them from tracking if appropriate, and rotate any exposed credentials if discovered. Do not publish logs to establish whether they are sensitive.

## Nginx architecture review and corrections

- Original SEO snippets were insufficiently explicit about CloudPanel's frontend proxy and application backend. They are now **backend-only**; the public TLS layer retains its proxy_pass/forwarded-HTTPS/TLS/ACME configuration. Backend roots remain release `web/` and `web/wallet/`, not full source `app/`.
- The main snippet previously used a regex redirect location for wallet resources, which would intercept POSTs if contact were added there. Server rewrites now redirect only GET/HEAD for the five public wallet documents. Contact POST and tracked downloads continue through PHP. Index normalization checks original request_uri so internal index resolution does not loop.
- New `security.nginx.conf` preserves source/dotfile/archive restrictions and explicit disabled presale/investment routing. Both `/apk/` and `/wallet/apk/` use `^~` denies, ahead of PHP/static regex handling. These guards must also appear in any CloudPanel layer that serves static files directly.
- Existing upload sandboxes, API compatibility rewrites, `/api/v1` dispatch, Node prefix stripping, proxy trust and WebSocket Upgrade/Connection forwarding must remain. The fragments are merges, not complete vhosts. App configuration still emits private noindex; it does not replace authorization.

## Local validation

| Check | Result and limits |
| --- | --- |
| SEO metadata/canonical/schema/sitemap/link suite | 328 assertions pass on PHP 8.2.12; only SQLite in-memory fixtures and PDO-disabled wallet renders |
| Complete changed/new PHP lint | 41 PHP files pass on PHP 8.2.12, including existing migration edits; no application code executed by lint |
| Existing Apache fixture | 14 SEO routing/security probes pass; Apache configuration syntax passes |
| Actual Nginx syntax and representative CloudPanel topology | Nginx 1.28.0 Windows `-t` passes; 51 probes pass through frontend → backend → synthetic PHP/Node |
| APK handling | Actual download handler streams a synthetic 2,048-byte fixture with correct attachment MIME, noindex/nosniff; full 200, `bytes=10-19` 206 and unsatisfiable 416 pass. Raw artifact paths are denied at both layers. No real APK or download counters used |
| API/Node routing | PHP compatibility health rewrite, `/api/v1` dispatch, `/rexlink-node/` prefix stripping and WebSocket 101 pass in synthetic topology; live service integration remains a staging check |
| Presale/investment | Fixture denies GET/POST sale/investment routes, including `/api/v1/presale`; no feature/environment/database setting changed. Actual production disabled flags are not readable locally and therefore are not certified |
| RexLink/realtime | Syntax checks and all 67 isolated service/schema/claims tests pass on both installed Node 24.16.0 and checksum-verified Node 22.24.0; no skipped or failed tests |
| Migration preservation | Existing PHP configuration body after the new SEO hook matches the pre-SEO backup. API rewrite rules match their pre-SEO backup. No existing migration guard or Node fix was reverted |
| Release instructions | All 10 Bash command blocks and existing prepare-release.sh pass `bash -n`; commands were parsed, not run. Full tracked `git diff --check` passes |
| Credentials/temporary artifacts | Proposed SEO paths and actual index are checked by `scripts/seo-commit-review.cjs`, which prints paths/categories only. `.env`, `.env.local`, `.tmp` test binaries/backups/profiles/results are ignored. This is a heuristic content scan plus explicit scope check, not a claim to prove the absence of every possible secret |

The fixture does not start the real RexLink server or connect to an application database. Its PHP upstream uses the unchanged download handler with a synthetic config seam; it does not load environment files or record downloads. Pre-existing suffix/multipart Range behavior is not certified by the tested basic byte-range cases.

## Complete working-tree diff review

The review covered the tracked textual changes, lockfile package deltas, binary metadata and untracked inventory. Binary images were classified as unrelated; the deleted APK was not recreated. Raw secrets/data were not printed. Existing source changes were not reverted to make the tree look clean.

| Group | Finding / commit treatment |
| --- | --- |
| SEO source, crawl files, tests and deployment docs | Proposed allowlist in `deployments/seo/commit-files.txt`; new helpers must accompany their callers |
| PHP migration guard changes | Additive COINREX_AUTO_SCHEMA/background/mail opt-outs; retained, but not included in SEO allowlist. Commit separately after approval |
| Realtime/RexLink config/server/schema/claims changes | Loopback/default-secret/proxy/origin/schema protections retained. Server also contains v1.0.1 backend additions; include dependent new lib/service modules/tests in its reviewed commit |
| npm/Composer changes | Production Ethers/dotenv placement and ws override retained; Composer upgraded Dompdf/PHPMailer and related packages; compiler remains pinned at 0.8.24. No fresh dependency installation or manifest rewrite done in this review |
| TaskHub sponsor code/CSS/PHP, admin popup, submission transaction/UI fixes | Existing functional work unrelated to SEO; do not include by accident. This review does not certify those business flows |
| DevHub favicon binaries/new image directories | Existing unrelated binary changes; exclude from SEO commit |
| New SQL migrations | Source migrations, not automatically applied. Exclude from SEO scope; no SQL backup or database import was created/applied |
| Extra apps, scratch `NOW()`, `_inspect_cover.ps1`, `.easignore` | Unrelated/unreviewed scope; excluded, not removed |
| APK deletion | Existing separate artifact decision; specifically excluded from proposed SEO commit and documented as a release gate |

The complete diff is broader than an SEO change. A passing metadata test does not approve every pre-existing change in that diff.

## Commit/push gate

1. Resolve and review the migration/base commit first, including required new Node modules and lockfiles; do not regress the private migrated release by building from an older clean main.
2. Review the explicit SEO paths. The user may then stage just those files, for example from PowerShell: `$seoPaths = Get-Content deployments/seo/commit-files.txt; git add -- $seoPaths`. This command is provided for the user; it was not executed.
3. Run `node scripts/seo-commit-review.cjs --staged`; it refuses an empty index, staged files outside the SEO allowlist, staged deletions and detected sensitive paths/high-confidence token forms. It does not stage/commit anything. Review `git diff --cached --check`, `git diff --cached --stat` and `git diff --cached` privately. Re-review the manifest after any source edit. Do not force-add ignored files.
4. If staging migration files together, this SEO-only guard intentionally rejects them: create/review a separate migration commit rather than weakening the guard. Ensure the final approved main commit contains both required layers before release preparation.
5. Commit/push only after the staged contents and dependency completeness are approved. A local passing allowlist scan is not production activation approval.

For exact release preparation, backups, APK attachment, Nginx integration, activation and rollback commands see `SEO_RELEASE_RUNBOOK.md`. No database migration, restore, key rotation, certificate change, DNS switch or disabled-feature activation belongs in the SEO rollout.

## Matching Node 22 follow-up

The official Node 22.24.0 Windows archive matched its official SHASUMS256 digest. Realtime/server syntax and all 67 isolated service/schema/claims tests pass under that exact runtime (0 failures, 0 skips). Test log: ignored `.tmp/seo-precommit/node22-tests.log`. This confirms local Node 22 code compatibility, not production service readiness against real databases/RPCs.

The final scope scan covers 39 proposed SEO files: no missing files and no detected high-confidence secret forms in that scope. No files are staged. It identified 35 changed tracked paths outside the SEO allowlist and 307 untracked paths overall at scan time; these must not enter a broad SEO commit. The two already tracked logs are the only baseline sensitive-path/scan findings. Real `.env` files, SQL backups and downloaded binaries remain outside the proposed scope. A future staged commit must be scanned again; its contents cannot be guaranteed from an empty index.

`--staged` was also exercised against the empty index and correctly refused to approve it with exit status 1. This expected refusal is a safety-test success, not approval of a commit.

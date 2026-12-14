# Unified release review

This is the authoritative continuation of the 14 December SEO pre-commit review. Earlier separate-scope and new-APK blockers are resolved by a unified code-only proposal with a preserve-existing-APK policy. Nothing was committed, pushed, deployed or accessed over SSH.

## Scope

`deployments/release/files.txt` lists **130 source files**; `deletions.txt` lists **four authorized tracking removals** (two runtime logs and two legacy APKs). The isolated proposed commit has 134 changed paths. It includes migration guards, Node production dependencies/modules, required previously ignored PHP bridges, SEO, CI platform alignment, explicit additive schema migrations and guarded deployment/rollback tooling. Unrelated TaskHub/sponsor UI, DevHub submission/icon changes, extra apps and scratch files are preserved locally and excluded. This preserves the selected Git baseline plus reviewed fixes; parity with any unrecorded production hotfix still requires staging comparison.

No new APK is approved or required for this code release. All local legacy copies are retained; source archives exclude APKs. Existing production APK preservation is enforced by directory/hash comparison and a runtime link, not a replacement upload.

## Repository hygiene

The two existing tracked logs were decoded correctly as UTF-16 and checked without printing contents. They contain operational network addresses, with no matches for the checked private-key, bearer/credential, JWT or email patterns. Hashes and the private record are under ignored `.tmp/unified-release/hygiene-review.json`. `git rm --cached` removed the logs and both APKs without deleting local copies. The originally absent wallet APK was preserved from HEAD as an ignored 91,192,934-byte copy. The existing `assets/downloads/RexLink.apk` was also preserved locally; both share SHA-256 `64c1b7fc204e66afca85cf99ef7939f1bbe5dc3ea6e71c37875162e6d875b768`. This identifies legacy bytes, not approval to distribute them. Other ignored archive copies remain untouched.

Ignore/archive rules exclude environment files, logs, APKs, keys, backups and temporary tool/test files. No history rewrite occurred: removal from future trees does not erase previously pushed history. No credential rotation is indicated by the checked logs' contents, but the scan is heuristic.

## Migration and functionality preservation

- Existing PHP schema/background/mail controls and Node loopback/schema-only/claims/origin/proxy protections are retained. Realtime production mode now recognizes both `production` and `prod` consistently.
- Wallet download/contact DDL now honors the same `COINREX_AUTO_SCHEMA=false` policy; explicit additive SQL is supplied for reviewed schema maintenance instead of runtime DDL. No local/production application database was changed.
- Required network-metadata, wallet-backup and review-pairing PHP bridges are explicitly eligible for tracking. Node module closure and clean-export tests prevent missing ignored modules.
- Production Ethers/dotenv, ws patch override, npm/Composer locks and compiler pin remain intact. CI targets PHP 8.4, MariaDB 10.11 and Node 22.24.0; existing code-quality jobs are retained. CI has no production deployment step.
- Source preserves API/WS/download/auth routes and security rules. Known sale/investment endpoints remain denied; no feature/environment/database controls were enabled. Real production settings still require read-only staging inspection.
- Existing shared-host cPanel deployment is refused by default; legacy deployment remains available only through its explicit opt-in environment flag. VPS code activation is manual and SHA-approved.

## Verification

| Local check | Result |
| --- | --- |
| Exact proposed tree and archive | Passed; 134 changed paths, 564 exported source files, about 12 MB. No APK/AAB, runtime logs, real environment files, backups or temp files in the export. Relative Node module closure includes all 24 local modules |
| Clean export with production dependencies only | `npm ci --omit=dev --ignore-scripts` succeeds on Node 22.24.0; npm production audit reports zero vulnerabilities |
| Clean-export Node tests | 67 discovered: 22 backend/platform tests passed, 45 proprietary-mobile-only tests skipped as designed, zero failures. Mobile APK/workspace is deliberately outside this release |
| Synthetic deployment/rollback | 31 discovered: **30 passed**, one native POSIX-lock test skipped on Windows and enabled in Linux CI. Windows uses a junction/hardlink adapter; it does not certify real Linux rename/ownership/FPM behavior |
| SEO | 328 assertions pass; database-free rendered metadata and isolated sitemap fixtures |
| Nginx/route/security | Actual Nginx 1.28.0 Windows syntax and 51 proxy/backend probes pass, including raw APK denial, synthetic full/range streaming, API routing, contact POST and WS 101. Actual Linux CloudPanel vhosts remain a staging check |
| Syntax/config | 46 selected PHP files lint on PHP 8.2.12; 25 JS/CJS files check on Node 22; five Python files parse; both YAML files parse; preparer Bash syntax and complete proposed diff whitespace checks pass |
| Composer | Strict manifest validation passes; locked production audit reports zero advisory packages and zero abandoned packages |
| PHP 8.4/MariaDB 10.11 CI | Added an isolated MariaDB fixture with explicit opt-in and a protected test-db name prefix, additive schema tests, published/draft sitemap filtering, and a wallet PDO connection using a fixture account without DDL rights. Prepared in CI, **not executed locally** |

The archive evidence is generated in ignored `.tmp/unified-release/review.json` (exact tree, source hashes, changed paths, fresh export directory) and `proposed-diff.patch` (text/binary summaries, no APK payload dump). Test evidence is in `clean-export-tests.log` and `composer-production-audit.json`. The latter can be UTF-16 from PowerShell and was decoded before evaluation.

The failure suite covers preflight gate/SHA/receipt/source/config refusals; incomplete backups; source additions and unreviewed links; overlapping runtime bindings; omitted uploads or changed environment bindings (including after staging); changed APK bytes; partial stop, start, Nginx/FPM reload, readiness, per-service, operator-interrupt and success-journal failures; successful recovery; explicit reporting when recovery itself fails; stale rollback refusal; and releases with no existing APK. The controller preserves candidate/live-link ownership when running natively. It does not claim exhaustive coverage of every possible OS/hardware failure: SIGKILL/power loss requires the documented operator recovery. Native locking, atomic selector replacement, file ownership and actual services must pass Linux CI/staging.

Source is never staged by the review tool: its Git index is isolated. The real index contains only the four authorized removals. **Do not commit the current index alone**; stage the exact 130-file source list first, inspect the complete cached diff, then seek/use the user's explicit commit approval. The export is rebuilt fresh after changes, so a dependency-populated prior export is not reused as clean-source evidence.

## Separate decisions

| Action | Decision |
| --- | --- |
| Git commit | **GO for the exact reviewed 130-file + four-removal proposal**, after staging and final user review/approval. No blanket `git add .`; no commit was created |
| GitHub push | **GO for an explicitly approved review branch/PR to run CI. NO-GO for bypassing required checks and pushing/releasing directly to main before they pass.** GitHub CI only validates, and legacy cPanel deployment is off by default |
| Staging validation | **GO to perform the documented isolated validation once VPS access/actions are authorized.** It is not traffic activation or permission to use production data for write tests |
| Production deployment | **NO-GO** until required CI, actual PHP 8.4-FPM/MariaDB 10.11, native locking/permissions, verified public selector/vhosts, protected shared configuration, backups, disabled-feature policy and end-to-end readiness pass. Then a current root-owned receipt and explicit SHA approval are required. No new APK is required |

Retained legacy PHPCS/PHPStan/PHPUnit jobs have not been certified by the targeted local checks; they must pass in CI as well. The official PHP 8.4.28 Windows test runtime cannot start with this host's installed Microsoft C runtime (14.31 vs required 14.44); no system runtime was changed. The local MariaDB binary is 10.4, not production 10.11, and no application database was opened for this review. These are validation gates, not claims that the source is incompatible.

## Operator steps

Use `UNIFIED_RELEASE_RUNBOOK.md` for protected path configuration, backups, candidate preparation, staging evidence, automated activation/rollback, and the separate later APK task. Actual public selector/vhost files, PHP 8.4-FPM/MariaDB 10.11 behavior, root ownership and live service health cannot be certified from this local repository.

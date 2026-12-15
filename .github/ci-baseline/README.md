# Strict existing-debt baseline

The PHPCS and PHPStan jobs use `php tools/ci-baseline.php phpcs|phpstan`.
Raw analyzer rules, paths, dependency versions and all other CI jobs are unchanged.
The runner executes each analyzer in full and fails closed on execution errors,
invalid reports, global PHPStan errors, unapproved findings and stale entries.

Only the previously reviewed proposal is enabled: 2,108 PHPCS formatting
occurrences and 447 PHPStan missing-parameter/return-type occurrences, traced to
main `05f4e84ef8a128937a5b42e20ca656520ff1009d` using identical PHP 8.4 tooling.
No other findings were added. Each record preserves its main source-line number
and exact approved diagnostic and source-line SHA-256.

Matching requires the exact file, current line, code, severity, message and source
hash. Occurrence counts must match exactly. New findings, count increases, changed
or moved source, resolved findings with stale records, and security/behavioral
findings all fail. Source hashes ignore newline delimiters only. Analyzer config
and dependency-lock hashes are also enforced, normalizing CRLF to LF for Git's
platform checkout behavior. No automatic baseline generation or expansion exists.

Run `php tests/ci-baseline-validation.php` for positive and negative enforcement
tests. The two CI jobs run these tests before invoking the analyzers. Baseline
changes require review of provenance, counts and source; do not regenerate from
the current branch's diagnostics. Fixes require reviewed removal or adjustment of
stale records, rather than allowing unmatched entries silently.

After safe cleanup, 1458 resolved PHPCS records have been removed. Current
allowances are 649 PHPCS and 447 PHPStan occurrences. Remaining records were
re-anchored through verified identical syntax nodes after behavior-preserving
formatting; original main source hashes are retained where anchors changed.
No diagnostic allowances or occurrence counts were added.

This intentionally partial baseline does **not** make the jobs green: 11 PHPCS
findings and 288 PHPStan findings remain outside the approved baseline and still
fail CI. Do not expand the baseline to cover behavior or security findings.

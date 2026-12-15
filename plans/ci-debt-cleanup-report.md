# CI debt classification and safe cleanup

Validated safe cleanup for PR #2. This report records local results; GitHub CI remains the release gate.

Tool parity: PHP 8.4.6, PHPCS 3.13.6, PHPStan 1.12.33, locked dependencies and unchanged analyzer rules. Saved pre-cleanup reports were reused.

| Unapproved findings | Before | After |
| --- | ---: | ---: |
| PHPCS errors | 898 | 3 |
| PHPCS warnings | 2 | 8 |
| PHPStan errors | 330 | 288 |

Some long lines dropped from errors to warnings after formatting; their underlying long-line findings remain visible.

## Classification by rule, severity and root cause

### PHPCS

| Rule | Severity | Before | After | Root cause |
| --- | --- | ---: | ---: | --- |
| `Generic.ControlStructures.InlineControlStructure.NotAllowed` | ERROR | 121 | 1 | Legacy single-statement control flow without braces; one template-boundary case preserved. |
| `Generic.Files.LineLength.MaxExceeded` | ERROR | 6 | 2 | Long SQL/string literals, expressions, declarations or mixed HTML output; remaining cases require careful manual wrapping. |
| `Generic.Files.LineLength.TooLong` | WARNING | 2 | 8 | Long SQL/string literals, expressions, declarations or mixed HTML output; remaining cases require careful manual wrapping. |
| `Generic.Formatting.DisallowMultipleStatements.SameLine` | ERROR | 79 | 0 | Multiple statements compressed onto a single line. |
| `Generic.Functions.FunctionCallArgumentSpacing.NoSpaceAfterComma` | ERROR | 163 | 0 | Legacy call/declaration comma, type-hint or default-value spacing. |
| `PSR12.Functions.ReturnTypeDeclaration.SpaceBeforeReturnType` | ERROR | 11 | 0 | Missing space before the native return type. |
| `PSR12.Operators.OperatorSpacing.NoSpaceAfter` | ERROR | 106 | 0 | Minified operators lack PSR-12 whitespace. |
| `PSR12.Operators.OperatorSpacing.NoSpaceBefore` | ERROR | 106 | 0 | Minified operators lack PSR-12 whitespace. |
| `Squiz.ControlStructures.ControlSignature.NewlineAfterOpenBrace` | ERROR | 7 | 0 | Legacy block/declaration layout, brace positioning or whitespace. |
| `Squiz.ControlStructures.ControlSignature.SpaceAfterCloseBrace` | ERROR | 2 | 0 | Legacy block/declaration layout, brace positioning or whitespace. |
| `Squiz.ControlStructures.ControlSignature.SpaceAfterCloseParenthesis` | ERROR | 5 | 0 | Legacy block/declaration layout, brace positioning or whitespace. |
| `Squiz.ControlStructures.ControlSignature.SpaceAfterKeyword` | ERROR | 27 | 0 | Legacy block/declaration layout, brace positioning or whitespace. |
| `Squiz.Functions.FunctionDeclarationArgumentSpacing.NoSpaceBeforeHint` | ERROR | 8 | 0 | Legacy call/declaration comma, type-hint or default-value spacing. |
| `Squiz.Functions.FunctionDeclarationArgumentSpacing.SpaceAfterEquals` | ERROR | 18 | 0 | Legacy call/declaration comma, type-hint or default-value spacing. |
| `Squiz.Functions.FunctionDeclarationArgumentSpacing.SpaceBeforeEquals` | ERROR | 18 | 0 | Legacy call/declaration comma, type-hint or default-value spacing. |
| `Squiz.Functions.MultiLineFunctionDeclaration.BraceOnSameLine` | ERROR | 196 | 0 | Legacy block/declaration layout, brace positioning or whitespace. |
| `Squiz.Functions.MultiLineFunctionDeclaration.ContentAfterBrace` | ERROR | 9 | 0 | Legacy block/declaration layout, brace positioning or whitespace. |
| `Squiz.WhiteSpace.ScopeClosingBrace.ContentBefore` | ERROR | 16 | 0 | Legacy block/declaration layout, brace positioning or whitespace. |

### PHPSTAN

| Rule | Severity | Before | After | Root cause |
| --- | --- | ---: | ---: | --- |
| `booleanAnd.alwaysTrue` | ERROR | 1 | 1 | Redundant branch or comparison after earlier guards, known constants or type refinements; manual behavior review required. |
| `booleanAnd.leftAlwaysTrue` | ERROR | 2 | 2 | Redundant branch or comparison after earlier guards, known constants or type refinements; manual behavior review required. |
| `empty.variable` | ERROR | 1 | 1 | Cache/local state is already known initialized and non-empty. |
| `greater.alwaysTrue` | ERROR | 2 | 2 | Redundant branch or comparison after earlier guards, known constants or type refinements; manual behavior review required. |
| `identical.alwaysFalse` | ERROR | 2 | 2 | Comparison contradicts an earlier type/value refinement. |
| `missingType.parameter` | ERROR | 195 | 195 | Legacy untyped inputs; accepted caller values require review before narrowing. |
| `missingType.return` | ERROR | 109 | 67 | Missing return contract; only syntactically provable contracts were documented. |
| `nullCoalesce.offset` | ERROR | 7 | 7 | Fallback applied to an array offset already known to exist and be non-null. |
| `smallerOrEqual.alwaysTrue` | ERROR | 1 | 1 | Redundant branch or comparison after earlier guards, known constants or type refinements; manual behavior review required. |
| `ternary.elseUnreachable` | ERROR | 6 | 6 | Redundant branch or comparison after earlier guards, known constants or type refinements; manual behavior review required. |
| `variable.undefined` | ERROR | 4 | 4 | Template/include scope or a possibly uninitialized local; review actual call paths. |

## Changes and baseline maintenance

- Formatted 33 affected PHP files. Added standard braces only where full parsed syntax-tree equality proves unchanged behavior. Every non-brace executable token, string literal and emitted template segment remains identical.
- Added 42 return PHPDoc contracts: 9 void, 8 bool, 21 array and 4 int. Each follows from every explicit return and conservative fall-through checks. No native parameter inputs were narrowed and no blanket mixed annotations were added.
- Preserved template-sensitive layouts and long literal/output lines. No authentication, SQL, authorization, feature-flag, presale, investment or WebSocket logic was changed.
- Updated two existing test string expectations solely for comma spacing; all 98 focused assertions remain.
- Baseline PHPCS allowances decreased from 2108 to 650 (1458 records removed); PHPStan stays at 447. Surviving records were re-anchored only to identical rule/message/severity findings on the same syntax nodes after proven behavior-preserving formatting. Original main-line provenance and original source hashes remain recorded. No findings or counts were added.
- CI runner, rules, workflow, dependency lock and security restrictions are unchanged. Strict count, source and stale-entry enforcement remains active.

## Validation

- PHP 8.4 lint: 33 source files pass without diagnostics.
- Behavior proof: all 33 parsed syntax trees are identical; all non-brace executable tokens, literals and template output are identical.
- Focused PHPUnit: 29 tests / 98 assertions pass. SEO: 328 assertions pass (existing database-free child fixture emits the expected unavailable-PDO-driver warning).
- Strict baseline regression suite: 35 positive/negative assertions pass. Actual approved findings and deliberate duplicate-count rejection are also checked.
- Full analyzer totals: PHPCS 545 errors / 116 warnings; PHPStan 735 errors. These totals include approved baseline findings. Unapproved findings still fail CI.

## Remaining PHPCS locations

| File / line | Severity | Rule |
| --- | --- | --- |
| `includes/dashboard/pro-weekly-streak.php:42` | WARNING | `Generic.Files.LineLength.TooLong` |
| `includes/functions/blog.php:232` | ERROR | `Generic.ControlStructures.InlineControlStructure.NotAllowed` |
| `includes/functions/boosthub_campaigns.php:196` | ERROR | `Generic.Files.LineLength.MaxExceeded` |
| `includes/functions/engagement.php:10` | ERROR | `Generic.Files.LineLength.MaxExceeded` |
| `includes/functions/engagement.php:25` | WARNING | `Generic.Files.LineLength.TooLong` |
| `includes/functions/engagement.php:37` | WARNING | `Generic.Files.LineLength.TooLong` |
| `includes/functions/engagement.php:75` | WARNING | `Generic.Files.LineLength.TooLong` |
| `includes/functions/engagement.php:137` | WARNING | `Generic.Files.LineLength.TooLong` |
| `includes/functions/reward_ledger.php:436` | WARNING | `Generic.Files.LineLength.TooLong` |
| `api/admin/boosthub-campaigns.php:103` | WARNING | `Generic.Files.LineLength.TooLong` |
| `api/social-engagement/evidence.php:13` | WARNING | `Generic.Files.LineLength.TooLong` |

## Remaining behavioral/data-flow findings

These 26 PHPStan findings were not changed or suppressed. Prioritize the four possibly undefined variables before simplifying defensive checks.

| File / line | Rule |
| --- | --- |
| `includes/config.php:238` | `booleanAnd.leftAlwaysTrue` |
| `includes/config.php:324` | `ternary.elseUnreachable` |
| `includes/dashboard/pro-weekly-streak.php:2` | `variable.undefined` |
| `includes/functions/auth.php:517` | `booleanAnd.leftAlwaysTrue` |
| `includes/functions/blog.php:114` | `nullCoalesce.offset` |
| `includes/functions/core.php:624` | `ternary.elseUnreachable` |
| `includes/functions/core.php:624` | `variable.undefined` |
| `includes/functions/core.php:624` | `variable.undefined` |
| `includes/functions/core.php:705` | `ternary.elseUnreachable` |
| `includes/functions/i18n.php:8` | `booleanAnd.alwaysTrue` |
| `includes/functions/i18n.php:8` | `empty.variable` |
| `includes/functions/metrics.php:34` | `ternary.elseUnreachable` |
| `includes/functions/review_eligibility_monitoring.php:434` | `identical.alwaysFalse` |
| `includes/functions/reward_ledger.php:1664` | `greater.alwaysTrue` |
| `includes/functions/reward_ledger.php:1664` | `ternary.elseUnreachable` |
| `includes/functions/taskhub.php:127` | `identical.alwaysFalse` |
| `includes/functions/taskhub.php:211` | `greater.alwaysTrue` |
| `includes/functions/taskhub.php:946` | `smallerOrEqual.alwaysTrue` |
| `includes/functions/taskhub.php:1290` | `nullCoalesce.offset` |
| `includes/functions/taskhub.php:1298` | `nullCoalesce.offset` |
| `includes/functions/taskhub.php:1304` | `nullCoalesce.offset` |
| `includes/functions/taskhub.php:1314` | `nullCoalesce.offset` |
| `includes/functions/taskhub.php:1349` | `nullCoalesce.offset` |
| `includes/functions/taskhub.php:1626` | `nullCoalesce.offset` |
| `includes/functions/user.php:673` | `ternary.elseUnreachable` |
| `includes/wallet_header.php:67` | `variable.undefined` |

## Minimum safe release path

Stop broad cleanup. Preserve the current strict baseline and required checks. The 262 missing type contracts and 11 formatting findings are legacy debt, but remain CI blockers. The 26 unbaselined correctness findings need focused review, prioritizing four undefined-variable diagnostics in core/template paths and conditions in authentication/configuration code; this report does not establish exploitability or permit suppression. Resolve only the remaining unapproved gate findings through targeted reviewed fixes, obtain green required checks, then validate the existing release procedure in staging. Existing debt is not evidence of an SEO regression, and does not authorize bypassing checks. Production deployment remains blocked pending those gates and separate approval.

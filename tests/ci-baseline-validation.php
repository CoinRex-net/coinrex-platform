<?php

require dirname(__DIR__) . '/tools/ci-baseline.php';

use function CoinRex\CiBaseline\diagnostics;
use function CoinRex\CiBaseline\evaluate;
use function CoinRex\CiBaseline\fileDigest;

$root = sys_get_temp_dir() . '/coinrex-baseline-' . bin2hex(random_bytes(8));
mkdir($root, 0700);
$source = "<?php\nfunction legacy(\$value) {}\n";
file_put_contents($root . '/legacy.php', $source);
$checks = 0;
$check = static function (bool $ok, string $message) use (&$checks): void {
    if (!$ok) {
        throw new RuntimeException($message);
    }
    $checks++;
};
$rejects = static function (callable $action, string $message) use ($check): void {
    try {
        $result = $action();
        $rejected = $result['unexpected'] > 0 || $result['stale'] > 0;
    } catch (Throwable $error) {
        $rejected = true;
    }
    $check($rejected, $message);
};

try {
    foreach (['phpcs', 'phpstan'] as $tool) {
        $code = $tool === 'phpcs' ? 'Squiz.Functions.MultiLineFunctionDeclaration.BraceOnSameLine' : 'missingType.parameter';
        $row = ['file' => 'legacy.php', 'line' => 2, 'code' => $code, 'type' => 'ERROR', 'message' => 'Existing debt.'];
        $entry = $row + ['mainLine' => 2, 'count' => 1, 'sourceLineSha256' => hash('sha256', 'function legacy($value) {}')];
        $ledger = ['status' => 'ENFORCED_APPROVED_EXISTING_DEBT', 'entries' => [$entry]];
        $result = evaluate([$row], $ledger, $tool, $root);
        $check($result['unexpected'] === 0 && $result['stale'] === 0, "$tool exact approved occurrence passes");
        $rejects(fn() => evaluate([$row, $row], $ledger, $tool, $root), "$tool increased count fails");
        $new = array_replace($row, ['message' => 'New diagnostic.']);
        $rejects(fn() => evaluate([$row, $new], $ledger, $tool, $root), "$tool new message fails");
        $new = array_replace($row, ['code' => 'security.injection']);
        $rejects(fn() => evaluate([$row, $new], $ledger, $tool, $root), "$tool security finding fails");
        $unsafe = $ledger;
        $unsafe['entries'][0]['code'] = 'security.injection';
        $rejects(fn() => evaluate([$new], $unsafe, $tool, $root), "$tool cannot baseline security findings");
        $rejects(fn() => evaluate([], $ledger, $tool, $root), "$tool removed finding leaves failing stale entry");
        $new = array_replace($row, ['line' => 1]);
        $rejects(fn() => evaluate([$new], $ledger, $tool, $root), "$tool moved diagnostic fails");
        $new = array_replace($row, ['type' => 'WARNING']);
        $rejects(fn() => evaluate([$new], $ledger, $tool, $root), "$tool changed severity fails");
        file_put_contents($root . '/legacy.php', str_replace('legacy(', 'changed(', $source));
        $rejects(fn() => evaluate([$row], $ledger, $tool, $root), "$tool changed source fails");
        file_put_contents($root . '/legacy.php', $source);
        $unsafe = $ledger;
        $unsafe['status'] = 'PROPOSAL_ONLY_NOT_ENABLED';
        $rejects(fn() => evaluate([$row], $unsafe, $tool, $root), "$tool inactive proposal fails");
        $unsafe = $ledger;
        $unsafe['entries'][0]['file'] = '../legacy.php';
        $rejects(fn() => evaluate([$row], $unsafe, $tool, $root), "$tool traversal fails");
        $message = ['message' => $row['message'], 'line' => 2];
        $message += $tool === 'phpcs' ? ['source' => $code, 'type' => 'ERROR'] : ['identifier' => $code];
        $totals = $tool === 'phpcs' ? ['errors' => 1, 'warnings' => 0] : ['errors' => 0, 'file_errors' => 1];
        $report = ['totals' => $totals, 'files' => [$root . '/legacy.php' => ['messages' => [$message]]], 'errors' => []];
        $check(diagnostics($report, $tool, $root) === [$row], "$tool valid report parses");
        $unsafeReport = $report;
        $unsafeReport['totals']['errors'] = 9;
        $rejects(fn() => diagnostics($unsafeReport, $tool, $root), "$tool truncated totals fail");
        $unsafeReport = $report;
        unset($unsafeReport['files']);
        $rejects(fn() => diagnostics($unsafeReport, $tool, $root), "$tool incomplete report fails");
        $empty = ['totals' => $tool === 'phpcs' ? ['errors' => 0, 'warnings' => 0] : ['errors' => 0, 'file_errors' => 0], 'files' => [], 'errors' => []];
        $check(diagnostics($empty, $tool, $root) === [], "$tool empty clean report parses");
        $check(evaluate([], ['status' => 'ENFORCED_APPROVED_EXISTING_DEBT', 'entries' => []], $tool, $root)['unexpected'] === 0, "$tool empty approved ledger passes clean code");
        if ($tool === 'phpstan') {
            $unsafeReport = $report;
            $unsafeReport['errors'] = ['Internal error'];
            $rejects(fn() => diagnostics($unsafeReport, $tool, $root), 'PHPStan global errors fail');
        }
    }
    file_put_contents($root . '/digest', "config\n");
    $digest = fileDigest($root . '/digest');
    file_put_contents($root . '/digest', "config\r\n");
    $check($digest === fileDigest($root . '/digest'), 'Configuration hashes tolerate platform line endings only');
    file_put_contents($root . '/digest', "changed\n");
    $check($digest !== fileDigest($root . '/digest'), 'Configuration content changes invalidate hash');
    echo "PASS: $checks strict baseline assertions.\n";
} finally {
    unlink($root . '/legacy.php');
    if (is_file($root . '/digest')) {
        unlink($root . '/digest');
    }
    rmdir($root);
}

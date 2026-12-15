<?php

namespace CoinRex\CiBaseline;

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

function allowedCode(string $tool, string $code): bool
{
    if ($tool === 'phpstan') {
        return in_array($code, ['missingType.parameter', 'missingType.return'], true);
    }
    return $tool === 'phpcs' && preg_match(
        '/^(?:(?:PSR1|PSR2|PSR12)\.|Squiz\.(?:WhiteSpace|ControlStructures|Functions)\.|'
        . 'Generic\.(?:WhiteSpace|Files\.(?:LineLength|LineEndings)|Formatting)\.)/',
        $code
    ) === 1;
}

function readJson(string $path): array
{
    $data = json_decode(file_get_contents($path), true, 512, JSON_THROW_ON_ERROR);
    if (!is_array($data)) {
        throw new \RuntimeException('Invalid JSON object: ' . basename($path));
    }
    return $data;
}

function fileDigest(string $path): string
{
    return hash('sha256', str_replace("\r\n", "\n", file_get_contents($path)));
}

function relativePath(string $file, string $root): string
{
    $resolved = realpath($file);
    $prefix = str_replace('\\', '/', realpath($root)) . '/';
    $resolved = $resolved === false ? '' : str_replace('\\', '/', $resolved);
    $matches = PHP_OS_FAMILY === 'Windows'
        ? strncasecmp($resolved, $prefix, strlen($prefix)) === 0
        : str_starts_with($resolved, $prefix);
    if (!$matches || !is_file($file)) {
        throw new \RuntimeException('Diagnostic references a missing file or a path outside the repository.');
    }
    return substr($resolved, strlen($prefix));
}

function diagnostics(array $report, string $tool, string $root): array
{
    if (!isset($report['totals'], $report['files']) || !is_array($report['files'])) {
        throw new \RuntimeException('Incomplete analyzer report.');
    }
    if ($tool === 'phpstan' && (!array_key_exists('errors', $report) || $report['errors'] !== [])) {
        throw new \RuntimeException('PHPStan global/internal errors are never baselined.');
    }
    $rows = [];
    $errors = 0;
    $warnings = 0;
    foreach ($report['files'] as $file => $details) {
        if (!isset($details['messages']) || !is_array($details['messages'])) {
            throw new \RuntimeException('Missing diagnostic messages.');
        }
        $relative = relativePath($file, $root);
        foreach ($details['messages'] as $message) {
            $type = $tool === 'phpcs' ? ($message['type'] ?? '') : 'ERROR';
            if (!in_array($type, ['ERROR', 'WARNING'], true)
                || !is_int($message['line'] ?? null) || $message['line'] < 1
                || !is_string($message['message'] ?? null)
                || !is_string($message[$tool === 'phpcs' ? 'source' : 'identifier'] ?? null)
            ) {
                throw new \RuntimeException('Malformed diagnostic; refusing to ignore it.');
            }
            $rows[] = [
                'file' => $relative,
                'line' => $message['line'],
                'code' => $message[$tool === 'phpcs' ? 'source' : 'identifier'],
                'type' => $type,
                'message' => $message['message'],
            ];
            $type === 'ERROR' ? $errors++ : $warnings++;
        }
    }
    $totals = $report['totals'];
    if (($tool === 'phpcs' && (($totals['errors'] ?? null) !== $errors || ($totals['warnings'] ?? null) !== $warnings))
        || ($tool === 'phpstan' && (($totals['file_errors'] ?? null) !== $errors || ($totals['errors'] ?? null) !== 0))
    ) {
        throw new \RuntimeException('Analyzer totals do not match the report.');
    }
    return $rows;
}

function key(array $entry): string
{
    return json_encode([
        $entry['file'], $entry['line'], $entry['code'], $entry['type'],
        $entry['message'], $entry['sourceLineSha256'],
    ], JSON_THROW_ON_ERROR);
}

function evaluate(array $rows, array $ledger, string $tool, string $root): array
{
    if (($ledger['status'] ?? '') !== 'ENFORCED_APPROVED_EXISTING_DEBT'
        || !isset($ledger['entries']) || !is_array($ledger['entries'])
    ) {
        throw new \RuntimeException('Missing or unapproved baseline.');
    }
    $expected = [];
    foreach ($ledger['entries'] as $entry) {
        if (!is_string($entry['file'] ?? null) || str_contains($entry['file'], '\\')
            || relativePath($root . '/' . $entry['file'], $root) !== $entry['file']
            || !is_int($entry['line'] ?? null) || $entry['line'] < 1
            || !is_int($entry['mainLine'] ?? null) || $entry['mainLine'] < 1
            || !is_int($entry['count'] ?? null) || $entry['count'] < 1
            || !is_string($entry['code'] ?? null) || !allowedCode($tool, $entry['code'])
            || !in_array($entry['type'] ?? '', ['ERROR', 'WARNING'], true)
            || !is_string($entry['message'] ?? null)
            || !is_string($entry['sourceLineSha256'] ?? null)
            || preg_match('/^[a-f0-9]{64}$/', $entry['sourceLineSha256']) !== 1
        ) {
            throw new \RuntimeException('Invalid or ineligible baseline entry.');
        }
        $id = key($entry);
        $expected[$id] = ($expected[$id] ?? 0) + $entry['count'];
    }
    $actual = [];
    $lines = [];
    foreach ($rows as $row) {
        $file = $row['file'];
        if (relativePath($root . '/' . $file, $root) !== $file) {
            throw new \RuntimeException('Invalid diagnostic path.');
        }
        $lines[$file] ??= preg_split('/\r\n|\n|\r/', file_get_contents($root . '/' . $file));
        if (!isset($lines[$file][$row['line'] - 1])) {
            throw new \RuntimeException('Diagnostic references an invalid source line.');
        }
        $row['sourceLineSha256'] = hash('sha256', $lines[$file][$row['line'] - 1]);
        $id = key($row);
        $actual[$id] = ($actual[$id] ?? 0) + 1;
    }
    $unexpected = 0;
    $stale = 0;
    $failures = [];
    foreach ($actual as $id => $count) {
        if ($count > ($expected[$id] ?? 0)) {
            $unexpected += $count - ($expected[$id] ?? 0);
            [$file, $line, $code, $type, $message] = json_decode($id, true);
            $failures[] = "$file:$line $type $code: $message (unapproved occurrences: "
                . ($count - ($expected[$id] ?? 0)) . ')';
        }
    }
    foreach ($expected as $id => $count) {
        if (($actual[$id] ?? 0) < $count) {
            $stale += $count - ($actual[$id] ?? 0);
        }
    }
    return compact('unexpected', 'stale', 'failures');
}

function run(string $tool, string $root): int
{
    if (!in_array($tool, ['phpcs', 'phpstan'], true)) {
        throw new \RuntimeException('Usage: php tools/ci-baseline.php phpcs|phpstan');
    }
    $ledger = readJson($root . '/.github/ci-baseline/' . $tool . '.json');
    $configuration = $tool === 'phpcs' ? 'phpcs.xml.dist' : 'phpstan.neon.dist';
    if (!hash_equals($ledger['configurationSha256'] ?? '', fileDigest($root . '/' . $configuration))
        || !hash_equals($ledger['lockSha256'] ?? '', fileDigest($root . '/composer.lock'))
    ) {
        throw new \RuntimeException('Analyzer configuration/dependency lock changed; baseline review required.');
    }
    $args = $tool === 'phpcs'
        ? ['--standard=phpcs.xml.dist', '--report=json']
        : ['analyse', '--configuration=phpstan.neon.dist', '--error-format=json', '--no-progress'];
    $stdout = tmpfile();
    $stderr = tmpfile();
    if ($stdout === false || $stderr === false) {
        throw new \RuntimeException('Cannot capture analyzer output.');
    }
    $process = proc_open([PHP_BINARY, $root . '/vendor/bin/' . $tool, ...$args],
        [0 => ['pipe', 'r'], 1 => $stdout, 2 => $stderr], $pipes, $root);
    if (!is_resource($process)) {
        throw new \RuntimeException('Cannot start analyzer.');
    }
    fclose($pipes[0]);
    $exit = proc_close($process);
    rewind($stdout);
    rewind($stderr);
    $json = stream_get_contents($stdout);
    $errors = stream_get_contents($stderr);
    fclose($stdout);
    fclose($stderr);
    if ($errors !== '') {
        fwrite(STDERR, $errors);
    }
    if (!in_array($exit, $tool === 'phpcs' ? [0, 1, 2, 3] : [0, 1], true)) {
        throw new \RuntimeException('Analyzer execution failed with exit code ' . $exit);
    }
    $report = json_decode($json, true, 512, JSON_THROW_ON_ERROR);
    if (!is_array($report)) {
        throw new \RuntimeException('Analyzer returned invalid JSON.');
    }
    $rows = diagnostics($report, $tool, $root);
    if ($exit !== 0 && $rows === []) {
        throw new \RuntimeException('Analyzer failed without reporting diagnostics.');
    }
    $result = evaluate($rows, $ledger, $tool, $root);
    foreach ($result['failures'] as $failure) {
        fwrite(STDERR, $failure . PHP_EOL);
    }
    printf("%s: %d diagnostics; %d unapproved; %d stale baseline occurrences.\n",
        $tool, count($rows), $result['unexpected'], $result['stale']);
    return $result['unexpected'] === 0 && $result['stale'] === 0 ? 0 : 1;
}

if (realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === __FILE__) {
    try {
        exit(run($argv[1] ?? '', dirname(__DIR__)));
    } catch (\Throwable $error) {
        fwrite(STDERR, 'Baseline enforcement failed: ' . $error->getMessage() . PHP_EOL);
        exit(2);
    }
}

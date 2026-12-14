<?php

/** Fixed loopback bridge for installations using the PHP RexLink API root. */
function rexlinkConfigurationProxy(string $route, array $methods): void
{
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    $method = strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET'));
    if (!in_array($method, $methods, true)) {
        http_response_code(405);
        header('Allow: ' . implode(', ', $methods));
        echo json_encode(['success' => false, 'message' => 'Method not allowed.']);
        return;
    }
    if (!function_exists('curl_init')) {
        http_response_code(503);
        echo json_encode(['success' => false, 'message' => 'The configuration service requires PHP cURL.']);
        return;
    }
    require_once dirname(__DIR__, 2) . '/includes/config.php';
    if (session_status() === PHP_SESSION_ACTIVE) {
        session_write_close();
    }
    $body = file_get_contents('php://input', false, null, 0, 400001);
    if (strlen((string) $body) > 400000) {
        http_response_code(413);
        echo json_encode(['success' => false, 'message' => 'Backup is too large.']);
        return;
    }
    $port = max(1, min(65535, (int) (getenv('REXLINK_API_PORT') ?: 18083)));
    $params = $route === '/api/v1/networks/metadata'
        ? ['chain_id' => (string) ($_GET['chain_id'] ?? '')]
        : ['wallet_address' => (string) ($_GET['wallet_address'] ?? '')];
    $handle = curl_init('http://127.0.0.1:' . $port . $route . '?' . http_build_query($params));
    $headers = ['Accept: application/json', 'Content-Type: application/json'];
    $authorization = (string) ($_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '');
    if (preg_match('/^Bearer [A-Za-z0-9_-]{20,256}$/', $authorization)) {
        $headers[] = 'Authorization: ' . $authorization;
    }
    curl_setopt_array($handle, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CUSTOMREQUEST => $method,
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_CONNECTTIMEOUT => 2,
        CURLOPT_TIMEOUT => 13,
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_PROXY => '',
    ]);
    if ($method === 'POST') {
        curl_setopt($handle, CURLOPT_POSTFIELDS, $body ?: '{}');
    }
    $response = curl_exec($handle);
    $status = (int) curl_getinfo($handle, CURLINFO_HTTP_CODE);
    curl_close($handle);
    $decoded = is_string($response) ? json_decode($response, true) : null;
    if ($status < 200 || $status > 599 || !is_array($decoded) || !array_key_exists('success', $decoded)) {
        http_response_code(503);
        echo json_encode(['success' => false, 'message' => 'Start the updated RexLink Node service to use network metadata and Cloud Storage.']);
        return;
    }
    http_response_code($status);
    echo json_encode($decoded, JSON_UNESCAPED_SLASHES);
}

<?php
// Loopback-only test server. No application bootstrap, database drivers or POSTs.
if (!in_array($_SERVER['REQUEST_METHOD'], ['GET', 'HEAD'], true)) { http_response_code(405); exit; }
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
$root = dirname(__DIR__);
if (preg_match('#^/wallet/assets/(?:css|js|images)/[a-zA-Z0-9_.-]+$#', $path) && is_file($root . $path)) { return false; }
if (in_array($path, ['/wallet/robots.txt', '/wallet/sitemap.xml'], true)) {
    header('Content-Type: ' . (str_ends_with($path, '.xml') ? 'application/xml' : 'text/plain'));
    readfile($root . $path); return;
}
if (preg_match('#^/wallet/(index\.php|about\.php|privacy\.php|terms\.php|contact\.php)?$#', $path, $match)) {
    $argv = ['seo-fixture.php', 'wallet', ($match[1] ?? '') ?: 'index.php'];
    require __DIR__ . '/seo-fixture.php'; return;
}
http_response_code(404);
echo 'Not found';

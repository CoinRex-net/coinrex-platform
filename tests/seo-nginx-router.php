<?php
// Synthetic PHP upstream for Nginx routing tests. Never load application config.
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
if (in_array($path, ['/download.php', '/wallet/download.php'], true)) {
    define('WALLET_DOWNLOADS_ENABLED', true);
    function walletDb(): ?PDO { return null; }
    function walletApkInfo(): array {
        return ['exists' => true, 'path' => getenv('SEO_TEST_APK'), 'version' => '0.0.0'];
    }
    $source = file_get_contents(dirname(__DIR__) . '/wallet/download.php');
    $source = str_replace("require_once __DIR__ . '/includes/config.php';", '', $source);
    eval('?>' . $source);
    return;
}
if ($path === '/robots.php') {
    header('Content-Type: text/plain'); readfile(dirname(__DIR__) . '/robots.txt'); return;
}
if ($path === '/sitemap.php') {
    require dirname(__DIR__) . '/includes/seo-sitemap.php';
    header('Content-Type: application/xml'); echo coinrexSitemapXml(coinrexSitemapEntries()); return;
}
header('Content-Type: application/json');
echo json_encode(['handler'=>'php-fixture', 'path'=>$path, 'method'=>$_SERVER['REQUEST_METHOD']]);

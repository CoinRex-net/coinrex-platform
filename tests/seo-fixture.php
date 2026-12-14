<?php
/** Database-free rendering fixture. Run with php -n; never load main bootstrap. */
$root = dirname(__DIR__);
$site = $argv[1] ?? 'main';
$page = $argv[2] ?? '/index.php';
parse_str($argv[3] ?? '', $_GET);
$_SERVER['REQUEST_METHOD'] = 'GET';
$_SERVER['SCRIPT_NAME'] = $page;
$_SERVER['PHP_SELF'] = $page;
$_SERVER['HTTP_HOST'] = '127.0.0.1:18985';
$_SERVER['DOCUMENT_ROOT'] = $root;
if ($site === 'wallet') {
    if (class_exists('PDO') && PDO::getAvailableDrivers() !== []) { throw new RuntimeException('Use php -n: database drivers must be unavailable.'); }
    putenv('COINREX_WALLET_BASE_URL=http://127.0.0.1:18985/wallet');
    require $root . '/wallet/' . basename($page);
    return;
}
define('BASE_URI', '/coinrex');
define('BASE_URL', 'http://127.0.0.1:18985/coinrex');
define('ASSETS_URL', BASE_URL . '/assets');
define('SITE_NAME', 'CoinRex');
define('SITE_TAGLINE', 'Web3 Trust Layer');
function coinrexCurrentLocale() { return 'en'; }
function t($key) { return $key; }
require $root . '/includes/seo.php';
$is_logged_in = false;
$source = file_get_contents($root . '/includes/header.php');
$start = strrpos($source, '<!DOCTYPE html>');
$end = strpos($source, '</head>', $start) + strlen('</head>');
// Render the actual template head without invoking navigation or database code.
eval('?>' . substr($source, $start, $end - $start));

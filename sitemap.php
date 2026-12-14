<?php
 define('COINREX_SKIP_SESSION_INIT', true);
 require_once __DIR__ . '/includes/config.php';
 require_once __DIR__ . '/includes/seo-sitemap.php';
 header('Content-Type: application/xml; charset=UTF-8');
 try {
     // No request-time schema initialization; fail instead of publishing a partial sitemap.
     $db = new PDO('mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4', DB_USER, DB_PASS, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC, PDO::ATTR_EMULATE_PREPARES => false]);
     echo coinrexSitemapXml(coinrexSitemapEntries($db));
 } catch (Throwable $e) {
     error_log('Sitemap could not load published documents.');
     http_response_code(503);
     header('Retry-After: 3600');
     echo '<?xml version="1.0" encoding="UTF-8"?><error>Sitemap temporarily unavailable</error>';
 }

<?php
// Explicit opt-in isolated CI database only. Never accept an application schema.
if (getenv('COINREX_RELEASE_TEST_ALLOW_WRITES') !== '1') {
    fwrite(STDERR, "Synthetic MariaDB write fixture is not enabled.\n");
    exit(1);
}
$name = (string) getenv('COINREX_RELEASE_TEST_DB');
if (!preg_match('/^coinrex_release_test_[a-z0-9_]+$/', $name)) {
    throw new RuntimeException('A synthetic release-test database name is required.');
}
$db = new PDO('mysql:host=127.0.0.1;dbname=' . $name . ';charset=utf8mb4', 'root', '', [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
if (strpos((string) $db->query('SELECT VERSION()')->fetchColumn(), '10.11.') !== 0) {
    throw new RuntimeException('The CI compatibility fixture requires MariaDB 10.11.');
}
foreach (['2026_12_14_wallet_runtime_tables.sql', '2026_12_05_rexlink_cloud_backup.sql'] as $file) {
    $sql = file_get_contents(dirname(__DIR__) . '/database/migrations/' . $file);
    $sql = preg_replace('/^--.*$/m', '', $sql);
    foreach (explode(';', $sql) as $statement) {
        if (trim($statement) !== '') {
            $db->exec($statement);
        }
    }
}
$db->exec('CREATE TABLE blog_posts (id INT PRIMARY KEY, slug VARCHAR(100), status VARCHAR(20), updated_at DATETIME NULL, published_at DATETIME NULL, created_at DATETIME NULL)');
$db->exec("INSERT INTO blog_posts VALUES (1, 'public-test', 'published', '2026-12-01 12:00:00', NULL, '2026-11-01'), (2, 'draft-test', 'draft', NULL, NULL, '2026-11-01')");
require dirname(__DIR__) . '/includes/seo-sitemap.php';
$entries = coinrexSitemapEntries($db);
if (!isset($entries['https://coinrex.xyz/blog-post.php/public-test']) || array_key_exists('https://coinrex.xyz/blog-post.php/draft-test', $entries)) {
    throw new RuntimeException('MariaDB published/draft sitemap filtering failed.');
}
// A named, disposable fixture identity has no CREATE/ALTER rights. walletDb()
// must still succeed with runtime DDL disabled and existing tables in place.
$db->exec("CREATE USER 'coinrex_release_fixture'@'%' IDENTIFIED BY 'synthetic-test-only'");
$db->exec('GRANT SELECT, INSERT, UPDATE, DELETE ON `' . $name . "`.* TO 'coinrex_release_fixture'@'%'");
putenv('COINREX_DB_HOST=127.0.0.1');
putenv('COINREX_DB_NAME=' . $name);
putenv('COINREX_DB_USER=coinrex_release_fixture');
putenv('COINREX_DB_PASS=synthetic-test-only');
putenv('COINREX_AUTO_SCHEMA=false');
require dirname(__DIR__) . '/wallet/includes/config.php';
if (!(walletDb() instanceof PDO)) {
    throw new RuntimeException('Wallet connection must not require DDL privileges.');
}
echo "PASS: MariaDB 10.11 additive schemas, published sitemap and wallet connection without DDL grants.\n";

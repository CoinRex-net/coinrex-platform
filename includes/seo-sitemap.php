<?php

require_once __DIR__ . '/seo.php';

/** Only published public documents belong in the sitemap. No schema writes. */
function coinrexSitemapEntries(?PDO $db = null): array
{
    $entries = [];
    foreach (array_keys(coinrexSeoPages()) as $path) {
        $entries[coinrexSeoUrl($path)] = null;
    }
    if ($db !== null) {
        $posts = $db->query("SELECT slug, updated_at, published_at, created_at FROM blog_posts WHERE status = 'published' ORDER BY id LIMIT 45000");
        foreach ($posts ?: [] as $post) {
            $slug = trim((string) $post['slug']);
            if ($slug === '' || $slug === 'what-is-blockchain-simple-guide-coinrex-beginners') {
                continue;
            }
            $date = substr((string) ($post['updated_at'] ?: ($post['published_at'] ?: $post['created_at'])), 0, 10);
            $entries[coinrexSeoUrl('/blog-post.php/' . rawurlencode($slug))] = preg_match('/^\d{4}-\d{2}-\d{2}$/', $date) ? $date : null;
        }
    }
    return $entries;
}

function coinrexSitemapXml(array $entries): string
{
    $xml = '<?xml version="1.0" encoding="UTF-8"?>' . "\n" . '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' . "\n";
    foreach ($entries as $url => $date) {
        $xml .= '  <url><loc>' . htmlspecialchars($url, ENT_XML1, 'UTF-8') . '</loc>';
        if ($date !== null) {
            $xml .= '<lastmod>' . htmlspecialchars($date, ENT_XML1, 'UTF-8') . '</lastmod>';
        }
        $xml .= "</url>\n";
    }
    return $xml . "</urlset>\n";
}

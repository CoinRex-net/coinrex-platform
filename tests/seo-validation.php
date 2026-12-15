<?php
require dirname(__DIR__) . '/includes/seo.php';
require dirname(__DIR__) . '/includes/seo-sitemap.php';
define('BASE_URI', '/coinrex');
$checks = 0;
function check($value, string $message): void {
    global $checks;
    if (!$value) { throw new RuntimeException($message); }
    $checks++;
}
$_SERVER['REQUEST_METHOD'] = 'GET';
foreach ([['/coinrex/index.php', [], 'https://coinrex.xyz/'], ['/coinrex/public/about.php', ['utm_source'=>'test'], 'https://coinrex.xyz/public/about.php'], ['/coinrex/public/blog.php', ['page'=>2], 'https://coinrex.xyz/public/blog.php?page=2'], ['/coinrex/public/blog-post.php', ['slug'=>'wallet-security'], 'https://coinrex.xyz/blog-post.php/wallet-security'], ['/coinrex/public/project-detail.php', ['id'=>8], 'https://coinrex.xyz/public/project-detail.php?id=8']] as [$script, $query, $expected]) {
    $_SERVER['SCRIPT_NAME'] = $script; $_GET = $query;
    check(coinrexCanonicalUrl() === $expected, 'Canonical: ' . $script);
}
$_GET = [];
foreach (['/public/dashboard.php', '/public/project-detail.php', '/public/taskhub.php', '/public/rex-signer.php', '/public/notifications.php', '/public/metrics.php', '/admin/index.php', '/auth/auth.php', '/api/rex-signer/networks.php', '/devhub/dashboard.php'] as $path) {
    check(!coinrexSeoIndexable($path), 'Private index policy: ' . $path);
    check(coinrexSeoPrivateRequest($path), 'Private HTTP policy: ' . $path);
}
foreach (array_keys(coinrexSeoPages()) as $path) { check(coinrexSeoIndexable($path), 'Public index policy: ' . $path); }
$_GET = ['th_embed'=>'1']; check(!coinrexSeoIndexable('/public/blog.php'), 'Embedded noindex');
$_GET = ['q'=>'wallet']; check(!coinrexSeoIndexable('/public/blog.php'), 'Search noindex'); $_GET=[];
$db = new PDO('sqlite::memory:');
$db->exec('CREATE TABLE blog_posts (id INTEGER, slug TEXT, status TEXT, updated_at TEXT, published_at TEXT, created_at TEXT)');
$db->exec("INSERT INTO blog_posts VALUES (1, 'published-wallet', 'published', '2026-12-05 12:00:00', NULL, '2026-11-01'), (2, 'private-draft', 'draft', NULL, NULL, '2026-12-01'), (3, 'what-is-blockchain-simple-guide-coinrex-beginners', 'published', NULL, NULL, '2026-11-01')");
$entries=coinrexSitemapEntries($db);
check(isset($entries['https://coinrex.xyz/blog-post.php/published-wallet']), 'Published blog sitemap entry');
check(!array_key_exists('https://coinrex.xyz/blog-post.php/private-draft', $entries), 'Draft excluded');
check(!array_key_exists('https://coinrex.xyz/blog-post.php/what-is-blockchain-simple-guide-coinrex-beginners', $entries), 'Redirect excluded');
check($entries['https://coinrex.xyz/blog-post.php/published-wallet']==='2026-12-05', 'Real content modification date');
$xml=coinrexSitemapXml($entries);check(simplexml_load_string($xml)!==false, 'Main sitemap XML');
check(!str_contains($xml,'project-detail.php')&&!str_contains($xml,'rex-signer.php'), 'Private routes excluded from sitemap');
check(!str_contains(coinrexSitemapXml(coinrexSitemapEntries()),'<lastmod>'), 'No invented static modification dates');
check(simplexml_load_file(dirname(__DIR__).'/wallet/sitemap.xml')!==false, 'Wallet sitemap XML');
foreach (['main'=>['/index.php', '/public/about.php', '/public/blog.php', '/public/privacy.php', '/public/dashboard.php'], 'wallet'=>['index.php','about.php','contact.php','privacy.php','terms.php']] as $site=>$pages) {
    $titles=[];
    foreach ($pages as $page) {
        $command=escapeshellarg(PHP_BINARY).' -n '.escapeshellarg(__DIR__.'/seo-fixture.php').' '.escapeshellarg($site).' '.escapeshellarg($page);
        $html=shell_exec($command);
        $doc=new DOMDocument(); @$doc->loadHTML($html); $xp=new DOMXPath($doc);
        check($xp->query('//title')->length===1, "$site $page unique title");
        $title=$xp->evaluate('string(//title)');check(!in_array($title,$titles,true), "$site distinct titles");$titles[]=$title;
        check($xp->query('//link[@rel="canonical"]')->length===1, "$site $page unique canonical");
        $canonical=$xp->evaluate('string(//link[@rel="canonical"]/@href)');check(str_starts_with($canonical,$site==='main'?'https://coinrex.xyz/':'https://wallet.coinrex.xyz/'), "$site production canonical");
        check($xp->evaluate('string(//meta[@property="og:url"]/@content)')===$canonical, "$site OG matches canonical");
        if ($site==='wallet') {
            foreach ($xp->query('//a[@href]') as $link) {
                $href=$link->getAttribute('href');
                if (str_starts_with($href, 'http://127.0.0.1:18985/wallet/')) {
                    $url=parse_url($href);$local=dirname(__DIR__).$url['path'];
                    check(is_file($local)||is_dir($local), 'Wallet link target exists: '.$href);
                } elseif (str_starts_with($href, '#')) {
                    check($xp->query('//*[@id="'.substr($href,1).'"]')->length>0,'Wallet anchor exists: '.$href);
                }
            }
            foreach ($xp->query('//img[@src]') as $img) {
                $imagePath=parse_url($img->getAttribute('src'),PHP_URL_PATH);
                check(is_file(dirname(__DIR__).$imagePath),'Wallet image exists: '.$imagePath);
            }
        }
        foreach (['description','twitter:title','twitter:description','twitter:image','robots'] as $name) { check($xp->query('//meta[@name="'.$name.'"]')->length===1, "$site $page $name"); }
        $schemas=$xp->query('//script[@type="application/ld+json"]');
        if ($page==='/public/dashboard.php') {check($schemas->length===0,'No schema for private dashboard');check(str_contains($xp->evaluate('string(//meta[@name="robots"]/@content)'),'noindex'),'Private meta noindex');continue;}
        check($schemas->length===1,"$site schema exists");
        $schema=json_decode($schemas->item(0)->textContent,true,512,JSON_THROW_ON_ERROR);
        $types=array_column($schema['@graph'],'@type');
        check(in_array('Organization',$types,true)&&in_array('WebSite',$types,true),"$site identity graph");
        if(!in_array($page,['/index.php','index.php'],true))check(in_array('BreadcrumbList',$types,true),"$site breadcrumbs");
        if($site==='wallet'&&$page==='index.php')check(in_array('SoftwareApplication',$types,true),'Wallet application graph');
        foreach(['aggregateRating','reviewCount','ratingValue','downloadCount','offers'] as $claim)check(!str_contains(json_encode($schema),$claim),'No unsupported claim: '.$claim);
    }
}
echo "PASS: $checks SEO assertions; database-free templates and isolated in-memory sitemap fixture.\n";

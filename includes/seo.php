<?php

/** SEO policy only: no database, sessions, authorization or feature mutations. */
function coinrexSeoPages(): array
{
    return [
        '/' => [
            'CoinRex | CoinRex Web3 Trust Layer',
            'Discover CoinRex, the Web3 trust layer for proof-backed crypto project reviews and transparent project discovery. Explore RexLink Wallet.',
        ],
        '/public/projects.php' => [
            'Crypto Project Discovery | CoinRex',
            'Discover approved crypto projects on CoinRex. Explore project information and community reviews through the CoinRex Web3 trust layer.',
        ],
        '/public/reviews.php' => [
            'Crypto Project Reviews | CoinRex',
            'Read moderated crypto project reviews on CoinRex. Explore community feedback and proof-backed contributions to informed project discovery.',
        ],
        '/public/blog.php' => [
            'Web3 Guides & RexLink Updates | CoinRex',
            'Explore CoinRex guides to Web3, crypto project reviews, wallet security and RexLink Wallet. Learn how the CoinRex ecosystem works.',
        ],
        '/public/litepaper.php' => [
            'CoinRex Litepaper | Web3 Trust Layer',
            'Read the CoinRex litepaper to understand the Web3 trust layer, project discovery, review verification and the role of RexLink Wallet.',
        ],
        '/public/roadmap.php' => [
            'CoinRex Roadmap | Platform Development',
            'Explore the CoinRex roadmap and plans for the Web3 trust layer, project reviews, community tools and RexLink integration.',
        ],
        '/public/about.php' => [
            'About CoinRex | Web3 Trust Layer & RexLink',
            'Learn about CoinRex, the Web3 trust layer connecting crypto project discovery, proof-backed reviews and RexLink Wallet.',
        ],
        '/public/contact.php' => [
            'Contact CoinRex | Support & Enquiries',
            'Contact CoinRex for platform support and questions about project discovery, reviews and the CoinRex ecosystem.',
        ],
        '/public/faq.php' => [
            'CoinRex FAQ | Reviews, Web3 & RexLink Wallet',
            'Find answers about CoinRex project reviews, platform access and RexLink Wallet. Understand how the CoinRex Web3 trust layer works.',
        ],
        '/public/privacy.php' => [
            'Privacy Policy | CoinRex',
            'Read how CoinRex collects, uses and protects personal information when you use its website and platform services.',
        ],
        '/public/terms.php' => [
            'Terms of Service | CoinRex',
            'Read the terms governing your use of CoinRex, including platform access, community contributions and user responsibilities.',
        ],
        '/public/cookies.php' => [
            'Cookie Policy | CoinRex',
            'Learn how CoinRex uses cookies and similar technologies and how to manage your website privacy preferences.',
        ],
    ];
}

function coinrexSeoPublicPath(?string $script = null): string
{
    $script = str_replace('\\', '/', $script ?? (string) ($_SERVER['SCRIPT_NAME'] ?? '/'));
    $base = defined('BASE_URI') ? rtrim((string) BASE_URI, '/') : '';
    if ($base !== '' && strpos($script, $base . '/') === 0) {
        $script = substr($script, strlen($base));
    }
    return $script === '/index.php' ? '/' : $script;
}

function coinrexSeoIndexable(?string $path = null): bool
{
    $path = $path ?? coinrexSeoPublicPath();
    return (isset(coinrexSeoPages()[$path]) || $path === '/public/blog-post.php')
        && !isset($_GET['th_embed']) && empty($_GET['q'])
        && in_array($_SERVER['REQUEST_METHOD'] ?? 'GET', ['GET', 'HEAD'], true)
        && http_response_code() < 400;
}

function coinrexSeoPrivateRequest(string $script): bool
{
    $publicPosition = strpos($script, '/public/');
    return (bool) preg_match('#/(?:admin|auth|api|devhub)/#', $script)
        || ($publicPosition !== false && !coinrexSeoIndexable(substr($script, $publicPosition)))
        || (bool) preg_match('#/(?:auth|wallet)\.php$#', $script)
        || isset($_GET['th_embed']) || !empty($_GET['q']);
}

/**
 * @param mixed $path Retain the legacy input contract; conversion happens below.
 */
function coinrexSeoUrl($path = ''): string
{
    return 'https://coinrex.xyz/' . ltrim((string) $path, '/');
}

function coinrexCanonicalUrl(): string
{
    $path = coinrexSeoPublicPath();
    if (basename($path) === 'blog-post.php') {
        $slug = trim((string) ($_GET['slug'] ?? ($_SERVER['PATH_INFO'] ?? '')), '/');
        if ($slug !== '') {
            $path = '/blog-post.php/' . rawurlencode($slug);
        }
    } elseif (basename($path) === 'project-detail.php' && (int) ($_GET['id'] ?? 0) > 0) {
        $path .= '?id=' . (int) $_GET['id'];
    } elseif (in_array(basename($path), ['blog.php', 'projects.php', 'reviews.php'], true) && (int) ($_GET['page'] ?? 1) > 1) {
        $path .= '?page=' . (int) $_GET['page'];
    }
    return coinrexSeoUrl($path);
}

function coinrexSeoGraph(string $base, string $canonical, string $title, bool $wallet = false): string
{
    $base = rtrim($base, '/');
    $org = 'https://coinrex.xyz/#organization';
    $graph = [
        ['@type' => 'Organization', '@id' => $org, 'name' => 'CoinRex', 'url' => 'https://coinrex.xyz/', 'logo' => 'https://coinrex.xyz/assets/images/logo.png'],
        ['@type' => 'WebSite', '@id' => $base . '/#website', 'url' => $base . '/', 'name' => $wallet ? 'RexLink Wallet' : 'CoinRex', 'publisher' => ['@id' => $org]],
    ];
    if ($canonical !== $base . '/') {
        $graph[] = ['@type' => 'BreadcrumbList', 'itemListElement' => [
            ['@type' => 'ListItem', 'position' => 1, 'name' => $wallet ? 'RexLink Wallet' : 'CoinRex', 'item' => $base . '/'],
            ['@type' => 'ListItem', 'position' => 2, 'name' => $title, 'item' => $canonical],
        ]];
    }
    if ($wallet && $canonical === $base . '/') {
        $graph[] = [
            '@type' => 'SoftwareApplication',
            '@id' => $base . '/#rexlink',
            'name' => 'RexLink Wallet',
            'alternateName' => 'RexLink',
            'url' => $base . '/',
            'applicationCategory' => 'FinanceApplication',
            'operatingSystem' => 'Android',
            'publisher' => ['@id' => $org],
            'description' => 'Extension-free crypto wallet and mobile companion for CoinRex.',
        ];
    }
    return '<script type="application/ld+json">' . json_encode(
        ['@context' => 'https://schema.org', '@graph' => $graph],
        JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_THROW_ON_ERROR
    ) . '</script>';
}

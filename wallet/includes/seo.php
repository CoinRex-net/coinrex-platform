<?php
require_once dirname(__DIR__, 2) . '/includes/seo.php';
$walletSeoPages = [
    'index.php' => ['RexLink Wallet | Extension-Free Crypto Wallet by CoinRex', 'Explore RexLink Wallet, the extension-free crypto wallet for CoinRex. Learn about network-first wallet access, mobile approvals and RexLink APK availability.'],
    'about.php' => ['About RexLink Wallet | Network-First Crypto Wallet', 'Meet RexLink, the network-first crypto wallet and mobile companion for CoinRex. Learn how extension-free access and wallet pairing work.'],
    'contact.php' => ['Contact RexLink Wallet | CoinRex Support', 'Contact CoinRex for help with RexLink Wallet, APK availability, wallet pairing and mobile transaction approvals.'],
    'privacy.php' => ['RexLink Wallet Privacy Policy | CoinRex', 'Read how RexLink Wallet handles personal information and protects your privacy across the wallet website and related services.'],
    'terms.php' => ['RexLink Wallet Terms of Service | CoinRex', 'Read the terms for using RexLink Wallet, its website and mobile wallet services, including your responsibilities as a user.'],
];
$walletSeoPage = basename((string) ($_SERVER['SCRIPT_NAME'] ?? 'index.php'));
$walletSeoData = $walletSeoPages[$walletSeoPage] ?? null;
if ($walletSeoData !== null) {
    [$walletPageTitle, $walletMetaDescription] = $walletSeoData;
}
$walletSeoBase = 'https://wallet.coinrex.xyz';
$walletCanonical = $walletSeoBase . '/' . ($walletSeoPage === 'index.php' ? '' : rawurlencode($walletSeoPage));
$walletSeoIndexable = $walletSeoData !== null && http_response_code() < 400 && in_array($_SERVER['REQUEST_METHOD'] ?? 'GET', ['GET', 'HEAD'], true);

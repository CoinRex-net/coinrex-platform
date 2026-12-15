# RexLink v1.0.1

Development scope: v1.0.1 has no newly approved APK. APK distribution is separate from the unified SEO/migration release; existing production artifacts must remain unchanged.

## Delivered scope

- Custom EVM networks: RPC Chain ID detection, block connectivity check, metadata preview, addition, editing, hiding, showing and removal.
- Device-wide network definitions with per-wallet visibility; custom ERC-20 tokens, balances and history stay wallet scoped.
- Manual CoinRex Cloud Storage for custom network definitions, imported ERC-20 addresses, token visibility and hidden-network preferences. Restore merges missing definitions and re-reads token metadata on-chain.
- Real network logos from the deployable RexLink registry, ethereum-lists/chains icon metadata, IPFS gateways and Trust Wallet assets. Chain ID identifies the network; names are display metadata, never authentication.
- PNG/JPEG/WebP logo upload for custom/private chains without a public icon. No invented brand icon is shown for a custom network with no available image.
- Mobile version 1.0.1, local iOS build number 2 and Android version code 2. EAS already manages remote build numbering with auto-increment; keep that release setting.
- Expo Go testing targets SDK 58 (`expo ~58.1.1`, React Native 0.88.1, React 19.3.0). The SDK upgrade keeps application version 1.0.1 and aligns native module versions using Expo's supported dependency map. SDK 57 manifests and the previous generated Android project are backed up locally under `rex-wallet/.tmp/sdk57-backup/`. Android was regenerated with SDK 58 prebuild, preserving local SDK/debug-signing settings; EAS continues to generate its native project from the app config.

## Entry points

### APK release scope

- Cloud is deferred in v1.0.1. Settings keeps the Cloud option visible with a Soon badge, but the tab is disabled and cannot open backup/restore actions. The cloud implementation described below is retained groundwork, not an available release feature.
- The displayed app version must remain `1.0.1` in `app.json`, `package.json`, native Android configuration and Settings About. EAS remote build numbering may increment independently.
- Build the installable APK from `rex-wallet/` with `npm run eas:preview:android`. The `preview` profile produces an APK; `production` produces an Android App Bundle for Google Play. Both profiles target `https://coinrex.xyz`.
- EAS archive inspection must include the nested mobile source/assets/lockfile and exclude local environment files, generated native projects, temporary exports, signing files and the parent backend workspace.
- Cloud database migration and cloud-access device checks below are not prerequisites for the deferred Cloud UI. Network metadata/logo endpoints remain relevant to this release.

### Activity fixes before APK build

- History accepts legacy successful Node responses without a provider status and the Node endpoint explicitly returns `status: ok`. Previously, fetched rows could be silently skipped during the mobile merge.
- The mobile backend history timeout is 18 seconds, accommodating the PHP helper's two sequential seven-second explorer requests. Polygon's configured server-side explorer returned history in a local live check while the direct Blockscout endpoints returned HTTP 403. Direct explorer availability must not be assumed.
- Node history retains raw amounts, token decimals and contract identity. Provider errors are failures rather than successful empty history, and failed provider statuses do not consume the mobile successful-fetch quota.
- Activity shows external-history syncing and unavailable states separately from an empty seven-day window, with an explicit Refresh History button. Existing cached activity remains available on provider failure. The seven-day history scope is unchanged; full history remains available through the explorer.
- Live provider verification used a public Polygon system-contract address. The reported wallet's exact missing transaction and physical-device behavior still need confirmation.

- Home → Add Network, or Settings → Networks → Add / Manage Networks.
- Network setup opens in the shared Send/Receive modal shell with three steps: RPC & Chain → Details & Logo → Review & Confirm. Back preserves entries; closing and reopening starts a fresh flow. Custom/hidden network management is available from the first step. Existing Send/Receive tabs and their default behavior remain unchanged.
- The network modal owns its scrollable content and fixed footer. In Manage Networks, Back to Network Setup stays visible at the bottom while active and removed network rows scroll independently. Other network setup steps keep their navigation buttons in the same fixed footer; Send/Receive retain the existing modal scroll behavior.
- Manage Networks also lists built-in/default networks. Edit opens a two-step name/logo customization and review flow; Reset Name & Logo restores the current defaults. These per-wallet device preferences survive restart and server refresh, while chain IDs, RPCs, currencies, approvals and token metadata remain unchanged. Default networks have a Remove action with confirmation; removal suppresses their wallet cards, settings list entries and routine RPC syncing until restored from Removed Networks. Removal also releases a pin slot and respects pending-transaction guards. It does not delete funds, activity, imported token records or the server network registry. Default removals and display customizations are local preferences and are not included in the current cloud backup format.
- SDK 58 file-backed storage awaits asynchronous writes/moves and serializes operations for each file to prevent overlapping snapshot/configuration saves. Recovery-file export also awaits completion before reporting success.
- Add Network keeps a single grid-column width even as the only card on the last row. App switching does not re-arm the app lock. Cold-start unlock, explicit send/approval authentication, and cancellation of interrupted authentication remain active.
- Long-press a network card → Pin to Top / Unpin from Top. Up to three networks can be pinned per wallet; another Pin action is disabled until a network is unpinned. Older saved lists with more pins retain the three most recent. Pins survive restart and live catalog refresh and sort before balance-based ordering, most recent first. A thumbtack badge marks pinned networks. Token pin limits are independent. Network pin preferences are local; the current cloud backup format does not synchronize these pins.
- Settings → Cloud → Check Cloud Backup → Back Up Configuration / Restore Configuration.
- Cloud actions require the current wallet's active CoinRex pairing. A different paired wallet or a third-party dApp session cannot access the backup.
- Existing pairing routes, approval handlers, backend network allowlists and claim deployment settings retain their contracts. Local additions do not register networks for dApp approvals.

## Release setup

1. Apply `database/migrations/2026_12_05_rexlink_cloud_backup.sql` to the deployment database explicitly. It only creates the new backup table; request handlers do not execute schema changes.
2. Deploy the new Node service modules and restart `npm run rexlink:start`.
3. Deploy the new PHP bridge files when the wallet uses the PHP API root. PHP cURL forwards only the fixed configuration routes to `127.0.0.1:REXLINK_API_PORT` (default 18083). The Node service must run on the same host for this bridge. Direct Node installations can use the clean `/api/v1` routes.
4. Deploy `assets/network-logos/` with the web assets. Seven real PNGs are seeded with source manifests for Ethereum, BNB Smart Chain, Polygon, Base, Arbitrum, OP Mainnet and Avalanche C-Chain.
5. Build/install the updated mobile app. The old installed APK does not acquire the new screens automatically.

No production deployment, live migration or APK distribution is performed by the source changes alone.

## APIs

| Route | Method | Behavior |
| --- | --- | --- |
| `/api/v1/networks/metadata?chain_id=137` | GET | Chain-ID-matched metadata and ordered real-image candidates; bounded upstream timeouts and in-memory cache |
| `/api/v1/wallet/backup?wallet_address=0x…` | GET | Current account/wallet backup, revision and timestamp; bearer session required |
| `/api/v1/wallet/backup` | POST | `{wallet_address, revision, backup}`; compare-and-swap revision; 409 on conflicts |
| `/api/rex-signer/network_metadata.php` | GET | Metadata route alias / PHP bridge |
| `/api/rex-signer/wallet_backup.php` | GET, POST | Backup route alias / PHP bridge |

Backup format:

```json
{
  "schemaVersion": 1,
  "networks": [],
  "tokens": [{"chainId": 137, "contractAddress": "0x0000000000000000000000000000000000000001", "hidden": false, "pinned": false}],
  "preferences": {"hiddenChainIds": []}
}
```

The server rejects unknown fields, invalid chains/contracts, oversized backups and credentials embedded in URLs. The backup is private application configuration stored in the CoinRex database, not an end-to-end encrypted wallet recovery vault. RPC URLs are included: use public RPC endpoints without personal API keys. Private keys, recovery phrases, PINs, sessions, balances and signed transactions are never part of this format. Restore preserves existing local definitions; unavailable new RPCs/contracts are skipped with a count. Imported token pin state is not applied during restore to preserve the existing pin limit.

Backups use an explicit user action rather than automatic multi-device synchronization. A stale revision cannot overwrite a newer backup. Restoring configuration does not restore a wallet; import/create the wallet locally first.

## Network and logo behavior

- Chain IDs must be positive safe integers. This release supports 18-decimal native currencies because the existing native gas/fee paths assume 18 decimals; other native decimal counts are rejected instead of miscalculating funds.
- Public RPC/explorer URLs require HTTPS. Explicit local HTTP RPCs are allowed only in development and cannot be cloud backed up.
- Verification checks `eth_chainId` and `eth_blockNumber`. It establishes connectivity and matching Chain ID, not the authenticity of an RPC operator or brand.
- Every custom-network send re-checks RPC Chain ID. Editing/removing a network with pending local transactions is blocked.
- Automatic price/token discovery/history remains limited to supported external providers. Custom networks support native balances, sending/receiving, manual ERC-20 import and explorer links; unavailable fiat prices remain unpriced.
- Custom network records persist independently of volatile wallet snapshots and are merged into live/offline catalogs. Wallet switches and stale catalog responses cannot restore removed network definitions.
- Startup publishes locally saved networks and wallet-record token settings before any API request. Local snapshot, token registry and visibility reads run in parallel. Every live/background/offline catalog commit merges the current local definitions; delayed responses cannot drop newly added networks, resurrect removed networks or replace another wallet's catalog.
- Cached native balances/prices and imported tokens survive custom-network re-merging. Hidden networks remain in the complete cached model, while only visible networks are rendered. Current Show/Hide preferences override older snapshot visibility.
- After the custom network definition is durably saved, its card opens immediately; secondary snapshot persistence does not hold the setup modal open. Balance/RPC updates continue separately.
- A missing real icon falls back to network text and an upload option; image errors advance through candidate URLs.
- Uploaded raster logos are stored with the custom network definition; they do not change the public registry. Their Cloud Storage backup is private to the account/wallet.

Registry layout:

```text
assets/network-logos/registry.json
assets/network-logos/eip155/137/manifest.json
assets/network-logos/eip155/137/polygon-mainnet.png
```

To add real images to the deployable registry, run:

```sh
node scripts/cache-rexlink-network-logos.js 1 56 137 8453 42161 10 43114
```

The script fetches only configured source hosts, bounds file size/dimensions, accepts PNGs, records source attribution and writes within `assets/network-logos/`. It does not publish a cloud repository. Hosting these assets with CoinRex makes them the shared cloud registry. Upstream metadata: [ethereum-lists/chains](https://github.com/ethereum-lists/chains), [ChainID](https://chainid.network), and [Trust Wallet assets](https://github.com/trustwallet/assets). Keep source/license notices when extending the image collection; network logos remain their owners' marks.

## Verification

```sh
npm run rexlink:test
node --check rexlink-service/server.js
php -l api/rex-signer/_configuration_proxy.php
cd rex-wallet
npx expo export --platform android --output-dir .tmp/v1.0.1-export
```

The platform test suite skips mobile-only tests when `rex-wallet/` is absent. The proprietary mobile workspace and `docs/REXLINK_ARCHITECTURE.md` remain excluded. Required fixed PHP configuration bridges and review-pairing status are explicitly included in the unified platform release; other ignored source requires separate review. Native Android `app/build.gradle` is also updated to version 1.0.1/code 2 for local native builds; EAS prebuilds use `app.json` and remote numbering.

Before distribution, test on a device: add a network, restart/offline launch, wallet switch, edit RPC, import ERC-20, send/receive, hidden network restore, cloud pairing/access and backup/restore. A Metro export validates compilation, not physical-device interaction or real-fund transfers.

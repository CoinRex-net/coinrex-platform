const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');
const { cleanBackup } = require('../rexlink-service/lib/wallet-backup');
const createBackupService = require('../rexlink-service/services/wallet-backup-service');
const createMetadataService = require('../rexlink-service/services/network-metadata-service');
// The mobile project is deliberately excluded from platform-only checkouts.
const walletConfigPath = path.resolve(__dirname, '../rex-wallet/src/networks/networkConfig.js');
const walletConfig = fs.existsSync(walletConfigPath) ? require(walletConfigPath) : null;
const { normalizeCustomNetwork, normalizeNetworkAppearance, mergeCustomNetworks, verifyNetworkRpc, applyNetworkPreferences, compareNetworkPins, limitNetworkPins, MAX_PINNED_NETWORKS } = walletConfig || {};
const mobileTest = (name, work) => test(name, { skip: !walletConfig }, work);

const definition = { chainId: 42161, name: 'Arbitrum One', nativeSymbol: 'ETH', nativeDecimals: 18,
  rpcUrl: 'https://arb1.arbitrum.io/rpc', explorerUrl: 'https://arbiscan.io', environment: 'mainnet' };
const backup = () => ({ schemaVersion: 1, networks: [{ ...definition }], tokens: [], preferences: { hiddenChainIds: [] } });

mobileTest('custom chain identity is stable across renames and native assets are unpriced', () => {
  const chain = normalizeCustomNetwork(definition);
  const renamed = normalizeCustomNetwork({ ...definition, name: 'Renamed' });
  assert.equal(chain.slug, renamed.slug);
  const merged = mergeCustomNetworks([], [chain]);
  assert.equal(merged[0].tokens[0].assetType, 'native');
  assert.equal(merged[0].tokens[0].priceUsd, null);
});

mobileTest('catalog refresh preserves custom networks and respects official chain identity', () => {
  const chain = normalizeCustomNetwork(definition);
  assert.equal(mergeCustomNetworks([{ chainId: 137, slug: 'polygon' }], [chain]).length, 2);
  const merged = mergeCustomNetworks([{ chainId: 42161, slug: 'arbitrum' }], [chain]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].slug, 'arbitrum');
});

mobileTest('custom network re-merging keeps cached balances, prices and imported tokens', () => {
  const chain = normalizeCustomNetwork(definition);
  const cached = mergeCustomNetworks([], [chain]);
  cached[0].tokens[0] = { ...cached[0].tokens[0], balance: '2.5', balanceStatus: 'live', priceUsd: 1250, priceStatus: 'live' };
  cached[0].tokens.push({ symbol: 'TOKEN', assetType: 'erc20', contractAddress: '0x0000000000000000000000000000000000000001' });
  const updated = mergeCustomNetworks(cached, [{ ...chain, rpcUrl: 'https://new-rpc.example' }]);
  assert.equal(updated[0].rpcUrl, 'https://new-rpc.example');
  assert.equal(updated[0].tokens[0].balance, '2.5');
  assert.equal(updated[0].tokens[0].priceUsd, 1250);
  assert.equal(updated[0].tokens[1].symbol, 'TOKEN');
  assert.notEqual(updated[0].tokens, cached[0].tokens);
});

mobileTest('removed custom networks cannot be resurrected by stale catalog data', () => {
  const old = mergeCustomNetworks([], [normalizeCustomNetwork(definition)]);
  assert.deepEqual(mergeCustomNetworks(old, []), []);
});

mobileTest('wallet network visibility does not leak to another wallet', () => {
  const chain = normalizeCustomNetwork(definition);
  assert.equal(mergeCustomNetworks([], [chain], { [chain.slug]: { hidden: true } })[0].hidden, true);
  assert.equal(mergeCustomNetworks([], [chain], {})[0].hidden, false);
});

mobileTest('network validation rejects credentials, unsafe IDs, unsupported native decimals and non-HTTPS URLs', () => {
  for (const changes of [
    { rpcUrl: 'http://public.example/rpc' }, { rpcUrl: 'https://user:secret@example.com' },
    { chainId: 0 }, { chainId: Number.MAX_SAFE_INTEGER + 1 }, { nativeDecimals: 6 },
    { explorerUrl: 'javascript:alert(1)' },
  ]) assert.throws(() => normalizeCustomNetwork({ ...definition, ...changes }));
  assert.equal(normalizeCustomNetwork({ ...definition, rpcUrl: 'http://127.0.0.1:8545' }, { allowLocal: true }).chainId, 42161);
});

mobileTest('RPC verification detects chain, checks block connectivity and rejects chain mismatch', async () => {
  const calls = [];
  const fetcher = async (_url, options) => {
    calls.push(JSON.parse(options.body).method);
    return { ok: true, json: async () => ({ result: calls.length % 2 ? '0xa4b1' : '0x12' }) };
  };
  assert.equal((await verifyNetworkRpc({ rpcUrl: definition.rpcUrl }, { fetcher })).chainId, 42161);
  assert.deepEqual(calls, ['eth_chainId', 'eth_blockNumber']);
  await assert.rejects(verifyNetworkRpc({ ...definition, chainId: 137 }, { fetcher }), /does not match/);
  await assert.rejects(verifyNetworkRpc(definition, { fetcher: async () => ({ ok: false }) }), /unavailable/);
});

test('cloud whitelist rejects secrets at root and nested records', () => {
  assert.throws(() => cleanBackup({ ...backup(), privateKey: 'secret' }), /unsupported fields/);
  const nested = backup(); nested.networks[0].mnemonic = 'secret';
  assert.throws(() => cleanBackup(nested), /unsupported fields/);
  const token = backup(); token.tokens = [{ chainId: 1, contractAddress: '0x0000000000000000000000000000000000000001', sessionToken: 'secret' }];
  assert.throws(() => cleanBackup(token), /unsupported fields/);
});

test('backup round trip validates networks, tokens and visibility', () => {
  const value = backup();
  value.tokens.push({ chainId: 42161, contractAddress: '0x0000000000000000000000000000000000000001', hidden: true, pinned: false });
  value.preferences.hiddenChainIds = [42161];
  const clean = cleanBackup(value);
  assert.equal(clean.networks[0].chainId, 42161);
  assert.equal(clean.tokens[0].hidden, true);
  assert.deepEqual(clean.preferences.hiddenChainIds, [42161]);
  value.networks.push({ ...definition });
  assert.throws(() => cleanBackup(value), /duplicate/);
});

function service(overrides = {}) {
  const wallet = '0x0000000000000000000000000000000000000001';
  return { wallet, api: createBackupService({
    auth: { requireUserActor: async () => ({ user_id: 7, session: { wallet_address: wallet, app_id: 'coinrex' } }) },
    db: { one: async () => ({ id: 7, status: 'active' }), query: async () => ({ affectedRows: 1 }), ...overrides },
    jsonOk: (res, data) => { res.data = data; }, jsonError: (res, status, message) => { res.data = { status, message }; },
  }) };
}
function request(wallet) { return { headers: { authorization: 'Bearer paired-session' }, query: { wallet_address: wallet }, body: {} }; }

test('cloud backup requires bearer authentication and the paired wallet', async () => {
  const { wallet, api } = service();
  const req = request(wallet); req.headers = { cookie: 'PHPSESSID=browser' };
  await assert.rejects(api.read(req, {}), /Pair RexLink/);
  await assert.rejects(api.read(request('0x0000000000000000000000000000000000000002'), {}), /Pair this wallet/);
});

test('cloud backup rejects suspended accounts', async () => {
  const { wallet, api } = service({ one: async () => ({ status: 'active', security_suspended: 1 }) });
  await assert.rejects(api.read(request(wallet), {}), /Account access/);
});

test('cloud reads are scoped to account and wallet', async () => {
  let queries = [];
  const { wallet, api } = service({ one: async (sql, params) => {
    queries.push({ sql, params });
    return sql.includes('FROM users') ? { status: 'active' } : { revision: 3, payload_json: JSON.stringify(backup()) };
  } });
  const res = {}; await api.read(request(wallet), res);
  assert.equal(res.data.revision, 3);
  assert.deepEqual(queries[1].params, [7, wallet]);
});

test('stale revision and simultaneous first backup cannot overwrite newer cloud data', async () => {
  const { wallet, api } = service({ query: async () => ({ affectedRows: 0 }) });
  const req = request(wallet); req.body = { backup: backup(), revision: 4 };
  const res = {}; await api.write(req, res); assert.equal(res.data.status, 409);
  const collision = service({ query: async () => { const error = new Error('duplicate'); error.code = 'ER_DUP_ENTRY'; throw error; } });
  req.body.revision = 0;
  await collision.api.write(req, res); assert.equal(res.data.status, 409);
});

test('metadata uses chain identity, caches responses and supplies real icon candidates', async () => {
  const urls = [];
  const api = createMetadataService({ config: { rootDir: path.resolve(__dirname, 'fixtures/no-network-registry'), phpBaseUrl: 'https://coinrex.test' },
    jsonOk: (res, value) => { res.data = value; }, jsonError: () => { throw new Error('invalid'); },
    fetcher: async (url) => {
      urls.push(url);
      return { ok: true, text: async () => JSON.stringify(url.includes('/icons/')
        ? [{ url: 'ipfs://QmTestIcon', format: 'png' }]
        : { chainId: 42161, name: 'Arbitrum One', icon: 'arbitrum', nativeCurrency: { symbol: 'ETH', decimals: 18 } }) };
    },
  });
  const res = {}; await api.metadata({ query: { chain_id: '42161' } }, res);
  assert.equal(res.data.metadata.name, 'Arbitrum One');
  assert.match(res.data.metadata.logoCandidates[0], /^https:\/\/ipfs.io/);
  const count = urls.length; await api.metadata({ query: { chain_id: '42161' } }, res);
  assert.equal(urls.length, count);
});

test('metadata source failures return manual entry without breaking Add Network', async () => {
  const api = createMetadataService({ config: { rootDir: '.', phpBaseUrl: 'https://coinrex.test' }, jsonOk: (res, value) => { res.data = value; },
    jsonError: () => {}, fetcher: async () => { throw new Error('offline'); } });
  const res = {}; await api.metadata({ query: { chain_id: '999999' } }, res);
  assert.equal(res.data.metadata.found, false);
});

function storageHarness() {
  const files = new Map();
  const directories = new Set();
  let rejectWrite = false;
  class Directory {
    constructor(parent, name) { this.path = String(parent) + '/' + name; }
    get exists() { return directories.has(this.path); }
    create() { directories.add(this.path); }
  }
  class File {
    constructor(parent, name) { this.parentDirectory = parent; this.name = name; this.path = parent.path + '/' + name; }
    get exists() { return files.has(this.path); }
    create() { files.set(this.path, ''); }
    delete() { files.delete(this.path); }
    async text() { return files.get(this.path); }
    async write(value) {
      await new Promise((resolve) => setImmediate(resolve));
      if (rejectWrite) { rejectWrite = false; throw new Error('disk write failed'); }
      files.set(this.path, value);
    }
    async move(destination) {
      await new Promise((resolve) => setImmediate(resolve));
      if (destination.exists) throw new Error('Destination already exists');
      if (!this.exists) throw new Error('Temporary file was removed');
      files.set(destination.path, files.get(this.path)); files.delete(this.path);
    }
  }
  const module = { exports: {} };
  const source = fs.readFileSync(path.resolve(__dirname, '../rex-wallet/src/storage/secureStorage.js'), 'utf8').replace(/^export /gm, '');
  vm.runInNewContext(source + '\nmodule.exports = { saveFileBackedValue, loadFileBackedValue, clearFileBackedValue };', {
    module, require: (name) => {
      if (name === 'expo-file-system') return { Directory, File, Paths: { document: 'documents' } };
      return null;
    },
  });
  return { storage: module.exports, files, failNextWrite: () => { rejectWrite = true; } };
}

mobileTest('SDK 58 async storage writes are serialized and reads wait for the final move', async () => {
  const { storage, files } = storageHarness();
  const first = storage.saveFileBackedValue('networks', 'first');
  const second = storage.saveFileBackedValue('networks', 'second');
  assert.equal(await storage.loadFileBackedValue('networks'), 'second');
  await Promise.all([first, second]);
  assert.equal(files.get('documents/rexlink-storage/networks.json'), 'second');
  assert.equal([...files.keys()].some((name) => name.endsWith('.tmp')), false);
});

mobileTest('failed storage writes reject cleanly and do not block later saves or clears', async () => {
  const { storage, failNextWrite } = storageHarness();
  failNextWrite();
  await assert.rejects(storage.saveFileBackedValue('networks', 'failed'), /disk write failed/);
  await storage.saveFileBackedValue('networks', 'recovered');
  assert.equal(await storage.loadFileBackedValue('networks'), 'recovered');
  const save = storage.saveFileBackedValue('networks', 'last');
  const clear = storage.clearFileBackedValue('networks');
  await Promise.all([save, clear]);
  assert.equal(await storage.loadFileBackedValue('networks'), null);
});

function catalogHarness(options = {}) {
  const parser = require('../rex-wallet/node_modules/@babel/parser');
  const source = fs.readFileSync(path.resolve(__dirname, '../rex-wallet/src/app/RexSignerApp.js'), 'utf8');
  const ast = parser.parse(source, { sourceType: 'module', plugins: ['jsx'] });
  const names = new Set(['buildNetworkCatalog', 'publishNetworkCatalog', 'syncAssetCatalogOnce', 'applyActiveWallet', 'handleToggleNetworkPin', 'applyTokenNetworkUpdate', 'saveDefaultNetworkAppearance', 'removeNetworkDefinition', 'setDefaultNetworkRemoved', 'showNetworkDefinition']);
  const functions = [];
  function visit(node) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'FunctionDeclaration' && names.has(node.id?.name)) functions.push(source.slice(node.start, node.end));
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === 'object') visit(value);
    }
  }
  visit(ast);
  assert.equal(functions.length, names.size);
  const official = [{ slug: 'polygon', chainId: 137, tokens: [] }];
  const state = { assets: [], writes: 0, fetches: 0, savedPreferences: {}, messages: [], removalChecks: 0 };
  const context = {
    mergeCustomNetworks,
    applyNetworkPreferences,
    normalizeNetworkAppearance,
    limitNetworkPins,
    MAX_PINNED_NETWORKS,
    mergeCustomTokenRegistryIntoNetworks: (rows, registry) => rows.map((row) => ({ ...row, tokens: [...(row.tokens || []), ...(registry[row.slug] || [])] })),
    // Snapshot internals are tested separately; reproduce its visibility precedence here.
    mergeAssetNetworksWithSnapshot: (rows, previous) => rows.map((row) => ({ ...row, hidden: Boolean(row.hidden || previous.find((old) => old.slug === row.slug)?.hidden) })),
    customNetworksRef: { current: [normalizeCustomNetwork(definition)] },
    networkPreferencesRef: { current: {} }, walletCustomTokensRef: { current: {} },
    latestWalletDataRef: { current: { assetNetworks: official, balancesByKey: {} } },
    activeConfigurationWalletRef: { current: 'wallet-a' }, storedWalletAddress: 'wallet-a',
    isMounted: true, apiRoot: 'https://coinrex.test', apiBaseUrlCandidates: [],
    fallbackAssetNetworks: official, normalizeAssetNetworks: (value) => value,
    setAssetNetworks: (rows) => { state.assets = rows; state.writes += 1; context.assetNetworks = rows; },
    setNetworks: () => {}, setApiBaseUrl: () => {},
    fetchFirstAssetCatalog: async () => {
      state.fetches += 1;
      return options.fetchCatalog ? options.fetchCatalog() : { candidateRoot: 'https://coinrex.test', data: { networks: official } };
    },
    fetchMarketPriceFallbacks: options.fetchPrices || (async () => ({})),
    mergeMarketPricesIntoNetworks: (rows) => rows,
    enrichCustomTokensWithMarket: async (rows) => rows,
    normalizeCustomTokenRegistry: (value) => value || {},
    canonicalizeAssetNetworks: (value) => value,
    customTokenRegistryFromNetworks: () => ({}),
    networkActionDraft: { network: normalizeCustomNetwork(definition) },
    setNetworkActionDraft: () => {}, ensureConfigurationIdle: () => {},
    configurationBusyRef: { current: false }, setIsApiBusy: () => {},
    saveNetworkPreferences: async (address, preferences) => {
      state.savedPreferences[address] = JSON.parse(JSON.stringify(preferences));
    },
    saveWalletCustomTokens: async () => {}, saveWallets: async () => {}, persistWalletSnapshotNow: async () => {},
    updateWalletSyncState: () => {}, setApiMessage: (message) => state.messages.push(message),
    setNetworkFlowVisible: () => {}, setHomeTokenNetworkSlug: () => {}, setScreen: () => {},
    ensureNetworkEditable: async () => {
      state.removalChecks += 1;
      if (options.blockRemoval) throw new Error('Network has a pending transaction.');
    },
    activityNetworkSlug: 'polygon',
    setActivityNetworkSlug: (slug) => { context.activityNetworkSlug = slug; },
    saveCustomNetworks: async (rows) => { state.savedCustomNetworks = rows; },
    setCustomNetworks: () => {},
    wallets: [], receiveBalanceSnapshotRef: { current: {} },
  };
  for (const name of ['setStartupWalletHydrated', 'setWallets', 'setActiveWalletId', 'setStoredWalletAddress', 'setReceiveAddress', 'setReceiveDraftAddress', 'setBalancesByKey', 'setOnchainHistoryRecords', 'setOnchainHistoryLoaded', 'setWalletActivityLog', 'setWalletSyncMeta']) context[name] = () => {};
  vm.createContext(context);
  vm.runInContext(functions.join('\n'), context);
  return { state, context };
}

mobileTest('background catalog refresh always publishes locally added networks and tokens', async () => {
  const { state, context } = catalogHarness();
  context.walletCustomTokensRef.current = { 'custom-42161': [{ symbol: 'LOCAL', assetType: 'erc20' }] };
  assert.equal(await context.syncAssetCatalogOnce(), true);
  assert.equal(state.assets.some((row) => row.chainId === 42161), true);
  assert.equal(state.assets.find((row) => row.chainId === 42161).tokens.some((token) => token.symbol === 'LOCAL'), true);
  await context.syncAssetCatalogOnce();
  assert.equal(state.assets.filter((row) => row.chainId === 42161).length, 1);
});

mobileTest('offline price fallback and final failure both retain added networks', async () => {
  for (const pricesFail of [false, true]) {
    const { state, context } = catalogHarness({
      fetchCatalog: async () => { throw new Error('offline'); },
      fetchPrices: async () => { if (pricesFail) throw new Error('prices offline'); return {}; },
    });
    await context.syncAssetCatalogOnce({ notifyFinalFailure: true });
    assert.equal(state.assets.some((row) => row.chainId === 42161), true);
  }
});

mobileTest('catalog responses use the latest additions and removals after an API wait', async () => {
  let finish;
  const response = new Promise((resolve) => { finish = resolve; });
  const { state, context } = catalogHarness({ fetchCatalog: () => response });
  const loading = context.syncAssetCatalogOnce();
  const second = normalizeCustomNetwork({ ...definition, chainId: 99999, name: 'Another chain' });
  context.customNetworksRef.current = [second];
  finish({ candidateRoot: 'https://coinrex.test', data: { networks: [{ slug: 'polygon', chainId: 137, tokens: [] }] } });
  await loading;
  assert.equal(state.assets.some((row) => row.chainId === 99999), true);
  assert.equal(state.assets.some((row) => row.chainId === 42161), false);
});

mobileTest('a response for the previous wallet cannot replace the new wallet catalog', async () => {
  let finish;
  const response = new Promise((resolve) => { finish = resolve; });
  const { state, context } = catalogHarness({ fetchCatalog: () => response });
  const loading = context.syncAssetCatalogOnce();
  context.activeConfigurationWalletRef.current = 'wallet-b';
  finish({ candidateRoot: 'https://coinrex.test', data: { networks: [] } });
  assert.equal(await loading, false);
  assert.equal(state.writes, 0);
});

mobileTest('current Show Network preference overrides an older hidden snapshot', () => {
  const { state, context } = catalogHarness();
  context.latestWalletDataRef.current.assetNetworks = [{ ...normalizeCustomNetwork(definition), hidden: true, tokens: [] }];
  context.networkPreferencesRef.current = { 'custom-42161': { hidden: false }, polygon: { hidden: true } };
  context.publishNetworkCatalog(context.fallbackAssetNetworks, 'wallet-a');
  assert.equal(state.assets.find((row) => row.chainId === 42161).hidden, false);
  assert.equal(context.latestWalletDataRef.current.assetNetworks.find((row) => row.slug === 'polygon').hidden, true);
});

mobileTest('wallet selection publishes cached custom networks immediately without fetching an API', () => {
  const { state, context } = catalogHarness();
  context.applyActiveWallet({ address: 'wallet-b', id: 'b', customTokens: { 'custom-42161': [{ symbol: 'LOCAL' }] } }, []);
  assert.equal(state.assets.some((row) => row.chainId === 42161), true);
  assert.equal(state.assets.find((row) => row.chainId === 42161).tokens.some((token) => token.symbol === 'LOCAL'), true);
  assert.equal(state.fetches, 0);
});

mobileTest('network pins sort ahead of funded networks with the most recent pin first', () => {
  const rows = [
    { slug: 'funded', pinned: false },
    { slug: 'earlier', pinned: true, pinnedAt: 100 },
    { slug: 'latest', pinned: true, pinnedAt: 200 },
  ];
  assert.deepEqual(rows.sort(compareNetworkPins).map((row) => row.slug), ['latest', 'earlier', 'funded']);
  assert.equal(compareNetworkPins({ pinned: false }, { pinned: false }), 0);
});

mobileTest('saved network pin preferences survive catalog refresh and explicit unpin beats stale cache', () => {
  const { state, context } = catalogHarness();
  context.networkPreferencesRef.current = { 'custom-42161': { pinned: true, pinnedAt: 200, hidden: false } };
  context.publishNetworkCatalog(context.fallbackAssetNetworks, 'wallet-a');
  assert.equal(state.assets.find((row) => row.chainId === 42161).pinned, true);
  assert.equal(state.assets.find((row) => row.chainId === 42161).pinnedAt, 200);
  context.networkPreferencesRef.current['custom-42161'] = { pinned: false, pinnedAt: 0 };
  context.publishNetworkCatalog(context.latestWalletDataRef.current.assetNetworks, 'wallet-a');
  assert.equal(state.assets.find((row) => row.chainId === 42161).pinned, false);
});

mobileTest('network pin preferences are wallet scoped and preserve hidden state', () => {
  const chain = normalizeCustomNetwork(definition);
  const walletA = applyNetworkPreferences(chain, { [chain.slug]: { pinned: true, pinnedAt: 100, hidden: true } });
  const walletB = mergeCustomNetworks([], [chain], {})[0];
  assert.equal(walletA.pinned, true);
  assert.equal(walletA.hidden, true);
  assert.equal(walletB.pinned, false);
  assert.equal(walletB.hidden, false);
});

mobileTest('long-press pin action saves preferences before refresh and unpin survives reload', async () => {
  const { state, context } = catalogHarness();
  context.publishNetworkCatalog(context.fallbackAssetNetworks, 'wallet-a');
  await context.handleToggleNetworkPin();
  assert.equal(state.savedPreferences['wallet-a']['custom-42161'].pinned, true);
  assert.equal(state.assets.find((row) => row.chainId === 42161).pinned, true);
  context.networkPreferencesRef.current = JSON.parse(JSON.stringify(state.savedPreferences['wallet-a']));
  context.publishNetworkCatalog(context.fallbackAssetNetworks, 'wallet-a');
  assert.equal(state.assets.find((row) => row.chainId === 42161).pinned, true);
  await context.handleToggleNetworkPin();
  assert.equal(state.savedPreferences['wallet-a']['custom-42161'].pinned, false);
  assert.equal(state.assets.find((row) => row.chainId === 42161).pinned, false);
});

mobileTest('hiding a pinned network and editing tokens do not erase its pin preference', async () => {
  const { state, context } = catalogHarness();
  context.publishNetworkCatalog(context.fallbackAssetNetworks, 'wallet-a');
  await context.handleToggleNetworkPin();
  const next = state.assets.map((row) => row.chainId === 42161 ? { ...row, hidden: true } : row);
  await context.applyTokenNetworkUpdate(next);
  assert.equal(state.savedPreferences['wallet-a']['custom-42161'].pinned, true);
  assert.equal(state.savedPreferences['wallet-a']['custom-42161'].hidden, true);
  assert.ok(state.savedPreferences['wallet-a']['custom-42161'].pinnedAt > 0);
});

mobileTest('older saved network lists keep only the three most recently pinned cards', () => {
  const rows = [1, 2, 3, 4, 5].map((id) => ({ slug: 'chain-' + id, pinned: true, pinnedAt: id }));
  const limited = limitNetworkPins(rows);
  assert.equal(MAX_PINNED_NETWORKS, 3);
  assert.deepEqual(limited.filter((row) => row.pinned).map((row) => row.slug), ['chain-3', 'chain-4', 'chain-5']);
  assert.equal(limited[0].pinnedAt, 0);
  assert.equal(rows[0].pinned, true);
});

mobileTest('a fourth network pin is blocked while unpinning frees a slot', async () => {
  const { state, context } = catalogHarness();
  const chains = [42161, 42162, 42163, 42164].map((chainId) => normalizeCustomNetwork({ ...definition, chainId }));
  context.customNetworksRef.current = chains;
  context.networkPreferencesRef.current = Object.fromEntries(chains.slice(0, 3).map((row, index) => [row.slug, { pinned: true, pinnedAt: index + 1 }]));
  context.publishNetworkCatalog(context.fallbackAssetNetworks, 'wallet-a');
  context.networkActionDraft = { network: chains[3] };
  await context.handleToggleNetworkPin();
  assert.equal(state.assets.filter((row) => row.pinned).length, 3);
  assert.equal(state.assets.find((row) => row.chainId === 42164).pinned, false);
  assert.equal(state.savedPreferences['wallet-a'], undefined);
  assert.match(state.messages.at(-1), /up to 3 networks/);
  context.networkActionDraft = { network: chains[0] };
  await context.handleToggleNetworkPin();
  assert.equal(state.assets.filter((row) => row.pinned).length, 2);
  context.networkActionDraft = { network: chains[3] };
  await context.handleToggleNetworkPin();
  assert.equal(state.assets.filter((row) => row.pinned).length, 3);
  assert.equal(state.savedPreferences['wallet-a']['custom-42164'].pinned, true);
});

mobileTest('refresh normalization prevents an older excess pin from returning after unpin', async () => {
  const { state, context } = catalogHarness();
  const chains = [42161, 42162, 42163, 42164].map((chainId) => normalizeCustomNetwork({ ...definition, chainId }));
  context.customNetworksRef.current = chains;
  context.networkPreferencesRef.current = Object.fromEntries(chains.map((row, index) => [row.slug, { pinned: true, pinnedAt: index + 1 }]));
  context.publishNetworkCatalog(context.fallbackAssetNetworks, 'wallet-a');
  assert.equal(state.assets.filter((row) => row.pinned).length, 3);
  assert.equal(context.networkPreferencesRef.current['custom-42161'].pinned, false);
  context.networkActionDraft = { network: chains[3] };
  await context.handleToggleNetworkPin();
  context.publishNetworkCatalog(context.fallbackAssetNetworks, 'wallet-a');
  assert.equal(state.assets.filter((row) => row.pinned).length, 2);
  assert.equal(state.assets.find((row) => row.chainId === 42161).pinned, false);
});

mobileTest('network appearance accepts only name/logo fields and validates the name and image', () => {
  const appearance = normalizeNetworkAppearance({ name: 'My Network', logoUrl: 'https://images.example/logo.png', chainId: 1, rpcUrl: 'https://other-rpc.example', nativeSymbol: 'BTC' });
  assert.deepEqual(Object.keys(appearance).sort(), ['logoCandidates', 'logoUrl', 'name']);
  assert.throws(() => normalizeNetworkAppearance({ name: ' ' }), /Network name/);
  assert.throws(() => normalizeNetworkAppearance({ name: 'x'.repeat(81) }), /Network name/);
  assert.throws(() => normalizeNetworkAppearance({ name: 'Test', logoUrl: 'javascript:alert(1)' }), /network logo/);
});

mobileTest('default network appearance changes do not modify chain, currency, RPC or tokens', () => {
  const base = { slug: 'polygon', name: 'Polygon', chainId: 137, rpcUrl: 'https://rpc.example', nativeSymbol: 'POL', logoUrl: 'https://images.example/original.png', tokens: [{ symbol: 'POL' }] };
  const appearance = normalizeNetworkAppearance({ name: 'My Polygon', logoUrl: 'https://images.example/custom.png' });
  const edited = applyNetworkPreferences(base, { polygon: { appearance, pinned: true, pinnedAt: 100 } });
  assert.equal(edited.name, 'My Polygon');
  assert.equal(edited.logoUrl, appearance.logoUrl);
  assert.equal(edited.chainId, 137);
  assert.equal(edited.rpcUrl, base.rpcUrl);
  assert.equal(edited.nativeSymbol, 'POL');
  assert.equal(edited.tokens, base.tokens);
  assert.equal(edited.pinned, true);
  const reset = applyNetworkPreferences(edited, { polygon: { pinned: true, pinnedAt: 100 } });
  assert.equal(reset.name, 'Polygon');
  assert.equal(reset.logoUrl, base.logoUrl);
  assert.equal(reset.hasCustomAppearance, false);
  assert.equal(reset.pinned, true);
});

mobileTest('default network edits persist through refresh and can be reset without altering the connection', async () => {
  const { state, context } = catalogHarness();
  const base = { slug: 'polygon', name: 'Polygon', chainId: 137, rpcUrl: 'https://rpc.example', nativeSymbol: 'POL', logoUrl: 'https://images.example/original.png', tokens: [] };
  context.networkPreferencesRef.current = { polygon: { pinned: true, pinnedAt: 100 } };
  context.publishNetworkCatalog([base], 'wallet-a');
  await context.saveDefaultNetworkAppearance({ name: 'My Polygon', logoUrl: 'https://images.example/custom.png', chainId: 1, rpcUrl: 'https://untrusted.example' }, state.assets.find((row) => row.slug === 'polygon'));
  assert.equal(state.savedPreferences['wallet-a'].polygon.appearance.name, 'My Polygon');
  assert.equal(state.assets.find((row) => row.slug === 'polygon').rpcUrl, base.rpcUrl);
  assert.equal(context.customNetworksRef.current.length, 1);
  context.networkPreferencesRef.current = JSON.parse(JSON.stringify(state.savedPreferences['wallet-a']));
  context.publishNetworkCatalog([base], 'wallet-a');
  assert.equal(state.assets.find((row) => row.slug === 'polygon').name, 'My Polygon');
  await context.saveDefaultNetworkAppearance({ resetAppearance: true }, state.assets.find((row) => row.slug === 'polygon'));
  const reset = state.assets.find((row) => row.slug === 'polygon');
  assert.equal(reset.name, 'Polygon');
  assert.equal(reset.logoUrl, base.logoUrl);
  assert.equal(reset.rpcUrl, base.rpcUrl);
  assert.equal(reset.chainId, 137);
  assert.equal(reset.pinned, true);
  assert.equal(state.savedPreferences['wallet-a'].polygon.appearance, undefined);
});

mobileTest('default network display customization does not leak to a different wallet', async () => {
  const { state, context } = catalogHarness();
  const base = { slug: 'polygon', name: 'Polygon', chainId: 137, rpcUrl: 'https://rpc.example', nativeSymbol: 'POL', tokens: [] };
  context.fallbackAssetNetworks = [base];
  context.publishNetworkCatalog([base], 'wallet-a');
  await context.saveDefaultNetworkAppearance({ name: 'Wallet A Polygon' }, base);
  context.applyActiveWallet({ id: 'b', address: 'wallet-b' }, []);
  assert.equal(state.assets.find((row) => row.slug === 'polygon').name, 'Polygon');
  assert.equal(state.savedPreferences['wallet-a'].polygon.appearance.name, 'Wallet A Polygon');
  assert.equal(state.savedPreferences['wallet-b'], undefined);
});

mobileTest('removing a default network persists across refresh and reload without deleting other definitions', async () => {
  const { state, context } = catalogHarness();
  context.networkPreferencesRef.current = { polygon: { pinned: true, pinnedAt: 100 } };
  context.publishNetworkCatalog(context.fallbackAssetNetworks, 'wallet-a');
  await context.removeNetworkDefinition(state.assets.find((row) => row.slug === 'polygon'));
  const removed = state.assets.find((row) => row.slug === 'polygon');
  assert.equal(removed.removed, true);
  assert.equal(removed.hidden, true);
  assert.equal(removed.pinned, false);
  assert.equal(state.savedPreferences['wallet-a'].polygon.removed, true);
  assert.equal(context.customNetworksRef.current.length, 1);
  assert.equal(state.removalChecks, 1);
  context.networkPreferencesRef.current = JSON.parse(JSON.stringify(state.savedPreferences['wallet-a']));
  await context.syncAssetCatalogOnce();
  assert.equal(state.assets.find((row) => row.slug === 'polygon').removed, true);
  assert.equal(state.assets.filter((row) => !row.hidden && !row.removed).some((row) => row.slug === 'polygon'), false);
});

mobileTest('removed default networks can be restored with name/logo settings intact', async () => {
  const { state, context } = catalogHarness();
  context.networkPreferencesRef.current = { polygon: { appearance: normalizeNetworkAppearance({ name: 'My Polygon', logoUrl: 'https://images.example/my.png' }) } };
  context.publishNetworkCatalog(context.fallbackAssetNetworks, 'wallet-a');
  await context.removeNetworkDefinition(state.assets.find((row) => row.slug === 'polygon'));
  await context.showNetworkDefinition(state.assets.find((row) => row.slug === 'polygon'));
  const restored = state.assets.find((row) => row.slug === 'polygon');
  assert.equal(restored.removed, false);
  assert.equal(restored.hidden, false);
  assert.equal(restored.name, 'My Polygon');
  assert.equal(restored.logoUrl, 'https://images.example/my.png');
  assert.equal(state.savedPreferences['wallet-a'].polygon.removed, false);
  assert.equal(state.removalChecks, 1);
});

mobileTest('default network removal is wallet scoped and does not affect another wallet', async () => {
  const { state, context } = catalogHarness();
  context.publishNetworkCatalog(context.fallbackAssetNetworks, 'wallet-a');
  await context.removeNetworkDefinition(state.assets.find((row) => row.slug === 'polygon'));
  context.applyActiveWallet({ id: 'b', address: 'wallet-b' }, []);
  assert.equal(state.assets.find((row) => row.slug === 'polygon').removed, false);
  assert.equal(state.assets.find((row) => row.slug === 'polygon').hidden, false);
  assert.equal(state.savedPreferences['wallet-b'], undefined);
});

mobileTest('pending transaction removal guard still protects default networks', async () => {
  const { state, context } = catalogHarness({ blockRemoval: true });
  context.publishNetworkCatalog(context.fallbackAssetNetworks, 'wallet-a');
  await assert.rejects(context.removeNetworkDefinition(state.assets.find((row) => row.slug === 'polygon')), /pending transaction/);
  assert.equal(state.savedPreferences['wallet-a'], undefined);
  assert.equal(state.assets.find((row) => row.slug === 'polygon').removed, false);
});

mobileTest('custom network removal still removes its definition and cannot be undone by catalog refresh', async () => {
  const { state, context } = catalogHarness();
  context.publishNetworkCatalog(context.fallbackAssetNetworks, 'wallet-a');
  await context.removeNetworkDefinition(state.assets.find((row) => row.chainId === 42161));
  assert.equal(context.customNetworksRef.current.length, 0);
  assert.equal(state.savedCustomNetworks.length, 0);
  assert.equal(state.assets.some((row) => row.chainId === 42161), false);
  await context.syncAssetCatalogOnce();
  assert.equal(state.assets.some((row) => row.chainId === 42161), false);
  assert.equal(state.assets.some((row) => row.slug === 'polygon'), true);
});

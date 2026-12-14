const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { formatUnits } = require('ethers');
const createAssetService = require('../rexlink-service/services/asset-service');

const walletRoot = path.resolve(__dirname, '../rex-wallet');
const mobileAvailable = fs.existsSync(path.join(walletRoot, 'src/app/RexSignerApp.js'));
const mobileTest = (name, work) => test(name, { skip: !mobileAvailable }, work);
const sources = new Map();
function functionsFrom(relativeFile) {
  if (sources.has(relativeFile)) return sources.get(relativeFile);
  const source = fs.readFileSync(path.resolve(__dirname, '..', relativeFile), 'utf8');
  const parser = require(path.join(walletRoot, 'node_modules/@babel/parser'));
  const ast = parser.parse(source, { sourceType: 'unambiguous', plugins: ['jsx'] });
  const functions = {};
  function visit(node) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'FunctionDeclaration') functions[node.id.name] = source.slice(node.start, node.end);
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === 'object') visit(value);
    }
  }
  visit(ast);
  sources.set(relativeFile, functions);
  return functions;
}
function appFunction(name, context) {
  return vm.runInNewContext(`(${functionsFrom('rex-wallet/src/app/RexSignerApp.js')[name]})`, context);
}

const walletAddress = '0x0000000000000000000000000000000000000001';
const network = { slug: 'polygon', name: 'Polygon', chainId: 137, nativeSymbol: 'POL', tokens: [] };

mobileTest('Activity keys remain unique without provider IDs and stable across refresh/reordering', () => {
  const functions = functionsFrom('rex-wallet/src/app/walletLogic.js');
  const names = ['activityAssetSymbol', 'activityCanonicalKey', 'activityCardScore', 'activitySourceRank', 'preferredActivityCard', 'dedupeActivityCards'];
  const context = {};
  vm.createContext(context);
  vm.runInContext(names.map((name) => functions[name]).join('\n'), context);
  const rows = [
    { hash: '0xabc', networkSlug: 'polygon', tokenSymbol: 'POL' },
    { hash: '0xdef', networkSlug: 'polygon', tokenSymbol: 'POL' },
    { hash: '0xabc', networkSlug: 'base', tokenSymbol: 'ETH' },
    { hash: '0xabc', networkSlug: 'polygon', tokenSymbol: 'USDT', contractAddress: walletAddress },
    { id: 'pending-1', type: 'approval' },
  ];
  const cards = context.dedupeActivityCards(rows);
  assert.equal(cards.length, rows.length);
  assert.equal(cards.every((card) => typeof card.renderKey === 'string' && card.renderKey.length > 0), true);
  assert.equal(new Set(cards.map((card) => card.renderKey)).size, rows.length);
  const refreshed = context.dedupeActivityCards([...rows].reverse().map((row) => row.hash ? { ...row, id: 'same-provider-id' } : row));
  assert.deepEqual(Array.from(cards, (card) => card.renderKey).sort(), Array.from(refreshed, (card) => card.renderKey).sort());
  assert.equal(context.dedupeActivityCards([...rows, { ...rows[0], id: 'another-provider-id' }]).length, rows.length);
});

test('Node history endpoint supplies the success status expected by mobile', async () => {
  const rows = [{ hash: '0xabc', rawAmount: '1000000000000000000' }];
  let payload;
  const service = createAssetService({ config: { network }, providers: { fetchExternalHistory: async () => rows },
    jsonOk: (_res, data) => { payload = data; } });
  await service.externalHistory({ query: { wallet_address: walletAddress, network_slug: 'polygon' } }, {});
  assert.equal(payload.status, 'ok');
  assert.equal(payload.history, rows);
});

function syncHarness(response) {
  const merged = [], saved = [];
  const context = {
    activityAddress: walletAddress, storedWalletAddress: walletAddress, assetNetworks: [network],
    isValidEvmAddress: () => true, isEvmNetwork: () => true,
    externalHistorySyncInFlightRef: { current: new Set() },
    externalHistoryMergeQueueRef: { current: Promise.resolve() },
    loadWalletExternalHistorySync: async () => ({ fetchDate: '2026-01-01', fetchCount: 0 }),
    externalHistorySyncAllowed: () => true, todayKey: () => '2026-01-02',
    fetchExternalHistoryWithFallback: async () => {
      if (response instanceof Error) throw response;
      return response;
    },
    mergeExternalWalletHistory: async (items) => { merged.push(...items); },
    saveWalletExternalHistorySync: async (_wallet, meta) => { saved.push(meta); },
  };
  return { sync: appFunction('syncExternalWalletHistory', context), context, merged, saved };
}

mobileTest('legacy Node history rows without status are merged rather than silently discarded', async () => {
  const row = { hash: '0xabc', value: '1000000000000000000' };
  const { sync, merged, saved } = syncHarness({ data: { success: true }, items: [row] });
  assert.equal(await sync({ force: true, reason: 'activity' }), true);
  assert.equal(merged.length, 1);
  assert.equal(saved[0].lastStatus, 'ok');
});

mobileTest('failed history providers do not count as successful empty history or consume daily quota', async () => {
  for (const response of [{ data: { status: 'rate_limited' }, items: [] }, { data: { success: true }, items: [] }, new Error('offline')]) {
    const { sync, merged, saved } = syncHarness(response);
    assert.equal(await sync({ force: true, reason: 'activity' }), false);
    assert.equal(merged.length, 0);
    assert.equal(saved[0].fetchCount, 0);
    assert.notEqual(saved[0].lastStatus, 'ok');
  }
});

mobileTest('a verified empty history response remains a successful sync', async () => {
  const { sync, saved } = syncHarness({ data: { status: 'ok' }, items: [] });
  assert.equal(await sync({ force: true, reason: 'activity' }), true);
  assert.equal(saved[0].fetchCount, 1);
});

mobileTest('history fallback normalizes legacy API success before returning rows', async () => {
  const context = {
    apiRoot: 'https://coinrex.test', apiBaseUrlCandidates: [], sessionToken: '',
    uniqueApiRoots: () => ['https://coinrex.test'],
    fetchExternalHistoryFromExplorer: async () => { throw new Error('HTTP 403'); },
    fetchWithTimeout: async (_url, _options, timeoutMs) => {
      // PHP may perform two sequential explorer calls with seven-second limits.
      if (timeoutMs < 15000) throw new Error('Backend history timed out');
      return { ok: true, headers: { get: () => 'application/json' },
        json: async () => ({ success: true, history: [{ hash: '0xabc' }] }) };
    },
    saveApiBaseUrl: async () => {}, isInactiveSignerSessionError: () => false,
  };
  const result = await appFunction('fetchExternalHistoryWithFallback', context)(walletAddress, network);
  assert.equal(result.data.status, 'ok');
  assert.equal(result.items.length, 1);
});

mobileTest('unavailable API and explorer surface failure without inventing empty successful history', async () => {
  const context = {
    apiRoot: 'https://coinrex.test', apiBaseUrlCandidates: [], sessionToken: '',
    uniqueApiRoots: () => ['https://coinrex.test'],
    fetchExternalHistoryFromExplorer: async () => { throw new Error('HTTP 403'); },
    fetchWithTimeout: async () => ({ ok: false, status: 503 }),
    isInactiveSignerSessionError: () => false,
  };
  await assert.rejects(appFunction('fetchExternalHistoryWithFallback', context)(walletAddress, network), /503/);
});

mobileTest('raw native and ERC20 explorer values retain their correct decimal amounts', () => {
  const functions = functionsFrom('rex-wallet/src/app/walletLogic.js');
  const context = { formatUnits, tokenContractAddress: (token) => token.contractAddress || '',
    tokenDisplayDecimals: (token) => token.decimals, normalizeTokenDecimals: (value) => Number(value ?? 18) };
  vm.createContext(context);
  vm.runInContext(functions.formatTokenBalance + '\n' + functions.normalizeExternalHistoryAmount, context);
  const native = context.normalizeExternalHistoryAmount({ value: '2500000000000000000', tokenDecimals: 18 }, network, 'POL');
  assert.equal(native.amountText, '2.5');
  const token = context.normalizeExternalHistoryAmount({ rawAmount: '1500000', tokenDecimals: 6, contractAddress: walletAddress }, network, 'USDT');
  assert.equal(token.amountText, '1.5');
});

mobileTest('server explorer rows preserve contract identity and raw amounts; provider errors reject', async () => {
  const factoryFunctions = functionsFrom('rexlink-service/services/provider-factory.js');
  const context = { process: { env: {} }, URLSearchParams, networkMeta: new Map(),
    explorerApiForSlug: () => ({ url: 'https://explorer.test/api', chainId: 137 }),
    requestJson: async (url) => ({ result: [{ hash: url.includes('tokentx') ? '0xtoken' : '0xnative',
      timeStamp: String(Math.floor(Date.now() / 1000)), value: '1500000',
      contractAddress: walletAddress, tokenSymbol: 'USDT', tokenDecimal: '6' }] }),
  };
  const fetchHistory = vm.runInNewContext(`(${factoryFunctions.fetchExternalHistory})`, context);
  const rows = await fetchHistory('polygon', walletAddress);
  const token = rows.find((row) => row.type === 'token');
  assert.equal(token.contractAddress, walletAddress);
  assert.equal(token.rawAmount, '1500000');
  assert.equal(token.tokenDecimals, '6');
  context.requestJson = async () => ({ status: '0', result: 'Missing API key' });
  await assert.rejects(fetchHistory('polygon', walletAddress), /unavailable/);
});

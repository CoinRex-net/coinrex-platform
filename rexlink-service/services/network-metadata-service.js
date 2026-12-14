const fs = require('node:fs/promises');
const path = require('node:path');

// Requests are built from numeric Chain IDs and validated icon identifiers only.
// Never fetch RPC URLs or arbitrary image URLs supplied by a client on this server.
function createNetworkMetadataService({ config, jsonOk, jsonError, fetcher = fetch }) {
  const cache = new Map();
  const inFlight = new Map();
  const RAW = 'https://raw.githubusercontent.com/ethereum-lists/chains/master/_data';
  async function json(url) {
    const response = await fetcher(url, { signal: AbortSignal.timeout(3500), redirect: 'error' });
    if (!response.ok) throw new Error('Metadata source unavailable.');
    const text = await response.text();
    if (text.length > 100000) throw new Error('Metadata response is too large.');
    return JSON.parse(text);
  }
  function safeImage(url) {
    if (/^ipfs:\/\/[a-z0-9]+(?:\/[a-z0-9._/-]+)?$/i.test(url)) return `https://ipfs.io/ipfs/${url.slice(7)}`;
    try {
      const parsed = new URL(url);
      return parsed.protocol === 'https:' && !parsed.username && !parsed.password ? parsed.toString() : null;
    } catch (_) { return null; }
  }
  async function resolve(chainId) {
    let own = null;
    try {
      const registry = JSON.parse(await fs.readFile(path.join(config.rootDir, 'assets/network-logos/registry.json'), 'utf8'));
      own = registry.networks?.[String(chainId)] || null;
    } catch (_) { /* The external sources still work when no registry is deployed. */ }
    const results = await Promise.allSettled([
      json(`${RAW}/chains/eip155-${chainId}.json`),
      json(`https://chainid.network/chains/eip155-${chainId}.json`),
    ]);
    const external = results.filter((result) => result.status === 'fulfilled')
      .map((result) => result.value).find((record) => Number(record.chainId) === chainId);
    const record = own || external;
    if (!record) return { chainId, found: false, logoCandidates: [], source: 'manual' };
    const logos = [];
    if (own?.logoPath && /^eip155\/\d+\/[a-z0-9._-]+\.(png|webp|jpg)$/i.test(own.logoPath)) {
      logos.push(`${config.phpBaseUrl}/assets/network-logos/${own.logoPath}`);
    }
    if (external?.icon && /^[a-z0-9._-]{1,80}$/i.test(external.icon)) {
      try {
        const icons = await json(`${RAW}/icons/${external.icon}.json`);
        for (const icon of Array.isArray(icons) ? icons : []) {
          if (icon.format && !['png', 'jpg', 'jpeg', 'webp'].includes(String(icon.format).toLowerCase())) continue;
          const url = safeImage(String(icon.url || ''));
          if (url) logos.push(url);
        }
      } catch (_) { /* Missing logos do not prevent manual network creation. */ }
    }
    // Independent real-image repository. Never guess a brand using a user-entered name.
    const trustWalletChains = { 1: 'ethereum', 10: 'optimism', 56: 'smartchain', 137: 'polygon', 8453: 'base', 42161: 'arbitrum', 43114: 'avalanchec' };
    if (trustWalletChains[chainId]) logos.push(`https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/${trustWalletChains[chainId]}/info/logo.png`);
    for (const url of [...logos]) {
      if (url.startsWith('https://ipfs.io/ipfs/')) logos.push(url.replace('https://ipfs.io/ipfs/', 'https://dweb.link/ipfs/'));
    }
    return { found: true, chainId, name: String(record.name || '').slice(0, 80),
      nativeSymbol: record.nativeCurrency?.symbol || record.nativeSymbol || '',
      nativeDecimals: record.nativeCurrency?.decimals ?? record.nativeDecimals ?? 18,
      explorerUrl: record.explorers?.find((item) => /^https:\/\//.test(item.url))?.url || record.explorerUrl || '',
      rpcUrls: (record.rpc || []).filter((url) => /^https:\/\//.test(url) && !url.includes('${')).slice(0, 6),
      environment: record.testnet || record.faucets?.length || /testnet|sepolia|amoy/i.test(record.name || '') ? 'testnet' : 'mainnet',
      logoCandidates: [...new Set(logos)].slice(0, 6),
      source: own ? 'rexlink-registry' : 'ethereum-lists/chains',
    };
  }
  async function metadata(req, res) {
    const raw = String(req.query.chain_id || '');
    const chainId = Number(raw);
    if (!/^\d{1,16}$/.test(raw) || !Number.isSafeInteger(chainId) || chainId <= 0) return jsonError(res, 422, 'A valid Chain ID is required.');
    const cached = cache.get(chainId);
    if (cached && cached.expires > Date.now()) return jsonOk(res, { metadata: cached.value });
    if (!inFlight.has(chainId)) {
      if (inFlight.size >= 8) return jsonError(res, 429, 'Metadata service is busy. Try again shortly.');
      inFlight.set(chainId, resolve(chainId).finally(() => inFlight.delete(chainId)));
    }
    const value = await inFlight.get(chainId);
    if (cache.size >= 500) cache.delete(cache.keys().next().value);
    cache.set(chainId, { value, expires: Date.now() + (value.found ? 3600000 : 60000) });
    return jsonOk(res, { metadata: value });
  }
  return { metadata };
}
module.exports = createNetworkMetadataService;

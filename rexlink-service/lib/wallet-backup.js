const { getAddress } = require('ethers');

function invalid(message) { const error = new Error(message); error.status = 422; throw error; }
function httpsUrl(value, optional = false) {
  if (!value && optional) return '';
  let url;
  try { url = new URL(String(value)); } catch (_) { return invalid('Invalid backup URL.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.hash) invalid('Cloud backup supports HTTPS URLs without credentials only.');
  return url.toString();
}
function logo(value) {
  if (!value) return null;
  if (/^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(value) && value.length <= 180000) return value;
  if (String(value).length > 2048) invalid('Logo URL is too long.');
  return httpsUrl(value);
}

// Strict whitelist: reject secrets/unknown fields instead of storing arbitrary wallet objects.
function keys(value, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('Invalid backup record.');
  if (Object.keys(value).some((key) => !allowed.includes(key))) invalid('Backup contains unsupported fields. Wallet secrets cannot be uploaded.');
}
function cleanBackup(input) {
  keys(input, ['schemaVersion', 'networks', 'tokens', 'preferences']);
  if (input.schemaVersion !== 1 || !Array.isArray(input.networks) || input.networks.length > 50 || !Array.isArray(input.tokens) || input.tokens.length > 250) invalid('Unsupported backup format or size.');
  const seen = new Set();
  const networks = input.networks.map((network) => {
    keys(network, ['chainId', 'name', 'nativeSymbol', 'nativeDecimals', 'rpcUrl', 'explorerUrl', 'environment', 'logoUrl', 'logoCandidates', 'metadataSource']);
    const chainId = Number(network.chainId);
    if (!Number.isSafeInteger(chainId) || chainId <= 0 || seen.has(chainId)) invalid('Invalid or duplicate Chain ID.');
    seen.add(chainId);
    const name = String(network.name || '').trim();
    const nativeSymbol = String(network.nativeSymbol || '').trim();
    if (!name || name.length > 80 || !/^[a-z0-9][a-z0-9 ._-]{0,15}$/i.test(nativeSymbol) || Number(network.nativeDecimals ?? 18) !== 18) invalid('Invalid network metadata.');
    return { chainId, name, nativeSymbol, nativeDecimals: 18, rpcUrl: httpsUrl(network.rpcUrl),
      explorerUrl: httpsUrl(network.explorerUrl, true), environment: network.environment === 'testnet' ? 'testnet' : 'mainnet',
      logoUrl: logo(network.logoUrl), logoCandidates: (Array.isArray(network.logoCandidates) ? network.logoCandidates : []).slice(0, 6).map(logo),
      metadataSource: String(network.metadataSource || 'manual').slice(0, 120) };
  });
  const tokens = input.tokens.map((token) => {
    keys(token, ['chainId', 'contractAddress', 'hidden', 'pinned']);
    const chainId = Number(token.chainId);
    if (!Number.isSafeInteger(chainId) || chainId <= 0) invalid('Invalid token chain.');
    let contractAddress;
    try { contractAddress = getAddress(token.contractAddress).toLowerCase(); } catch (_) { invalid('Invalid token contract address.'); }
    return { chainId, contractAddress, hidden: Boolean(token.hidden), pinned: Boolean(token.pinned) };
  });
  keys(input.preferences || {}, ['hiddenChainIds']);
  const hiddenChainIds = input.preferences?.hiddenChainIds || [];
  if (!Array.isArray(hiddenChainIds) || hiddenChainIds.length > 100 || hiddenChainIds.some((id) => !Number.isSafeInteger(id) || id <= 0)) invalid('Invalid network preferences.');
  return { schemaVersion: 1, networks, tokens, preferences: { hiddenChainIds: [...new Set(hiddenChainIds)] } };
}
module.exports = { cleanBackup };

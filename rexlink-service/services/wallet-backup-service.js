const { cleanBackup } = require('../lib/wallet-backup');
const { getAddress } = require('ethers');

function createWalletBackupService({ db, auth, jsonOk, jsonError }) {
  async function actorFor(req) {
    // Bearer only: browser cookies cannot mutate a mobile backup through CSRF.
    if (!/^Bearer\s+\S+$/i.test(String(req.headers.authorization || ''))) {
      const error = new Error('Pair RexLink with CoinRex before using Cloud Storage.'); error.status = 401; throw error;
    }
    const actor = await auth.requireUserActor(req, { signerOnly: true });
    let wallet;
    try { wallet = getAddress(String(req.body?.wallet_address || req.query?.wallet_address || '')).toLowerCase(); }
    catch (_) { const error = new Error('A valid wallet address is required.'); error.status = 422; throw error; }
    if (wallet !== String(actor.session?.wallet_address || '').toLowerCase() || actor.session?.app_id !== 'coinrex') {
      const error = new Error('Pair this wallet with CoinRex to access its backup.'); error.status = 403; throw error;
    }
    const user = await db.one('SELECT id, status, security_suspended FROM users WHERE id = ? LIMIT 1', [actor.user_id]);
    if (!user || user.status !== 'active' || Number(user.security_suspended) === 1) {
      const error = new Error('Account access is unavailable.'); error.status = 403; throw error;
    }
    return { userId: actor.user_id, wallet };
  }
  async function read(req, res) {
    const { userId, wallet } = await actorFor(req);
    const row = await db.one('SELECT revision, payload_json, updated_at FROM rexlink_wallet_backups WHERE user_id = ? AND wallet_address = ?', [userId, wallet]);
    return jsonOk(res, { backup: row ? JSON.parse(row.payload_json) : null, revision: Number(row?.revision || 0), updated_at: row?.updated_at || null });
  }
  async function write(req, res) {
    const { userId, wallet } = await actorFor(req);
    const backup = cleanBackup(req.body.backup);
    const serialized = JSON.stringify(backup);
    if (Buffer.byteLength(serialized) > 384000) return jsonError(res, 413, 'Backup is too large.');
    const revision = Number(req.body.revision);
    if (!Number.isSafeInteger(revision) || revision < 0) return jsonError(res, 422, 'Read the current backup revision before saving.');
    if (revision === 0) {
      try {
        await db.query('INSERT INTO rexlink_wallet_backups (user_id, wallet_address, revision, payload_json) VALUES (?, ?, 1, ?)', [userId, wallet, serialized]);
      } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') return jsonError(res, 409, 'Cloud backup changed. Reload its status before saving.');
        throw error;
      }
    } else {
      const result = await db.query('UPDATE rexlink_wallet_backups SET payload_json = ?, revision = revision + 1 WHERE user_id = ? AND wallet_address = ? AND revision = ?', [serialized, userId, wallet, revision]);
      if (!result.affectedRows) return jsonError(res, 409, 'Cloud backup changed. Reload its status before saving.');
    }
    return jsonOk(res, { revision: revision + 1, message: 'Cloud backup saved.' });
  }
  return { read, write };
}
module.exports = createWalletBackupService;

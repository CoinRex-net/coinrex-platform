'use strict';

// Production startup only validates. Schema updates require a separate reviewed step.
const required = {
  rex_signer_apps: ['app_id', 'app_name', 'app_url', 'is_active'],
  rex_signer_pairing_codes: ['poll_token_hash', 'app_id', 'network_scope', 'requested_networks_json'],
  rex_signer_sessions: ['app_id', 'session_token_hash', 'status', 'expires_at'],
  rex_signer_approval_requests: ['app_id', 'chain_id', 'tx_status', 'tx_submitted_at', 'tx_confirmed_at', 'tx_failed_at', 'last_chain_checked_at', 'confirmation_attempts', 'chain_receipt_json', 'idempotency_key'],
};

module.exports = async function validateSchema(db) {
  const rows = await db.query('SELECT TABLE_NAME AS table_name,COLUMN_NAME AS column_name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE()');
  const columns = new Set(rows.map(row => `${row.table_name}.${row.column_name}`));
  const missing = Object.entries(required).flatMap(([table, names]) => names.filter(name => !columns.has(`${table}.${name}`)).map(name => `${table}.${name}`));
  if (missing.length) throw new Error(`Database schema requires a reviewed update: ${missing.join(', ')}`);
};
module.exports.required = required;

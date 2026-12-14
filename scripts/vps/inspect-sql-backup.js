'use strict';

// Read-only metadata inspection. Never print SQL statements or row values.
const fs = require('node:fs');
const readline = require('node:readline');
const crypto = require('node:crypto');

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error('Usage: node scripts/vps/inspect-sql-backup.js <dump.sql>');
  const stat = fs.statSync(file);
  if (!stat.isFile()) throw new Error('Expected a regular SQL file');
  const hash = crypto.createHash('sha256');
  const input = fs.createReadStream(file);
  input.on('data', chunk => hash.update(chunk));
  const tables = new Set();
  const collations = new Set();
  const engines = new Set();
  const counts = Object.fromEntries([
    'createDatabase', 'useDatabase', 'dropStatements', 'insertStatements',
    'gtidPurged', 'globalSettings', 'definers', 'views', 'triggers',
    'routines', 'events', 'mysql0900', 'encryptedTables', 'tablespaces',
    'jsonColumns', 'generatedColumns', 'mysqlVersionComments',
  ].map(key => [key, 0]));
  const lines = readline.createInterface({ input, crlfDelay: Infinity });
  let sourceServerVersion = null;
  for await (const line of lines) {
    const version = line.match(/^--\s*Server version\s*:?\s+([0-9][0-9A-Za-z.+_-]*)/i);
    if (version) sourceServerVersion = version[1];
    const table = line.match(/^CREATE TABLE(?: IF NOT EXISTS)?\s+`([A-Za-z0-9_]+)`/i);
    if (table) tables.add(table[1]);
    // Row values can contain SQL-looking strings. Inspect DDL/settings only.
    if (/^\s*(?:INSERT|REPLACE)\s+INTO\b/i.test(line)) {
      counts.insertStatements++;
      continue;
    }
    for (const match of line.matchAll(/\bCOLLATE(?:\s*=\s*|\s+)([A-Za-z0-9_]+)/gi)) collations.add(match[1]);
    for (const match of line.matchAll(/\bENGINE\s*=\s*([A-Za-z0-9_]+)/gi)) engines.add(match[1]);
    const patterns = {
      createDatabase: /^\s*CREATE DATABASE\b/i,
      useDatabase: /^\s*USE\s+/i,
      dropStatements: /^\s*DROP\s+/i,
      gtidPurged: /\bGTID_PURGED\b/i,
      globalSettings: /SET\s+@@GLOBAL\b/i,
      definers: /\bDEFINER\s*=/i,
      views: /\bCREATE\b.*\bVIEW\b/i,
      triggers: /\bTRIGGER\b/i,
      routines: /\bCREATE\b.*\b(?:PROCEDURE|FUNCTION)\b/i,
      events: /\bCREATE\b.*\bEVENT\b/i,
      mysql0900: /\butf8mb4_0900_[A-Za-z0-9_]+\b/i,
      encryptedTables: /\bENCRYPTION\s*=/i,
      tablespaces: /\bTABLESPACE\b/i,
      jsonColumns: /^\s*`[^`]+`\s+json\b/i,
      generatedColumns: /\bGENERATED ALWAYS\b/i,
      mysqlVersionComments: /\/\*![0-9]{5,6}/,
    };
    for (const [key, regex] of Object.entries(patterns)) if (regex.test(line)) counts[key]++;
  }
  console.log(JSON.stringify({
    bytes: stat.size, sha256: hash.digest('hex'), sourceServerVersion,
    tableCount: tables.size, tables: [...tables].sort(),
    collations: [...collations].sort(), engines: [...engines].sort(), counts,
    limitation: 'Static inventory only; no SQL executed. A private MariaDB rehearsal is required.',
  }, null, 2));
}

main().catch(() => { console.error('Backup inspection failed; no SQL content disclosed.'); process.exitCode = 1; });

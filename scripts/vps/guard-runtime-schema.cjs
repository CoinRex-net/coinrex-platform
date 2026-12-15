'use strict';
// Add an explicit opt-out for legacy request-time schema initialization.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = process.argv[2] || process.cwd();
const backup = process.argv[3];
if (!backup) throw new Error('An original-source backup directory is required');
const files = execFileSync('git', ['ls-files', '-z', '--', '*.php'], {cwd:root,encoding:'utf8'}).split('\0').filter(Boolean);
const changed = [];
for (const file of files) {
  const target = path.join(root,file);
  if (!fs.existsSync(target)) continue;
  const original = fs.readFileSync(target,'utf8');
  const updated = original.replace(/function\s+((?:ensure[A-Za-z0-9_]*Schema|[A-Za-z0-9_]+EnsureSchema))\s*\([^)]*\)\s*(?::\s*(bool|void))?\s*\{/g, (match, name, type, offset) => {
    if (original.slice(offset+match.length,offset+match.length+280).includes('COINREX_AUTO_SCHEMA')) return match;
    return match+"\n    // Restored schemas are managed separately from application requests.\n    if (strtolower((string) getenv('COINREX_AUTO_SCHEMA')) === 'false') { "+(type==='void'?'return;':'return true;')+" }\n";
  });
  if (updated===original) continue;
  const save=path.join(backup,file);fs.mkdirSync(path.dirname(save),{recursive:true});
  if (!fs.existsSync(save)) fs.writeFileSync(save,original);
  fs.writeFileSync(target,updated);changed.push(file);
}
const bootstrap='api/rex-signer/_bootstrap.php';
const target=path.join(root,bootstrap);
let text=fs.readFileSync(target,'utf8');
text=text.replace(/function rexSignerExpireOldRows\([^)]*\)\s*\{/, (match, offset) => {
  if (text.slice(offset+match.length,offset+match.length+200).includes('COINREX_BACKGROUND_TASKS')) return match;
  return match+"\n    if (strtolower((string) getenv('COINREX_BACKGROUND_TASKS')) === 'false') { return; }\n";
});
if (text!==fs.readFileSync(target,'utf8')) {
  fs.writeFileSync(target,text);if(!changed.includes(bootstrap))changed.push(bootstrap);
}
console.log(JSON.stringify(changed));

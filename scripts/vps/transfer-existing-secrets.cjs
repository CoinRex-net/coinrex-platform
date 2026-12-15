'use strict';
// Explicitly authorized reuse of existing production secrets. No secret output.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const allowed = /^COINREX_(?:CSRF_KEY|ENCRYPTION_KEY|REALTIME_SECRET|SMTP_[A-Z_]+|MAIL_[A-Z_]+)$/;
const smtpOnly = process.argv.includes('--smtp-only');
const sourceArg = process.argv.slice(2).find(value => !value.startsWith('--'));
const values = {};
for (const name of (sourceArg ? [sourceArg] : ['.env', '.env.local'])) {
  if (!fs.existsSync(name)) continue;
  for (const line of fs.readFileSync(name, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z][A-Z0-9_]*)\s*=\s*(.*)$/);
    if (!m || !allowed.test(m[1]) || m[1] in values) continue;
    if (smtpOnly && !/^COINREX_(?:SMTP_|MAIL_)/.test(m[1])) continue;
    let value = m[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (value) values[m[1]] = value;
  }
}
let placeholders = false;
for (const name of (smtpOnly ? [] : ['COINREX_CSRF_KEY', 'COINREX_ENCRYPTION_KEY', 'COINREX_REALTIME_SECRET'])) {
  if (!values[name]) throw new Error('Required existing secret missing: ' + name);
  const placeholder = /^(?:change-this|replace-with|your-)/i.test(values[name]);
  placeholders ||= placeholder;
  console.log(name + ': ' + (placeholder ? 'placeholder detected; production activation blocked' : 'present'));
}
if (process.argv.includes('--inspect')) process.exit(0);
if (placeholders) { console.error('Placeholder guard: supply a protected file with actual production keys. Nothing transferred.'); process.exit(2); }
const receiver = `import sys,json,os,pwd,pathlib
os.umask(0o077)
data=json.load(sys.stdin)
target=pathlib.Path('/home/coinrex/shared')
target.mkdir(mode=0o700,parents=True,exist_ok=True)
user=pwd.getpwnam('coinrex')
os.chown(target,user.pw_uid,user.pw_gid)
dest=target/'${smtpOnly ? 'smtp-settings.json' : 'preserved-secrets.json'}'
if dest.exists(): raise SystemExit('Existing secret bundle retained; refusing overwrite')
dest.write_text(json.dumps(data))
os.chmod(dest,0o600)
os.chown(dest,user.pw_uid,user.pw_gid)
print('Existing production secrets transferred privately; values withheld.')`;
const quote = value => "'" + value.replace(/'/g, "'\\''") + "'";
const result = spawnSync('ssh', ['-o','BatchMode=yes','-o','IdentitiesOnly=yes','-o','StrictHostKeyChecking=yes','-i',path.join(os.homedir(),'.ssh','coinrex_vps'),'root@135.126.197.205','python3 -c '+quote(receiver)], { input: JSON.stringify(values), encoding:'utf8' });
if (result.status !== 0) { console.error('Secret transfer failed; diagnostic output withheld.'); process.exit(1); }
console.log(result.stdout.trim());
console.log('SMTP credentials present: '+Boolean(values.COINREX_SMTP_USERNAME && values.COINREX_SMTP_PASSWORD));

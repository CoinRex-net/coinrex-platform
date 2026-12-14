// Unified release scope + clean archive verification; no commit/push/deployment.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto');
const root=process.cwd();
const files=fs.readFileSync('deployments/release/files.txt','utf8').trim().split(/\r?\n/);
const deletions=fs.readFileSync('deployments/release/deletions.txt','utf8').trim().split(/\r?\n/);
const fail=message=>{throw Error(message);};
const forbidden=f=>/(^|\/)(?:\.env(?:\..*)?|\.tmp|\.codex|\.continue|\.ssh|\.npmrc|\.pypirc|id_rsa|id_ed25519|node_modules|vendor|__pycache__|backups)(\/|$)|\.(?:apk|aab|log|bak|pem|key|p12|pfx|jks|keystore|zip|tar|gz|pyc)$/i.test(f)&&!f.endsWith('.env.example');
const patterns=[/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,/\b(?:ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,}|AKIA[A-Z0-9]{16}|sk-(?:proj-)?[A-Za-z0-9_-]{32,})\b/,/https?:\/\/[^\s/@:]+:[^\s/@]{6,}@/,/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/];
function inspect(list,base=root){for(const f of list){if(forbidden(f)||(/\.sql$/i.test(f)&&!f.startsWith('database/migrations/')))fail('Forbidden release path: '+f);const p=path.join(base,f);if(!fs.existsSync(p))fail('Missing release source: '+f);const b=fs.readFileSync(p);if(b.includes(0))continue;const text=b.toString();for(let i=0;i<patterns.length;i++){if(!patterns[i].test(text))continue;
 // Only credential-URL rejection fixtures on reserved, non-routable example
 // domains are exempt. Provider tokens/private keys/JWTs remain forbidden.
 if(i===2&&/^tests?\//.test(f)){const urls=text.match(/https?:\/\/[^\s/@:]+:[^\s/@]{6,}@[^'"\s<>]+/g)||[];if(urls.length&&urls.every(raw=>{try{const h=new URL(raw).hostname;return /\.(?:invalid|test|example)$/.test(h)||/^(?:example\.(?:com|net|org))$/.test(h);}catch{return false;}}))continue;}
 fail('Possible secret in '+f+'; value withheld');}}}
function closure(base=root){const seen=new Set();function visit(file){file=path.normalize(file);if(seen.has(file))return;seen.add(file);const source=fs.readFileSync(path.join(base,file),'utf8');for(const match of source.matchAll(/require\(\s*['"](\.[^'"]+)['"]\s*\)/g)){const p=path.join(path.dirname(file),match[1]);const target=[p,p+'.js',path.join(p,'index.js')].find(f=>fs.existsSync(path.join(base,f))&&fs.statSync(path.join(base,f)).isFile());if(!target)fail('Missing local Node dependency required by '+file);visit(target);}}visit('rexlink-service/server.js');visit('realtime/server.js');return seen.size;}
function invariants(base=root){
 const read=f=>fs.readFileSync(path.join(base,f),'utf8');
 for(const f of ['includes/functions/auth.php','includes/functions/feature_flags.php','includes/functions/levels.php','api/rex-signer/_bootstrap.php','wallet/includes/config.php','wallet/contact.php'])if(!read(f).includes('COINREX_AUTO_SCHEMA'))fail('Migration schema opt-out missing: '+f);
 for(const f of ['api/rex-signer/_configuration_proxy.php','api/rex-signer/network_metadata.php','api/rex-signer/wallet_backup.php','api/rex-signer/review_pairing_status.php'])if(!fs.existsSync(path.join(base,f)))fail('Required PHP bridge missing: '+f);
 const config=read('rexlink-service/config.js');if(!config.includes('autoMigrate: !production')||!config.includes("'127.0.0.1'")||!config.includes('claimsEnabled:'))fail('Node production controls missing');
 if(!read('rexlink-service/db.js').includes('if (!config.autoMigrate) return validateSchema'))fail('Production startup DDL guard missing');
 if(!read('realtime/server.js').includes('host: wsHost'))fail('WebSocket bind guard missing');
 if(!read('deployments/seo/security.nginx.conf').includes('presale|invest|investment'))fail('Disabled feature guard missing');
 const pkg=JSON.parse(read('package.json'));if(!pkg.dependencies.ethers||!pkg.dependencies.dotenv||!pkg.overrides.ethers.ws)fail('Production dependency fixes missing');
}
function walk(base,relative=''){return fs.readdirSync(path.join(base,relative),{withFileTypes:true}).flatMap(e=>{const p=relative?relative+'/'+e.name:e.name;if(e.isSymbolicLink())fail('Unexpected source archive link: '+p);return e.isDirectory()?walk(base,p):[p];});}
function git(args,env={}){try{return cp.execFileSync('git',['-c','core.safecrlf=false',...args],{env:{...process.env,...env},encoding:'utf8',maxBuffer:40*1024*1024});}catch{fail('Git review operation failed ('+args[0]+'); raw output withheld.');}}
const mode=process.argv[2];
if(mode==='--tree'){
 inspect(files.filter(f=>f!=='.cpanel.yml'));const all=walk(root).filter(f=>!f.startsWith('node_modules/')&&!f.startsWith('vendor/'));
 inspect(all);invariants();console.log(JSON.stringify({status:'PASS',mode,nodeModules:closure(),sourceFiles:all.length}));
}else if(mode==='--proposed'){
 inspect(files);invariants();closure();
 const out=path.resolve('.tmp/unified-release');fs.mkdirSync(out,{recursive:true});
 const index=path.join(out,'proposed.index');if(fs.existsSync(index))fs.unlinkSync(index);
 const env={GIT_INDEX_FILE:index};git(['read-tree','HEAD'],env);
 git(['add','--',...files],env);git(['rm','--cached','--ignore-unmatch','--',...deletions],env);
 const changed=git(['diff','--cached','--name-only','-z'],env).split('\0').filter(Boolean);
 for(const f of changed)if(!files.includes(f)&&!deletions.includes(f))fail('Unreviewed proposed change: '+f);
 git(['diff','--cached','--check'],env);
 const tree=git(['write-tree'],env).trim();const archive=path.join(out,'source.tar');
 git(['archive','--format=tar','--output='+archive,tree],env);
 // Never reuse an export that may have gained isolated test dependencies.
 const exportDir=path.join(out,'export-'+tree.slice(0,12)+'-'+Date.now().toString(36));
 fs.mkdirSync(exportDir);cp.execFileSync('tar',['-xf',archive,'-C',exportDir]);
 const all=walk(exportDir);inspect(all,exportDir);invariants(exportDir);const count=closure(exportDir);
 const manifests=files.map(file=>({file,sha256:crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')}));
 // Binary artifacts are deletions; retain their hashes/preservation record,
 // not hundreds of megabytes of deleted APK bytes in a textual review patch.
 fs.writeFileSync(path.join(out,'proposed-diff.patch'),git(['diff','--cached','--no-ext-diff'],env));
 const result={status:'PASS',tree,commitCreated:false,realIndexStaging:'Only separately authorized log/APK removals',exportDir,changed,deletions,nodeModules:count,sourceFiles:all.length,manifests};
 fs.writeFileSync(path.join(out,'review.json'),JSON.stringify(result,null,2));console.log(JSON.stringify({...result,manifests:undefined,changedCount:changed.length,changed:undefined},null,2));
}else if(mode==='--committed'){
 const tracked=git(['ls-files','-z']).split('\0').filter(Boolean);for(const f of files)if(!tracked.includes(f))fail('Required release file is not tracked: '+f);inspect(tracked);invariants();closure();
 for(const f of deletions)if(tracked.includes(f))fail('Runtime artifact is still tracked: '+f);
 console.log(JSON.stringify({status:'PASS',mode,trackedFiles:tracked.length}));
}else fail('Usage: node scripts/release-audit.cjs --proposed|--committed|--tree');

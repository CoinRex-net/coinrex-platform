// Read-only commit-scope/secret checks. Never stages, commits or prints values.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto');
const git=(...args)=>cp.execFileSync('git',['-c','core.safecrlf=false',...args],{encoding:'utf8',maxBuffer:40*1024*1024});
const split=s=>s.split('\0').filter(Boolean);
const allowed=new Set(fs.readFileSync('deployments/seo/commit-files.txt','utf8').split(/\r?\n/).filter(Boolean));
const staged=split(git('diff','--cached','--name-only','-z'));
const tracked=split(git('ls-files','-z'));
const changed=split(git('diff','--name-only','-z'));
const untracked=split(git('ls-files','--others','--exclude-standard','-z'));
const findings=[];
function scan(file,body,scope){
 const forbidden=/(?:^|\/)(?:\.env(?:\..*)?|\.tmp|\.codex|\.agents|\.continue|\.ssh|node_modules|vendor|cache|logs)(?:\/|$)|\.(?:pem|key|pfx|p12|bak|zip|tar|gz|log)$|(?:^|\/)(?:dump|backup)[^/]*\.sql$/i;
 if(forbidden.test(file)&&!file.endsWith('.env.example'))findings.push({file,scope,reason:'private/generated file path'});
 if(body.includes('\0'))return;
 body.split(/\r?\n/).forEach((line,i)=>{
  const checks=[['private key',/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],['provider token',/\b(?:ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,}|AKIA[0-9A-Z]{16}|sk-(?:proj-)?[A-Za-z0-9_-]{32,})\b/],['credential URL',/https?:\/\/[^\s/@:]+:[^\s/@]{6,}@/],['JWT-shaped value',/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/]];
  for(const [reason,re] of checks)if(re.test(line))findings.push({file,line:i+1,scope,reason});
 });
}
for(const file of allowed)if(fs.existsSync(file))scan(file,fs.readFileSync(file,'utf8'),'SEO worktree');
for(const file of staged){
 if(!allowed.has(file))findings.push({file,scope:'index',reason:'outside reviewed SEO allowlist; separate review required'});
 try{scan(file,git('show',':'+file),'index');}catch{findings.push({file,scope:'index',reason:'staged deletion requires separate review'});}
}
const baselineSensitive=tracked.filter(f=>/(?:^|\/)(?:\.env(?:\..*)?|\.codex|\.continue)(?:\/|$)|\.(?:pem|key|pfx|p12|bak|zip|tar|gz|log)$/i.test(f)&&!f.endsWith('.env.example'));
const candidateFindingCount=findings.length;
for(const file of tracked){
 if(allowed.has(file)||!fs.existsSync(file)||fs.statSync(file).size>2*1024*1024)continue;
 if(/\.(?:php|js|cjs|json|ya?ml|md|txt|sql|log|css)$|(?:^|\/)\.env(?:\.|$)/i.test(file))scan(file,fs.readFileSync(file,'utf8'),'existing tracked baseline');
}
const baselineFindings=findings.splice(candidateFindingCount);
const manifest=[...allowed].filter(f=>fs.existsSync(f)).map(file=>({file,sha256:crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')}));
const result={head:git('rev-parse','HEAD').trim(),staged,allowedSeoFiles:allowed.size,missingAllowedFiles:[...allowed].filter(f=>!fs.existsSync(f)),changedTracked:changed,untrackedCount:untracked.length,unrelatedChanged:changed.filter(f=>!allowed.has(f)),baselineSensitivePaths:baselineSensitive,baselineFindings,findings,manifest,notes:['Heuristic secret scan; not a proof of absence. No file values printed.','Existing tracked sensitive paths are separate baseline risks, not newly staged changes.','Migration fixes outside this allowlist require a separate explicit commit scope.']};
fs.mkdirSync('.tmp/seo-precommit',{recursive:true});fs.writeFileSync('.tmp/seo-precommit/commit-review.json',JSON.stringify(result,null,2));
console.log(JSON.stringify({head:result.head,stagedCount:staged.length,allowedSeoFiles:allowed.size,missingAllowedFiles:result.missingAllowedFiles,unrelatedChanged:result.unrelatedChanged,baselineSensitivePaths:baselineSensitive,findings},null,2));
if(findings.length||result.missingAllowedFiles.length||(process.argv.includes('--staged')&&staged.length===0)){if(!staged.length&&process.argv.includes('--staged'))console.error('NO-GO: index is empty; no commit contents to certify.');process.exitCode=1;}

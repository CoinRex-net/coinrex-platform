// Isolated Apache fixture: copies routing rules, never application/private files.
const fs=require('node:fs'),path=require('node:path');const {spawn,spawnSync}=require('node:child_process');
const out=path.resolve('.tmp/seo-20261214/apache');fs.mkdirSync(out,{recursive:true});
const root=out.replaceAll('\\','/');
function write(file,data){const p=path.join(out,'web',file);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,data);}
write('.htaccess',fs.readFileSync('.htaccess'));write('wallet/.htaccess',fs.readFileSync('wallet/.htaccess'));
for(const f of ['index.php','wallet/index.php','wallet/about.php','assets/app.js','includes/secret.php','config/secret.php','.tmp/backup.php','wallet/includes/secret.php','wallet/apk/test.apk','api/rex-signer/networks.php','api/rex-signer/api/v1/health.php'])write(f,'FIXTURE '+f);
write('robots.php','User-agent: *\nSitemap: https://coinrex.xyz/sitemap.xml');write('sitemap.php','<urlset/>');write('wallet/robots.txt',fs.readFileSync('wallet/robots.txt'));write('wallet/sitemap.xml',fs.readFileSync('wallet/sitemap.xml'));
const conf=`ServerRoot "C:/xampp/apache"
Listen 127.0.0.1:18984
ServerName main.local
PidFile "${root}/httpd.pid"
ErrorLog "${root}/error.log"
LoadModule authz_core_module modules/mod_authz_core.so
LoadModule alias_module modules/mod_alias.so
LoadModule dir_module modules/mod_dir.so
LoadModule rewrite_module modules/mod_rewrite.so
LoadModule headers_module modules/mod_headers.so
DocumentRoot "${root}/web"
<Directory "C:/">
AllowOverride None
Require all denied
</Directory>
<Directory "${root}/web">
AllowOverride All
Require all granted
</Directory>
<VirtualHost 127.0.0.1:18984>
ServerName main.local
DocumentRoot "${root}/web"
</VirtualHost>
<VirtualHost 127.0.0.1:18984>
ServerName wallet.local
DocumentRoot "${root}/web/wallet"
DirectoryIndex index.php
</VirtualHost>
`;
fs.writeFileSync(path.join(out,'httpd.conf'),conf);const args=['-f',path.join(out,'httpd.conf')];
const syntax=spawnSync('C:/xampp/apache/bin/httpd.exe',[...args,'-t'],{encoding:'utf8',windowsHide:true});if(syntax.status!==0)throw Error(syntax.stderr);console.log(syntax.stderr.trim());
const server=spawn('C:/xampp/apache/bin/httpd.exe',[...args,'-X'],{windowsHide:true,stdio:'ignore'});
(async()=>{let checks=0;try{
 const request=(host,url)=>{const r=spawnSync('curl.exe',['-sS','--max-time','5','-H','Host: '+host,'-w','\nHTTP_STATUS:%{http_code}','http://127.0.0.1:18984'+url],{encoding:'utf8',windowsHide:true});if(r.status!==0)throw Error(host+url+': '+r.stderr);const [text,status]=r.stdout.split('\nHTTP_STATUS:');return {text,status:Number(status)};};
 for(let i=0;i<40;i++){try{request('main.local','/');break;}catch{await new Promise(r=>setTimeout(r,100));}}
 for(const [host,url,status,body] of [
 ['main.local','/robots.txt',200,'User-agent'],['main.local','/sitemap.xml',200,'urlset'],['main.local','/missing-seo-page',404],['main.local','/assets/missing.js',404],['main.local','/includes/secret.php',404],['main.local','/config/secret.php',404],['main.local','/.tmp/backup.php',404],['main.local','/index.php',301],['wallet.local','/robots.txt',200,'wallet.coinrex.xyz/sitemap.xml'],['wallet.local','/sitemap.xml',200,'urlset'],['wallet.local','/index.php',301],['wallet.local','/missing-seo-page',404],['wallet.local','/includes/secret.php',403],['wallet.local','/apk/test.apk',403]]) {
  const r=request(host,url);const text=r.text;
  if(r.status!==status||(body&&!text.includes(body)))throw Error(`${host}${url}: ${r.status} expected ${status}: ${text.slice(0,120)}`);checks++;
 }
 const result=`PASS: Apache syntax and ${checks} isolated routing/security probes.`;console.log(result);fs.writeFileSync(path.join(out,'result.txt'),result);
}finally{server.kill();}})().catch(e=>{console.error(e.message, e.cause||'');process.exitCode=1;});

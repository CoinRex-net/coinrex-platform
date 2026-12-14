// Representative CloudPanel TLS-proxy/application topology over loopback HTTP.
// No production connections, credentials, real APK or application database.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {spawn,spawnSync}=require('node:child_process');
const out=path.resolve('.tmp/seo-precommit/nginx');fs.mkdirSync(out,{recursive:true});
for(const dir of ['logs','temp'])fs.mkdirSync(path.join(out,dir),{recursive:true});
const normalized=p=>p.replaceAll('\\','/');
const nginx=process.env.SEO_NGINX||path.resolve('.tmp/seo-precommit/tools/nginx-1.28.0/nginx.exe');
const php=process.env.SEO_PHP||(process.platform==='win32'?'C:/xampp/php/php.exe':'php8.4');
function file(p,s){const dest=path.join(out,p);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,s);}
for(const f of ['web/index.php','web/wallet/index.php','web/wallet/contact.php','web/wallet/download.php','web/assets/uploads/evil.php','web/includes/secret.php','web/.env','web/wallet/apk/test.apk','web/wallet/includes/secret.php','web/wallet/about.php','web/wallet/robots.txt','web/wallet/sitemap.xml'])file(f,'SYNTHETIC_FIXTURE');
file('web/wallet/robots.txt',fs.readFileSync('wallet/robots.txt'));file('web/wallet/sitemap.xml',fs.readFileSync('wallet/sitemap.xml'));
file('synthetic.apk',Buffer.from(Array.from({length:2048},(_,i)=>i%256)));
const guard=`include "${normalized(path.resolve('deployments/seo/security.nginx.conf'))}";`;
const header='add_header X-Frame-Options SAMEORIGIN always; add_header X-Content-Type-Options nosniff always;';
const phpHandler='location ~ \\.php$ { proxy_pass http://127.0.0.1:18995; }';
const migration=fs.readFileSync('deployments/vps/nginx-app-locations.conf.example','utf8');
const api=migration.split('\n').filter(l=>l.startsWith('rewrite ^/api/')||l.startsWith('location /api/v1/')||l.startsWith('location @coinrex_api_v1')).join('\n');
const nodes=`location ^~ /rexlink-node/ { proxy_pass http://127.0.0.1:18994/; proxy_http_version 1.1; proxy_set_header Host $host; proxy_set_header X-Real-IP $remote_addr; proxy_set_header X-Forwarded-For $remote_addr; proxy_set_header X-Forwarded-Proto $scheme; proxy_set_header Upgrade $http_upgrade; proxy_set_header Connection "upgrade"; }
location = /realtime-ws { proxy_pass http://127.0.0.1:18994; proxy_http_version 1.1; proxy_set_header Upgrade $http_upgrade; proxy_set_header Connection "upgrade"; }`;
const uploads=`location ^~ /assets/uploads/ { if ($uri !~* \\.(?:jpe?g|png|gif|webp|avif|pdf)$) { return 404; } add_header X-Content-Type-Options nosniff always; add_header Content-Security-Policy sandbox always; try_files $uri =404; }`;
let servers='';
for(const [front,back,host,root,fragment] of [[18990,18992,'coinrex.xyz','web','coinrex.nginx.conf'],[18991,18993,'wallet.coinrex.xyz','web/wallet','wallet.nginx.conf']]) {
 const doc=normalized(path.join(out,root));
 servers+=`server { listen 127.0.0.1:${front}; server_name ${host}; root "${doc}"; ${header} ${guard} location / { proxy_pass http://127.0.0.1:${back}; proxy_http_version 1.1; proxy_set_header Host $host; proxy_set_header Upgrade $http_upgrade; proxy_set_header Connection "upgrade"; } location ~* \\.(?:css|js|png|apk)$ { try_files $uri =404; } }\n`;
 servers+=`server { listen 127.0.0.1:${back}; server_name ${host}; root "${doc}"; index index.php; ${header} ${guard} ${uploads} ${api} ${nodes} include "${normalized(path.resolve('deployments/seo',fragment))}"; ${phpHandler} }\n`;
}
file('nginx.conf',`worker_processes 1; pid nginx.pid; error_log error.log; events { worker_connections 128; } http { default_type text/plain; access_log off; ${servers} }`);
const args=['-p',normalized(out)+'/', '-c','nginx.conf'];
const syntax=spawnSync(nginx,[...args,'-t'],{encoding:'utf8',windowsHide:true});if(syntax.status!==0)throw Error(syntax.stderr);console.log(syntax.stderr.trim());
const server=spawn(nginx,args,{windowsHide:true,stdio:'ignore'});
const phpServer=spawn(php,['-n','-S','127.0.0.1:18995','tests/seo-nginx-router.php'],{env:{...process.env,SEO_TEST_APK:path.join(out,'synthetic.apk')},windowsHide:true,stdio:'ignore'});
const nodeServer=http.createServer((req,res)=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify({handler:'node-fixture',path:req.url,method:req.method}));});
nodeServer.on('upgrade',(req,socket)=>{socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');socket.end();});
let checks=0;
async function probe(port,url,status,options={},verify){const r=await fetch(`http://127.0.0.1:${port}${url}`,{redirect:'manual',...options});const bytes=Buffer.from(await r.arrayBuffer());if(r.status!==status)throw Error(`${port}${url} returned ${r.status}, expected ${status}`);if(verify&&!verify(r,bytes))throw Error(`Response check: ${port}${url}`);checks++;}
(async()=>{try{
 await new Promise(r=>nodeServer.listen(18994,'127.0.0.1',r));
 for(let i=0;i<50;i++){try{await fetch('http://127.0.0.1:18990/robots.txt');break;}catch{await new Promise(r=>setTimeout(r,100));}}
 for(const port of [18990,18991]){
  await probe(port,'/',200);await probe(port,'/index.php',301,{},r=>r.headers.get('location')===`https://${port===18990?'coinrex.xyz':'wallet.coinrex.xyz'}/`);
  await probe(port,'/robots.txt',200,{},(r,b)=>r.headers.get('content-type').startsWith('text/plain')&&b.includes(Buffer.from('Sitemap:')));
  await probe(port,'/sitemap.xml',200,{},(r,b)=>r.headers.get('content-type').startsWith('application/xml')&&b.includes(Buffer.from('<urlset')));
  for(const p of ['/missing-seo-page','/.env','/includes/secret.php','/composer.json','/package-lock.json','/dump.sql','/apk/test.apk','/wallet/apk/test.apk','/presale.php','/public/investment.php','/api/v1/presale'])await probe(port,p,404);
  await probe(port,'/public/presale.php',404,{method:'POST'});
  await probe(port,'/assets/uploads/evil.php',404);
  const dl=port===18990?'/wallet/download.php':'/download.php';
  await probe(port,dl,200,{},(r,b)=>b.length===2048&&r.headers.get('x-robots-tag')==='noindex, nofollow'&&r.headers.get('content-type')==='application/vnd.android.package-archive'&&r.headers.get('x-content-type-options').split(',').every(v=>v.trim()==='nosniff'));
  await probe(port,dl,206,{headers:{range:'bytes=10-19'}},(r,b)=>b.equals(Buffer.from(Array.from({length:10},(_,i)=>10+i)))&&r.headers.get('content-range')==='bytes 10-19/2048');
  await probe(port,dl,416,{headers:{range:'bytes=4096-4100'}});
  await probe(port,'/rexlink-node/api/v1/health',200,{},(r,b)=>JSON.parse(b).path==='/api/v1/health');
  await probe(port,'/api/rex-signer/api/v1/health',200,{},(r,b)=>JSON.parse(b).path==='/api/rex-signer/api/v1/health.php');
  await probe(port,'/api/v1/health',200,{},(r,b)=>JSON.parse(b).path==='/api/v1/index.php');
  await new Promise((resolve,reject)=>{const req=http.request({host:'127.0.0.1',port,path:'/realtime-ws',headers:{Connection:'Upgrade',Upgrade:'websocket'}},res=>reject(Error('No WebSocket upgrade: '+res.statusCode)));req.on('upgrade',(res,socket)=>{socket.destroy();checks++;resolve();});req.on('error',reject);req.setTimeout(5000,()=>{req.destroy();reject(Error('WebSocket timeout'));});req.end();});
 }
 await probe(18990,'/wallet/contact.php',301);await probe(18990,'/wallet/contact.php',200,{method:'POST',body:'synthetic=1'},(r,b)=>JSON.parse(b).method==='POST');
 await probe(18990,'/blog-post.php/example',200,{},(r,b)=>JSON.parse(b).path==='/public/blog-post.php');
 const result={status:'PASS',checks,nginx:'1.28.0 Windows',topology:'loopback proxy -> app backend -> synthetic PHP/Node; real APK streaming handler with synthetic payload'};
 file('result.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
}finally{spawnSync(nginx,[...args,'-s','quit'],{windowsHide:true,stdio:'ignore'});phpServer.kill();nodeServer.close();}})().catch(e=>{console.error(e.message);process.exitCode=1;});

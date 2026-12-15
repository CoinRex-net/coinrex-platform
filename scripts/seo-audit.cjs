// Read-only public HTTP audit. Never requests download.php or sensitive files.
const fs = require('node:fs');
const path = require('node:path');
const hosts = ['https://coinrex.xyz', 'https://wallet.coinrex.xyz'];
const paths = process.argv.slice(2);
async function inspect(url) {
  const started = Date.now();
  try {
    const r = await fetch(url, {redirect:'manual', signal:AbortSignal.timeout(25000)});
    const body = await r.text();
    const matches = re => [...body.matchAll(re)].map(m=>m[1]);
    return {url,status:r.status,location:r.headers.get('location'),ms:Date.now()-started,bytes:Buffer.byteLength(body),robots:r.headers.get('x-robots-tag'),title:matches(/<title[^>]*>([\s\S]*?)<\/title>/gi),canonical:matches(/<link[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)/gi),description:matches(/<meta[^>]*name=["']description["'][^>]*content=["']([^"']+)/gi),metaRobots:matches(/<meta[^>]*name=["']robots["'][^>]*content=["']([^"']+)/gi),schemas:matches(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi).map(s=>{try{return JSON.parse(s)}catch{return 'INVALID JSON'}}),links:matches(/<a[^>]*href=["']([^"']+)/gi), ...(url.endsWith('.txt')||url.endsWith('.xml')?{body}: {})};
  } catch(e) { return {url,error:e.message}; }
}
(async()=>{
  const targets=hosts.flatMap(h=>(paths.length?paths:['/','/robots.txt','/sitemap.xml','/index.php','/seo-missing-page-20261214']).map(p=>h+p));
  const results=[];
  for(let i=0;i<targets.length;i+=4)results.push(...await Promise.all(targets.slice(i,i+4).map(inspect)));
  fs.mkdirSync('.tmp/seo-20261214',{recursive:true});
  fs.writeFileSync('.tmp/seo-20261214/live-audit.json',JSON.stringify(results,null,2));
  console.log(JSON.stringify(results.map(({body,links,schemas,...r})=>({...r,schemas:schemas?.length,links:links?.length})),null,2));
})();

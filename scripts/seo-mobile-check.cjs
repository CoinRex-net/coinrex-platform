// Local Chromium lab check; does not access either production application.
const {spawn}=require('node:child_process');
const fs=require('node:fs');const path=require('node:path');
const php=process.env.SEO_PHP||'C:/xampp/php/php.exe';
const chrome=process.env.SEO_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe';
const out=path.resolve('.tmp/seo-20261214');fs.mkdirSync(out,{recursive:true});
const server=spawn(php,['-n','-S','127.0.0.1:18985','-t','.', 'tests/seo-router.php'],{windowsHide:true,stdio:'ignore'});
const browser=spawn(chrome,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--disable-background-networking','--remote-debugging-address=127.0.0.1','--remote-debugging-port=18986','--user-data-dir='+path.join(out,'chrome-profile'),'about:blank'],{windowsHide:true,stdio:'ignore'});
let ws,id=0;const pending=new Map();
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const send=(method,params={})=>new Promise((resolve,reject)=>{const n=++id;pending.set(n,{resolve,reject});ws.send(JSON.stringify({id:n,method,params}));});
(async()=>{try{
 let targets;for(let i=0;i<50;i++){try{targets=await(await fetch('http://127.0.0.1:18986/json')).json();break;}catch{await pause(200);}}
 if(!targets)throw Error('Chrome did not start');
 ws=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r,{once:true}));
 ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}};
 await send('Page.enable');await send('Network.enable');
 await send('Network.setBlockedURLs',{urls:['https://coinrex.xyz/*','https://wallet.coinrex.xyz/*']});
 await send('Emulation.setCPUThrottlingRate',{rate:4});
 await send('Network.emulateNetworkConditions',{offline:false,latency:150,downloadThroughput:200000,uploadThroughput:93750});
 await send('Page.addScriptToEvaluateOnNewDocument',{source:`window.seoPerf={lcp:0,cls:0,longTasks:[]};new PerformanceObserver(l=>l.getEntries().forEach(e=>seoPerf.lcp=e.startTime)).observe({type:'largest-contentful-paint',buffered:true});new PerformanceObserver(l=>l.getEntries().forEach(e=>{if(!e.hadRecentInput)seoPerf.cls+=e.value})).observe({type:'layout-shift',buffered:true});new PerformanceObserver(l=>l.getEntries().forEach(e=>seoPerf.longTasks.push({start:e.startTime,duration:e.duration}))).observe({type:'longtask',buffered:true});`});
 const results=[];
 for(const width of [360,390,768]){
  await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true});
  await send('Network.clearBrowserCache');await send('Page.navigate',{url:'http://127.0.0.1:18985/wallet/'});await pause(6500);
  const value=(await send('Runtime.evaluate',{returnByValue:true,expression:`JSON.stringify({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,title:document.title,canonical:document.querySelector('link[rel=canonical]').href,lcp:seoPerf.lcp,cls:seoPerf.cls,tbt:seoPerf.longTasks.reduce((s,e)=>s+Math.max(0,e.duration-50),0),brokenImages:[...document.images].filter(i=>!i.complete||i.naturalWidth===0).map(i=>i.src),hiddenContent:[...document.querySelectorAll('.wallet-reveal')].filter(e=>getComputedStyle(e).opacity==='0').length})`})).result.value;
  const result=JSON.parse(value);result.viewport=width;
  result.menu=(await send('Runtime.evaluate',{returnByValue:true,expression:`(()=>{const b=document.getElementById('walletNavToggle');b.click();const opened=b.getAttribute('aria-expanded')==='true';b.click();return opened&&b.getAttribute('aria-expanded')==='false'})()`})).result.value;
  const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});fs.writeFileSync(path.join(out,`wallet-mobile-${width}.png`),Buffer.from(shot.data,'base64'));
  if(result.scrollWidth>result.width||result.brokenImages.length||result.hiddenContent||!result.menu)throw Error('Mobile regression: '+JSON.stringify(result));
  results.push(result);
 }
 fs.writeFileSync(path.join(out,'mobile-lab.json'),JSON.stringify({note:'Local wallet only, 4x CPU slowdown, 150ms latency, 1.6Mbps. Lab observations, not field CWV; INP not measured.',results},null,2));console.log(JSON.stringify(results,null,2));
}finally{if(ws)ws.close();browser.kill();server.kill();}})().catch(e=>{console.error(e.message);process.exitCode=1;});

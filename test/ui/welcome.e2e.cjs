// The welcome screen (photo, glide) in Chromium, on a phone and a laptop. The checks live in lib/welcomechecks.js
// and run unchanged in WebKit (webkit/run.py).   node test/ui/welcome.e2e.cjs
const engineName = process.env.BROWSER || 'chromium', engine = require('playwright')[engineName];
const label = engineName === 'webkit' ? 'Safari' : 'Chrome';
const {openApp}=require('./lib/harness.cjs');
const http=require('http'),fs=require('fs'),path=require('path');
const root=process.argv[2]||path.join(__dirname,'..','..');
const types={js:'text/javascript',css:'text/css',html:'text/html',json:'application/json',png:'image/png',svg:'image/svg+xml',webp:'image/webp'};
const srv=http.createServer((q,r)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u==='/')u='/index.html';const f=path.join(root,u);
 try{const b=fs.readFileSync(f);r.writeHead(200,{'content-type':types[f.split('.').pop()]||'application/octet-stream'});r.end(b)}catch{r.writeHead(404);r.end('{}')}}).listen(0,async()=>{const host=`http://localhost:${srv.address().port}`;
 const b=await engine.launch(); let failed=0;
 for (const dev of [{name:label+' phone',viewport:{width:390,height:760},isMobile:true,hasTouch:true,deviceScaleFactor:2},{name:label+' laptop',viewport:{width:1280,height:800},deviceScaleFactor:1}]) {
   const ctx=await b.newContext(dev); const p=await ctx.newPage(); const errs=[];
   p.on('pageerror',e=>errs.push(e.message)); p.on('console',m=>{if(m.type()==='error')errs.push(m.text())});
   await openApp(p,host+'/?demo=1'); await p.waitForFunction(()=>document.body.classList.contains('landed'),null,{timeout:60000}); await p.waitForTimeout(1500);
   await p.addScriptTag({path:path.join(__dirname,'lib','welcomechecks.js')});
   const res=await p.evaluate(()=>window.__welcomeChecks());
   for(const [n,ok,d] of res){console.log(`${ok?'PASS':'FAIL'} [${dev.name}] ${n}${d?'  ('+d+')':''}`);if(!ok)failed++;}
   if(errs.length){console.log(`FAIL [${dev.name}] page errors: ${errs.join(' | ')}`);failed++;}
   await ctx.close();
 }
 process.exitCode=failed?1:0; await b.close(); srv.close();});

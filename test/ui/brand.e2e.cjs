// Partner brands in Chromium, a phone with real touch input and a laptop with a mouse: the flag off
// (no ?brand=, and an unknown brand) leaves the map untouched; ?brand=<id> dresses it fully.
// The checks live in lib/brandchecks.js and run unchanged in WebKit (webkit/run.py --query brand=<id>).
//   node test/ui/brand.e2e.cjs                 Savoy; screenshots go to test/ui/shots/brand-<id>-*.png
//   BRAND=portobay node test/ui/brand.e2e.cjs  another brand (it must be enabled in brands/brands.js)
const engine = require('playwright').chromium;
const BRAND=process.env.BRAND||'savoy', BQ='brand='+BRAND;
const http=require('http'),fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..','..'), shots=path.join(__dirname,'shots'); fs.mkdirSync(shots,{recursive:true});
const types={js:'text/javascript',css:'text/css',html:'text/html',json:'application/json',png:'image/png',svg:'image/svg+xml'};
const srv=http.createServer((q,r)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u==='/')u='/index.html';const f=path.join(root,u);
 try{const b=fs.readFileSync(f);r.writeHead(200,{'content-type':types[f.split('.').pop()]||'application/octet-stream'});r.end(b)}catch{r.writeHead(404);r.end('{}')}}).listen(0,async()=>{const host=`http://localhost:${srv.address().port}`;
 const b=await engine.launch(); let failed=0;
 const report=(dev,n,ok,d)=>{console.log(`${ok?'PASS':'FAIL'} [${dev}] ${n}${d?'  ('+d+')':''}`);if(!ok)failed++;};
 // the brand list page links every enabled brand, and keeps other settings such as ?demo=1
 { const p=await b.newPage(); await p.goto(`${host}/brands/index.html?demo=1`);
   const links=await p.$$eval('#list a',as=>as.map(a=>a.getAttribute('href')));
   report('Chrome',`the brand list links the plain map and ${BRAND}`,links.includes('/?demo=1')&&links.includes(`/?demo=1&${BQ}`),links.join(' ')); await p.close(); }
 for (const query of ['', 'brand=nope', BQ].filter((q)=>!process.env.ONLY||q===process.env.ONLY)) for (const dev of [{name:'Chrome phone',viewport:{width:390,height:760},isMobile:true,hasTouch:true,deviceScaleFactor:2},{name:'Chrome laptop',viewport:{width:1280,height:800},deviceScaleFactor:1}]) {
   if (query==='brand=nope' && dev.hasTouch) continue; // the unknown brand is the same code path on any device
   const tag=`${dev.name}${query?' ?'+query:''}`;
   const ctx=await b.newContext(dev); const p=await ctx.newPage(); const errs=[];
   p.on('pageerror',e=>errs.push(e.message)); p.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource/.test(m.text()))errs.push(m.text())});
   await p.goto(`${host}/?demo=1${query?'&'+query:''}`);
   if (query===BQ) { await p.waitForTimeout(700); await p.screenshot({path:path.join(shots,`brand-${BRAND}-${dev.hasTouch?'phone':'laptop'}-welcome.png`)}); }
   await p.waitForFunction(()=>document.body.classList.contains('ready'),null,{timeout:180000}); await p.waitForTimeout(9000);
   await p.addScriptTag({path:path.join(__dirname,'lib','brandchecks.js')});
   const cdp=dev.hasTouch?await ctx.newCDPSession(p):null;
   await p.exposeFunction('__tap',async(x,y)=>{
     if(cdp){const pt=[{x,y,id:1,radiusX:4,radiusY:4,force:1}];
       await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:pt});await new Promise(r=>setTimeout(r,60));
       await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}
     else await p.mouse.click(x,y);
   });
   p.setDefaultTimeout(240000);
   if (query===BQ) await p.screenshot({path:path.join(shots,`brand-${BRAND}-${dev.hasTouch?'phone':'laptop'}-map.png`),timeout:120000});
   const res=await p.evaluate(()=>window.__brandChecks({tap:(x,y)=>window.__tap(x,y)}));
   for(const [n,ok,d] of res) report(tag,n,ok,d);
   if (query===BQ) { // the welcome screen with the brand's logo in the rooster's place
     await p.addScriptTag({path:path.join(__dirname,'lib','welcomechecks.js')});
     for(const [n,ok,d] of await p.evaluate(()=>window.__welcomeChecks())) report(tag,'welcome: '+n,ok,d); }
   if (query===BQ) {
     await p.waitForTimeout(8000); await p.screenshot({path:path.join(shots,`brand-${BRAND}-${dev.hasTouch?'phone':'laptop'}-hotel.png`),timeout:120000});
     // every panel open in the brand: still readable and nothing runs off (shots for a person to look at)
     await p.evaluate(()=>document.getElementById('layersBtn').click()); await p.waitForTimeout(1200); await p.screenshot({path:path.join(shots,`brand-${BRAND}-${dev.hasTouch?'phone':'laptop'}-layers.png`),timeout:120000});
     await p.evaluate(()=>document.getElementById('layersBtn').click()); await p.evaluate(()=>document.getElementById('rainBtn').click()); await p.waitForTimeout(1500); await p.screenshot({path:path.join(shots,`brand-${BRAND}-${dev.hasTouch?'phone':'laptop'}-rainy.png`),timeout:120000});
     await p.evaluate(()=>document.getElementById('rainBtn').click()); await p.waitForTimeout(800); const sosBtn=await p.$('.sos'); if(sosBtn){ await p.evaluate(()=>document.querySelector('.sos').click()); await p.waitForTimeout(1500); await p.screenshot({path:path.join(shots,`brand-${BRAND}-${dev.hasTouch?'phone':'laptop'}-sos.png`),timeout:120000}); await p.evaluate(()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))); await p.waitForTimeout(800); }
     if (dev.hasTouch) { await p.setViewportSize({width:760,height:390}); await p.waitForTimeout(3000); await p.screenshot({path:path.join(shots,`brand-${BRAND}-landscape.png`),timeout:120000});
       const wm=await p.evaluate(()=>{const a=document.querySelector('#top .brand').getBoundingClientRect(),c=document.querySelector('#top .actions').getBoundingClientRect();return [a.right,c.left];});
       report(tag+' landscape','the wordmark fits beside the buttons',wm[0]+8<=wm[1],`${Math.round(wm[0])} vs ${Math.round(wm[1])}`);
       await p.setViewportSize({width:320,height:640}); await p.waitForTimeout(3000); await p.screenshot({path:path.join(shots,`brand-${BRAND}-320.png`),timeout:120000});
       const wm2=await p.evaluate(()=>{const a=document.querySelector('#top .brand').getBoundingClientRect(),c=document.querySelector('#top .actions').getBoundingClientRect();return [a.right,c.left];});
       report(tag+' 320 px','the wordmark fits beside the buttons',wm2[0]+8<=wm2[1],`${Math.round(wm2[0])} vs ${Math.round(wm2[1])}`); }
   }
   if(errs.length) report(tag,'page errors',false,errs.join(' | '));
   await ctx.close();
 }
 process.exitCode=failed?1:0; await b.close(); srv.close();});

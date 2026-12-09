// Where each route starts and its Google Maps link, in Chromium: a phone with real touch input and a laptop with a mouse.
// The checks themselves live in lib/startchecks.js and run unchanged in WebKit (webkit/run.py).
//   node test/ui/starts.e2e.cjs [root] [shots dir]   saves the open route card on each device to the shots dir
//   node test/ui/trails.e2e.cjs     BROWSER=webkit runs it in Playwright's WebKit (Safari's engine), as in CI
const engineName = process.env.BROWSER || 'chromium', engine = require('playwright')[engineName];
const label = engineName === 'webkit' ? 'Safari' : 'Chrome';
const {openApp}=require('./lib/harness.cjs');
const http=require('http'),fs=require('fs'),path=require('path');
const root=process.argv[2]||path.join(__dirname,'..','..');
const types={js:'text/javascript',css:'text/css',html:'text/html',json:'application/json',png:'image/png',svg:'image/svg+xml'};
const srv=http.createServer((q,r)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u==='/')u='/index.html';const f=path.join(root,u);
 try{const b=fs.readFileSync(f);r.writeHead(200,{'content-type':types[f.split('.').pop()]||'application/octet-stream'});r.end(b)}catch{r.writeHead(404);r.end('{}')}}).listen(0,async()=>{const host=`http://localhost:${srv.address().port}`;
 const b=await engine.launch(); let failed=0;
 for (const dev of [{name:label+' phone',viewport:{width:390,height:760},isMobile:true,hasTouch:true,deviceScaleFactor:2},{name:label+' laptop',viewport:{width:1280,height:800},deviceScaleFactor:1}]) {
   const ctx=await b.newContext(dev); const p=await ctx.newPage(); const errs=[];
   p.on('pageerror',e=>errs.push(e.message)); p.on('console',m=>{if(m.type()==='error')errs.push(m.text())});
   await openApp(p,host+'/?demo=1');
   await p.addScriptTag({path:path.join(__dirname,'lib','startchecks.js')});
   const cdp=dev.hasTouch&&engineName==='chromium'?await ctx.newCDPSession(p):null; // other engines: Playwright's touchscreen
   // the runner's finger: a real touch on the phone, a real mouse click on the laptop
   await p.exposeFunction('__tap',async(x,y)=>{
     if(cdp){const pt=[{x,y,id:1,radiusX:4,radiusY:4,force:1}];
       await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:pt});await new Promise(r=>setTimeout(r,60));
       await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}
     else if(dev.hasTouch) await p.touchscreen.tap(x,y);
     else await p.mouse.click(x,y);
   });
   p.setDefaultTimeout(240000);
   const res=await p.evaluate(()=>window.__startChecks({tap:(x,y)=>window.__tap(x,y),touch:matchMedia('(pointer: coarse)').matches}));
   const shots=process.argv[3]; if(shots){fs.mkdirSync(shots,{recursive:true});
     await p.evaluate(async()=>{const S=window.__mwm,t=S.trails.trails.find(q=>q.code==='PR 1.1');document.getElementById('lTrails').checked||document.getElementById('lTrails').click();S.labels.find(L=>L.ref===t).el.click();const w=ms=>new Promise(r=>setTimeout(r,ms));const t0=performance.now();while(S.rig.busy&&performance.now()-t0<9000)await w(100);await w(600);});
     await p.screenshot({path:path.join(shots,`${dev.name.replace(/ /g,'-').toLowerCase()}-start.png`),timeout:120000});}
   for(const [n,ok,d] of res){console.log(`${ok?'PASS':'FAIL'} [${dev.name}] ${n}${d?'  ('+d+')':''}`);if(!ok)failed++;}
   if(errs.length){console.log(`FAIL [${dev.name}] page errors: ${errs.join(' | ')}`);failed++;}
   await ctx.close();
 }
 process.exitCode=failed?1:0; await b.close(); srv.close();});

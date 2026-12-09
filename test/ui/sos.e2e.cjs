// Emergency numbers in Chromium: phones with real touch input (portrait, small, landscape) and a laptop
// with a mouse. The checks live in lib/soschecks.js and run unchanged in WebKit (webkit/run.py).
//   node test/ui/sos.e2e.cjs [--shots DIR]
const engine = require('playwright').chromium;
const http=require('http'),fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..','..'); const si=process.argv.indexOf('--shots'), shots=si>0?process.argv[si+1]:'';
if(shots)fs.mkdirSync(shots,{recursive:true});
const types={js:'text/javascript',css:'text/css',html:'text/html',json:'application/json',png:'image/png',svg:'image/svg+xml'};
const srv=http.createServer((q,r)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u==='/')u='/index.html';const f=path.join(root,u);
 try{const b=fs.readFileSync(f);r.writeHead(200,{'content-type':types[f.split('.').pop()]||'application/octet-stream'});r.end(b)}catch{r.writeHead(404);r.end('{}')}}).listen(8795,async()=>{
 const b=await engine.launch(); let failed=0;
 const phone=(w,h)=>({viewport:{width:w,height:h},isMobile:true,hasTouch:true,deviceScaleFactor:1});
 for (const dev of [{name:'Chrome phone 390x760',...phone(390,760)},{name:'Chrome phone 320x640',...phone(320,640)},{name:'Chrome phone landscape 760x390',...phone(760,390)},
                    {name:'Chrome laptop 1280x800',viewport:{width:1280,height:800}},{name:'Chrome small window 800x560',viewport:{width:800,height:560}}]) {
   const ctx=await b.newContext(dev); const p=await ctx.newPage(); const errs=[];
   p.on('pageerror',e=>errs.push(e.message));
   await p.goto('http://localhost:8795/?demo=1');
   await p.waitForFunction(()=>document.body.classList.contains('ready'),null,{timeout:120000}); await p.waitForTimeout(2500);
   await p.addScriptTag({path:path.join(__dirname,'lib','soschecks.js')});
   const cdp=dev.hasTouch?await ctx.newCDPSession(p):null;
   await p.exposeFunction('__tap',async(x,y)=>{
     if(cdp){const pt=[{x,y,id:1,radiusX:4,radiusY:4,force:1}];
       await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:pt});await new Promise(r=>setTimeout(r,60));
       await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}
     else await p.mouse.click(x,y,{noWaitAfter:true});
   });
   p.setDefaultTimeout(240000);
   const res=await p.evaluate(()=>window.__sosChecks({tap:(x,y)=>window.__tap(x,y)}));
   for(const [n,ok,d] of res){console.log(`${ok?'PASS':'FAIL'} [${dev.name}] ${n}${d?'  ('+d+')':''}`);if(!ok)failed++;}
   if(shots){await p.evaluate(()=>document.getElementById('sosBtn').click());await p.waitForTimeout(800);
     await p.evaluate(()=>window.__mwm.view.render());await p.screenshot({path:path.join(shots,dev.name.replace(/\W+/g,'-')+'.png'),timeout:60000});}
   if(errs.length){console.log(`FAIL [${dev.name}] page errors: ${errs.join(' | ')}`);failed++;}
   await ctx.close();
 }
 console.log(failed?`${failed} FAILED`:'ALL PASS'); process.exitCode=failed?1:0; await b.close(); srv.close();});

// Use the app as a person would, on a phone and a laptop, in one browser engine:
//   node test/ui/devices.e2e.cjs                  Chrome: Pixel 7 and a desktop Chrome
//   BROWSER=webkit node test/ui/devices.e2e.cjs   Safari's engine: iPhone 15 and a desktop Safari
// On each: the welcome screen lifts, a marker opens its card, the layers and info popovers open and
// close (also by tapping the map), the phone turns to landscape. The pipeline sheet has no button: ?pipeline opens it.
// No page error may occur. A screenshot of every state goes to test/ui/shots/ for a person to look at.
const pw = require('playwright'); const name = process.env.BROWSER || 'chromium'; const engine = pw[name];
const http=require('http'),fs=require('fs'),path=require('path');
const root=process.argv[2]||path.join(__dirname,'..','..'); const shots=path.join(__dirname,'shots'); fs.mkdirSync(shots,{recursive:true});
const types={js:'text/javascript',css:'text/css',html:'text/html',json:'application/json',png:'image/png',svg:'image/svg+xml'};
const devices = name === 'webkit' ? [['phone', pw.devices['iPhone 15']], ['laptop', { ...pw.devices['Desktop Safari'], viewport: { width: 1280, height: 800 } }]]
  : [['phone', pw.devices['Pixel 7']], ['laptop', { ...pw.devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } }]];
const srv=http.createServer((q,r)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u==='/')u='/index.html';const f=path.join(root,u);
 try{const b=fs.readFileSync(f);r.writeHead(200,{'content-type':types[f.split('.').pop()]||'application/octet-stream'});r.end(b)}catch{r.writeHead(404);r.end('{}')}}).listen(0,async()=>{const host=`http://localhost:${srv.address().port}`;
 const b=await engine.launch(); let fails=0;
 const check=(ok,msg)=>{console.log((ok?'PASS ':'FAIL ')+msg);if(!ok)fails++;};
 for (const [dev, opts] of devices) {
   const ctx=await b.newContext(opts); const p=await ctx.newPage(); const errs=[];
   p.on('pageerror',e=>errs.push(e.message));
   // software WebGL on test machines is slow: frames are skipped except for the one each screenshot shows
   const tag=`${name} ${dev}`, shot=async(s)=>{await p.evaluate(()=>window.__mwm.view.realRender?.());await p.screenshot({path:path.join(shots,`${name}-${dev}-${s}.png`)});};
   const open=(id)=>p.evaluate((id)=>{const e=document.getElementById(id);return !e.hidden&&!e.classList.contains('leaving')&&getComputedStyle(e).display!=='none';},id);
   const press=async(sel)=>{const el=p.locator(sel);if(opts.hasTouch)await el.tap();else await el.click();await p.waitForTimeout(500);};
   const calm=()=>p.evaluate(()=>document.body.classList.contains('calm'));
   // open map: clear of every panel and marker and of the hiking routes, which a tap opens (routes are on
   // from the start, so a fixed spot can land on one when the opening flight ends a little differently)
   const tapMap=async()=>{const [x,y]=await p.evaluate(()=>{const S=window.__mwm,gl=document.getElementById('gl');
     for(const fy of [0.6,0.5,0.4,0.3,0.7])for(const fx of [0.15,0.3,0.5,0.7,0.85]){const x=innerWidth*fx,y=innerHeight*fy;
       if(document.elementFromPoint(x,y)!==gl)continue; if([[-26,0],[26,0],[0,-26],[0,26]].some(([dx,dy])=>document.elementFromPoint(x+dx,y+dy)!==gl))continue;
       if(S.trails?.pick(x,y,S.view.camera,innerWidth,innerHeight,()=>false,30))continue; return [x,y];}
     return [innerWidth*0.15,innerHeight*0.6];});if(opts.hasTouch)await p.touchscreen.tap(x,y);else await p.mouse.click(x,y);await p.waitForTimeout(600);};
   await p.goto(host+'/?demo=1');
   const ready=await p.waitForFunction(()=>document.body.classList.contains('ready'),null,{timeout:60000}).then(()=>true,()=>false);
   check(ready,`${tag}: the welcome screen lifts`); await p.waitForTimeout(1500);
   if (!ready) { await shot('1-start'); await ctx.close(); continue; }
   await p.evaluate(()=>{const v=window.__mwm.view,r=v.renderer,real=r.render.bind(r);v.realRender=()=>{r.render=real;v.render();r.render=(s,c)=>c.updateMatrixWorld();};r.render=(s,c)=>c.updateMatrixWorld();});
   await shot('1-start');
   // a marker: the most opaque one in the middle of the screen
   const mk=await p.evaluate(()=>{let best=null;for(const e of document.querySelectorAll('#labels .lab')){const r=e.getBoundingClientRect(),o=+getComputedStyle(e).opacity;
     if(o>0.6&&r.width&&r.top>120&&r.bottom<innerHeight-200&&r.left>20&&r.right<innerWidth-20&&(!best||o>best.o))best={x:r.left+r.width/2,y:r.top+r.height/2,o};}return best;});
   check(!!mk,`${tag}: a marker is visible`);
   if (mk) { if(opts.hasTouch)await p.touchscreen.tap(mk.x,mk.y);else await p.mouse.click(mk.x,mk.y); await p.waitForTimeout(700);
     // a webcam opens its card; a place flies the map there and is marked
     const card=await open('camCard')?'camCard':null;
     const picked=await p.evaluate(()=>!!document.querySelector('#labels .lab.picked'));
     check(!!card||picked,`${tag}: tapping a marker opens it`); await shot('2-marker');
     if (card==='camCard') { await press('#camClose'); check(!await open('camCard'),`${tag}: the card closes`); }
     else if (card) await tapMap(); }
   await press('#layersBtn'); check(await open('layers'),`${tag}: layers open`); await shot('3-layers');
   check(await p.evaluate(()=>![...document.querySelectorAll('#layers .sw span')].some(e=>/terrain|observ/i.test(e.textContent))),`${tag}: layers have no terrain or observations switch`);
   await tapMap(); check(!await open('layers'),`${tag}: tapping the map closes the layers`);
   check(!await calm(),`${tag}: closing a popover by tapping the map keeps the panels`);
   check(await p.evaluate(()=>!document.getElementById('infoBtn')&&!document.getElementById('info')&&!!document.getElementById('status').textContent.trim()),`${tag}: the cloud height shows with no info button beside it`); await shot('4-top');
   check(await p.evaluate(()=>!document.getElementById('pipeBtn')&&!document.getElementById('lAlt')&&document.getElementById('pipeModal').hidden),`${tag}: no data-flow button or altitude rings switch, no pipeline view`);
   if (opts.hasTouch) { // on a laptop a click on the map does nothing, so a slip of the mouse never hides them
     await tapMap(); check(await calm(),`${tag}: tapping the map hides the panels`); await shot('6-hidden');
     await tapMap(); check(!await calm(),`${tag}: tapping again shows them`); }
   if (dev==='phone') { const v=p.viewportSize(); await p.setViewportSize({width:v.height,height:v.width}); await p.waitForTimeout(1200);
     const out=await p.evaluate(()=>[...document.querySelectorAll('#top, #timeline, #compass')].filter(e=>{const r=e.getBoundingClientRect();return r.width&&(r.left<-1||r.right>innerWidth+1||r.bottom>innerHeight+1);}).map(e=>e.id));
     check(!out.length,`${tag}: in landscape everything stays on screen${out.length?' ('+out+')':''}`); await shot('7-landscape'); }
   check(!errs.length,`${tag}: no page errors${errs.length?': '+errs.join(' | '):''}`);
   // the pipeline view is still there for the owner, behind ?pipeline in the address
   await p.goto(host+'/?demo=1&pipeline'); await p.waitForFunction(()=>document.body.classList.contains('ready'),null,{timeout:60000}).catch(()=>{});
   await p.waitForTimeout(1500);
   check(await open('pipeModal')&&await p.evaluate(()=>document.querySelectorAll('#pipeGraph svg, #pipeGraph table').length>0),`${tag}: ?pipeline opens the pipeline view`); await shot('5-pipeline');
   { const bb=await p.locator('#pipeClose').boundingBox(),x=bb.x+bb.width/2,y=bb.y+bb.height/2; if(opts.hasTouch)await p.touchscreen.tap(x,y);else await p.mouse.click(x,y); await p.waitForTimeout(800); } // a raw tap: right after a fresh load Playwright's own tap can wait on the page forever
   check(!await open('pipeModal'),`${tag}: the pipeline view closes`);
   await ctx.close();
 }
 console.log(fails?`${fails} FAILED`:'ALL PASS'); process.exitCode=fails?1:0;
 await b.close(); srv.close();});

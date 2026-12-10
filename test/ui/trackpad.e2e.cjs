// Laptop trackpad and mouse acceptance test, in a desktop-sized Chromium with real mouse input:
//   node test/ui/trackpad.e2e.cjs      (needs Playwright with Chromium)
//   BROWSER=webkit node test/ui/trackpad.e2e.cjs   runs it in WebKit, Safari's engine, if installed
// press-and-drag moves the map (Google Maps style), pinch (ctrl+wheel) zooms about the cursor and
// follows the fingers exactly, a two-finger slide tilts (up and down) or spins (sideways) as on a touch
// screen, a mouse wheel zooms, Safari's twist spins, right-drag turns. Also runs lib/trackpadchecks.js. Safari's gesture events cannot be produced by Chromium, so they are synthesized.
const pw = require('playwright'); const engine = pw[process.env.BROWSER || 'chromium'];
const {openApp}=require('./lib/harness.cjs');
const http=require('http'),fs=require('fs'),path=require('path');
const root=process.argv[2]||path.join(__dirname,'..','..');
const types={js:'text/javascript',css:'text/css',html:'text/html',json:'application/json',png:'image/png',svg:'image/svg+xml'};
const srv=http.createServer((q,r)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u==='/')u='/index.html';const f=path.join(root,u);
 try{const b=fs.readFileSync(f);r.writeHead(200,{'content-type':types[f.split('.').pop()]||'application/octet-stream'});r.end(b)}catch{r.writeHead(404);r.end('{}')}}).listen(0,async()=>{const host=`http://localhost:${srv.address().port}`;
 const b=await engine.launch();const ctx=await b.newContext({viewport:{width:1280,height:800},deviceScaleFactor:1});const p=await ctx.newPage();
 p.on('pageerror',e=>console.log('ERR',e.message));
 await openApp(p,host+'/?demo=1');
 await p.evaluate(()=>{const S=window.__mwm;S.view.renderer.render=(sc,cam)=>cam.updateMatrixWorld();document.getElementById('labels').style.display='none';
   window.__home={T:S.view.controls.target.clone(),P:S.view.camera.position.clone()};}); // the app's opening view, over the island
 // ctrl + wheel is what Chrome, Edge and Firefox send for a trackpad pinch
 const wheel=async(x,y,dx,dy,mod=0)=>{await p.mouse.move(x,y);if(mod)await p.keyboard.down('Control');await p.mouse.wheel(dx,dy);if(mod)await p.keyboard.up('Control');await p.waitForTimeout(16);};
 const reset=async()=>{await p.waitForTimeout(300);await p.evaluate(()=>{const S=window.__mwm,{camera,controls}=S.view;S.rig.cancel();controls.target.set(0,0.5,0);camera.position.set(0,22,22);controls.update();camera.updateMatrixWorld();});};
 const settle=()=>p.waitForTimeout(1600);
 const state=(sx,sy)=>p.evaluate(([sx,sy])=>{const S=window.__mwm,{camera,controls}=S.view,T=controls.target,P=camera.position;
   camera.updateMatrixWorld();
   const o=P.clone().sub(T),r=o.length();
   const ndc={x:sx/innerWidth*2-1,y:-(sy/innerHeight*2-1)};
   const v=new P.constructor(ndc.x,ndc.y,0.5).unproject(camera).sub(P).normalize();const t=(T.y-P.y)/v.y;const g=P.clone().add(v.multiplyScalar(t));
   return {az:Math.atan2(o.x,o.z)*180/Math.PI,pol:Math.acos(o.y/r)*180/Math.PI,dist:r,gx:g.x,gz:g.z,tx:T.x,tz:T.z};},[sx,sy]);
 // screen position of a fixed ground point
 const screenOf=(wx,wz)=>p.evaluate(([wx,wz])=>{const S=window.__mwm,{camera,controls}=S.view;camera.updateMatrixWorld();const v=new camera.position.constructor(wx,controls.target.y,wz).project(camera);return [(v.x+1)/2*innerWidth,(1-v.y)/2*innerHeight];},[wx,wz]);
 const res=[]; const check=(name,ok,detail)=>{res.push(ok);console.log((ok?'PASS ':'FAIL ')+name+'  '+detail);};
 const wrap=(a)=>((a+540)%360)-180, gd=(a,b)=>Math.hypot(a.gx-b.gx,a.gz-b.gz);
 const drag=async(x0,y0,x1,y1,steps=30,opts={})=>{await p.mouse.move(x0,y0);await p.mouse.down(opts);for(let i=1;i<=steps;i++){await p.mouse.move(x0+(x1-x0)*i/steps,y0+(y1-y0)*i/steps);await p.waitForTimeout(16);}await p.waitForTimeout(120);await p.mouse.up(opts);};

 for (const SLOW of [false,true]) { console.log(SLOW?'--- slow frames (45 ms)':'--- normal frames');
 if(SLOW) await p.evaluate(()=>{window.__mwm.view.renderer.render=(sc,cam)=>{const t=performance.now();while(sc===window.__mwm.view.scene&&performance.now()-t<45);cam.updateMatrixWorld();};});
 // 1. press and drag: the ground under the cursor stays under the cursor, nothing turns or tilts
 await reset(); let s0=await state(500,420);
 await drag(500,420,820,300);
 let s1=await state(820,300);
 check('drag keeps the ground under the cursor',gd(s0,s1)<0.05,`moved ${gd(s0,s1).toFixed(3)} km`);
 check('drag does not turn or tilt',Math.abs(wrap(s1.az-s0.az))<0.01&&Math.abs(s1.pol-s0.pol)<0.01,`Δaz=${wrap(s1.az-s0.az).toFixed(2)} Δtilt=${(s1.pol-s0.pol).toFixed(2)}`);
 check('drag moved the map',Math.hypot(s1.tx-s0.tx,s1.tz-s0.tz)>3,`centre moved ${Math.hypot(s1.tx-s0.tx,s1.tz-s0.tz).toFixed(1)} km`);
 await settle(); let s1b=await state(820,300);
 check('no fling after a slow release',gd(s1,s1b)<0.2,`drift ${gd(s1,s1b).toFixed(2)} km`);
 // 2. pinch out then back: zoom follows the fingers exactly, about the cursor
 await reset(); s0=await state(800,350);
 for(let i=0;i<20;i++) await wheel(800,350,0,-5,2); // ctrl+wheel = pinch, spread of e^(100/100)
 await p.waitForTimeout(60); s1=await state(800,350);
 check('pinch out zooms in e× (follows the fingers 1:1)',Math.abs(s0.dist/s1.dist-Math.E)<0.03,`ratio ${(s0.dist/s1.dist).toFixed(3)}`);
 check('pinch keeps the point under the cursor in place',gd(s0,s1)<0.05,`moved ${gd(s0,s1).toFixed(3)} km`);
 check('pinch does not spin or tilt',Math.abs(wrap(s1.az-s0.az))<0.01&&Math.abs(s1.pol-s0.pol)<0.01,`Δaz=${wrap(s1.az-s0.az).toFixed(2)}`);
 for(let i=0;i<20;i++) await wheel(800,350,0,5,2);
 await p.waitForTimeout(60); let s2=await state(800,350);
 check('pinching back returns to the same view',Math.abs(s2.dist-s0.dist)<0.02*s0.dist&&gd(s0,s2)<0.05,`dist ${s0.dist.toFixed(2)}→${s2.dist.toFixed(2)}`);
 await settle(); let s2b=await state(800,350);
 check('no glide after the pinch stops',Math.abs(s2b.dist-s2.dist)<0.01,`dist ${s2.dist.toFixed(3)}→${s2b.dist.toFixed(3)}`);
 // 3. two fingers on the trackpad act as on a touch screen: sideways spins, up and down tilt, no zoom.
 // A trackpad slide is a quick stream of small steps; a mouse wheel moves in notches (4.000244 px each on a Mac).
 const slide=async(ux,uy,px=160)=>{const sh=[0.5,1.5,3,5,7,8,9,9,9,9,9,8,7,6,5,4,3,2,1,0.5],k=px/sh.reduce((a,b)=>a+b,0);await p.mouse.move(640,400);for(const v of sh){await p.mouse.wheel(ux*v*k,uy*v*k);await p.waitForTimeout(8);}await p.waitForTimeout(150);};
 await reset(); s0=await state(640,400); const near0=await screenOf(0,8);
 for(let i=0;i<20;i++) await wheel(640,400,8,0.6);
 s1=await state(640,400); const near1=await screenOf(0,8);
 check('sideways slide spins the map',Math.abs(wrap(s1.az-s0.az))>20,`Δaz=${wrap(s1.az-s0.az).toFixed(1)}°`);
 check('…and the near map follows the fingers (moves left when fingers go left)',near1[0]<near0[0]-50,`near point x ${near0[0].toFixed(0)}→${near1[0].toFixed(0)}`);
 check('a nearly sideways slide does not zoom or tilt',Math.abs(s1.dist-s0.dist)<0.01&&Math.abs(s1.pol-s0.pol)<0.05,`dist ${s0.dist.toFixed(2)}→${s1.dist.toFixed(2)} Δtilt=${(s1.pol-s0.pol).toFixed(2)}`);
 await reset(); s0=await state(640,400);
 await slide(0,1); s1=await state(640,400);
 check('two fingers up tilt toward the horizon, without zooming',s1.pol>s0.pol+15&&Math.abs(s1.dist-s0.dist)<0.01,`tilt ${s0.pol.toFixed(1)}→${s1.pol.toFixed(1)}° dist ${s0.dist.toFixed(2)}→${s1.dist.toFixed(2)}`);
 check('…keeping the heading and the centre',Math.abs(wrap(s1.az-s0.az))<0.05&&Math.hypot(s1.tx-s0.tx,s1.tz-s0.tz)<0.01,`Δaz=${wrap(s1.az-s0.az).toFixed(2)}`);
 await slide(0,-1); s2=await state(640,400);
 check('two fingers down look back down',Math.abs(s2.pol-s0.pol)<1,`tilt ${s1.pol.toFixed(1)}→${s2.pol.toFixed(1)}° (started ${s0.pol.toFixed(1)}°)`);
 await reset(); s0=await state(640,400);
 for(let i=0;i<6;i++){await wheel(640,400,0,-4.000244140625*3);await p.waitForTimeout(110);}
 await settle(); s1=await state(640,400);
 check('a mouse wheel still zooms in',s1.dist<s0.dist*0.95&&Math.abs(s1.pol-s0.pol)<0.05,`dist ${s0.dist.toFixed(1)}→${s1.dist.toFixed(1)} Δtilt=${(s1.pol-s0.pol).toFixed(2)}`);
 // 3b. a diagonal slide spins and tilts at once
 await reset(); s0=await state(640,400);
 await slide(0.8,-0.6,200);
 await settle(); s1=await state(640,400);
 check('a diagonal slide spins and tilts at once',Math.abs(wrap(s1.az-s0.az))>10&&s1.pol<s0.pol-5&&Math.abs(s1.dist-s0.dist)<0.01,`Δaz=${wrap(s1.az-s0.az).toFixed(1)}° Δtilt=${(s1.pol-s0.pol).toFixed(1)}° dist ${s0.dist.toFixed(1)}→${s1.dist.toFixed(1)}`);
 // 3c. turning and tilting with a right-drag while scrolling to zoom: all in one motion
 await reset(); s0=await state(640,400);
 await p.mouse.move(600,400); await p.mouse.down({button:'right'});
 for(let i=1;i<=16;i++){await p.mouse.move(600+i*10,400-i*4);await wheel(600+i*10,400-i*4,0,-15);}
 await p.mouse.up({button:'right'}); await settle(); await settle(); s1=await state(640,400);
 check('right-drag plus scroll turns, tilts and zooms together',Math.abs(wrap(s1.az-s0.az))>10&&Math.abs(s1.pol-s0.pol)>3&&s1.dist<s0.dist*0.85,`Δaz=${wrap(s1.az-s0.az).toFixed(1)}° Δtilt=${(s1.pol-s0.pol).toFixed(1)}° dist ${s0.dist.toFixed(1)}→${s1.dist.toFixed(1)}`);
 // 4. Safari: pinch and twist as gesture events
 await reset(); s0=await state(700,380);
 await p.evaluate(async()=>{const el=document.getElementById('gl');const fire=(t,scale,rotation)=>{const e=new Event(t,{bubbles:true,cancelable:true});Object.assign(e,{scale,rotation,clientX:700,clientY:380});el.dispatchEvent(e);};
   fire('gesturestart',1,0);for(let i=1;i<=30;i++){fire('gesturechange',1+i/30,45*i/30);await new Promise(r=>requestAnimationFrame(r));}await new Promise(r=>setTimeout(r,100));fire('gestureend',2,45);});
 s1=await state(700,380);
 check('Safari pinch: 2× spread halves the distance',Math.abs(s0.dist/s1.dist-2)<0.03,`ratio ${(s0.dist/s1.dist).toFixed(3)}`);
 check('Safari twist 45° turns the map ~40° (after the 5° start)',Math.abs(wrap(s1.az-s0.az)-40)<1,`Δaz=${wrap(s1.az-s0.az).toFixed(1)}°`);
 check('Safari gesture keeps the point under the cursor',gd(s0,s1)<0.05,`moved ${gd(s0,s1).toFixed(3)} km`);
 // 5. right-drag turns the view, the centre stays
 await reset(); s0=await state(640,400);
 await drag(600,400,800,400,20,{button:'right'}); await settle(); await settle();
 s1=await state(640,400);
 check('right-drag turns the view',Math.abs(wrap(s1.az-s0.az))>15,`Δaz=${wrap(s1.az-s0.az).toFixed(1)}°`);
 check('right-drag keeps the centre',Math.hypot(s1.tx-s0.tx,s1.tz-s0.tz)<0.01,`moved ${Math.hypot(s1.tx-s0.tx,s1.tz-s0.tz).toFixed(3)} km`);
 }
 // 6. a click on the map does not hide the panels; a double click zooms in
 await p.evaluate(()=>{window.__mwm.view.renderer.render=(sc,cam)=>cam.updateMatrixWorld();});
 await reset(); await p.waitForTimeout(100); let s0c=await state(640,400);
 await p.mouse.click(640,400); await p.waitForTimeout(500);
 check('a click does not hide the panels',!(await p.evaluate(()=>document.body.classList.contains('calm'))),'');
 await p.mouse.dblclick(640,400); await p.waitForTimeout(1500); let s1c=await state(640,400);
 check('double click zooms in',s1c.dist<s0c.dist*0.7,`dist ${s0c.dist.toFixed(1)}→${s1c.dist.toFixed(1)}`);
 // 7. dragging over a panel does not move the map
 await reset(); s0=await state(640,400);
 const tl=await p.evaluate(()=>{const r=document.getElementById('timeline').getBoundingClientRect();return [r.left+r.width*0.85,r.top+r.height/2];});
 await drag(tl[0],tl[1],tl[0]-100,tl[1]-150,10); s1=await state(640,400);
 check('dragging on a panel leaves the map alone',Math.hypot(s1.tx-s0.tx,s1.tz-s0.tz)<0.001,`moved ${Math.hypot(s1.tx-s0.tx,s1.tz-s0.tz).toFixed(3)} km`);
 const cursor=await p.evaluate(()=>getComputedStyle(document.getElementById('gl')).cursor);
 check('map shows the open-hand cursor',cursor==='grab',cursor);
 // 8. markers on screen: a cursor over a marker still zooms, a drag from a marker moves the map
 // without opening it, a click opens it
 await p.evaluate(()=>{document.getElementById('labels').style.display='';});
 const home=async()=>{await p.waitForTimeout(300);await p.evaluate(()=>{const S=window.__mwm,{camera,controls}=S.view;S.rig.cancel();controls.target.copy(window.__home.T);camera.position.copy(window.__home.P);controls.update();camera.updateMatrixWorld();});};
 const findMarker=()=>p.evaluate(()=>{const ls=[...document.querySelectorAll('.lab.spot')].map(e=>({e,r:e.querySelector('.b').getBoundingClientRect(),o:+getComputedStyle(e).opacity}))
   .filter(m=>m.o>0.35&&m.e.style.pointerEvents!=='none'&&m.r.left>200&&m.r.right<innerWidth-360&&m.r.top>120&&m.r.bottom<innerHeight-160);
   const m=ls[0];if(!m)return null;return [m.r.left+m.r.width/2,m.r.top+m.r.height/2];});
 const marked=()=>p.evaluate(()=>document.querySelectorAll('.lab.picked').length);
 await home(); await p.waitForTimeout(1200); let mk=await findMarker();
 check('a marker is on screen for these checks',!!mk,JSON.stringify(mk));
 if(mk){
   const hit=await p.evaluate(([x,y])=>!!document.elementFromPoint(x,y).closest('.lab'),mk);
   check('…and the cursor really lands on it',hit,'');
   s0=await state(...mk);
   for(let i=0;i<10;i++) await wheel(mk[0],mk[1],0,-5,2);
   await p.waitForTimeout(60); s1=await state(...mk);
   check('pinch with the cursor on a marker zooms',Math.abs(s0.dist/s1.dist-Math.exp(0.5))<0.03,`ratio ${(s0.dist/s1.dist).toFixed(3)}`);
   await home(); await p.waitForTimeout(1200); mk=await findMarker(); s0=await state(...mk);
   for(let i=0;i<4;i++){await wheel(mk[0],mk[1],0,-100);await p.waitForTimeout(100);}
   await settle(); s1=await state(...mk);
   check('a mouse wheel with the cursor on a marker zooms',s1.dist<s0.dist*0.85,`dist ${s0.dist.toFixed(1)}→${s1.dist.toFixed(1)}`);
   // whole pixels: WebKit reports mouse positions rounded to the pixel, and far out one pixel is ~0.1 km
   await home(); await p.waitForTimeout(1200); mk=(await findMarker()).map(Math.round); s0=await state(...mk);
   await drag(mk[0],mk[1],mk[0]+200,mk[1]+60,15); await p.waitForTimeout(300); s1=await state(mk[0]+200,mk[1]+60);
   check('a drag that starts on a marker moves the map with the cursor',gd(s0,s1)<0.05&&Math.hypot(s1.tx-s0.tx,s1.tz-s0.tz)>2,`ground moved ${gd(s0,s1).toFixed(3)} km, centre ${Math.hypot(s1.tx-s0.tx,s1.tz-s0.tz).toFixed(1)} km`);
   check('…and does not open the marker',(await marked())===0&&!(await p.evaluate(()=>window.__mwm.rig.busy)),`picked=${await marked()}`);
   await home(); await p.waitForTimeout(1200); mk=await findMarker();
   await p.mouse.click(mk[0],mk[1]); await p.waitForTimeout(300);
   check('a click on a marker opens it',(await marked())>0||(await p.evaluate(()=>window.__mwm.rig.busy)),`picked=${await marked()}`);
 }
 // 9. a click on the map closes an open popover
 await p.waitForTimeout(2500);
 for (const [btn,pop] of [['layersBtn','layers']]) {
   await p.click('#'+btn); await p.waitForTimeout(600);
   const open=await p.evaluate((id)=>!document.getElementById(id).hidden,pop);
   await p.mouse.click(560,300); await p.waitForTimeout(700);
   const closed=await p.evaluate((id)=>document.getElementById(id).hidden,pop);
   check(`clicking the map closes the ${pop} popover`,open&&closed,`open=${open} closed=${closed}`);
 }
 // 10. the in-page trackpad and wheel checks the Safari runner also runs
 await p.addScriptTag({path:path.join(__dirname,'lib','trackpadchecks.js')});
 for(const [n,ok,d] of await p.evaluate(()=>window.__trackpadChecks())) check(n,ok,d);
 console.log(res.every(Boolean)?'ALL PASS':`${res.filter(x=>!x).length} FAILED`);process.exitCode=res.every(Boolean)?0:1;
 await b.close();srv.close();});

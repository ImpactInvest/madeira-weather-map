// Touch-gesture acceptance test, run in a phone-sized Chromium with real multi-touch input:
//   node test/ui/gestures.e2e.cjs      (needs Playwright with Chromium)
// UAT for touch gestures: real CDP multi-touch, both fingers moving in the same event (as on a phone),
// cheap frames (matrices updated per frame like a real render, without the expensive volume pass).
const { chromium } = require('playwright');
const {openApp}=require('./lib/harness.cjs');
const http=require('http'),fs=require('fs'),path=require('path');
const root=process.argv[2]||path.join(__dirname,'..','..');
const types={js:'text/javascript',css:'text/css',html:'text/html',json:'application/json',png:'image/png',svg:'image/svg+xml'};
const srv=http.createServer((q,r)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u==='/')u='/index.html';const f=path.join(root,u);
 try{const b=fs.readFileSync(f);r.writeHead(200,{'content-type':types[f.split('.').pop()]||'application/octet-stream'});r.end(b)}catch{r.writeHead(404);r.end('{}')}}).listen(0,async()=>{const host=`http://localhost:${srv.address().port}`;
 const b=await chromium.launch();const ctx=await b.newContext({viewport:{width:390,height:760},deviceScaleFactor:1,isMobile:true,hasTouch:true});const p=await ctx.newPage();
 p.on('pageerror',e=>console.log('ERR',e.message));
 await openApp(p,host+'/?demo=1');
 await p.evaluate(()=>{const S=window.__mwm;S.view.renderer.render=(sc,cam)=>cam.updateMatrixWorld();document.getElementById('labels').style.display='none';});
 const cdp=await ctx.newCDPSession(p);
 const touch=(type,pts)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:pts.map(([x,y],i)=>({x,y,id:i+1}))});
 const reset=()=>p.evaluate(()=>{const S=window.__mwm,{camera,controls}=S.view;S.rig.cancel();controls.target.set(0,0.5,0);camera.position.set(0,22,22);controls.update();camera.updateMatrixWorld();});
 const state=(sx,sy)=>p.evaluate(([sx,sy])=>{const S=window.__mwm,{camera,controls}=S.view,T=controls.target,P=camera.position;
   const o=P.clone().sub(T),r=o.length();
   // ground point (plane y = target.y) under screen point
   const ndc={x:sx/innerWidth*2-1,y:-(sy/innerHeight*2-1)};
   const v=new P.constructor(ndc.x,ndc.y,0.5).unproject(camera).sub(P).normalize();const t=(T.y-P.y)/v.y;const g=P.clone().add(v.multiplyScalar(t));
   return {az:Math.atan2(o.x,o.z)*180/Math.PI,pol:Math.acos(o.y/r)*180/Math.PI,dist:r,gx:g.x,gz:g.z};},[sx,sy]);
 let MODE='together';
 const run=async(path,steps=24)=>{const p0=path(0);await touch('touchStart',p0);let prev=p0;
   for(let s=1;s<=steps;s++){const q=path(s/steps);
     if(MODE==='split'&&q.length===2){await touch('touchMove',[q[0],prev[1]]);await p.waitForTimeout(8);await touch('touchMove',q);} // one finger at a time, like iOS
     else await touch('touchMove',q);
     prev=q;await p.waitForTimeout(16);}
   await touch('touchEnd',[]);};
 const C=[195,380], res=[];
 const check=(name,ok,detail)=>{res.push(ok);console.log((ok?'PASS ':'FAIL ')+name+'  '+detail);};
 const near=(a,b,tol)=>Math.abs(a-b)<=tol; const wrap=(a)=>((a+540)%360)-180;
 for (MODE of ['together','split','slow']) { console.log('--- fingers reported '+MODE);
 if(MODE==='slow') await p.evaluate(()=>{window.__mwm.view.renderer.render=(sc,cam)=>{const t=performance.now();while(sc===window.__mwm.view.scene&&performance.now()-t<45);cam.updateMatrixWorld();};});

 // 1. twist 90° clockwise about the middle
 await reset(); let s0=await state(...C);
 await run((t)=>{const a=t*Math.PI/2;return [[C[0]-80*Math.cos(a),C[1]-80*Math.sin(a)],[C[0]+80*Math.cos(a),C[1]+80*Math.sin(a)]];});
 let s1=await state(...C);
 check('twist turns the map ~82° (90° less the 8° start)',near(wrap(s1.az-s0.az),82,6),`Δaz=${wrap(s1.az-s0.az).toFixed(1)}°`);
 check('twist keeps the point between the fingers in place',Math.hypot(s1.gx-s0.gx,s1.gz-s0.gz)<0.05*s0.dist,`moved ${Math.hypot(s1.gx-s0.gx,s1.gz-s0.gz).toFixed(2)} km`);
 check('twist does not zoom much',s1.dist/s0.dist>0.9&&s1.dist/s0.dist<1.1,`dist ${s0.dist.toFixed(1)}→${s1.dist.toFixed(1)}`);
 await p.waitForTimeout(1500); let s1b=await state(...C);
 check('twist coasts gently (≤ 25° after lifting)',Math.abs(wrap(s1b.az-s1.az))<25,`coast ${wrap(s1b.az-s1.az).toFixed(1)}°`);

 // 1a. the start of a twist has no jolt: a slow wrist turn with a little spread, as hands do. The
 // camera moves every step by about as much as its neighbours, never by many steps' worth at once
 // (the map used to wait for the fingers, then jump to catch up, and the turn started with a kick).
 if (MODE==='together') {
   await reset(); const steps=60, moves=[]; let last=null;
   const at=(t)=>{const a=t*Math.PI/6,r=80*(1+0.08*t);return [[C[0]-r*Math.cos(a),C[1]-r*Math.sin(a)],[C[0]+r*Math.cos(a),C[1]+r*Math.sin(a)]];};
   const pose=()=>p.evaluate(()=>{const {camera,controls}=window.__mwm.view;return [camera.position.x,camera.position.y,camera.position.z,controls.target.x,controls.target.z];});
   await touch('touchStart',at(0)); last=await pose();
   for(let k=1;k<=steps;k++){await touch('touchMove',at(k/steps));await p.waitForTimeout(16);const q=await pose();moves.push(Math.hypot(q[0]-last[0],q[1]-last[1],q[2]-last[2]));last=q;}
   await touch('touchEnd',[]);
   const nz=moves.filter((m)=>m>1e-6).sort((a,b)=>a-b), med=nz[Math.floor(nz.length/2)]||0, big=Math.max(...moves);
   check('a twist starts smoothly, no jump as the map catches up',nz.length>20&&big<=3*med,`largest step ${big.toFixed(3)} km, typical ${med.toFixed(3)} km`);
 }

 // 1b. one finger still, the other circles round it (how many people spin)
 await reset(); s0=await state(...C);
 await run((t)=>{const a=-t*Math.PI/3;return [[C[0]-70,C[1]],[C[0]-70+140*Math.cos(a),C[1]+140*Math.sin(a)]];});
 s1=await state(...C);
 check('pivot-finger twist turns the map ~-52° (60° less the 8° start)',near(wrap(s1.az-s0.az),-52,6),`Δaz=${wrap(s1.az-s0.az).toFixed(1)}°`);

 // 1c. real hands: jitter on every finger, a pivot that drifts with the moving finger, a pivot outside the fingers
 let seed=7; const rnd=()=>((seed=(seed*16807)%2147483647)/2147483647-0.5)*3; // ±1.5 px
 const jit=(f)=>(t)=>f(t).map(([x,y])=>[x+rnd(),y+rnd()]);
 for (const [name,f,want] of [
   ['jittery twist 90°', jit((t)=>{const a=t*Math.PI/2;return [[C[0]-80*Math.cos(a),C[1]-80*Math.sin(a)],[C[0]+80*Math.cos(a),C[1]+80*Math.sin(a)]];}), 82],
   ['pivot finger drifting with the mover', jit((t)=>{const a=-t*Math.PI/3;return [[C[0]-70+3*t,C[1]+3*t],[C[0]-70+140*Math.cos(a),C[1]+140*Math.sin(a)]];}), -52],
   ['pivot drifting downward, mover sweeping down', jit((t)=>{const a=t*Math.PI/3;return [[C[0]-70,C[1]+3*t],[C[0]-70+140*Math.cos(a),C[1]+140*Math.sin(a)]];}), 52],
   ['turn about the wrist (both fingers sweep the same way)', jit((t)=>{const a=-t*Math.PI/4,px=C[0]-150,py=C[1]+20;return [[px+90*Math.cos(a),py+90*Math.sin(a)],[px+230*Math.cos(a),py+230*Math.sin(a)]];}), -37],
   ['turn about the wrist, the other way', jit((t)=>{const a=t*Math.PI/4,px=C[0]-150,py=C[1]-20;return [[px+90*Math.cos(a),py+90*Math.sin(a)],[px+230*Math.cos(a),py+230*Math.sin(a)]];}), 37],
 ]) {
   await reset(); const q0=await state(...C); await run(f); const q1=await state(...C);
   check(name+` turns ~${want}°`, near(wrap(q1.az-q0.az),want,8) && Math.abs(q1.pol-q0.pol)<6, `Δaz=${wrap(q1.az-q0.az).toFixed(1)}° Δtilt=${(q1.pol-q0.pol).toFixed(1)}°`);
 }
 { await reset(); const q0=await state(...C); await run(jit((t)=>[[C[0]-60,C[1]-150*t],[C[0]+60,C[1]-150*t]])); const q1=await state(...C);
   check('jittery two-finger slide still tilts', q1.pol-q0.pol>15 && Math.abs(wrap(q1.az-q0.az))<3, `Δtilt=${(q1.pol-q0.pol).toFixed(1)} Δaz=${wrap(q1.az-q0.az).toFixed(1)}`); }

 // 2. pinch out ×3
 await reset(); s0=await state(...C);
 await run((t)=>{const d=40+80*t;return [[C[0]-d,C[1]],[C[0]+d,C[1]]];});
 s1=await state(...C);
 check('pinch out zooms in ~3×',near(s0.dist/s1.dist,3,0.15),`ratio ${(s0.dist/s1.dist).toFixed(2)}`);
 check('pinch keeps the point between the fingers in place',Math.hypot(s1.gx-s0.gx,s1.gz-s0.gz)<0.03*s0.dist,`moved ${Math.hypot(s1.gx-s0.gx,s1.gz-s0.gz).toFixed(2)} km`);
 check('pinch does not spin',Math.abs(wrap(s1.az-s0.az))<3,`Δaz=${wrap(s1.az-s0.az).toFixed(1)}°`);

 // 3. two fingers slide up together: tilt
 await reset(); s0=await state(...C);
 await run((t)=>[[C[0]-60,C[1]-150*t],[C[0]+60,C[1]-150*t]]);
 s1=await state(...C);
 check('two-finger slide tilts',Math.abs(s1.pol-s0.pol)>15,`polar ${s0.pol.toFixed(1)}→${s1.pol.toFixed(1)}`);
 check('tilt does not zoom or spin',near(s1.dist,s0.dist,0.5)&&Math.abs(wrap(s1.az-s0.az))<2,`dist ${s0.dist.toFixed(1)}→${s1.dist.toFixed(1)} Δaz ${wrap(s1.az-s0.az).toFixed(1)}`);

 // 4. pinch + pan: midpoint moves 100px right while spreading
 await reset(); s0=await state(...C);
 await run((t)=>{const d=50+40*t,cx=C[0]+100*t;return [[cx-d,C[1]],[cx+d,C[1]]];});
 s1=await state(C[0]+100,C[1]);
 check('the map follows the fingers while pinching',Math.hypot(s1.gx-s0.gx,s1.gz-s0.gz)<0.04*s0.dist,`moved ${Math.hypot(s1.gx-s0.gx,s1.gz-s0.gz).toFixed(2)} km`);

 // 5. one-finger drag: the point under the finger stays under it
 await reset(); s0=await state(150,420);
 await run((t)=>[[150+90*t,420-120*t]]);
 s1=await state(240,300);
 check('one-finger drag keeps the ground under the finger',Math.hypot(s1.gx-s0.gx,s1.gz-s0.gz)<0.03*s0.dist,`moved ${Math.hypot(s1.gx-s0.gx,s1.gz-s0.gz).toFixed(2)} km`);

 // 6. lift one finger mid-pinch and carry on dragging: no jump
 await reset(); 
 await touch('touchStart',[[C[0]-60,C[1]],[C[0]+60,C[1]]]); for(let s=1;s<=8;s++){await touch('touchMove',[[C[0]-60-5*s,C[1]],[C[0]+60+5*s,C[1]]]);await p.waitForTimeout(16);}
 await touch('touchEnd',[]);
 s0=await state(...C); await p.waitForTimeout(800); s1=await state(...C);
 check('no drift after a pinch ends',Math.hypot(s1.gx-s0.gx,s1.gz-s0.gz)<0.02*s0.dist,`drift ${Math.hypot(s1.gx-s0.gx,s1.gz-s0.gz).toFixed(2)} km`);

 }
 console.log('--- compass and mixed gestures');
 { await reset(); const q0=await state(...C);
   await run((t)=>[[C[0]-60,C[1]-40*Math.min(1,t*3)],[C[0]+60,C[1]-40*Math.min(1,t*3)]].map(([x,y],i)=>{const a=Math.max(0,t-0.33)*1.5*(Math.PI/2);const cx=C[0],cy=C[1]-40;const r=60;return i?[cx+r*Math.cos(a),cy+r*Math.sin(a)]:[cx-r*Math.cos(a),cy-r*Math.sin(a)];}));
   const q1=await state(...C);
   check('slide that turns into a twist ends up turning', Math.abs(wrap(q1.az-q0.az))>40, `Δaz=${wrap(q1.az-q0.az).toFixed(1)}° Δtilt=${(q1.pol-q0.pol).toFixed(1)}°`); }
 // all at once: both fingers keep sliding up (tilt) while they also twist and spread (spin and zoom);
 // the tilt must keep going once the twist starts, not freeze
 { await reset(); const q0=await state(...C);
   await run((t)=>{const up=100*t, k=Math.max(0,t-0.15)/0.85, a=k*Math.PI/3, r=60*(1+0.8*k), cx=C[0], cy=C[1]-up;
     return [[cx-r*Math.cos(a),cy-r*Math.sin(a)],[cx+r*Math.cos(a),cy+r*Math.sin(a)]];},36);
   const q1=await state(...C);
   check('slide, twist and spread in one gesture tilts, spins and zooms together',
     Math.abs(q1.pol-q0.pol)>25 && Math.abs(wrap(q1.az-q0.az))>25 && q1.dist<q0.dist*0.8,
     `Δtilt=${(q1.pol-q0.pol).toFixed(1)}° Δaz=${wrap(q1.az-q0.az).toFixed(1)}° dist ${q0.dist.toFixed(1)}→${q1.dist.toFixed(1)}`); }
 await reset(); await run((t)=>{const a=t*Math.PI*0.7;return [[C[0]-80*Math.cos(a),C[1]-80*Math.sin(a)],[C[0]+80*Math.cos(a),C[1]+80*Math.sin(a)]];});
 await p.waitForTimeout(300);
 const nd=await p.evaluate(()=>{const S=window.__mwm,{camera,controls}=S.view,T=controls.target;
   const a=T.clone().project(camera),b=T.clone().add(new T.constructor(0,0,-3)).project(camera); // 3 km north of the centre
   const sx=(b.x-a.x)*innerWidth, sy=-(b.y-a.y)*innerHeight; const north=Math.atan2(sx,-sy)*180/Math.PI; // clockwise from screen-up
   const m=/rotate\(([-\d.]+)deg\)/.exec(document.getElementById('needle').style.transform);return {north,needle:m?+m[1]:null};});
 check('needle points to north (tilted view, perspective allowed)', nd.needle!=null && Math.abs(wrap(nd.needle-nd.north))<15, `needle ${nd.needle}° vs north on screen ${nd.north.toFixed(1)}°`);
 { await p.evaluate(()=>{const {camera,controls}=window.__mwm.view;const T=controls.target;camera.position.set(T.x+0.3*Math.sin(2.1),T.y+30,T.z+0.3*Math.cos(2.1));controls.update();}); await p.waitForTimeout(400);
   const n2=await p.evaluate(()=>{const S=window.__mwm,{camera,controls}=S.view,T=controls.target;
     const a=T.clone().project(camera),b=T.clone().add(new T.constructor(0,0,-3)).project(camera);
     const north=Math.atan2((b.x-a.x)*innerWidth,(b.y-a.y)*innerHeight)*180/Math.PI;const m=/rotate\(([-\d.]+)deg\)/.exec(document.getElementById('needle').style.transform);return {north,needle:m?+m[1]:null};});
   check('needle points exactly to north when looking straight down', n2.needle!=null && Math.abs(wrap(n2.needle-n2.north))<3, `needle ${n2.needle}° vs north ${n2.north.toFixed(1)}°`); }
 const b4=await p.evaluate(()=>{const {camera,controls}=window.__mwm.view;return {t:controls.target.toArray(),d:camera.position.distanceTo(controls.target),y:camera.position.y-controls.target.y,h:window.__mwm.rig.heading()};});
 await p.tap('#compass'); await p.waitForTimeout(500);
 const mid=await p.evaluate(()=>window.__mwm.rig.heading());
 await p.waitForTimeout(1500);
 const af=await p.evaluate(()=>{const {camera,controls}=window.__mwm.view;return {t:controls.target.toArray(),d:camera.position.distanceTo(controls.target),y:camera.position.y-controls.target.y,h:window.__mwm.rig.heading()};});
 check('compass tap turns north up', Math.abs(wrap(af.h))<0.5, `heading ${b4.h.toFixed(1)}° → (${mid.toFixed(1)}° mid-turn) → ${af.h.toFixed(2)}°`);
 check('compass turn is gradual', Math.abs(wrap(mid))>2 && Math.abs(wrap(mid))<Math.abs(wrap(b4.h)), `mid-turn ${mid.toFixed(1)}°`);
 check('compass turn keeps place, zoom and tilt', Math.hypot(af.t[0]-b4.t[0],af.t[2]-b4.t[2])<0.01 && Math.abs(af.d-b4.d)<0.01 && Math.abs(af.y-b4.y)<0.01, `centre moved ${Math.hypot(af.t[0]-b4.t[0],af.t[2]-b4.t[2]).toFixed(3)} km, dist ${b4.d.toFixed(2)}→${af.d.toFixed(2)}`);
 // Two fingers rarely lift at the same instant. A pinch still moving when they lift glides on a little;
 // one that had stopped, or whose second finger drags on, does not.
 console.log('--- glide after a pinch');
 // Real finger time stamps (CDP `timestamp`), since the sandbox's slow frames would otherwise stretch the gaps.
 let T=0; const touchT=(type,pts,ms=16)=>{T+=ms/1000;return cdp.send('Input.dispatchTouchEvent',{type,timestamp:T,touchPoints:pts.map(([x,y],i)=>({x,y,id:i+1}))});};
 const pinchLift=async(holdMs,dragAfter)=>{await reset(); T=Date.now()/1000;
   await touchT('touchStart',[[C[0]-50,C[1]],[C[0]+50,C[1]]]);
   for(let s=1;s<=10;s++){await touchT('touchMove',[[C[0]-50-8*s,C[1]],[C[0]+50+8*s,C[1]]]);await p.waitForTimeout(16);}
   await touchT('touchEnd',[[C[0]-130,C[1]]],16+holdMs); // one finger (id 1) lifts first; the other (id 2) stays
   // a short drag that then rests, so neither pan momentum nor the time limit hides a wrong glide
   if(dragAfter){for(let s=1;s<=3;s++){T+=0.016;await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',timestamp:T,touchPoints:[{x:C[0]+130-12*s,y:C[1],id:2}]});await p.waitForTimeout(16);} T+=0.1;}
   await touchT('touchEnd',[],dragAfter?16:40);
   const a=await state(...C); await p.waitForTimeout(1000); const b2=await state(...C); return a.dist/b2.dist;};
 let g=await pinchLift(0,false);
 check('a pinch still moving when the fingers lift glides on gently',g>1.03&&g<1.45,`extra zoom ×${g.toFixed(3)}`);
 g=await pinchLift(250,false);
 check('a pinch that had stopped does not glide',Math.abs(g-1)<0.005,`extra zoom ×${g.toFixed(3)}`);
 g=await pinchLift(0,true);
 check('dragging on with the second finger does not glide',Math.abs(g-1)<0.005,`extra zoom ×${g.toFixed(3)}`);

 console.log(res.every(Boolean)?"ALL PASS":`${res.filter(x=>!x).length} FAILED`); process.exitCode=res.every(Boolean)?0:1;
 await b.close();srv.close();});

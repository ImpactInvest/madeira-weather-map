// Map-marker smoothness check (phone-sized Chromium): samples every marker each frame during a pan and spin.
//   node test/ui/markers.e2e.cjs
const engine = require('playwright')[process.env.BROWSER || 'chromium']; // BROWSER=webkit runs it in Safari's engine
const {openApp}=require('./lib/harness.cjs');
const http=require('http'),fs=require('fs'),path=require('path');
const root=process.argv[2]||path.join(__dirname,'..','..');
const types={js:'text/javascript',css:'text/css',html:'text/html',json:'application/json',png:'image/png',svg:'image/svg+xml'};
const srv=http.createServer((q,r)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u==='/')u='/index.html';const f=path.join(root,u);
 try{const b=fs.readFileSync(f);r.writeHead(200,{'content-type':types[f.split('.').pop()]||'application/octet-stream'});r.end(b)}catch{r.writeHead(404);r.end('{}')}}).listen(0,async()=>{const host=`http://localhost:${srv.address().port}`;
 const b=await engine.launch();const ctx=await b.newContext({viewport:{width:390,height:760},deviceScaleFactor:1,isMobile:true,hasTouch:true});const p=await ctx.newPage();
 p.on('pageerror',e=>console.log('ERR',e.message));
 await openApp(p,host+'/?demo=1');
 const out=await p.evaluate(async()=>{
   const S=window.__mwm,{camera,controls,renderer}=S.view; renderer.render=(sc,c)=>c.updateMatrixWorld(); document.getElementById('lCams').click(); // markers of both kinds
   S.rig.cancel(); controls.target.set(-20,0.5,0); camera.position.set(-20,14,16); controls.update();
   await new Promise(r=>setTimeout(r,800));
   const labs=S.labels, rec=labs.map(()=>[]); let tUpd=0,n=0;
   const orig=window.__mwmUpd;
   // steady pan and a slow spin for 3 s, sampled every frame
   const t0=performance.now();
   await new Promise(res=>{const f=()=>{const t=(performance.now()-t0)/1000; if(t>3) return res();
     controls.target.x=-20+t*6; camera.position.x=-20+t*6+Math.sin(t*0.6)*6; camera.position.z=16*Math.cos(t*0.6); controls.update();
     requestAnimationFrame((ts)=>{labs.forEach((L,i)=>{const m=/translate3d\(([-\d.]+)px,\s*([-\d.]+)px/.exec(L.el.style.transform||'');rec[i].push({x:m?+m[1]:null,y:m?+m[2]:null,a:+(L.el.style.opacity||0),ts});});f();});};f();});
   // per marker: biggest opacity jump in one frame; jerk = how unevenly a visible marker moves
   let maxJump=0, jerk=[], snapped=0, frac=0;
   rec.forEach(r=>{for(let i=1;i<r.length;i++){const frames=Math.max(1,(r[i].ts-r[i-1].ts)/16.7);maxJump=Math.max(maxJump,Math.abs(r[i].a-r[i-1].a)/frames);} // per 60 Hz frame of real time
     for(let i=2;i<r.length;i++){if(r[i].a>0.5&&r[i-1].a>0.5&&r[i-2].a>0.5&&r[i].x!=null){const ax=r[i].x-2*r[i-1].x+r[i-2].x, ay=r[i].y-2*r[i-1].y+r[i-2].y;jerk.push(Math.hypot(ax,ay));if(r[i].x%1!==0)frac++;else snapped++;}}});
   jerk.sort((a,b)=>a-b);
   const vis=rec.map(r=>r[r.length-1].a>0.5).filter(Boolean).length;
   // overlap of visible markers at the end
   const pts=labs.map((L,i)=>({...rec[i][rec[i].length-1],cam:L.kind==='cam'})).filter(q=>q.a>0.5);
   let overl=0;for(let i=0;i<pts.length;i++)for(let j=i+1;j<pts.length;j++)if(Math.abs(pts[i].x-pts[j].x)<14&&Math.abs(pts[i].y-pts[j].y)<14)overl++;
   // cost of updateLabels
   const tA=performance.now(); for(let i=0;i<200;i++) S.__upd?.(); 
   return {frames:rec[0].length, markers:labs.length, visibleAtEnd:vis, maxOpacityJumpPerFrame:+maxJump.toFixed(3), jerkMedianPx:+(jerk[jerk.length>>1]||0).toFixed(3), jerkP99Px:+(jerk[Math.floor(jerk.length*0.99)]||0).toFixed(3), subpixelShare:+(frac/(frac+snapped)).toFixed(2), overlappingVisiblePairs:overl, hiddenBehindTerrain:labs.filter(L=>L.hidden).length};
 });
 console.log(JSON.stringify(out));
 const checks=[['no marker pops (opacity changes ≤ 0.2 per 1/60 s)',out.maxOpacityJumpPerFrame<=0.2],['markers move with sub-pixel precision',out.subpixelShare>=0.9],['no two visible markers overlap',out.overlappingVisiblePairs===0],['markers glide evenly (median jerk < 1 px)',out.jerkMedianPx<1]];
 // markers behind mountains: a low view along the island from the east, drifting for 3 s
 await p.setViewportSize({width:1280,height:800});
 const occ=await p.evaluate(async()=>{const S=window.__mwm,{camera,controls}=S.view;S.rig.cancel();
   const set=(t)=>{controls.target.set(-12,1.6,t*0.8);camera.position.set(22,2.8,5+t*0.8);controls.update();};set(0);
   await new Promise(r=>setTimeout(r,700));
   const prev=new Map(),flips=new Map(),hid=new Set();const t0=performance.now();
   await new Promise(res=>{const f=()=>{const t=(performance.now()-t0)/1000;if(t>3)return res();set(t);
     requestAnimationFrame(()=>{for(const L of S.labels){if(L.kind!=='spot')continue;const h=!!L.hidden;if(h)hid.add(L);if(prev.has(L)&&prev.get(L)!==h)flips.set(L,(flips.get(L)||0)+1);prev.set(L,h);}f();});};f();});
   return {hidden:hid.size,maxFlips:Math.max(0,...flips.values())};});
 console.log(JSON.stringify(occ));
 checks.push(['markers behind mountains are hidden',occ.hidden>=5],['hiding does not flicker (≤ 2 switches per marker in 3 s)',occ.maxFlips<=2]);
 for(const [n,ok] of checks) console.log((ok?'PASS ':'FAIL ')+n);
 process.exitCode=checks.every(c=>c[1])?0:1;
 await b.close();srv.close();});

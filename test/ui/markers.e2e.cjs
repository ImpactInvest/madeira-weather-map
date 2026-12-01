// Map-marker smoothness check (phone-sized Chromium): samples every marker each frame during a pan and spin.
//   node test/ui/markers.e2e.cjs
const { chromium } = require('playwright');
const http=require('http'),fs=require('fs'),path=require('path');
const root=process.argv[2]||path.join(__dirname,'..','..');
const types={js:'text/javascript',css:'text/css',html:'text/html',json:'application/json',png:'image/png'};
const srv=http.createServer((q,r)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u==='/')u='/index.html';const f=path.join(root,u);
 try{const b=fs.readFileSync(f);r.writeHead(200,{'content-type':types[f.split('.').pop()]||'application/octet-stream'});r.end(b)}catch{r.writeHead(404);r.end('{}')}}).listen(8775,async()=>{
 const b=await chromium.launch();const ctx=await b.newContext({viewport:{width:390,height:760},deviceScaleFactor:1,isMobile:true,hasTouch:true});const p=await ctx.newPage();
 p.on('pageerror',e=>console.log('ERR',e.message));
 await p.goto('http://localhost:8775/?demo=1'); await p.waitForTimeout(9000);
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
     requestAnimationFrame(()=>{labs.forEach((L,i)=>{const m=/translate3d\(([-\d.]+)px,\s*([-\d.]+)px/.exec(L.el.style.transform||'');rec[i].push({x:m?+m[1]:null,y:m?+m[2]:null,a:+(L.el.style.opacity||0)});});f();});};f();});
   // per marker: biggest opacity jump in one frame; jerk = how unevenly a visible marker moves
   let maxJump=0, jerk=[], snapped=0, frac=0;
   rec.forEach(r=>{for(let i=1;i<r.length;i++){maxJump=Math.max(maxJump,Math.abs(r[i].a-r[i-1].a));}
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
 const checks=[['no marker pops (opacity changes ≤ 0.2 per frame)',out.maxOpacityJumpPerFrame<=0.2],['markers move with sub-pixel precision',out.subpixelShare>=0.9],['no two visible markers overlap',out.overlappingVisiblePairs===0],['markers glide evenly (median jerk < 1 px)',out.jerkMedianPx<1]];
 for(const [n,ok] of checks) console.log((ok?'PASS ':'FAIL ')+n);
 process.exitCode=checks.every(c=>c[1])?0:1;
 await b.close();srv.close();});

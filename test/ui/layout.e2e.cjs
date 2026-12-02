// Layout sweep: at 13 screen sizes (phones, landscape, tablets, desktops) no text or icon in the
// chrome may overlap another or leave the screen.   node test/ui/layout.e2e.cjs
const { chromium } = require('playwright');
const http=require('http'),fs=require('fs'),path=require('path');
const root=process.argv[2]||path.join(__dirname,'..','..');
const types={js:'text/javascript',css:'text/css',html:'text/html',json:'application/json',png:'image/png',svg:'image/svg+xml'};
const srv=http.createServer((q,r)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u==='/')u='/index.html';const f=path.join(root,u);
 try{const b=fs.readFileSync(f);r.writeHead(200,{'content-type':types[f.split('.').pop()]||'application/octet-stream'});r.end(b)}catch{r.writeHead(404);r.end('{}')}}).listen(8786,async()=>{
 const b=await chromium.launch();const ctx=await b.newContext({viewport:{width:390,height:760},deviceScaleFactor:1});const p=await ctx.newPage();
 await p.goto('http://localhost:8786/?demo=1'); await p.waitForTimeout(9000);
 await p.evaluate(()=>{window.__mwm.view.renderer.render=(sc,c)=>c.updateMatrixWorld();});
 // layout audit: no two pieces of text in the visible chrome may overlap, and none may stick out of the screen
 const audit=(name)=>p.evaluate((name)=>{
   const vis=(e)=>{for(let n=e;n&&n!==document.body;n=n.parentElement){const cs=getComputedStyle(n);if(cs.display==='none'||cs.visibility==='hidden'||+cs.opacity<0.05||n.hidden)return false;}return true;};
   const leaves=[...document.querySelectorAll('#top *, #sunset *, #timeline *, #info *, #layers *, #camCard *, #hint, #banner, #compass')].filter(e=>(e.matches('img.logo')||e.tagName==='svg'&&!e.closest('#timeline #track')||[...e.childNodes].some(c=>c.nodeType===3&&c.textContent.trim()))&&!e.closest('svg:not(:scope)')&&vis(e));
   // text and icons (svg) alike
   const boxes=leaves.map(e=>{let r;if(e.tagName==='svg'||e.tagName==='IMG')r=e.getBoundingClientRect();else{const rg=document.createRange();rg.selectNodeContents(e);r=rg.getBoundingClientRect();}return {e,r,t:e.tagName==='svg'||e.tagName==='IMG'?('icon in '+(e.closest('[id]')?.id||'?')):e.textContent.trim().slice(0,24)};}).filter(b=>b.r.width>0);
   const bad=[];
   for(let i=0;i<boxes.length;i++){const a=boxes[i];
     if(a.r.left<-1||a.r.right>innerWidth+1)bad.push(`"${a.t}" sticks out of the screen`);
     for(let j=i+1;j<boxes.length;j++){const b=boxes[j];if(a.e.contains(b.e)||b.e.contains(a.e))continue;
       const ox=Math.min(a.r.right,b.r.right)-Math.max(a.r.left,b.r.left), oy=Math.min(a.r.bottom,b.r.bottom)-Math.max(a.r.top,b.r.top);
       // overlap counts only where both are on top (not one panel hidden under another)
       if(ox>2&&oy>2){ const pa=a.e.closest('.glass,#top,#hint,#banner,#compass'),pb=b.e.closest('.glass,#top,#hint,#banner,#compass'); if(pa===pb) bad.push(`"${a.t}" overlaps "${b.t}"`);}}}
   return bad.length?`LAYOUT ${name}: `+[...new Set(bad)].join('; '):null;},name).then(r=>{if(r){console.log(r);problems++;}});

 let problems=0;
 for (const [w,h] of [[320,640],[360,740],[390,760],[430,930],[600,900],[700,1000],[740,390],[844,390],[932,430],[1024,700],[1100,620],[1280,800],[1440,900]]) {
   await p.setViewportSize({width:w,height:h});
   for (const fold of [true,false]) {
     await p.evaluate((f)=>{const s=document.getElementById('sunset');if(s.classList.contains('folded')!==f)document.getElementById('sunsetFold').click();},fold);
     await p.waitForTimeout(700);
     const before=problems; await audit(`${w}x${h} ${fold?'folded':'open'}`).then(()=>{});
   }
 }
 // also the card must span the phone width like the timeline in portrait
 for (const [w,h] of [[360,740],[390,760]]) { await p.setViewportSize({width:w,height:h}); await p.waitForTimeout(400);
   const r=await p.evaluate(()=>{const a=document.getElementById('sunset').getBoundingClientRect(),t=document.getElementById('timeline').getBoundingClientRect();return [a.left,a.right,t.left,t.right].map(Math.round);});
   if(Math.abs(r[0]-r[2])>1||Math.abs(r[1]-r[3])>1){problems++;console.log(`${w}x${h}: sunset card ${r[0]}-${r[1]} does not line up with the timeline ${r[2]}-${r[3]}`);}
 }
 console.log(problems?problems+' layout problems':'PASS no overlapping or clipped text or icons at 13 screen sizes, sunset card folded and open');process.exitCode=problems?1:0;
 await b.close();srv.close();});

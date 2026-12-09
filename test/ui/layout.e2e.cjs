// Layout sweep: at 13 screen sizes (phones, landscape, tablets, desktops) no text or icon in the
// chrome may overlap another or leave the screen.   node test/ui/layout.e2e.cjs
const engine = require('playwright')[process.env.BROWSER || 'chromium']; // BROWSER=webkit runs it in Safari's engine
const {openApp}=require('./lib/harness.cjs');
const http=require('http'),fs=require('fs'),path=require('path');
const root=process.argv[2]||path.join(__dirname,'..','..');
const types={js:'text/javascript',css:'text/css',html:'text/html',json:'application/json',png:'image/png',svg:'image/svg+xml'};
const srv=http.createServer((q,r)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u==='/')u='/index.html';const f=path.join(root,u);
 try{const b=fs.readFileSync(f);r.writeHead(200,{'content-type':types[f.split('.').pop()]||'application/octet-stream'});r.end(b)}catch{r.writeHead(404);r.end('{}')}}).listen(0,async()=>{const host=`http://localhost:${srv.address().port}`;
 const b=await engine.launch();const ctx=await b.newContext({viewport:{width:390,height:760},deviceScaleFactor:1});const p=await ctx.newPage();
 await openApp(p,host+'/?demo=1');
 await p.evaluate(()=>{window.__mwm.view.renderer.render=(sc,c)=>c.updateMatrixWorld();});
 // layout audit: no two pieces of text in the visible chrome may overlap, and none may stick out of the screen
 const audit=(name)=>p.evaluate((name)=>{
   const vis=(e)=>{for(let n=e;n&&n!==document.body;n=n.parentElement){const cs=getComputedStyle(n);if(cs.display==='none'||cs.visibility==='hidden'||+cs.opacity<0.05||n.hidden)return false;}return true;};
   const leaves=[...document.querySelectorAll('#top *, #timeline *, #info *, #layers *, #camCard *, #trailCard *, #sos *, #hint, #banner, #compass')].filter(e=>(e.matches('img.logo')||e.tagName==='svg'&&!e.closest('#timeline #track')||[...e.childNodes].some(c=>c.nodeType===3&&c.textContent.trim()))&&!e.closest('svg:not(:scope)')&&vis(e));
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
   await p.waitForTimeout(700);
   await audit(`${w}x${h}`);
 }
 // again with the hiking routes on and the route with the longest name open
 await p.evaluate(()=>{document.getElementById('lTrails').click();document.getElementById('lAlt').click();
   const t=window.__mwm.trails.trails.reduce((a,b)=>b.name.length>a.name.length?b:a);window.__mwm.labels.find(L=>L.ref===t).el.click();});
 for (const [w,h] of [[320,640],[360,740],[390,760],[430,930],[600,900],[700,1000],[740,390],[844,390],[932,430],[1024,700],[1100,620],[1280,800],[1440,900]]) {
   await p.setViewportSize({width:w,height:h});
   await p.waitForTimeout(700);
   await audit(`${w}x${h} route card`);
   const r=await p.evaluate(()=>{const c=document.getElementById('trailCard').getBoundingClientRect(),t=document.getElementById('timeline').getBoundingClientRect();return {c:[c.left,c.top,c.right,c.bottom],ok:!document.getElementById('trailCard').hidden&&c.left>=0&&c.right<=innerWidth&&c.top>=0&&(c.bottom<=t.top+1)};});
   if(!r.ok){console.log(`LAYOUT ${w}x${h}: route card off screen or over the timeline ${JSON.stringify(r.c)}`);problems++;}
 }
 // and with the emergency numbers open: the whole sheet on screen, above the timeline, the 112 button visible without scrolling
 await p.evaluate(()=>{document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));document.getElementById('sosBtn').click();});
 for (const [w,h] of [[320,640],[360,740],[390,760],[430,930],[600,900],[700,1000],[740,390],[844,390],[932,430],[1024,700],[1100,620],[1280,800],[1440,900]]) {
   await p.setViewportSize({width:w,height:h});
   await p.waitForTimeout(700);
   await audit(`${w}x${h} emergency numbers`);
   const r=await p.evaluate(()=>{const s=document.getElementById('sos'),c=s.getBoundingClientRect(),t=document.getElementById('timeline').getBoundingClientRect(),m=s.querySelector('.call.main').getBoundingClientRect();
     return {c:[c.left,c.top,c.right,c.bottom],ok:!s.hidden&&c.left>=0&&c.right<=innerWidth&&c.top>=0&&c.bottom<=t.top+1&&m.bottom<=c.bottom&&m.top>=c.top};});
   if(!r.ok){console.log(`LAYOUT ${w}x${h}: emergency sheet off screen, over the timeline or 112 hidden ${JSON.stringify(r.c)}`);problems++;}
 }
 console.log(problems?problems+' layout problems':'PASS no overlapping or clipped text or icons at 13 screen sizes, with and without a route card, and with the emergency numbers open');process.exitCode=problems?1:0;
 await b.close();srv.close();});

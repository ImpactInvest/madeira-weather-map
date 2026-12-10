// Timeline steadiness: while the slider is dragged or the forecast plays, the track must not change
// size and the thumb must stay under the pointer. Then, at each size, the shared checks in
// lib/timelinechecks.js: two hours back, now/sunrise/sunset ticks on their moments, tidy labels.   node test/ui/timeline.e2e.cjs
const engine = require('playwright')[process.env.BROWSER || 'chromium']; // BROWSER=webkit runs it in Safari's engine
const {openApp}=require('./lib/harness.cjs');
const http=require('http'),fs=require('fs'),path=require('path');
const root=process.argv[2]||path.join(__dirname,'..','..');
const types={js:'text/javascript',css:'text/css',html:'text/html',json:'application/json',png:'image/png',svg:'image/svg+xml'};
const srv=http.createServer((q,r)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u==='/')u='/index.html';const f=path.join(root,u);
 try{const b=fs.readFileSync(f);r.writeHead(200,{'content-type':types[f.split('.').pop()]||'application/octet-stream'});r.end(b)}catch{r.writeHead(404);r.end('{}')}}).listen(0,async()=>{const host=`http://localhost:${srv.address().port}`;
 const b=await engine.launch();const ctx=await b.newContext({viewport:{width:1280,height:800},deviceScaleFactor:1});const p=await ctx.newPage();
 p.on('pageerror',e=>console.log('ERR',e.message));
 await openApp(p,host+'/?demo=1');
 await p.evaluate(()=>{window.__mwm.view.renderer.render=(sc,cam)=>cam.updateMatrixWorld();});
 const res=[]; const check=(name,ok,detail)=>{res.push(ok);console.log((ok?'PASS ':'FAIL ')+name+'  '+detail);};
 const geo=()=>p.evaluate(()=>{const t=document.getElementById('track').getBoundingClientRect(),s=document.getElementById('time'),
   f=(+s.value-+s.min)/(+s.max-+s.min),thumb=t.left+f*t.width;return {w:t.width,l:t.left,thumb};});
 await p.addScriptTag({path:path.join(__dirname,'lib','timelinechecks.js')});
 for (const [w,h] of [[1280,800],[700,1000],[390,760],[320,640],[844,390]]) {
   await p.setViewportSize({width:w,height:h}); await p.waitForTimeout(700);
   await p.evaluate(()=>document.getElementById('now').click()); await p.waitForTimeout(300);
   let g=await geo(); const y=await p.evaluate(()=>{const r=document.getElementById('time').getBoundingClientRect();return r.top+r.height/2;});
   const widths=[], offs=[];
   await p.mouse.move(g.thumb,y); await p.mouse.down();
   for(let i=1;i<=24;i++){const x=g.l+g.w*(0.05+0.9*i/24);await p.mouse.move(x,y);await p.waitForTimeout(30);const q=await geo();widths.push(q.w);offs.push(Math.abs(q.thumb-x));}
   await p.mouse.up();
   const dw=Math.max(...widths)-Math.min(...widths);
   check(`${w}×${h}: track keeps its size while dragging`,dw<0.5,`width varied ${dw.toFixed(1)} px`);
   check(`${w}×${h}: thumb stays under the pointer`,Math.max(...offs)<12,`max offset ${Math.max(...offs).toFixed(1)} px`);
   await p.evaluate(()=>document.getElementById('now').click()); await p.evaluate(()=>document.getElementById('play').click());
   const pw=[];for(let i=0;i<15;i++){await p.waitForTimeout(200);pw.push((await geo()).w);}
   await p.evaluate(()=>document.getElementById('play').click());
   const dp=Math.max(...pw)-Math.min(...pw);
   check(`${w}×${h}: track keeps its size while playing`,dp<0.5,`width varied ${dp.toFixed(1)} px`);
   for (const [n,ok,d] of await p.evaluate(()=>window.__timelineChecks())) check(`${w}×${h}: ${n}`,ok,d);
 }
 console.log(res.every(Boolean)?'ALL PASS':`${res.filter(x=>!x).length} FAILED`);process.exitCode=res.every(Boolean)?0:1;
 await b.close();srv.close();});

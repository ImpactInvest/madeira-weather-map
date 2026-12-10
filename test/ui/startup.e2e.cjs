// The welcome screen must always lift. Simulates a GPU driver that never reports shaders as compiled
// (KHR_parallel_shader_compile stuck at "not ready", as some Safari versions do) and a texture worker
// that never answers: the map must still start.
//   node test/ui/startup.e2e.cjs
const engine = require('playwright')[process.env.BROWSER || 'chromium']; // BROWSER=webkit runs it in Safari's engine
const http=require('http'),fs=require('fs'),path=require('path');
const root=process.argv[2]||path.join(__dirname,'..','..');
const types={js:'text/javascript',css:'text/css',html:'text/html',json:'application/json',png:'image/png',svg:'image/svg+xml'};
const srv=http.createServer((q,r)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u==='/')u='/index.html';const f=path.join(root,u);
 try{const b=fs.readFileSync(f);r.writeHead(200,{'content-type':types[f.split('.').pop()]||'application/octet-stream'});r.end(b)}catch{r.writeHead(404);r.end('{}')}}).listen(0,async()=>{const host=`http://localhost:${srv.address().port}`;
 const b=await engine.launch();const res=[];
 for (const [name,init] of [
   ['shaders never report ready',()=>{const P=WebGL2RenderingContext.prototype,ge=P.getExtension,gp=P.getProgramParameter;
     P.getExtension=function(n){return n==='KHR_parallel_shader_compile'?{COMPLETION_STATUS_KHR:37297,maxShaderCompilerThreadsKHR(){}}:ge.call(this,n);};
     P.getProgramParameter=function(p,k){return k===37297?false:gp.call(this,p,k);};}],
   ['texture worker never answers',()=>{const W=window.Worker;window.Worker=class extends W{constructor(u,o){super(String(u).includes('noise')?'data:text/javascript,':u,o);}};}],
 ]) {
   const p=await (await b.newContext({viewport:{width:900,height:600}})).newPage();
   await p.addInitScript(init);
   await p.addInitScript(()=>{const iv=setInterval(()=>{const S=window.__mwm;if(S?.view?.renderer){S.view.renderer.render=(s,c)=>c.updateMatrixWorld();clearInterval(iv);}},1);});
   await p.goto(host+'/?demo=1');
   const ok=await p.waitForFunction(()=>document.body.classList.contains('ready'),null,{timeout:30000}).then(()=>true,()=>false);
   res.push(ok);console.log((ok?'PASS ':'FAIL ')+`${name}: the map still starts`);
   await p.context().close();
 }
 console.log(res.every(Boolean)?'ALL PASS':`${res.filter(x=>!x).length} FAILED`);process.exitCode=res.every(Boolean)?0:1;
 await b.close();srv.close();});

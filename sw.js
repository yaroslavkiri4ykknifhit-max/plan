/* Isolated by deployment path; only this app's caches are managed. */
'use strict';
const ROOT=new URL('./',self.registration.scope);
const PREFIX='hod27:'+ROOT.pathname+':';
const CACHE=PREFIX+'2027-01-real-film-r3';
const SHELL=['index.html','style.css','app.js','motion.css','motion.js','film-poster.webp','film-poster-mobile.webp','plan-data.js','manifest.webmanifest','headline.woff2','OFL-Oswald.txt','apple-touch-icon.png','icon-192.png','icon-512.png'].map(x=>new URL(x,ROOT).href);
const VIDEOS=['film-wide.mp4','film-mobile.mp4'].map(x=>new URL(x,ROOT).href);
const INDEX=SHELL[0];
const primes=new Map();

function fullVideo(res){
 return res&&res.status===200&&!res.redirected&&!res.headers.has('Content-Range');
}
async function whole(cache,url){
 const hit=await cache.match(url);
 return fullVideo(hit)?hit:undefined;
}
async function saveWhole(cache,url,res){
 if(!fullVideo(res))return;
 try{await cache.put(url,res.clone())}catch{/* optional video cannot break planner */}
}
function primeVideo(cache,url){
 if(primes.has(url))return primes.get(url);
 const task=(async()=>{
  if(await whole(cache,url))return;
  const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),8000);
  try{
   // Always fetch the complete representation, not the playback Range request.
   const res=await fetch(new Request(url,{cache:'reload',signal:abort.signal}));
   await saveWhole(cache,url,res);
  }catch{/* optional media */}finally{clearTimeout(timer)}
 })().finally(()=>primes.delete(url));
 primes.set(url,task);return task;
}
self.addEventListener('install',event=>{
 event.waitUntil((async()=>{
  const cache=await caches.open(CACHE);
  await cache.addAll(SHELL.map(u=>new Request(u,{cache:'reload'})));
  // A missing/slow movie is nonfatal to installation and offline functionality.
  await Promise.allSettled(VIDEOS.map(u=>primeVideo(cache,u)));
  await self.skipWaiting();
 })());
});
self.addEventListener('activate',event=>{
 event.waitUntil((async()=>{
  const keys=await caches.keys();
  await Promise.all(keys.filter(x=>x.startsWith(PREFIX)&&x!==CACHE).map(x=>caches.delete(x)));
  await self.clients.claim();
 })());
});
function validInteger(x){return /^\d+$/.test(x)&&Number.isSafeInteger(Number(x))}
async function ranged(res,value){
 const buf=await res.arrayBuffer(),total=buf.byteLength;
 const headers=new Headers(res.headers);
 headers.delete('Content-Encoding');headers.delete('Transfer-Encoding');
 headers.set('Content-Type','video/mp4');headers.set('Accept-Ranges','bytes');
 const invalid=()=>{
  headers.set('Content-Range','bytes */'+total);headers.set('Content-Length','0');
  return new Response(null,{status:416,statusText:'Range Not Satisfiable',headers});
 };
 const m=/^bytes=(\d*)-(\d*)$/i.exec(value.trim());
 if(!m||!total||(!m[1]&&!m[2]))return invalid();
 let from,to;
 if(!m[1]){
  if(!validInteger(m[2])||Number(m[2])===0)return invalid();
  from=Math.max(0,total-Number(m[2]));to=total-1;
 }else{
  if(!validInteger(m[1])||(m[2]&&!validInteger(m[2])))return invalid();
  from=Number(m[1]);to=m[2]?Math.min(total-1,Number(m[2])):total-1;
  if(from>=total||from>to)return invalid();
 }
 headers.set('Content-Range','bytes '+from+'-'+to+'/'+total);
 headers.set('Content-Length',String(to-from+1));
 return new Response(buf.slice(from,to+1),{status:206,statusText:'Partial Content',headers});
}
async function serveVideo(request,canonical){
 const cache=await caches.open(CACHE),hit=await whole(cache,canonical),range=request.headers.get('Range');
 if(hit)return range?ranged(hit,range):hit;
 try{
  const fresh=await fetch(request);
  // Never poison the cached whole representation with a 206/partial response.
  if(fullVideo(fresh)){
   await saveWhole(cache,canonical,fresh);
   return range?ranged(fresh,range):fresh;
  }
  return fresh;
 }catch{
  const now=await whole(cache,canonical);
  if(now)return range?ranged(now,range):now;
  return new Response(null,{status:503,statusText:'Video unavailable'});
 }
}
self.addEventListener('fetch',event=>{
 const req=event.request;
 if(req.method!=='GET')return;
 const url=new URL(req.url);
 if(url.origin!==ROOT.origin||!url.pathname.startsWith(ROOT.pathname))return;
 const navigation=req.mode==='navigate'&&(url.pathname===ROOT.pathname||url.pathname===new URL(INDEX).pathname);
 const canonical=navigation?INDEX:new URL(url.pathname,ROOT.origin).href;
 if(VIDEOS.includes(canonical)){
  event.respondWith(serveVideo(req,canonical));
  // Prime once after a failed installation or on a subsequent online visit.
  event.waitUntil(caches.open(CACHE).then(c=>primeVideo(c,canonical)).catch(()=>{}));
  return;
 }
 if(!SHELL.includes(canonical))return;
 event.respondWith((async()=>{
  const cache=await caches.open(CACHE);
  try{
   const fresh=await fetch(new Request(req,{cache:'no-cache'}));
   if(fresh.ok&&!fresh.redirected){
    try{await cache.put(canonical,fresh.clone())}catch{/* quota */}
    return fresh;
   }
   return (await cache.match(canonical))||fresh;
  }catch{return (await cache.match(canonical))||Response.error()}
 })());
});

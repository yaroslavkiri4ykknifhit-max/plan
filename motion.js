/* A single, continuous shot of real camera footage. The last frame becomes
 * today's cover. Video is optional; the planner never waits behind a spinner. */
(()=>{
'use strict';
const $=s=>document.querySelector(s);
const film=$('#intro-motion'),cover=$('#film-cover'),date=$('#campaign-date-digits'),today=$('#campaign-today'),skip=$('#intro-skip'),replay=$('#intro-replay'),video=$('#film-video');
if(!film||!cover||!date||!today||!skip||!replay||!video)return;
const frame=film.querySelector('.film-frame'),shade=film.querySelector('.film-underlay'),title=$('#motion-day-label');
const reduced=matchMedia('(prefers-reduced-motion: reduce)'),portrait=matchMedia('(max-aspect-ratio: 3/4)');
const dateFmt=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long'}),fullFmt=new Intl.DateTimeFormat('ru-RU',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
const pad=n=>String(n).padStart(2,'0'),iso=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const clamp=x=>Math.max(0,Math.min(1,x)),smooth=x=>{x=clamp(x);return x*x*(3-2*x)};
const LAST='hod27.realfilm.last';
let token=0,pending=false,running=false,pendingCleanup=null,raf=0,deadline=0,stall=0,midnight=0,focused=null,lastMedia='',rect=null,startClock=0,lastClock=0;
function refreshDay(){
 const d=new Date(),id=iso(d),txt=dateFmt.format(d),full=fullFmt.format(d),y=d.getFullYear();
 date.dateTime=title.dateTime=id;date.textContent=title.textContent=txt;date.setAttribute('aria-label',full);
 film.dataset.today=film.dataset.currentDate=id;film.setAttribute('aria-label','Вступление. '+full+'.');
 today.setAttribute('aria-label',y===2027?'Открыть план на '+txt:y<2027?'Открыть начало плана 2027 года':'Открыть конец плана 2027 года');
 clearTimeout(midnight);midnight=setTimeout(refreshDay,Math.max(1000,new Date(y,d.getMonth(),d.getDate()+1,0,0,0,50)-d));
}
function recent(){
 try{const t=Number(sessionStorage.getItem(LAST)),kind=performance.getEntriesByType?.('navigation')?.[0]?.type;return (kind==='reload'||kind==='back_forward')&&t>0&&Date.now()-t>=0&&Date.now()-t<18000}
 catch{return false}
}
function markRecent(){try{sessionStorage.setItem(LAST,String(Date.now()))}catch{}}
function phase(p){if(film.dataset.phase!==p)film.dataset.phase=p}
function resetVisual(){
 frame.style.cssText='';shade.style.opacity='1';title.style.cssText='';skip.style.opacity='.82';phase('idle');
}
function finish(){
 ++token;pending=false;if(pendingCleanup){pendingCleanup();pendingCleanup=null}
 clearTimeout(deadline);clearTimeout(stall);cancelAnimationFrame(raf);deadline=stall=raf=0;
 const restore=running;running=false;video.pause();
 if(film.open)film.close();resetVisual();
 if(restore&&focused?.isConnected&&focused!==skip&&focused!==document.body)focused.focus({preventScroll:true});
 focused=null;
}
function source(){
 const name=portrait.matches?'./film-mobile.mp4':'./film-wide.mp4';
 if(lastMedia!==name||video.error){
  video.pause();video.muted=true;video.defaultMuted=true;video.playsInline=true;
  video.preload='auto';video.src=name;video.load();lastMedia=name;
 }
}
function firstFrame(id,manual){
 return new Promise(resolve=>{
  let timer=0,done=false;
  const cancel=()=>clean(false),ready=()=>{if(video.readyState>=2&&video.videoWidth>0)clean(true)},bad=()=>clean(false);
  function clean(ok){
   if(done)return;done=true;clearTimeout(timer);video.removeEventListener('loadeddata',ready);video.removeEventListener('canplay',ready);video.removeEventListener('error',bad);
   document.removeEventListener('pointerdown',cancel,true);document.removeEventListener('keydown',cancel,true);document.removeEventListener('wheel',cancel,true);document.removeEventListener('touchstart',cancel,true);
   pendingCleanup=null;resolve(ok&&id===token);
  }
  pendingCleanup=cancel;video.addEventListener('loadeddata',ready);video.addEventListener('canplay',ready);video.addEventListener('error',bad);
  if(!manual){document.addEventListener('pointerdown',cancel,{capture:true,once:true});document.addEventListener('keydown',cancel,{capture:true,once:true});document.addEventListener('wheel',cancel,{capture:true,once:true,passive:true});document.addEventListener('touchstart',cancel,{capture:true,once:true,passive:true})}
  timer=setTimeout(bad,manual?3500:2100);if(video.error)bad();else ready();
 });
}
function geometry(){
 const v=film.getBoundingClientRect(),b=cover.getBoundingClientRect();
 return {vw:v.width,vh:v.height,x:b.left-v.left,y:b.top-v.top,w:b.width,h:b.height,visible:b.bottom>0&&b.top<v.height&&b.width>10,
  fromBottom:parseFloat(getComputedStyle(title).bottom)||24,toBottom:parseFloat(getComputedStyle(today).bottom)||24};
}
function paint(t,d){
 const remain=d-t,dateStart=Math.max(.1,d-1.5),exitStart=Math.max(dateStart+.15,d-.78);
 const dp=smooth((t-dateStart)/.37),progress=smooth((t-exitStart)/Math.max(.12,d-exitStart));
 title.style.opacity=String(dp);title.style.transform='translateY('+((1-dp)*5).toFixed(2)+'px)';
 if(t>=exitStart){
  phase('exit');const p=progress;
  if(rect.visible){
   frame.style.left=(rect.x*p).toFixed(2)+'px';frame.style.top=(rect.y*p).toFixed(2)+'px';
   frame.style.width=(rect.vw+(rect.w-rect.vw)*p).toFixed(2)+'px';
   frame.style.height=(rect.vh+(rect.h-rect.vh)*p).toFixed(2)+'px';
   title.style.bottom=(rect.fromBottom+(rect.toBottom-rect.fromBottom)*p).toFixed(2)+'px';
  }else frame.style.opacity=String(1-p);
  shade.style.opacity=String(1-p);skip.style.opacity=String(.82*(1-p));
 }else if(t>=dateStart)phase('landed');else phase('detail');
}
function tick(ts){
 if(!running)return;
 const t=video.currentTime,d=video.duration;
 if(!Number.isFinite(d)||d<1.2||d>5.5){finish();return}
 if(t>lastClock+.004){lastClock=t;startClock=ts}
 // If autoplay is revoked or a partial stream stalls, do not leave an overlay.
 if(ts-startClock>950||video.error){finish();return}
 paint(t,d);
 if(video.ended||t>=d-.005){finish();return}
 raf=requestAnimationFrame(tick);
}
async function start(manual=false){
 if(running||reduced.matches||document.hidden||!film.showModal||!video.play||(!manual&&recent()))return;
 // A manual replay can replace an automatic preload rather than fighting it.
 if(pending){if(!manual)return;finish()}
 const id=++token;pending=true;
 try{source();if(video.readyState>=2&&video.currentTime>0)video.currentTime=0}catch{finish();return}
 const ready=await firstFrame(id,manual);if(id!==token)return;pending=false;
 if(!ready||document.hidden||reduced.matches||!Number.isFinite(video.duration)||video.duration<1.2||video.duration>5.5){video.pause();return}
 refreshDay();resetVisual();focused=document.activeElement;
 try{film.showModal()}catch{video.pause();return}
 running=true;rect=geometry();
 if(rect.vw<1||rect.vh<1){finish();return}
 // Keep the current frame displayed only when Safari or another browser agrees
 // to play a muted inline video. A rejection always goes straight to the plan.
 phase('detail');skip.focus({preventScroll:true});markRecent();
 startClock=performance.now();lastClock=video.currentTime;
 deadline=setTimeout(finish,Math.min(6500,video.duration*1000+1200));
 try{const p=video.play();if(p&&typeof p.catch==='function')p.catch(()=>{if(id===token)finish()})}catch{finish();return}
 raf=requestAnimationFrame(tick);
}
skip.addEventListener('click',finish);film.addEventListener('cancel',e=>{e.preventDefault();finish()});
film.addEventListener('close',()=>{if(running&&!film.open)finish()});
video.addEventListener('ended',()=>{if(running)finish()});
video.addEventListener('error',()=>{if(running)finish()});
video.addEventListener('waiting',()=>{if(running){clearTimeout(stall);stall=setTimeout(finish,950)}});
video.addEventListener('playing',()=>{clearTimeout(stall);stall=0;startClock=performance.now()});
replay.addEventListener('click',()=>start(true).catch(finish));
document.addEventListener('keydown',e=>{if(e.key==='Tab')document.documentElement.classList.add('film-keyboard')},true);
document.addEventListener('pointerdown',()=>document.documentElement.classList.remove('film-keyboard'),true);
reduced.addEventListener?.('change',()=>{if(reduced.matches)finish()});
portrait.addEventListener?.('change',()=>{if(running||pending)finish()});
document.addEventListener('visibilitychange',()=>{if(document.hidden)finish();else refreshDay()});
window.addEventListener('pageshow',refreshDay);
window.addEventListener('orientationchange',()=>{if(running||pending)finish()});
window.addEventListener('resize',()=>{if(running)rect=geometry()});
refreshDay();if(!document.hidden)start().catch(finish);
})();

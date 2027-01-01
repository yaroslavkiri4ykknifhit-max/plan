/* The owner's shortened portrait clip plays on fresh mobile and PWA launches,
 * and again on each distinct foreground return. */
(()=>{
'use strict';
const $=s=>document.querySelector(s),root=document.documentElement,theme=$('meta[name="theme-color"]');
const film=$('#intro-motion'),cover=$('#film-cover'),date=$('#campaign-date-digits'),today=$('#campaign-today'),replay=$('#intro-replay'),video=$('#film-video');
function appTheme(){root.classList.remove('film-pending','film-active');if(theme)theme.content='#f2f0e8'}
function pendingTheme(){root.classList.add('film-pending');if(theme)theme.content='#000000'}
function filmTheme(){root.classList.remove('film-pending');root.classList.add('film-active');if(theme)theme.content='#000000'}
if(!film||!cover||!date||!today||!replay||!video){appTheme();return}
const frame=film.querySelector('.film-frame'),shade=film.querySelector('.film-underlay'),title=$('#motion-day-label');
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const phone=/iPhone|iPad|iPod|Android|Mobile/i.test(navigator.userAgent||'')||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)||matchMedia('(pointer: coarse) and (max-width: 900px)').matches;
const installed=navigator.standalone===true||matchMedia('(display-mode: standalone)').matches||matchMedia('(display-mode: fullscreen)').matches;
const everyLaunch=phone||installed,resumeOnForeground=phone||(installed&&navigator.maxTouchPoints>0);
const dateFmt=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long'}),fullFmt=new Intl.DateTimeFormat('ru-RU',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
const pad=n=>String(n).padStart(2,'0'),iso=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const clamp=x=>Math.max(0,Math.min(1,x)),smooth=x=>{x=clamp(x);return x*x*(3-2*x)};
const LAST='hod27.ownerfilm.last',MEDIA='./film-owner-short.mp4';
let resumeArmed=document.hidden,resumeSeen=false,focusArmed=false,focusLostAt=0;
let token=0,pending=false,running=false,exiting=false,pendingCleanup=null,raf=0,deadline=0,stall=0,midnight=0,focused=null,lastMedia='',rect=null,startClock=0,lastClock=0,exitClock=0;
function refreshDay(){
 const d=new Date(),id=iso(d),txt=dateFmt.format(d),full=fullFmt.format(d),y=d.getFullYear();
 date.dateTime=title.dateTime=id;date.textContent=title.textContent=txt;date.setAttribute('aria-label',full);
 film.dataset.today=film.dataset.currentDate=id;film.setAttribute('aria-label','Вступление. '+full+'.');
 today.setAttribute('aria-label',y===2027?'Открыть план на '+txt:y<2027?'Открыть начало плана 2027 года':'Открыть конец плана 2027 года');
 clearTimeout(midnight);midnight=setTimeout(refreshDay,Math.max(1000,new Date(y,d.getMonth(),d.getDate()+1,0,0,0,50)-d));
}
function recent(){
 if(everyLaunch)return false;
 try{const t=Number(sessionStorage.getItem(LAST)),kind=performance.getEntriesByType?.('navigation')?.[0]?.type;return (kind==='reload'||kind==='back_forward')&&t>0&&Date.now()-t>=0&&Date.now()-t<18000}
 catch{return false}
}
function editing(){
 if(document.querySelector('dialog[open]:not(#intro-motion)'))return true;
 const a=document.activeElement;
 return !!(a&&(a.isContentEditable||a.matches('textarea,select,input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="range"])')));
}
function markRecent(){try{sessionStorage.setItem(LAST,String(Date.now()))}catch{}}
function phase(p){if(film.dataset.phase!==p)film.dataset.phase=p}
function resetVisual(){frame.style.cssText='';shade.style.opacity='1';title.style.cssText='';phase('idle')}
function finish(){
 ++token;pending=false;if(pendingCleanup){pendingCleanup();pendingCleanup=null}
 clearTimeout(deadline);clearTimeout(stall);cancelAnimationFrame(raf);deadline=stall=raf=0;
 const restore=running;running=exiting=false;video.pause();appTheme();
 if(film.open)film.close();resetVisual();
 if(restore&&!document.hidden&&focused?.isConnected&&focused!==film&&focused!==document.body)focused.focus({preventScroll:true});
 focused=null;
}
function source(){
 if(lastMedia!==MEDIA||video.error){
  video.pause();video.muted=true;video.defaultMuted=true;video.playsInline=true;video.preload='auto';
  video.src=MEDIA;video.load();lastMedia=MEDIA;
 }
}
function firstFrame(id,manual){
 return new Promise(resolve=>{
  let timer=0,done=false;
  const cancel=()=>clean(false),ready=()=>{
   if(video.seeking||video.readyState<2||video.videoWidth<=0)return;
   if(video.currentTime>.045){try{video.currentTime=0}catch{clean(false)}return}
   clean(true);
  },bad=()=>clean(false);
  function clean(ok){
   if(done)return;done=true;clearTimeout(timer);video.removeEventListener('loadeddata',ready);video.removeEventListener('canplay',ready);video.removeEventListener('seeked',ready);video.removeEventListener('error',bad);
   document.removeEventListener('pointerdown',cancel,true);document.removeEventListener('keydown',cancel,true);document.removeEventListener('wheel',cancel,true);document.removeEventListener('touchstart',cancel,true);
   pendingCleanup=null;resolve(ok&&id===token);
  }
  pendingCleanup=cancel;video.addEventListener('loadeddata',ready);video.addEventListener('canplay',ready);video.addEventListener('seeked',ready);video.addEventListener('error',bad);
  if(!manual){document.addEventListener('pointerdown',cancel,{capture:true,once:true});document.addEventListener('keydown',cancel,{capture:true,once:true});document.addEventListener('wheel',cancel,{capture:true,once:true,passive:true});document.addEventListener('touchstart',cancel,{capture:true,once:true,passive:true})}
  timer=setTimeout(bad,manual?3500:2400);if(video.error)bad();else ready();
 });
}
function geometry(){
 const v=film.getBoundingClientRect(),b=cover.getBoundingClientRect();
 return {vw:v.width,vh:v.height,x:b.left-v.left,y:b.top-v.top,w:b.width,h:b.height,visible:b.bottom>0&&b.top<v.height&&b.width>10,
  fromBottom:parseFloat(getComputedStyle(title).bottom)||24,toBottom:parseFloat(getComputedStyle(today).bottom)||24};
}
function exitTick(ts){
 if(!running||!exiting)return;
 if(!exitClock)exitClock=ts;
 const u=clamp((ts-exitClock)/650),p=smooth(u);
 title.style.opacity=String(smooth(u/.46));
 if(rect.visible){
  frame.style.left=(rect.x*p).toFixed(2)+'px';frame.style.top=(rect.y*p).toFixed(2)+'px';
  frame.style.width=(rect.vw+(rect.w-rect.vw)*p).toFixed(2)+'px';
  frame.style.height=(rect.vh+(rect.h-rect.vh)*p).toFixed(2)+'px';
  title.style.bottom=(rect.fromBottom+(rect.toBottom-rect.fromBottom)*p).toFixed(2)+'px';
 }else frame.style.opacity=String(1-p);
 shade.style.opacity=String(1-p);
 if(u>=1){finish();return}raf=requestAnimationFrame(exitTick);
}
function beginExit(){
 if(!running||exiting)return;
 exiting=true;cancelAnimationFrame(raf);clearTimeout(deadline);clearTimeout(stall);exitClock=0;
 // Do not expose any of the planner until the complete source video has ended.
 appTheme();phase('exit');rect=geometry();
 deadline=setTimeout(finish,1100);raf=requestAnimationFrame(exitTick);
}
function tick(ts){
 if(!running||exiting)return;
 const t=video.currentTime,d=video.duration;
 if(!Number.isFinite(d)||d<1.2||d>30){finish();return}
 if(t>lastClock+.004){lastClock=t;startClock=ts}
 if(video.ended){beginExit();return}
 if(ts-startClock>1900||video.error){finish();return}
 raf=requestAnimationFrame(tick);
}
async function start(manual=false){
 if(running)return;
 if(reduced.matches||document.hidden||!film.showModal||!video.play||(!manual&&(recent()||editing()))){appTheme();return}
 if(pending){if(!manual)return;finish()}
 const id=++token;pending=true;if(!manual)pendingTheme();
 try{source();if(video.readyState>=1&&(video.currentTime>.001||video.ended))video.currentTime=0}catch{finish();return}
 const ready=await firstFrame(id,manual);if(id!==token)return;pending=false;
 if(!ready||document.hidden||reduced.matches||(!manual&&editing())||!Number.isFinite(video.duration)||video.duration<1.2||video.duration>30){finish();return}
 refreshDay();resetVisual();focused=document.activeElement;
 try{filmTheme();film.showModal()}catch{finish();return}
 running=true;rect=geometry();
 if(rect.vw<1||rect.vh<1){finish();return}
 phase('detail');markRecent();startClock=performance.now();lastClock=video.currentTime;
 // Let native playback reach the source's actual end.
 deadline=setTimeout(finish,video.duration*1000+4500);
 try{const p=video.play();if(p&&typeof p.catch==='function')p.catch(()=>{if(id===token)finish()})}catch{finish();return}
 raf=requestAnimationFrame(tick);
}
film.addEventListener('click',()=>{if(running)finish()});
film.addEventListener('cancel',e=>{e.preventDefault();finish()});
film.addEventListener('close',()=>{if(running&&!film.open)finish()});
video.addEventListener('ended',beginExit);
video.addEventListener('error',()=>{if(running)finish()});
video.addEventListener('waiting',()=>{if(running&&!exiting){clearTimeout(stall);stall=setTimeout(finish,1900)}});
video.addEventListener('playing',()=>{clearTimeout(stall);stall=0;startClock=performance.now()});
replay.addEventListener('click',()=>start(true).catch(finish));
reduced.addEventListener?.('change',()=>{if(reduced.matches)finish()});
function background(){
 if(resumeOnForeground){resumeArmed=true;resumeSeen=false}
 focusArmed=false;
 if(running||pending)finish();else appTheme();
}
function foreground(force=false){
 refreshDay();
 if(!resumeOnForeground)return;
 // A BFCache pageshow and a visibility return can arrive in either order.
 // An actual leave arms exactly one subsequent start, even if very rapid.
 if(force&&!resumeSeen)resumeArmed=true;
 if(document.hidden||!resumeArmed)return;
 resumeArmed=false;resumeSeen=true;focusArmed=false;
 if(running||pending||editing()||reduced.matches){if(!running&&!pending)appTheme();return}
 start().catch(finish);
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)background();else foreground()});
window.addEventListener('pagehide',background);
window.addEventListener('pageshow',e=>{if(e.persisted){foreground(true)}else refreshDay()});
// A standalone iOS app may retain its document when backgrounded. Focus is
// a secondary signal only after a real window blur, never from input focus.
window.addEventListener('blur',()=>{if(installed&&resumeOnForeground&&!document.hidden){focusArmed=true;focusLostAt=Date.now()}});
window.addEventListener('focus',()=>{
 if(document.hidden||!resumeOnForeground)return;
 if(resumeArmed){foreground();return}
 if(installed&&focusArmed&&Date.now()-focusLostAt>=250){focusArmed=false;if(running||pending)finish();resumeArmed=true;resumeSeen=false;foreground()}else focusArmed=false;
});
window.addEventListener('resize',()=>{if(running&&exiting)rect=geometry()});
window.addEventListener('orientationchange',()=>{if(running&&exiting)rect=geometry()});
refreshDay();if(!document.hidden)start().catch(finish);else appTheme();
})();

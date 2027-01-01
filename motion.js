/* Local, silent entrance. A material detail, a reflection, then a real day. */
(()=>{
'use strict';
const $=s=>document.querySelector(s), film=$('#intro-motion'),cover=$('#film-cover'),coverImage=$('#cover-image'),date=$('#campaign-date-digits'),today=$('#campaign-today'),skip=$('#intro-skip'),replay=$('#intro-replay');
if(!film||!cover||!date||!today||!skip||!replay)return;
const frame=film.querySelector('.film-frame'),shade=film.querySelector('.film-underlay'),title=$('#motion-day-label'),shots=[...film.querySelectorAll('.film-shot')];
const pref=matchMedia('(prefers-reduced-motion:reduce)'),dateFmt=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long'}),fullFmt=new Intl.DateTimeFormat('ru-RU',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
const pad=n=>String(n).padStart(2,'0'),iso=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const LAST='hod27.film.last',CUT='hod27.film.cut';
const cuts=[['watch','city','car'],['keys','car','city'],['watch','car','ocean'],['keys','watch','car']];
const poses={
 watch:{x:48,y:46,in:'translate(-1.8%,1.9%) scale(1.26) rotate(-2.4deg)',out:'translate(.6%,-.6%) scale(1.06) rotate(-.45deg)'},
 city:{x:52,y:51,in:'translate(2.1%,.5%) scale(1.12)',out:'translate(-1.2%,-.5%) scale(1.05)'},
 car:{x:53,y:57,in:'translate(-2.2%,.65%) scale(1.18)',out:'translate(.4%,-.3%) scale(1.04)'},
 ocean:{x:53,y:51,in:'translate(1.4%,.7%) scale(1.13)',out:'translate(-.6%,-.25%) scale(1.035)'},
 keys:{x:49,y:51,in:'translate(.9%,-1.7%) scale(1.23) rotate(2.7deg)',out:'translate(-.4%,.8%) scale(1.06) rotate(.4deg)'}
};
const ms=3650,exitAt=2840,landAt=2070;
let running=false,animations=[],timers=[],lastFocus=null,revision=0,variant=0,midnightTimer=0;
function put(k,v,which){try{which().setItem(k,String(v))}catch{}}
function get(k,which){try{return which().getItem(k)}catch{return null}}
function refreshDay(){
 const d=new Date(),id=iso(d),txt=dateFmt.format(d),full=fullFmt.format(d);
 date.dateTime=title.dateTime=id;date.textContent=title.textContent=txt;date.setAttribute('aria-label',full);
 film.dataset.today=film.dataset.currentDate=id;
 const y=d.getFullYear();today.setAttribute('aria-label',y===2027?'Открыть план на '+txt:y<2027?'Открыть начало плана 2027 года':'Открыть конец плана 2027 года');
 film.setAttribute('aria-label','Вступление. '+full+'.');
 clearTimeout(midnightTimer);const next=new Date(y,d.getMonth(),d.getDate()+1,0,0,0,50);
 midnightTimer=setTimeout(refreshDay,Math.max(1000,next-d));
}
function setCover(name){
 const p=poses[name];coverImage.src='./motion-'+name+'.webp';
 cover.style.setProperty('--frame-x',p.x+'%');cover.style.setProperty('--frame-y',p.y+'%');
}
function animate(el,frames,opts){const a=el.animate(frames,{fill:'both',...opts});animations.push(a);return a}
function later(fn,dt){timers.push(setTimeout(()=>{if(running)fn()},dt))}
function finish(){
 ++revision;if(!running)return;running=false;
 timers.forEach(clearTimeout);timers=[];film.dataset.phase='idle';
 if(film.open)film.close();animations.forEach(a=>a.cancel());animations=[];
 if(lastFocus?.isConnected&&lastFocus!==document.body&&lastFocus!==skip)lastFocus.focus({preventScroll:true});
 lastFocus=null;
}
const pauseSuppressed=()=>{
 const t=Number(get(LAST,()=>sessionStorage)),kind=performance.getEntriesByType?.('navigation')?.[0]?.type;
 return (kind==='reload'||kind==='back_forward')&&t>0&&Date.now()-t>=0&&Date.now()-t<18000;
};
async function start(manual=false){
 if(running||pref.matches||!film.showModal||!frame.animate||(!manual&&pauseSuppressed()))return;
 const id=++revision;let touched=false;
 const pendingTouch=()=>{touched=true};
 document.addEventListener('pointerdown',pendingTouch,{once:true,capture:true});
 document.addEventListener('keydown',pendingTouch,{once:true,capture:true});
 const old=get(CUT,()=>localStorage),idx=old!==null&&Number.isInteger(Number(old))?(Number(old)+1)%cuts.length:0;
 variant=idx>=0&&idx<cuts.length?idx:0;const seq=cuts[variant],last=seq[2];
 const ready=shots.map((shot,i)=>{
  const name=seq[i],p=poses[name],im=shot.firstElementChild;im.src='./motion-'+name+'.webp';
  im.style.objectPosition=p.x+'% '+p.y+'%';return im.decode?im.decode().then(()=>true,()=>false):Promise.resolve(im.complete&&im.naturalWidth>0);
 });
 // Never place a black/loading screen over an already useful planner. On a
 // cold connection the opening can wait for its first frame, until first input.
 let expired=false,deadline;
 const ok=await Promise.race([ready[0],new Promise(r=>{deadline=setTimeout(()=>{expired=true;r(false)},3000)})]);
 clearTimeout(deadline);document.removeEventListener('pointerdown',pendingTouch,true);document.removeEventListener('keydown',pendingTouch,true);
 if(id!==revision||touched||pref.matches||document.hidden||!ok||expired)return;
 refreshDay();lastFocus=document.activeElement;
 try{film.showModal()}catch{return}
 running=true;film.dataset.variant=String(variant);film.dataset.phase='detail';
 put(CUT,variant,()=>localStorage);put(LAST,Date.now(),()=>sessionStorage);
 if(!lastFocus||lastFocus===document.body)skip.focus({preventScroll:true});
 let closed=false;
 const play=()=>{
  // Motion remains photographic: one frame per shot, no graphics, overlays or flash cuts.
  const viewport=film.getBoundingClientRect(),target=cover.getBoundingClientRect();
  if(viewport.width<1||viewport.height<1){finish();return}
  const cameraEase='cubic-bezier(.2,.58,.32,1)',pullEase='cubic-bezier(.63,0,.2,1)';
  const middle=variant%2?890:980,final=variant%2?1640:1740;
  const dim='brightness(.86)',neutral='brightness(1)';
  shots.forEach((shot,i)=>{
   const im=shot.firstElementChild,p=poses[seq[i]],at=i===0?0:i===1?middle:final;
   if(i===0){
    animate(shot,[{opacity:.84},{opacity:1}],{duration:230,easing:'ease-out'});
    animate(im,[{transform:p.in,filter:dim},{transform:p.out,filter:neutral}],{duration:middle+210,easing:cameraEase});
   }else{
    // A short overlap keeps like-coloured reflections continuous across the cut.
    animate(shot,[{opacity:0},{opacity:1}],{duration:i===1?125:215,delay:at,easing:'cubic-bezier(.35,0,.23,1)'});
    animate(im,[{transform:p.in,filter:i===1?'brightness(.88) blur(1px)':'brightness(.93)'},{transform:i===2?'none':p.out,filter:neutral}],{delay:at,duration:i===1?final-middle+280:ms-final-150,easing:cameraEase});
   }
  });
  setCover(last);
  animate(title,[{opacity:0,transform:'translateY(5px)'},{opacity:1,transform:'none'}],{delay:landAt,duration:500,easing:'cubic-bezier(.21,.64,.34,1)'});
  const w=viewport.width,h=viewport.height,vis=target.bottom>0&&target.top<h&&target.width>0;
  if(vis){
   // A shared-element landing. The final photographic surface itself contracts
   // to the exact bounds of the real cover; the photo and type share a crop.
   animate(frame,[{left:'0px',top:'0px',width:w+'px',height:h+'px'},{left:target.left-viewport.left+'px',top:target.top-viewport.top+'px',width:target.width+'px',height:target.height+'px'}],{delay:exitAt,duration:ms-exitAt,easing:pullEase});
  }else{
   animate(frame,[{opacity:1},{opacity:0}],{delay:exitAt,duration:ms-exitAt,easing:'ease-out'});
  }
  animate(shade,[{opacity:1},{opacity:0}],{delay:exitAt,duration:ms-exitAt-90,easing:'ease-out'});
  animate(skip,[{opacity:.83},{opacity:0}],{delay:exitAt,duration:220,easing:'ease-out'});
  later(()=>{film.dataset.phase='reflection'},middle);later(()=>{film.dataset.phase='landed'},landAt);
  later(()=>{film.dataset.phase='exit'},exitAt);later(finish,ms+24);
 };
 // A bad/missing asset after the first cut cannot trap the user.
 ready.forEach(p=>p.then(ok=>{if(!ok&&running&&id===revision&&!closed){closed=true;finish()}}));
 try{play()}catch{finish()}
}
skip.addEventListener('click',finish);film.addEventListener('cancel',e=>{e.preventDefault();finish()});
film.addEventListener('close',()=>{if(running&&!film.open)finish()});
replay.addEventListener('click',()=>start(true));
document.addEventListener('keydown',e=>{if(e.key==='Tab')document.documentElement.classList.add('film-keyboard')},true);
document.addEventListener('pointerdown',()=>document.documentElement.classList.remove('film-keyboard'),true);
pref.addEventListener?.('change',()=>{if(pref.matches)finish()});
document.addEventListener('visibilitychange',()=>{if(document.hidden)finish();else refreshDay()});
window.addEventListener('pageshow',refreshDay);
window.addEventListener('orientationchange',()=>{if(running)finish()});
refreshDay();if(!document.hidden)start().catch(finish);
})();

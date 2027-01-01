/* 3.65-second local-date campaign. Silent, skippable, reduced-motion aware. */
(() => {
'use strict';
const intro=document.querySelector('#intro-motion'),skip=document.querySelector('#intro-skip'),replay=document.querySelector('#intro-replay');
const todayButton=document.querySelector('#campaign-today'),digits=document.querySelector('#campaign-date-digits'),line=document.querySelector('#campaign-date-line');
if(!intro||!skip||!replay)return;
const motion=window.matchMedia('(prefers-reduced-motion: reduce)'),pad=n=>String(n).padStart(2,'0');
const dayDigits=d=>pad(d.getDate())+'.'+pad(d.getMonth()+1),dayKey=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const fullDay=d=>new Intl.DateTimeFormat('ru-RU',{weekday:'long',day:'numeric',month:'long',year:'numeric'}).format(d);
const track=document.querySelector('#motion-date-track'),rollYear=document.querySelector('#motion-roll-year'),landLabel=document.querySelector('#motion-day-label'),trace=document.querySelector('#motion-trace');
const vars=[
 ['motion-watch.webp','motion-car.webp','motion-city.webp'],
 ['motion-keys.webp','motion-city.webp','motion-ocean.webp'],
 ['motion-car.webp','motion-watch.webp','motion-city.webp'],
 ['motion-city.webp','motion-ocean.webp','motion-keys.webp']
];
const cacheKey='hod27.motion.v1';
function refreshBanner(){
 const d=new Date(),year=d.getFullYear();
 digits.textContent=dayDigits(d);line.textContent=fullDay(d);
 todayButton.innerHTML=(year===2027?'К плану дня':year<2027?'К началу 2027':'К финишу 2027')+' <span aria-hidden="true">↗</span>';
 todayButton.setAttribute('aria-label',year===2027?'Перейти к сегодняшнему плану':year<2027?'Открыть 1 января 2027':'Открыть 31 декабря 2027');
}
function sessionRead(){try{const x=JSON.parse(sessionStorage.getItem(cacheKey)||'null');return x&&typeof x==='object'?x:{} }catch{return {}}}
function sessionWrite(x){try{sessionStorage.setItem(cacheKey,JSON.stringify(x))}catch{}}
let raf=0,failsafe=0,running=false,startTime=0,landedAt=0,rowHeight=0,rows=[],activeVariant=0,priorFocus=null,resizePending=false;
function makeRows(d,variant){
 // Real calendar dates in chronological order, with tightening intervals into today.
 const offsets=variant%2===0?[126,111,98,83,70,59,49,40,32,25,19,14,10,7,5,4,3,2,1,0]:[150,132,116,99,85,71,58,46,36,28,22,16,12,8,6,4,3,2,1,0];
 rows=offsets.map(n=>new Date(d.getFullYear(),d.getMonth(),d.getDate()-n,12,0,0));
 track.replaceChildren(...rows.map((a,i)=>{
  const row=document.createElement('div');row.className='motion-date-row';row.dataset.date=dayKey(a);
  const n=document.createElement('strong'),y=document.createElement('small');n.textContent=dayDigits(a);y.textContent=String(a.getFullYear());row.append(n,y);return row;
 }));
 trace.textContent=dayDigits(rows[0])+' / '+dayDigits(rows[3])+' / '+dayDigits(d);landLabel.textContent=fullDay(d);intro.dataset.today=dayKey(d);
 intro.setAttribute('aria-label','Fast Forward. Сегодня '+fullDay(d)+'. Вступление к плану.');
 rollYear.textContent='／ '+rows[0].getFullYear();
}
function setVariant(n){
 ['a','b','c'].forEach((name,i)=>{const image=vars[n][i],node=intro.querySelector('.motion-photo-'+name);
  // No image is a blocking dependency; CSS black/metal scrim remains usable.
  const warm=new Image();warm.src='./'+image;node.style.backgroundImage='url("./'+image+'")';
 });
 intro.dataset.variant=String(n);
}
function phase(value){if(running&&intro.dataset.phase!==value)intro.dataset.phase=value}
function finish(){
 if(!running)return;
 running=false;cancelAnimationFrame(raf);clearTimeout(failsafe);raf=0;failsafe=0;
 if(intro.open)intro.close();
 intro.dataset.phase='idle';document.documentElement.classList.remove('entry-running');
 if(priorFocus?.isConnected&&priorFocus!==document.body)priorFocus.focus({preventScroll:true});
 priorFocus=null;
}
function setDatePosition(travel){
 if(resizePending||!rowHeight){rowHeight=track.firstElementChild?.getBoundingClientRect().height||160;resizePending=false}
 track.style.transform='translate3d(0,'+(-travel*rowHeight).toFixed(2)+'px,0)';
 const actual=rows[Math.min(rows.length-1,Math.round(travel))];
 if(rollYear.dataset.year!==String(actual.getFullYear())){rollYear.textContent='／ '+actual.getFullYear();rollYear.dataset.year=String(actual.getFullYear())}
 intro.dataset.currentDate=dayKey(actual);
}
function exactToday(){if(rows.length)setDatePosition(rows.length-1)}
function complete(){if(running){exactToday();finish()}}
function tick(time){
 if(!running)return;
 const dt=Math.max(0,time-startTime);
 // If a slow frame skips past the landing, jump to the final real date, never out of sync.
 if(dt>=2200){
  exactToday();if(!landedAt)landedAt=time;
  const dwell=time-landedAt;
  if(dt>=3650){
   if(document.hidden||dwell>=300||dt>=4150){complete();return}
   phase('landed');
  }else if(dt>=3225&&dwell>=300)phase('exit');else phase('landed');
 }else{
  phase(dt<480?'opening':'rolling');
  if(dt>=400){const u=Math.min(1,Math.max(0,(dt-400)/1800));setDatePosition((1-(1-u)**2.15)*(rows.length-1))}
 }
 raf=requestAnimationFrame(tick);
}
function start(manual=false){
 if(running||motion.matches||typeof intro.showModal!=='function'||!window.requestAnimationFrame)return;
 const now=Date.now(),previous=sessionRead();
 const nav=performance.getEntriesByType?.('navigation')?.[0]?.type;
 if(!manual&&(nav==='reload'||nav==='back_forward')&&typeof previous.t==='number'&&now-previous.t<18000)return;
 refreshBanner();
 priorFocus=document.activeElement;
 if(manual)todayButton.click(); // Reuse the planner's own day navigation.
 activeVariant=Number.isInteger(previous.variant)?(previous.variant+1)%vars.length:0;
 sessionWrite({t:now,variant:activeVariant});setVariant(activeVariant);makeRows(new Date(),activeVariant);
 intro.dataset.phase='idle';track.style.transform='translate3d(0,0,0)';rowHeight=0;resizePending=true;
 try{intro.showModal()}catch{return}
 running=true;document.documentElement.classList.add('entry-running');skip.focus({preventScroll:true});
 startTime=performance.now();landedAt=0;raf=requestAnimationFrame(tick);failsafe=setTimeout(complete,4200);
}
skip.addEventListener('click',finish);intro.addEventListener('cancel',e=>{e.preventDefault();finish()});intro.addEventListener('close',()=>{if(running)finish()});
replay.addEventListener('click',()=>start(true));
motion.addEventListener?.('change',()=>{if(motion.matches)finish()});
addEventListener('resize',()=>{resizePending=true},{passive:true});
document.addEventListener('visibilitychange',()=>{if(!document.hidden){refreshBanner();if(running&&performance.now()-startTime>3650)complete()}});
addEventListener('pageshow',refreshBanner);
refreshBanner();
if(!document.hidden)start(false);
})();

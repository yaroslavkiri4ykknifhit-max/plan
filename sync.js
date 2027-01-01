/* Local-first, optional end-to-end encrypted sync. No requests until explicitly paired. */
(() => {
'use strict';
const KEY='hod27.sync.v1';
const UTF=new TextEncoder(),DEC=new TextDecoder('utf-8',{fatal:true});
const encode=bytes=>{let s='';for(let i=0;i<bytes.length;i+=0x8000)s+=String.fromCharCode(...bytes.subarray(i,i+0x8000));return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')};
const decode=s=>{if(typeof s!=='string'||!s||!/^[A-Za-z0-9_-]+$/.test(s))throw Error('invalid encoding');const b=Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));if(encode(b)!==s)throw Error('noncanonical encoding');return b};
function validCode(s){try{return typeof s==='string'&&s.length===43&&decode(s).length===32}catch{return false}}
function endpointOf(s){try{const u=new URL(String(s||'').trim());const local=u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname);if((u.protocol!=='https:'&&!local)||u.username||u.password||u.search||u.hash)return '';return u.origin+u.pathname.replace(/\/+$/,'')}catch{return ''}}
const defaultEndpoint=()=>endpointOf(window.HOD27_SYNC_ENDPOINT||'');
const hash=s=>crypto.subtle.digest('SHA-256',UTF.encode(s));
async function derive(code){const [a,e]=await Promise.all([hash('hod27-auth:'+code),hash('hod27-encryption:'+code)]);return {token:encode(new Uint8Array(a)),key:await crypto.subtle.importKey('raw',e,{name:'AES-GCM'},false,['encrypt','decrypt'])}}
async function seal(state,key){const iv=crypto.getRandomValues(new Uint8Array(12));const data=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,UTF.encode(JSON.stringify(state)));return {v:1,iv:encode(iv),data:encode(new Uint8Array(data))}}
async function unseal(envelope,key){if(!envelope||envelope.v!==1||typeof envelope.data!=='string'||envelope.data.length>1500000||typeof envelope.iv!=='string'||envelope.iv.length!==16)throw Error('invalid envelope');const iv=decode(envelope.iv),data=decode(envelope.data);if(iv.length!==12||data.length<16)throw Error('invalid envelope');return JSON.parse(DEC.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv},key,data)))}
const eq=(a,b)=>a===undefined||b===undefined?a===b:JSON.stringify(a)===JSON.stringify(b);
function fields(s){const m=new Map();m.set('aim',s.aim);m.set('monthlyGoal',s.monthlyGoal);for(const [k,r] of Object.entries(s.days)){for(const f of ['note','cash','tasks'])if(Object.hasOwn(r,f)&&!(f==='note'&&r[f]===''))m.set('d/'+k+'/'+f,r[f])}for(const [k,r] of Object.entries(s.reviews))if(r!=='')m.set('r/'+k,r);return m}
function assign(s,k,v){if(v===undefined)return;const [type,key,f]=k.split('/');if(type==='d'){(s.days[key]||(s.days[key]={}))[f]=v}else if(type==='r')s.reviews[key]=v;else s[k]=v}
function merge(base,local,remote,choices={}){const a=fields(base),b=fields(local),c=fields(remote),out={v:1,monthlyGoal:5000,aim:'',days:{},reviews:{}},conflicts=[];for(const k of new Set([...a.keys(),...b.keys(),...c.keys()])){const p=a.get(k),l=b.get(k),r=c.get(k);let v=l;if(eq(l,r)||eq(r,p))v=l;else if(eq(l,p))v=r;else if(choices[k]==='local')v=l;else if(choices[k]==='remote')v=r;else{conflicts.push({key:k,local:l,remote:r});v=l}assign(out,k,v)}return{state:out,conflicts}}
function same(a,b){const ma=fields(a),mb=fields(b);return ma.size===mb.size&&[...ma].every(([k,v])=>mb.has(k)&&eq(v,mb.get(k)))}
const clone=s=>JSON.parse(JSON.stringify(s));
function create(h){
 let cfg=null,credentials=null,status={kind:'local',text:'Только на устройстве'},timer=null,retry=0,running=false,again=false,epoch=0,controller=null,lastSync=null,blocked=false;
 const notify=(kind,text)=>{status={kind,text,lastSync};try{h.status(status)}catch{}};
 const getLocal=()=>h.validate(clone(h.getState()));
 function persist(next){try{if(next)localStorage.setItem(KEY,JSON.stringify(next));else localStorage.removeItem(KEY);cfg=next;return true}catch{notify('error','Не удалось сохранить настройку. Скачай резервную копию.');return false}}
 function restore(){try{const s=JSON.parse(localStorage.getItem(KEY)||'null');if(!s)return;if(!validCode(s.code)||endpointOf(s.endpoint)!==s.endpoint)throw Error();if(s.base!==null)s.base=h.validate(s.base);if(s.revision!==null&&(!Number.isSafeInteger(s.revision)||s.revision<0))throw Error();if(s.pending){if(!Number.isSafeInteger(s.pending.revision)||s.pending.revision<0)throw Error();s.pending={revision:s.pending.revision,remote:h.validate(s.pending.remote)}}cfg=s;notify(cfg.pending?'conflict':'pending',cfg.pending?'Нужно выбрать версию':'Ожидает синхронизации')}catch{notify('error','Повреждена локальная настройка. Можно подключить синхронизацию заново.')}}restore();
 function schedule(ms=900){if(!cfg||cfg.pending||blocked)return;clearTimeout(timer);timer=setTimeout(run,ms)}
 function dirty(){if(!cfg)return;if(cfg.pending){notify('conflict','Нужно выбрать версию');return}if(blocked)return;notify(navigator.onLine?'pending':'offline',navigator.onLine?'Изменения ожидают синхронизации':'Нет сети · сохранено здесь');schedule()}
 function wake(){if(!cfg||cfg.pending||blocked)return;if(!navigator.onLine){notify('offline','Нет сети · сохранено здесь');return}schedule(0)}
 function stopEpoch(){epoch++;clearTimeout(timer);controller?.abort();controller=null;credentials=null;blocked=false;retry=0;again=false;lastSync=null}
 async function connect(endpoint,code){const e=endpointOf(endpoint);if(!e)throw Error('Нужен HTTPS-адрес сервера.');if(!validCode(code))throw Error('Код должен содержать 43 символа. Проверь, что скопирован полностью.');if(!window.isSecureContext||!globalThis.crypto?.subtle)throw Error('Для шифрования нужен HTTPS.');if(!h.storageOK())throw Error('Сначала сохрани резервную копию, браузер не сохраняет данные.');if(cfg)throw Error('Сначала отключи текущую синхронизацию.');stopEpoch();if(!persist({endpoint:e,code,base:null,revision:null,pending:null}))throw Error('Не удалось сохранить настройки.');notify('pending','Соединение устанавливается');schedule(0)}
 function disconnect(){if(!persist(null))return false;stopEpoch();notify('local','Только на устройстве');return true}
 async function fetchState(method,body,runEpoch){
  if(runEpoch!==epoch||!cfg)throw Error('cancelled');
  const aborter=new AbortController();controller=aborter;const timeout=setTimeout(()=>aborter.abort(),15000);
  try{const r=await fetch(cfg.endpoint+'/v1/state',{method,mode:'cors',credentials:'omit',redirect:'error',cache:'no-store',headers:{Authorization:'Bearer '+credentials.token,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:aborter.signal});
  if(runEpoch!==epoch||!cfg)throw Error('cancelled');if(!r.ok&&r.status!==409){const x=Error('server response');x.http=r.status;throw x}
  const j=await r.json();if(!j||!Number.isSafeInteger(j.revision)||j.revision<0||!Object.hasOwn(j,'envelope')||(j.envelope===null&&j.revision!==0))throw Error('invalid response');
  return{...j,conflict:r.status===409};
  }finally{clearTimeout(timeout);if(controller===aborter)controller=null}
 }
 async function run(){
  timer=null;if(!cfg||cfg.pending||blocked)return;if(running){again=true;return}if(!navigator.onLine){notify('offline','Нет сети · сохранено здесь');return}
  if(!h.storageOK()){notify('error','Синхронизация приостановлена: локальное хранилище недоступно.');return}
  running=true;const e=epoch;notify('working','Проверяю изменения…');
  try{
   if(!credentials){const keys=await derive(cfg.code);if(e!==epoch)return;credentials=keys}
   for(let attempt=0;attempt<5;attempt++){
    if(e!==epoch||!cfg||cfg.pending)return;
    const received=await fetchState('GET',null,e);if(e!==epoch)return;
    if(received.conflict)throw Error('invalid GET');
    if(cfg.revision!==null&&received.revision<cfg.revision){blocked=true;notify('error','Сервер потерял прежнюю версию. Локальные записи не изменены; скачай копию.');return}
    if(cfg.revision!==null&&cfg.revision===received.revision&&cfg.base===null)throw Error('missing base');
    let remote;
    try{remote=received.envelope===null?h.blank():h.validate(await unseal(received.envelope,credentials.key))}
    catch{blocked=true;notify('error','Не удалось расшифровать облачную версию. Локальные записи не изменены.');return}
    if(e!==epoch)return;
    const base=cfg.base||h.blank(),local=getLocal(),{state:merged,conflicts}=merge(base,local,remote);
    if(conflicts.length){
     const next={...cfg,pending:{revision:received.revision,remote}};
     if(!persist(next)){blocked=true;return}notify('conflict','Есть разные версии · нужно выбрать');return
    }
    if(!same(local,merged)){
     if(!h.canApply()){notify('pending','Ожидает завершения редактирования');schedule(2000);return}
     if(!h.apply(h.validate(merged))){blocked=true;notify('error','Не удалось сохранить объединённые записи. Скачай резервную копию.');return}
    }
    // Store the remote base BEFORE sending. Any later local edits remain a diff from it.
    if(!cfg.base||cfg.revision!==received.revision||!same(cfg.base,remote)){if(!persist({...cfg,base:remote,revision:received.revision})){blocked=true;return}}
    const latest=getLocal();if(received.envelope!==null&&same(latest,remote)){lastSync=Date.now();retry=0;notify('synced','Синхронизировано');return}
    const envelope=await seal(latest,credentials.key);if(e!==epoch)return;if(envelope.data.length>1500000){blocked=true;notify('error','Журнал превышает размер облачного хранилища. Локальные записи сохранены; скачай резервную копию.');return}
    const posted=await fetchState('PUT',{revision:received.revision,envelope},e);if(e!==epoch)return;
    if(posted.conflict)continue;
    // The compare-and-swap accepted this exact snapshot, not any later edits.
    if(posted.revision!==received.revision+1||posted.envelope?.iv!==envelope.iv||posted.envelope?.data!==envelope.data||posted.envelope?.v!==1)throw Error('invalid acknowledgement');
    if(!persist({...cfg,base:latest,revision:posted.revision})){blocked=true;return}
    lastSync=Date.now();retry=0;if(same(getLocal(),latest)){notify('synced','Синхронизировано');return}
    notify('pending','Есть новые изменения');again=true;return
   }
   notify('pending','Устройства обновились одновременно · повторяю');schedule(1200)
  }catch(err){
   if(e!==epoch)return;
   if(err?.http===401||err?.http===403){blocked=true;notify('error','Сервер отклонил подключение. Проверь адрес и код.');return}
   if(err?.http===413){blocked=true;notify('error','Журнал слишком большой для сервера. Локальные записи сохранены; скачай резервную копию.');return}
   notify(navigator.onLine?'offline':'offline','Сервер недоступен · записи сохранены здесь');
   retry=Math.min(retry+1,5);schedule(Math.min(60000,2000*(2**retry)))
  }finally{running=false;if(again){again=false;schedule(300)}}
 }
 function conflicts(){if(!cfg?.pending)return [];return merge(cfg.base||h.blank(),getLocal(),cfg.pending.remote).conflicts}
 function snapshot(){return cfg?.pending?{local:getLocal(),remote:clone(cfg.pending.remote),revision:cfg.pending.revision}:null}
 function resolve(choices,shown){
  if(!cfg?.pending)return false;
  const local=getLocal(),remote=cfg.pending.remote;
  // Do not apply a choice to a value edited since the chooser was displayed.
  if(!shown||!same(local,shown.local)||!same(remote,shown.remote)||shown.revision!==cfg.pending.revision)throw Error('Записи изменились. Открой выбор ещё раз.');
  const merged=merge(cfg.base||h.blank(),local,remote,choices);
  if(merged.conflicts.length)throw Error('Выбери версию для каждого различия.');
  if(!same(local,merged.state)&&!h.apply(h.validate(merged.state)))throw Error('Не удалось сохранить. Скачай резервную копию.');
  if(!persist({...cfg,base:remote,revision:cfg.pending.revision,pending:null}))throw Error('Не удалось сохранить настройку. Скачай резервную копию.');
  blocked=false;dirty();return true
 }
 function refresh(){if(cfg?.pending){notify('conflict','Есть разные версии · нужно выбрать');return}blocked=false;retry=0;wake()}
 addEventListener('online',wake);addEventListener('offline',()=>{if(cfg&&!cfg.pending)notify('offline','Нет сети · сохранено здесь')});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)wake()});addEventListener('focus',wake);
 setInterval(()=>{if(!document.hidden&&cfg&&!cfg.pending&&!blocked&&!running)wake()},20000);
 if(cfg&&!cfg.pending)wake();
 return {get status(){return {...status}},get linked(){return !!cfg},get endpoint(){return cfg?.endpoint||defaultEndpoint()},get code(){return cfg?.code||''},get pending(){return !!cfg?.pending},connect,disconnect,dirty,refresh,wake,conflicts,snapshot,resolve};
}
window.HOD27Sync={create,validCode,endpointOf,defaultEndpoint};
})();

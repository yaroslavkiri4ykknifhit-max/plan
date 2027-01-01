import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createHash,randomBytes} from 'node:crypto';
import worker from '../src/index.mjs';

const origin='https://yaroslavkiri4ykknifhit-max.github.io';
const host='https://sync.example';
const code='TEST-FIXTURE-ONLY-'+randomBytes(32).toString('base64url');
const token=createHash('sha256').update('hod27-auth:'+code).digest('base64url');
const schema=readFileSync(new URL('../migrations/0001_create_state.sql',import.meta.url),'utf8');
const encode=bytes=>Buffer.from(bytes).toString('base64url');
const iv=()=>encode(randomBytes(12));
const ciphertext=()=>encode(randomBytes(40));
const envelope=()=>({v:1,iv:iv(),data:ciphertext()});

function fixture() {
  const db=new DatabaseSync(':memory:');
  db.exec(schema);
  const DB={prepare(sql){return {bind(...params){return {first:async()=>db.prepare(sql).get(...params)||null}},first:async()=>db.prepare(sql).get()||null}}};
  const env={DB,SYNC_TOKEN:token};
  function req(method,body,opts={}) {
    let h={Authorization:'Bearer '+token,Origin:origin,'Content-Type':'application/json',...opts.headers};
    for(const key of Object.keys(h)) if(h[key]===undefined) delete h[key];
    const init={method,headers:h};
    if(body!==undefined) init.body=opts.raw?body:JSON.stringify(body);
    if(init.body instanceof ReadableStream) init.duplex='half';
    return worker.fetch(new Request(host+(opts.path||'/v1/state'),init),{...env,...opts.env});
  }
  return {db,env,req};
}

test('health is public and reveals no configuration',async()=>{
  const {req}=fixture(), r=await req('GET',undefined,{path:'/health',headers:{Origin:undefined,Authorization:undefined},env:{DB:null,SYNC_TOKEN:null}});
  assert.equal(r.status,200);
  assert.deepEqual(await r.json(),{ok:true});
  assert.ok(r.headers.get('cache-control').includes('no-store'));
});
test('strict CORS and preflight; local origin is opt-in only',async()=>{
  const {req}=fixture();
  for(const evil of ['null','https://yaroslavkiri4ykknifhit-max.github.io.evil.test','http://yaroslavkiri4ykknifhit-max.github.io','https://evil.test','http://localhost:8080','http://127.0.0.1:8080']){
    const r=await req('GET',undefined,{headers:{Origin:evil}});
    assert.equal(r.status,403,evil);assert.equal(r.headers.get('access-control-allow-origin'),null);
  }
  let r=await req('OPTIONS',undefined,{headers:{Authorization:undefined,'Access-Control-Request-Method':'PUT','Access-Control-Request-Headers':'authorization,content-type'}});
  assert.equal(r.status,204);assert.equal(r.headers.get('access-control-allow-origin'),origin);
  assert.ok(r.headers.get('access-control-allow-headers').includes('Authorization'));
  r=await req('OPTIONS',undefined,{headers:{Authorization:undefined,'Access-Control-Request-Method':'PUT','Access-Control-Request-Headers':'authorization,x-extra'}});
  assert.equal(r.status,403);
  r=await req('GET',undefined,{headers:{Origin:'http://localhost:8080'},env:{LOCAL_ORIGINS:'http://localhost:8080,http://127.0.0.1:9000'}});
  assert.equal(r.status,200);assert.equal(r.headers.get('access-control-allow-origin'),'http://localhost:8080');
  r=await req('GET',undefined,{headers:{Origin:'https://evil.test'},env:{LOCAL_ORIGINS:'https://evil.test,*'}});
  assert.equal(r.status,403);
});
test('token is required; cannot use pairing code or wrong 43-char token',async()=>{
  const {req}=fixture();
  for(const bad of [undefined,'Bearer '+code,'Bearer '+encode(randomBytes(32)), 'Bearer '+token+'extra','Basic '+token]){
    const r=await req('GET',undefined,{headers:{Authorization:bad}});
    assert.equal(r.status,401);assert.deepEqual(await r.json(),{error:'unauthorized'});
  }
  assert.equal((await req('GET',undefined,{env:{SYNC_TOKEN:undefined}})).status,503);
  assert.equal((await req('GET',undefined,{headers:{Origin:undefined}})).status,200);
});
test('atomic CAS on empty and existing mailbox, ciphertext only',async()=>{
  const {req,db}=fixture(), a=envelope(), b=envelope(), c=envelope();
  const g=await req('GET');
  assert.deepEqual(await g.json(),{revision:0,envelope:null});
  const absent=await req('PUT',{revision:1,envelope:a});
  assert.equal(absent.status,409);assert.deepEqual(await absent.json(),{revision:0,envelope:null});
  const initial=await Promise.all([req('PUT',{revision:0,envelope:a}),req('PUT',{revision:0,envelope:b})]);
  assert.deepEqual(initial.map(x=>x.status).sort(),[200,409]);
  const state=await (await req('GET')).json();
  assert.equal(state.revision,1);assert.ok(state.envelope.data===a.data||state.envelope.data===b.data);
  const staleZero=await req('PUT',{revision:0,envelope:c});
  assert.equal(staleZero.status,409);assert.deepEqual(await staleZero.json(),state);
  const updates=await Promise.all([req('PUT',{revision:1,envelope:a}),req('PUT',{revision:1,envelope:c})]);
  assert.deepEqual(updates.map(x=>x.status).sort(),[200,409]);
  const next=await (await req('GET')).json();
  assert.equal(next.revision,2);
  const row=db.prepare('SELECT * FROM planner_state').get();
  assert.deepEqual(Object.keys(row),['slot','revision','v','iv','data']);
  assert.equal(row.data,next.envelope.data);assert.equal(row.iv,next.envelope.iv);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM planner_state').get().n,1);
});
test('strict payload shape and canonical unpadded base64url',async()=>{
  const {req}=fixture(), e=envelope();
  const invalid=[null,[],{}, {revision:0,envelope:e,plaintext:'raw'}, {revision:0.5,envelope:e},{revision:-1,envelope:e},{revision:9007199254740991,envelope:e},{revision:'0',envelope:e},
    {revision:0,envelope:{...e,v:2}},{revision:0,envelope:{...e,iv:'abc'}},{revision:0,envelope:{...e,data:'AAAAAAAAAAAAAAAAAAAAAB'}},{revision:0,envelope:{...e,data:'AA=='}},{revision:0,envelope:{...e,data:'A'.repeat(25)}},{revision:0,envelope:{...e,data:'A'.repeat(21)}},{revision:0,envelope:{...e,data:'<script>'}}];
  for(const body of invalid)assert.equal((await req('PUT',body)).status,400,JSON.stringify(body).slice(0,120));
  assert.equal((await req('PUT','{bad json',{raw:true})).status,400);
  assert.equal((await req('PUT','{}',{raw:true,headers:{'Content-Type':'text/plain'}})).status,415);
  assert.equal((await req('PUT',{revision:0,envelope:e},{headers:{'Content-Type':'application/json; charset=utf-8'}})).status,200);
});
test('body cap, streamed overflow, ciphertext cap',async()=>{
  const {req}=fixture(), e=envelope();
  assert.equal((await req('PUT',{revision:0,envelope:{...e,data:'A'.repeat(1500004)}})).status,413);
  assert.equal((await req('PUT',{revision:0,envelope:e},{headers:{'Content-Length':'1600001'}})).status,413);
  let count=0;
  const stream=new ReadableStream({pull(controller){if(count++===8)controller.close();else controller.enqueue(new Uint8Array(300000));}});
  assert.equal((await req('PUT',stream,{raw:true})).status,413);
  assert.deepEqual(await (await req('GET')).json(),{revision:0,envelope:null});
});
test('errors are safe and no-store',async()=>{
  const {req}=fixture();
  const broken={prepare(){throw Error('do not leak storage internals')}};
  const r=await req('GET',undefined,{env:{DB:broken}});
  assert.equal(r.status,503);assert.deepEqual(await r.json(),{error:'storage_unavailable'});
  assert.ok(r.headers.get('cache-control').includes('no-store'));
  assert.equal((await req('POST',{})).status,405);
  assert.equal((await req('GET',undefined,{path:'/invalid'})).status,404);
});

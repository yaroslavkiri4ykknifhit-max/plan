// Optional real workerd + Miniflare D1 test (no Cloudflare login or network).
// MINIFLARE_PATH points to an installed Miniflare module:
// MINIFLARE_PATH=/path/to/node_modules/miniflare/dist/src/index.js node tests/miniflare.test.mjs
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
const MiniflareModule=process.env.MINIFLARE_PATH;
const {Miniflare,convertV4MiniflareOptions}=await import(MiniflareModule?pathToFileURL(MiniflareModule).href:'miniflare');
const token=randomBytes(32).toString('base64url');
const origin='https://yaroslavkiri4ykknifhit-max.github.io';
const opts={
  modules:true,
  scriptPath:fileURLToPath(new URL('../src/index.mjs',import.meta.url)),
  compatibilityDate:'2025-04-01',
  bindings:{SYNC_TOKEN:token,LOCAL_ORIGINS:'http://localhost:8080'},
  d1Databases:{DB:'11111111-1111-4111-8111-111111111111'},
  d1Persist:false, cf:false, liveReload:false,
  host:'127.0.0.1',port:0,
};
const mf=new Miniflare(convertV4MiniflareOptions?convertV4MiniflareOptions(opts):opts);
const auth={Authorization:'Bearer '+token,Origin:origin,'Content-Type':'application/json'};
const call=(method,path='/v1/state',body,headers=auth)=>mf.dispatchFetch('https://sync.local'+path,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)})});
try {
 const sql=readFileSync(new URL('../migrations/0001_create_state.sql',import.meta.url),'utf8').replace(/^--.*$/gm,'').trim();
 const db=await mf.getD1Database('DB'); await db.prepare(sql).run();
 assert.equal((await call('GET','/health',undefined,{})).status,200);
 assert.equal((await call('GET','/v1/state',undefined,{Origin:origin})).status,401);
 assert.equal((await call('GET','/v1/state',undefined,{...auth,Origin:'https://evil.local'})).status,403);
 const r=await call('OPTIONS','/v1/state',undefined,{Origin:origin,'Access-Control-Request-Method':'PUT','Access-Control-Request-Headers':'content-type,authorization'});
 assert.equal(r.status,204);assert.equal(r.headers.get('access-control-allow-origin'),origin);
 assert.deepEqual(await (await call('GET')).json(),{revision:0,envelope:null});
 const envelope=()=>({v:1,iv:randomBytes(12).toString('base64url'),data:randomBytes(48).toString('base64url')});
 const [a,b,c,d]=Array.from({length:4},envelope);
 const first=await Promise.all([call('PUT','/v1/state',{revision:0,envelope:a}),call('PUT','/v1/state',{revision:0,envelope:b})]);
 assert.deepEqual(first.map(r=>r.status).sort(),[200,409]);
 for(const x of first)assert.equal((await x.json()).revision,1);
 const second=await Promise.all([call('PUT','/v1/state',{revision:1,envelope:c}),call('PUT','/v1/state',{revision:1,envelope:d})]);
 assert.deepEqual(second.map(r=>r.status).sort(),[200,409]);
 for(const x of second)assert.equal((await x.json()).revision,2);
 const stale=await call('PUT','/v1/state',{revision:0,envelope:a});
 assert.equal(stale.status,409);const stored=await stale.json();
 assert.deepEqual(await (await call('GET')).json(),stored);
 assert.equal(stored.revision,2);
 assert.ok([c.data,d.data].includes(stored.envelope.data));
 const raw=await db.prepare('SELECT revision,v,iv,data FROM planner_state').all();
 assert.equal(raw.results.length,1);
 assert.deepEqual(raw.results[0],{revision:2,v:1,iv:stored.envelope.iv,data:stored.envelope.data});
 const big={v:1,iv:envelope().iv,data:'A'.repeat(1_500_000)};
 const max=await call('PUT','/v1/state',{revision:2,envelope:big});
 assert.equal(max.status,200);assert.equal((await max.json()).revision,3);
 console.log('Workerd + Miniflare + real D1: migration, empty GET, unauthorized/origin/preflight, concurrent CAS insert/update, stale conflict, one encrypted row, maximum permitted payload all pass.');
} finally {
 await mf.dispose();
}

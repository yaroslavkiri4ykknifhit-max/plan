// HOD / 27 — encrypted, single-owner, revision-controlled mailbox.
// The worker must never see a plaintext planner or a pairing code.
const SITE_ORIGIN = 'https://yaroslavkiri4ykknifhit-max.github.io';
const MAX_DATA = 1_500_000; // ASCII chars; comfortably within the D1 row limit.
const MAX_BODY = 1_600_000; // decoded bytes (stream enforced).
const MAX_REV = Number.MAX_SAFE_INTEGER;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const BASE64URL = /^[A-Za-z0-9_-]+$/;
const READ = 'SELECT revision,v,iv,data FROM planner_state WHERE slot=1';
const INSERT = 'INSERT INTO planner_state (slot,revision,v,iv,data) VALUES (1,1,1,?1,?2) ON CONFLICT(slot) DO NOTHING RETURNING revision';
const UPDATE = 'UPDATE planner_state SET revision=revision+1,iv=?1,data=?2 WHERE slot=1 AND revision=?3 RETURNING revision';

function localOrigin(origin) {
  try {
    const url = new URL(origin);
    return (url.protocol === 'http:' || url.protocol === 'https:') &&
      (url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]') &&
      origin === url.origin;
  } catch { return false; }
}

function approvedOrigin(origin, env) {
  if (origin === SITE_ORIGIN) return true;
  if (!localOrigin(origin)) return false;
  const configured = typeof env.LOCAL_ORIGINS === 'string' ? env.LOCAL_ORIGINS : '';
  return configured.split(',').map(x=>x.trim()).includes(origin);
}

function headers(origin) {
  const h = new Headers({
    'Cache-Control':'no-store, private, max-age=0',
    'Content-Type':'application/json; charset=utf-8',
    'X-Content-Type-Options':'nosniff',
    'Referrer-Policy':'no-referrer',
    'Vary':'Origin'
  });
  if (origin) h.set('Access-Control-Allow-Origin', origin);
  return h;
}

function reply(value, status, origin, more) {
  const h = headers(origin);
  for (const [k,v] of Object.entries(more || {})) h.set(k,v);
  return new Response(JSON.stringify(value), {status,headers:h});
}

function failure(status, code, origin, more) {
  return reply({error:code},status,origin,more);
}

function canonicalB64(x) {
  if (typeof x !== 'string' || !BASE64URL.test(x)) return false;
  const r = x.length % 4;
  if (r === 1) return false;
  // An unpadded base64url string has zero unused bits in its last sextet.
  const last = ALPHABET.indexOf(x[x.length-1]);
  return (r === 0) || (r === 2 && (last & 15) === 0) || (r === 3 && (last & 3) === 0);
}

function tokenShape(token) {
  return typeof token === 'string' && token.length === 43 && canonicalB64(token);
}

function authenticated(input, secret) {
  // Both operands are exactly 43 ASCII bytes before comparing. Cloudflare
  // Workers exposes its constant-time subtle.timingSafeEqual extension.
  const match = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(input || '');
  if (!match || !tokenShape(match[1])) return false;
  const actual = new TextEncoder().encode(match[1]);
  const expected = new TextEncoder().encode(secret);
  if (typeof crypto.subtle.timingSafeEqual === 'function') {
    return crypto.subtle.timingSafeEqual(actual, expected);
  }
  // Portable fixed-length fallback for local emulators. No early exit.
  let difference = 0;
  for (let i=0; i<43; i++) difference |= actual[i] ^ expected[i];
  return difference === 0;
}

function onlyKeys(x, keys) {
  if (x === null || typeof x !== 'object' || Array.isArray(x)) return false;
  const ownKeys = Object.keys(x);
  return ownKeys.length === keys.length && keys.every(k=>Object.hasOwn(x,k));
}

function validate(body) {
  const e = body?.envelope;
  if (typeof e?.data === 'string' && e.data.length > MAX_DATA) return [413,'payload_too_large'];
  if (!onlyKeys(body,['revision','envelope']) ||
      !Number.isSafeInteger(body.revision) || body.revision < 0 || body.revision >= MAX_REV ||
      !onlyKeys(e,['v','iv','data']) || e.v !== 1 ||
      typeof e.iv !== 'string' || e.iv.length !== 16 || !canonicalB64(e.iv) ||
      typeof e.data !== 'string' || e.data.length < 22 || !canonicalB64(e.data)) return [400,'invalid_payload'];
  return null;
}

class InputError extends Error {
  constructor(status,code) { super(code); this.status=status; this.code=code; }
}

async function readJSON(request) {
  const type = request.headers.get('content-type') || '';
  if (!/^application\/json(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?\s*$/i.test(type)) {
    throw new InputError(415,'unsupported_media_type');
  }
  const len = request.headers.get('content-length');
  if (len !== null) {
    if (!/^\d+$/.test(len)) throw new InputError(400,'invalid_payload');
    if (Number(len) > MAX_BODY) throw new InputError(413,'payload_too_large');
  }
  if (!request.body) throw new InputError(400,'invalid_json');
  const reader = request.body.getReader();
  let size=0;
  const chunks=[];
  try {
    for (;;) {
      const {done,value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY) {
        // Do not wait for an attacker-controlled reader to settle.
        void reader.cancel().catch(()=>{});
        throw new InputError(413,'payload_too_large');
      }
      chunks.push(value);
    }
  } catch(e) {
    if(e instanceof InputError) throw e;
    throw new InputError(400,'invalid_json');
  } finally {
    reader.releaseLock();
  }
  try {
    const joined = new Uint8Array(size);
    let offset=0;
    for(const c of chunks) { joined.set(c,offset); offset+=c.byteLength; }
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(joined));
  } catch { throw new InputError(400,'invalid_json'); }
}

async function state(db) {
  const row = await db.prepare(READ).first();
  if (!row) return {revision:0,envelope:null};
  return {revision:row.revision, envelope:{v:row.v,iv:row.iv,data:row.data}};
}

export default {
  async fetch(request, env) {
    const suppliedOrigin = request.headers.get('origin');
    if(suppliedOrigin !== null && !approvedOrigin(suppliedOrigin,env)) return failure(403,'origin_not_allowed',null);
    const origin = suppliedOrigin;
    const {pathname} = new URL(request.url);
    if(pathname === '/health'){
      if(request.method !== 'GET') return failure(405,'method_not_allowed',origin,{Allow:'GET'});
      return reply({ok:true},200,origin);
    }
    if(pathname !== '/v1/state') return failure(404,'not_found',origin);
    if(request.method === 'OPTIONS') {
      const method = request.headers.get('access-control-request-method')?.toUpperCase();
      const requested = (request.headers.get('access-control-request-headers') || '').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
      if (!origin || !['GET','PUT'].includes(method) || requested.some(x=>!['authorization','content-type'].includes(x))) {
        return failure(403,'preflight_not_allowed',origin);
      }
      const h = headers(origin);
      h.delete('Content-Type');
      h.set('Access-Control-Allow-Methods','GET, PUT, OPTIONS');
      h.set('Access-Control-Allow-Headers','Authorization, Content-Type');
      h.set('Access-Control-Max-Age','600');
      h.append('Vary','Access-Control-Request-Method, Access-Control-Request-Headers');
      return new Response(null,{status:204,headers:h});
    }
    if(!['GET','PUT'].includes(request.method)) return failure(405,'method_not_allowed',origin,{Allow:'GET, PUT, OPTIONS'});
    if (!tokenShape(env.SYNC_TOKEN) || !env.DB) return failure(503,'not_configured',origin);
    if (!authenticated(request.headers.get('authorization'),env.SYNC_TOKEN)) {
      return failure(401,'unauthorized',origin,{'WWW-Authenticate':'Bearer'});
    }
    try {
      if(request.method==='GET') return reply(await state(env.DB),200,origin);
      const body=await readJSON(request);
      const invalid=validate(body);
      if(invalid) return failure(invalid[0],invalid[1],origin);
      const {revision,envelope} = body;
      // Every compare-and-swap is one parameterized, atomic SQLite statement.
      // Absent row accepts only revision 0; updates never reset the revision.
      const statement=revision===0
          ? env.DB.prepare(INSERT).bind(envelope.iv,envelope.data)
          : env.DB.prepare(UPDATE).bind(envelope.iv,envelope.data,revision);
      const saved=await statement.first();
      if(saved) return reply({revision:saved.revision,envelope},200,origin);
      return reply(await state(env.DB),409,origin);
    } catch(error) {
      if(error instanceof InputError) return failure(error.status,error.code,origin);
      // Never log request bodies, authorization headers or DB exceptions.
      return failure(503,'storage_unavailable',origin);
    }
  }
};

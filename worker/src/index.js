/**
 * Guaymallén · API de visitas
 * Intermediario entre el sitio estático (GitHub Pages) y el repositorio privado
 * guaymallen-visitas. El token de GitHub y las contraseñas viven como secrets
 * del Worker. El vendedor puede leer y escribir; el panel de administración
 * solo puede leer.
 */

const STATES = ['Pendiente', 'Visitado', 'Interesado', 'Volver', 'No interesado', 'Cerrado / Ausente', 'Cliente concretado'];
const PRODUCTS = ['', 'Cuadra', 'Icaria', 'Ambos'];
const CAMPOS = ['estado', 'fecha', 'producto', 'proxima', 'observaciones'];
import {VISITAS} from './catalogo.js';
const MAX_EVENTOS = 600;
const MAX_BYTES = 262144;
const MAX_OBS = 1000;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const enc = new TextEncoder();
const dec = new TextDecoder();

/* ---------- utilidades ---------- */

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      ...headers,
    },
  });
}

function b64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function b64ToBytes(s) {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function b64url(bytes) {
  return b64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromB64url(s) {
  s = String(s).replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  return b64ToBytes(s);
}
function equalBytes(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

/* ---------- contraseñas y sesiones ---------- */

async function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 1000 || iterations > 100000) return false;
  const salt = b64ToBytes(parts[2]);
  const expected = b64ToBytes(parts[3]);
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, key, expected.length * 8)
  );
  return equalBytes(bits, expected);
}

async function hmac(secret, usage) {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, usage);
}

async function issueToken(role, env) {
  const now = Math.floor(Date.now() / 1000);
  const payload = jwtHeader + '.' + b64url(enc.encode(JSON.stringify({ r: role, iat: now, exp: now + 30 * 86400 })));
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', await hmac(env.SESSION_SECRET, ['sign']), enc.encode(payload)));
  return payload + '.' + b64url(sig);
}

const jwtHeader = b64url(enc.encode(JSON.stringify({alg:'HS256',typ:'JWT'})));
async function readSession(request, env) {
  if (!env.SESSION_SECRET) return null;
  const header = request.headers.get('Authorization') || '';
  const m = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{43})$/.exec(header);
  if (!m || !m[1].startsWith(jwtHeader + '.')) return null;
  try {
    const ok = await crypto.subtle.verify('HMAC', await hmac(env.SESSION_SECRET, ['verify']), fromB64url(m[2]), enc.encode(m[1]));
    if (!ok) return null;
    const p = JSON.parse(dec.decode(fromB64url(m[1].split('.')[1])));
    if (!['seller', 'admin'].includes(p.r) || !(Number(p.exp) > Math.floor(Date.now() / 1000))) return null;
    return p;
  } catch {
    return null;
  }
}

async function readJson(request, max) {
  const declared = Number(request.headers.get('Content-Length') || 0);
  if (declared > max) throw new HttpError(413, 'El pedido es demasiado grande.');
  const text = await request.text();
  if (text.length > max) throw new HttpError(413, 'El pedido es demasiado grande.');
  try {
    const b = JSON.parse(text);
    if (!b || typeof b !== 'object' || Array.isArray(b)) throw new Error('forma');
    return b;
  } catch {
    throw new HttpError(400, 'JSON inválido.');
  }
}

/* ---------- CORS ---------- */

function corsFor(request, env) {
  const origin = request.headers.get('Origin');
  if (!origin) return { denied: false, headers: {} };
  const allowed = String(env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  let ok = allowed.includes(origin);
  if (!ok && env.ALLOW_LOCAL === '1') {
    try {
      const u = new URL(origin);
      ok = u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1');
    } catch {}
  }
  if (!ok) return { denied: true, headers: {} };
  return { denied: false, headers: { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } };
}

/* ---------- validación ---------- */

function bad(message) {
  throw new HttpError(400, message);
}

function cleanDate(value, label) {
  if (value === undefined || value === null) value = '';
  if (typeof value !== 'string') bad(label + ': fecha inválida.');
  value = value.trim();
  if (!value) return '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) bad(label + ': usá el formato AAAA-MM-DD.');
  const d = new Date(value + 'T00:00:00Z');
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) bad(label + ': la fecha no existe.');
  return value;
}

function cleanIso(value, label) {
  const d = new Date(value);
  if (typeof value !== 'string' || Number.isNaN(d.getTime())) bad(label + ': marca de tiempo inválida.');
  return d.toISOString();
}

function cleanVisit(id, u) {
  const n = Number(id);
  if (!Number.isInteger(n) || n < 1 || n > VISITAS) bad('ID de visita inválido.');
  if (!u || typeof u !== 'object' || Array.isArray(u)) bad('Datos de visita inválidos.');
  if (!STATES.includes(u.estado)) bad('Estado inválido.');
  const producto = u.producto === undefined || u.producto === null ? '' : u.producto;
  if (!PRODUCTS.includes(producto)) bad('Producto inválido.');
  let observaciones = u.observaciones === undefined || u.observaciones === null ? '' : u.observaciones;
  if (typeof observaciones !== 'string') bad('Observaciones inválidas.');
  observaciones = observaciones.replace(/\r\n/g, '\n').trim();
  if (observaciones.length > MAX_OBS) bad('Las observaciones superan los ' + MAX_OBS + ' caracteres.');
  return {
    estado: u.estado,
    fecha: cleanDate(u.fecha, 'Fecha de visita'),
    producto,
    proxima: cleanDate(u.proxima, 'Próxima visita'),
    observaciones,
    updated_at: cleanIso(u.updated_at, 'Actualización'),
  };
}

function cleanEvent(e) {
  if (!e || typeof e !== 'object' || Array.isArray(e)) bad('Evento inválido.');
  const id = String(e.id || '');
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(id)) bad('Evento inválido.');
  const visita = Number(e.visita);
  if (!Number.isInteger(visita) || visita < 1 || visita > VISITAS) bad('Evento con visita inválida.');
  if (!CAMPOS.includes(e.campo)) bad('Campo de evento inválido.');
  return {
    id,
    ts: cleanIso(e.ts, 'Evento'),
    visita,
    campo: e.campo,
    antes: String(e.antes === undefined || e.antes === null ? '' : e.antes).slice(0, 200),
    despues: String(e.despues === undefined || e.despues === null ? '' : e.despues).slice(0, 200),
  };
}

/* ---------- GitHub ---------- */

function ghHeaders(env) {
  return {
    Authorization: 'Bearer ' + env.GITHUB_TOKEN,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'guaymallen-api',
  };
}

function contentsUrl(env) {
  const owner = encodeURIComponent(env.GITHUB_OWNER || 'dedalo-integraciones');
  const repo = encodeURIComponent(env.GITHUB_REPO || 'guaymallen-visitas');
  const path = String(env.GITHUB_PATH || 'visitas.json')
    .split('/')
    .map(encodeURIComponent)
    .join('/');
  return `https://api.github.com/repos/${owner}/${repo}/contents/${path}`;
}

function emptyDoc() {
  return { schema: 1, revision: 0, updated_at: null, visitas: {}, actividad: [] };
}

function normalizeDoc(doc) {
  const d = doc && typeof doc === 'object' ? doc : {};
  return {
    schema: 1,
    revision: Number.isInteger(d.revision) && d.revision >= 0 ? d.revision : 0,
    updated_at: typeof d.updated_at === 'string' ? d.updated_at : null,
    visitas: d.visitas && typeof d.visitas === 'object' && !Array.isArray(d.visitas) ? d.visitas : {},
    actividad: Array.isArray(d.actividad) ? d.actividad.filter((e) => e && typeof e === 'object' && e.id) : [],
  };
}

async function readDoc(env) {
  if (!env.GITHUB_TOKEN) throw new HttpError(503, 'Falta configurar el acceso a GitHub en el Worker.');
  const ref = encodeURIComponent(env.GITHUB_BRANCH || 'main');
  const r = await fetch(contentsUrl(env) + '?ref=' + ref, { headers: ghHeaders(env) });
  if (!r.ok) {
    console.error('GitHub read failed', r.status, (await r.text()).slice(0, 160));
    throw new HttpError(502, 'No se pudo leer el repositorio de visitas.');
  }
  const j = await r.json();
  if (j.encoding === 'none') {
    const raw = await fetch(`https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/git/blobs/${j.sha}`, {
      headers: {...ghHeaders(env), Accept: 'application/vnd.github.raw+json'}
    });
    if (!raw.ok) throw new HttpError(502, 'No se pudo leer el archivo de visitas.');
    return { doc: normalizeDoc(await raw.json()), sha: j.sha };
  }
  let doc;
  try {
    doc = JSON.parse(dec.decode(b64ToBytes(String(j.content || '').replace(/\s/g, ''))));
  } catch {
    throw new HttpError(502, 'El archivo de visitas del repositorio está dañado.');
  }
  return { doc: normalizeDoc(doc), sha: j.sha };
}

async function writeDoc(env, doc, sha, message) {
  const body = {
    message,
    content: b64(enc.encode(JSON.stringify(doc, null, 2) + '\n')),
    branch: env.GITHUB_BRANCH || 'main',
  };
  if (sha) body.sha = sha;
  const r = await fetch(contentsUrl(env), {
    method: 'PUT',
    headers: { ...ghHeaders(env), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (r.status === 409 || r.status === 422) return { conflict: true };
  if (!r.ok) {
    console.error('GitHub write failed', r.status, (await r.text()).slice(0, 160));
    throw new HttpError(502, 'No se pudo guardar en el repositorio de visitas.');
  }
  const j = await r.json().catch(() => ({}));
  return { conflict: false, sha: j && j.content ? j.content.sha : null };
}

/* ---------- lógica ---------- */

function mergeChanges(doc, updates, events, nowIso) {
  let changed = false;
  for (const [id, v] of Object.entries(updates)) {
    const cur = doc.visitas[id];
    if (cur && cur.updated_at && cur.updated_at >= v.updated_at) continue;
    doc.visitas[id] = v;
    changed = true;
  }
  const known = new Set(doc.actividad.map((e) => e.id));
  for (const e of events) {
    if (known.has(e.id)) continue;
    known.add(e.id);
    doc.actividad.push(e);
    changed = true;
  }
  if (!changed) return false;
  doc.actividad.sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
  if (doc.actividad.length > MAX_EVENTOS) doc.actividad = doc.actividad.slice(-MAX_EVENTOS);
  doc.revision = doc.revision + 1;
  doc.updated_at = nowIso;
  return true;
}

async function login(request, env) {
  const body = await readJson(request, 4096);
  const role = body.role === 'seller' ? 'seller' : body.role === 'admin' ? 'admin' : null;
  if (!role) throw new HttpError(400, 'Rol inválido.');
  const password = body.password;
  if (typeof password !== 'string' || !password.length || password.length > 200) throw new HttpError(400, 'Ingresá la contraseña.');

  const ip = request.headers.get('CF-Connecting-IP') || 'sin-ip';
  const rlKey = `guaymallen:login:${role}:${ip}`;
  let attempts = 0;
  try {
    attempts = Number(await env.RATE.get(rlKey)) || 0;
  } catch (e) {
    console.error('KV get failed', e && e.message);
  }
  if (attempts >= 8) {
    return { status: 429, data: { ok: false, error: 'Demasiados intentos. Esperá 15 minutos antes de volver a probar.' }, headers: { 'Retry-After': '900' } };
  }

  const stored = role === 'seller' ? env.SELLER_HASH : env.ADMIN_HASH;
  let ok = false;
  try {
    ok = !!stored && (await verifyPassword(password, stored));
  } catch (e) {
    console.error('PBKDF2 failed', e && e.message);
  }
  if (!ok) {
    try {
      await env.RATE.put(rlKey, String(attempts + 1), { expirationTtl: 900 });
    } catch (e) {
      console.error('KV put failed', e && e.message);
    }
    return { status: 401, data: { ok: false, error: 'Contraseña incorrecta.' } };
  }
  try {
    await env.RATE.delete(rlKey);
  } catch {}
  return { status: 200, data: { ok: true, role, token: await issueToken(role, env) } };
}

async function saveVisits(request, env) {
  const body = await readJson(request, MAX_BYTES);
  const updates = body.updates;
  if (!updates || typeof updates !== 'object' || Array.isArray(updates)) throw new HttpError(400, 'Actualizaciones inválidas.');
  const keys = Object.keys(updates);
  if (keys.length > VISITAS) throw new HttpError(400, 'Demasiadas actualizaciones en un solo pedido.');
  const events = body.events === undefined || body.events === null ? [] : body.events;
  if (!Array.isArray(events)) throw new HttpError(400, 'Eventos inválidos.');
  if (events.length > 40) throw new HttpError(400, 'Demasiados eventos en un solo pedido.');

  // Validar todo antes de tocar el repositorio.
  const cleanUpdates = {};
  for (const id of keys) {
    const n = Number(id);
    if (!Number.isInteger(n) || String(n) !== String(id)) bad('ID de visita inválido.');
    cleanUpdates[String(n)] = cleanVisit(n, updates[id]);
  }
  const cleanEvents = events.map(cleanEvent);

  for (let attempt = 0; attempt < 4; attempt++) {
    const { doc, sha } = await readDoc(env);
    if (!mergeChanges(doc, cleanUpdates, cleanEvents, new Date().toISOString()))
      return { ok: true, doc, revision: doc.revision };
    const written = await writeDoc(env, doc, sha, `Visitas: ${Object.keys(cleanUpdates).length} cambio(s) · rev. ${doc.revision}`);
    if (written.conflict) continue;
    return { ok: true, doc, revision: doc.revision };
  }
  throw new HttpError(503, 'El repositorio está ocupado. Probá de nuevo en unos segundos.');
}

/* ---------- entrada ---------- */

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = corsFor(request, env);
    if (cors.denied) return json({ ok: false, error: 'Origen no autorizado.' }, 403);
    const base = cors.headers;

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          ...base,
          'Access-Control-Allow-Methods': 'GET, PUT, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Authorization, Content-Type',
          'Access-Control-Max-Age': '86400',
        },
      });
    }

    try {
      if (url.pathname === '/' || url.pathname === '/api/health') {
        if (request.method !== 'GET') throw new HttpError(405, 'Método no permitido.');
        return json({ ok: true, service: 'guaymallen-api', time: new Date().toISOString() }, 200, base);
      }

      if (url.pathname === '/api/login') {
        if (request.method !== 'POST') throw new HttpError(405, 'Método no permitido.');
        const r = await login(request, env);
        return json(r.data, r.status, { ...base, ...(r.headers || {}) });
      }

      if (url.pathname === '/api/visitas') {
        const session = await readSession(request, env);
        if (!session) throw new HttpError(401, 'Sesión vencida o inválida. Iniciá sesión de nuevo.');
        if (request.method === 'GET') {
          const { doc } = await readDoc(env);
          return json({ ok: true, doc }, 200, base);
        }
        if (request.method === 'PUT') {
          if (session.r !== 'seller') {
            throw new HttpError(403, 'Modo solo lectura: el panel de administración no puede modificar visitas.');
          }
          return json(await saveVisits(request, env), 200, base);
        }
        throw new HttpError(405, 'Método no permitido.');
      }

      throw new HttpError(404, 'Recurso no encontrado.');
    } catch (e) {
      if (e instanceof HttpError) return json({ ok: false, error: e.message }, e.status, base);
      console.error('Unexpected error', (e && e.stack) || e);
      return json({ ok: false, error: 'Error interno del servicio.' }, 500, base);
    }
  },
};

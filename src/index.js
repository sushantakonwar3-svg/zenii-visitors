/*
 * Zenii & Sushant · private link visitor log
 *
 * Runs on Cloudflare Workers with D1 and static assets.
 *
 * Public endpoint:   POST /api/track   (GitHub Pages site only; no cookies, no IP stored)
 * Private endpoints: GET /api/visits, DELETE /api/visits, POST /api/login, POST /api/logout
 *
 * The owner signs in with the high-entropy key from the private setup link.
 * Only its SHA-256 hash is stored in this file. Sessions are random tokens;
 * only their SHA-256 hashes are stored in D1. The cookie is HttpOnly and
 * same-site, so page scripts cannot read it.
 */

const CLAIM_HASH = '87a2ca624047446e43d44240f1ba9a232ed46fbffb74e961410234269a776da8';
const SESSION_COOKIE = 'zenii_owner';
const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
const SESSION_TOKEN_RE = /^[a-f0-9]{64}$/;
const MAX_BODY_BYTES = 4096;

const TRACK_ORIGINS = new Set([
  'https://sushantakonwar3-svg.github.io',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
]);

const OWN_SITE_HOSTS = new Set([
  'sushantakonwar3-svg.github.io',
  'localhost',
  '127.0.0.1',
]);

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
};

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: https:",
  "font-src 'self'",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join('; ');

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS visits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at TEXT NOT NULL,
    page TEXT NOT NULL,
    label TEXT,
    visitor_id TEXT NOT NULL,
    referrer TEXT,
    device TEXT,
    browser TEXT,
    os TEXT,
    city TEXT,
    region TEXT,
    country TEXT,
    timezone TEXT,
    language TEXT
  )`,
  'CREATE INDEX IF NOT EXISTS idx_visits_created_at ON visits(created_at)',
  'CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)',
  `CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  )`,
  'CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at)',
];

const schemaByDb = new WeakMap();

export default {
  async fetch(request, env) {
    try {
      return await handleRequest(request, env);
    } catch (error) {
      console.error('visitor-log error', error);
      return json({ error: 'server_error' }, 500);
    }
  },
};

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...JSON_HEADERS, ...headers },
  });
}

async function ensureSchema(db) {
  let promise = schemaByDb.get(db);
  if (!promise) {
    promise = db
      .batch(SCHEMA.map((sql) => db.prepare(sql)))
      .catch((error) => {
        schemaByDb.delete(db);
        throw error;
      });
    schemaByDb.set(db, promise);
  }
  await promise;
}

function harden(response, path) {
  const headers = new Headers(response.headers);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  const type = headers.get('Content-Type') || '';
  if (type.includes('text/html') || path === '/' || path === '/index.html') {
    headers.set('Content-Security-Policy', CSP);
    headers.set('Cache-Control', 'no-cache');
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function handleRequest(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;

  if (path === '/api/track') return handleTrack(request, env);
  if (path === '/api/visits') {
    if (request.method === 'GET') return handleVisits(request, env);
    if (request.method === 'DELETE') return handleClear(request, env);
    return json({ error: 'method_not_allowed' }, 405);
  }
  if (path === '/api/login') {
    if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
    return handleLogin(request, env);
  }
  if (path === '/api/logout') {
    if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
    return handleLogout(request, env);
  }
  if (path === '/api/health') {
    return json({ ok: true, database: Boolean(env.DB) });
  }
  if (path.startsWith('/api/')) return json({ error: 'not_found' }, 404);

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  if (!env.ASSETS) return json({ error: 'assets_unavailable' }, 503);
  const asset = await env.ASSETS.fetch(request);
  return harden(asset, path);
}

/* ------------------------------------------------------------------ */
/* Tracking                                                            */
/* ------------------------------------------------------------------ */

function corsHeaders(origin) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

async function handleTrack(request, env) {
  const origin = request.headers.get('Origin') || '';
  if (!TRACK_ORIGINS.has(origin)) return json({ error: 'origin_not_allowed' }, 403);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }
  if (request.method !== 'POST') {
    return json({ error: 'method_not_allowed' }, 405, corsHeaders(origin));
  }
  const contentType = (request.headers.get('Content-Type') || '').toLowerCase();
  if (!contentType.includes('application/json')) {
    return json({ error: 'bad_content_type' }, 415, corsHeaders(origin));
  }
  if (!env.DB) return json({ error: 'database_unavailable' }, 503, corsHeaders(origin));

  let data;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY_BYTES) throw new Error('too_large');
    data = JSON.parse(text);
  } catch {
    return json({ error: 'bad_json' }, 400, corsHeaders(origin));
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return json({ error: 'bad_json' }, 400, corsHeaders(origin));
  }

  await ensureSchema(env.DB);

  const now = new Date().toISOString();
  const page = cleanPage(data.page);
  const label = cleanLabel(data.label);
  const visitorId = cleanVisitorId(data.visitor) || `v_${crypto.randomUUID()}`;
  const referrer = cleanReferrer(data.referrer);
  const language = cleanText(data.language, 20);
  const ua = request.headers.get('User-Agent') || '';
  const { device, browser, os } = describeClient(ua);
  const cf = request.cf || {};

  const result = await env.DB.prepare(
    `INSERT INTO visits
      (created_at, page, label, visitor_id, referrer, device, browser, os, city, region, country, timezone, language)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      now,
      page,
      label,
      visitorId,
      referrer,
      device,
      browser,
      os,
      cleanText(cf.city, 80),
      cleanText(cf.region, 80),
      cleanText(cf.country, 40),
      cleanText(cf.timezone, 64),
      language
    )
    .run();

  return json(
    { ok: true, id: result.meta?.last_row_id ?? null },
    201,
    corsHeaders(origin)
  );
}

function cleanText(value, max) {
  if (typeof value !== 'string') return null;
  const text = value
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return null;
  return Array.from(text).slice(0, max).join('');
}

function cleanLabel(value) {
  return cleanText(value, 40);
}

function cleanVisitorId(value) {
  if (typeof value !== 'string') return null;
  return /^[A-Za-z0-9_-]{8,80}$/.test(value) ? value : null;
}

function cleanPage(value) {
  if (typeof value !== 'string') return '/';
  let path = value.split(/[?#]/)[0].trim();
  if (!path) return '/';
  if (!path.startsWith('/')) path = '/' + path;
  path = path.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 100);
  return path || '/';
}

function cleanReferrer(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (OWN_SITE_HOSTS.has(url.hostname)) return null;
    return url.hostname.slice(0, 100) || null;
  } catch {
    return null;
  }
}

function describeClient(ua) {
  const s = String(ua || '');
  const tablet = /iPad|Tablet|PlayBook|Silk/i.test(s) || (/Android/i.test(s) && !/Mobile/i.test(s));
  const mobile = !tablet && /Mobi|Android|iPhone|iPod|Windows Phone/i.test(s);
  const device = tablet ? 'Tablet' : mobile ? 'Mobile' : 'Desktop';

  let os = 'Unknown';
  if (/iPhone|iPad|iPod/i.test(s)) os = 'iOS';
  else if (/Android/i.test(s)) os = 'Android';
  else if (/Windows/i.test(s)) os = 'Windows';
  else if (/CrOS/i.test(s)) os = 'ChromeOS';
  else if (/Mac OS X|Macintosh/i.test(s)) os = 'macOS';
  else if (/Linux/i.test(s)) os = 'Linux';

  let browser = 'Unknown';
  if (/FBAN|FBAV|Instagram|Line\//i.test(s)) browser = 'In-app browser';
  else if (/Edg(e|A|iOS)?\//i.test(s)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(s)) browser = 'Opera';
  else if (/FxiOS\/|Firefox\//i.test(s)) browser = 'Firefox';
  else if (/CriOS\/|Chrome\//i.test(s)) browser = 'Chrome';
  else if (/Safari\//i.test(s)) browser = 'Safari';

  return { device, browser, os };
}

/* ------------------------------------------------------------------ */
/* Owner sign-in and sessions                                          */
/* ------------------------------------------------------------------ */

function readCookie(request, name) {
  const header = request.headers.get('Cookie') || '';
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    if (part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return null;
}

function isSameOrigin(request) {
  const origin = request.headers.get('Origin');
  return Boolean(origin) && origin === new URL(request.url).origin;
}

function sessionCookie(request, token, maxAge) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

function sameHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

async function getSession(request, env) {
  if (!env.DB) return null;
  const token = readCookie(request, SESSION_COOKIE);
  if (!token || !SESSION_TOKEN_RE.test(token)) return null;

  await ensureSchema(env.DB);
  const id = await sha256Hex(token);
  const row = await env.DB.prepare('SELECT expires_at FROM sessions WHERE id = ?')
    .bind(id)
    .first();
  if (!row) return null;

  if (Date.parse(row.expires_at) <= Date.now()) {
    await env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(id).run();
    return null;
  }
  return { id };
}

async function handleLogin(request, env) {
  if (!isSameOrigin(request)) return json({ error: 'bad_origin' }, 403);
  if (!env.DB) return json({ error: 'database_unavailable' }, 503);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'bad_json' }, 400);
  }
  const code = typeof body?.code === 'string' ? body.code.trim() : '';
  if (code.length < 16 || code.length > 256) return json({ error: 'bad_code' }, 403);

  const hash = await sha256Hex(code);
  if (!sameHex(hash, CLAIM_HASH)) return json({ error: 'bad_code' }, 403);

  await ensureSchema(env.DB);
  const token = randomToken();
  const now = Date.now();
  const createdAt = new Date(now).toISOString();
  const expiresAt = new Date(now + SESSION_TTL_SECONDS * 1000).toISOString();

  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(createdAt),
    env.DB.prepare('INSERT INTO sessions (id, created_at, expires_at) VALUES (?, ?, ?)').bind(
      await sha256Hex(token),
      createdAt,
      expiresAt
    ),
  ]);

  return json({ ok: true }, 200, {
    'Set-Cookie': sessionCookie(request, token, SESSION_TTL_SECONDS),
  });
}

async function handleLogout(request, env) {
  if (!isSameOrigin(request)) return json({ error: 'bad_origin' }, 403);

  if (env.DB) {
    const token = readCookie(request, SESSION_COOKIE);
    if (token && SESSION_TOKEN_RE.test(token)) {
      await ensureSchema(env.DB);
      await env.DB.prepare('DELETE FROM sessions WHERE id = ?')
        .bind(await sha256Hex(token))
        .run();
    }
  }

  return json({ ok: true }, 200, {
    'Set-Cookie': sessionCookie(request, '', 0),
  });
}

/* ------------------------------------------------------------------ */
/* Owner-only data                                                     */
/* ------------------------------------------------------------------ */

async function handleVisits(request, env) {
  if (!env.DB) return json({ error: 'database_unavailable' }, 503);
  const session = await getSession(request, env);
  if (!session) return json({ error: 'sign_in_required' }, 401);

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const [rows, totals] = await Promise.all([
    env.DB.prepare(
      `SELECT id, created_at, page, label, referrer, device, browser, os,
              city, region, country, timezone, language
       FROM visits
       ORDER BY id DESC
       LIMIT 300`
    ).all(),
    env.DB.prepare(
      `SELECT COUNT(*) AS opens,
              COUNT(DISTINCT visitor_id) AS people,
              COALESCE(SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END), 0) AS last24h,
              MAX(created_at) AS last_open
       FROM visits`
    )
      .bind(since)
      .first(),
  ]);

  return json({
    visits: rows.results || [],
    summary: {
      opens: Number(totals?.opens || 0),
      people: Number(totals?.people || 0),
      last24h: Number(totals?.last24h || 0),
      lastOpen: totals?.last_open || null,
    },
  });
}

async function handleClear(request, env) {
  if (!env.DB) return json({ error: 'database_unavailable' }, 503);
  if (!isSameOrigin(request)) return json({ error: 'bad_origin' }, 403);
  const session = await getSession(request, env);
  if (!session) return json({ error: 'sign_in_required' }, 401);

  const result = await env.DB.prepare('DELETE FROM visits').run();
  return json({ ok: true, deleted: Number(result.meta?.changes || 0) });
}

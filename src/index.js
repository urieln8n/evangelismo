// Escuela de Evangelismo · Cloudflare Worker (API + vídeos protegidos)
// Bindings: DB (D1), VIDEOS (R2), ASSETS (páginas). Secretos: ADMIN_PASSWORD, SECRET_KEY.

const STUDENT_SESSION_SEC = 60 * 60 * 24 * 60; // 60 días
const ADMIN_SESSION_SEC = 60 * 60 * 12; // 12 horas
const MAX_ATTEMPTS = 8;
const MAX_DEVICES = 3; // dispositivos a la vez por PIN
const WINDOW_MS = 15 * 60 * 1000;
const SETTING_KEYS = ['academy_name', 'welcome', 'intro', 'learn', 'audience', 'teacher', 'faq', 'price', 'bizum', 'iban', 'holder', 'whatsapp'];
const LONG_KEYS = ['intro', 'learn', 'audience', 'teacher', 'faq'];
const PAY_METHODS = ['bizum', 'transferencia', 'efectivo', 'otro'];
// Tipos de archivo admitidos (vídeo y audio). Algunos móviles no envían el tipo, así que se deduce de la extensión.
const EXT_TYPES = {
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', '3gp': 'video/3gpp',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg',
  opus: 'audio/ogg', flac: 'audio/flac', amr: 'audio/amr', caf: 'audio/x-caf',
};
function mediaType(contentType, fileName) {
  const ext = (String(fileName || '').split('.').pop() || '').toLowerCase();
  let t = String(contentType || '').toLowerCase().split(';')[0].trim();
  if (t === 'audio/x-m4a') t = 'audio/mp4';
  if (t === 'audio/mp3') t = 'audio/mpeg';
  if (/^(video|audio)\/[\w.+-]+$/.test(t)) return t;
  if (EXT_TYPES[ext]) return EXT_TYPES[ext];
  throw new HttpError(400, 'Solo se pueden subir archivos de vídeo o de audio');
}

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    try {
      if (!env.SECRET_KEY || !env.ADMIN_PASSWORD) throw new HttpError(500, 'Faltan los secretos ADMIN_PASSWORD y SECRET_KEY');
      return await route(request, env, url);
    } catch (err) {
      if (err instanceof HttpError) return json({ error: err.message }, err.status);
      console.error(err);
      return json({ error: 'Error interno del servidor' }, 500);
    }
  },
};

// ---------- utilidades ----------
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers },
});
const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
function randomHex(bytes = 32) { const a = new Uint8Array(bytes); crypto.getRandomValues(a); return hex(a); }
async function sha256(s) { return hex(await crypto.subtle.digest('SHA-256', enc.encode(s))); }
async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(msg)));
}
async function safeEqual(a, b) {
  const [x, y] = await Promise.all([sha256(String(a)), sha256(String(b))]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}
function generatePin() {
  const a = new Uint32Array(1); let n;
  do { crypto.getRandomValues(a); n = a[0]; } while (n >= 4294000000); // sin sesgo
  return String(n % 1000000).padStart(6, '0');
}
const pinHash = (env, pin) => hmac(env.SECRET_KEY, `pin:${pin}`);
function str(v, max, required = false) {
  const s = String(v ?? '').trim().slice(0, max);
  if (required && !s) throw new HttpError(400, 'Falta un campo obligatorio');
  return s;
}
function intId(v) {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, 'Identificador no válido');
  return n;
}
async function body(req) {
  try { return (await req.json()) || {}; } catch { throw new HttpError(400, 'Datos no válidos'); }
}
function getCookie(req, name) {
  for (const part of (req.headers.get('cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}
const cookie = (name, value, maxAge, sameSite) => `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=${sameSite}; Max-Age=${maxAge}`;
const COOKIE = { student: ['sid', 'Lax'], admin: ['adm', 'Strict'] };

async function createSession(env, role, studentId, seconds) {
  const token = randomHex(32);
  await env.DB.prepare('INSERT INTO sessions (token_hash, role, student_id, expires_at) VALUES (?, ?, ?, ?)')
    .bind(await sha256(token), role, studentId ?? null, Date.now() + seconds * 1000).run();
  return token;
}
async function getSession(req, env, role) {
  const token = getCookie(req, COOKIE[role][0]);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const row = await env.DB.prepare(
    `SELECT s.student_id, s.expires_at, st.active, st.name FROM sessions s
     LEFT JOIN students st ON st.id = s.student_id WHERE s.token_hash = ? AND s.role = ?`,
  ).bind(await sha256(token), role).first();
  if (!row || row.expires_at < Date.now()) return null;
  if (role === 'student' && !row.active) return null;
  return row;
}
async function endSession(req, env, role) {
  const token = getCookie(req, COOKIE[role][0]);
  if (token && /^[a-f0-9]{64}$/.test(token)) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
  const [name, ss] = COOKIE[role];
  return json({ ok: true }, 200, { 'set-cookie': cookie(name, '', 0, ss) });
}

async function checkRate(env, ip, kind) {
  const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM login_attempts WHERE ip = ? AND kind = ? AND at > ?')
    .bind(ip, kind, Date.now() - WINDOW_MS).first();
  if (r.n >= MAX_ATTEMPTS) throw new HttpError(429, 'Demasiados intentos. Espera 15 minutos y vuelve a probar.');
}
async function failAttempt(env, ip, kind) {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO login_attempts (ip, kind, at) VALUES (?, ?, ?)').bind(ip, kind, Date.now()),
    env.DB.prepare('DELETE FROM login_attempts WHERE at < ?').bind(Date.now() - 86400000),
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(Date.now()),
  ]);
}

async function getSettings(env) {
  const { results } = await env.DB.prepare('SELECT key, value FROM settings').all();
  const out = {};
  for (const k of SETTING_KEYS) out[k] = '';
  for (const r of results) if (SETTING_KEYS.includes(r.key)) out[r.key] = r.value;
  return out;
}

// ---------- rutas ----------
async function route(req, env, url) {
  const { pathname } = url;
  const method = req.method;
  if (method !== 'GET' && method !== 'HEAD') {
    const origin = req.headers.get('origin');
    if (origin && origin !== url.origin) throw new HttpError(403, 'Origen no permitido');
  }
  const ip = req.headers.get('cf-connecting-ip') || 'local';
  let m;

  if (pathname === '/api/public/settings' && method === 'GET') return json(await getSettings(env));

  // Portada pública: bienvenida, índice del curso (solo títulos) y testimonios
  if (pathname === '/api/public/home' && method === 'GET') {
    const [mods, less, tests] = await env.DB.batch([
      env.DB.prepare('SELECT id, title, description FROM modules ORDER BY position, id'),
      env.DB.prepare(`SELECT id, module_id, title, video_type AS media_type, (video_key IS NOT NULL) AS has_video
        FROM lessons WHERE published = 1 ORDER BY position, id`),
      env.DB.prepare('SELECT id, name, role, text FROM testimonials WHERE published = 1 ORDER BY position, id'),
    ]);
    const modules = mods.results
      .map((m) => ({ ...m, lessons: less.results.filter((l) => l.module_id === m.id).map(({ module_id, ...l }) => l) }))
      .filter((m) => m.lessons.length);
    return json({ settings: await getSettings(env), modules, testimonials: tests.results }, 200, { 'cache-control': 'public, max-age=60' });
  }

  // --- alumnos ---
  if (pathname === '/api/login' && method === 'POST') {
    await checkRate(env, ip, 'pin');
    const pin = String((await body(req)).pin ?? '').replace(/\D/g, '');
    if (pin.length !== 6) { await failAttempt(env, ip, 'pin'); throw new HttpError(400, 'El PIN tiene 6 números'); }
    const st = await env.DB.prepare('SELECT id, active FROM students WHERE pin_hash = ?').bind(await pinHash(env, pin)).first();
    if (!st) { await failAttempt(env, ip, 'pin'); throw new HttpError(401, 'PIN incorrecto'); }
    if (!st.active) throw new HttpError(403, 'Tu acceso está pausado. Habla con tu líder.');
    const token = await createSession(env, 'student', st.id, STUDENT_SESSION_SEC);
    await env.DB.batch([
      env.DB.prepare("UPDATE students SET last_login = datetime('now') WHERE id = ?").bind(st.id),
      // Si el PIN ya está abierto en más dispositivos de la cuenta, se cierran los más antiguos
      env.DB.prepare(`DELETE FROM sessions WHERE role = 'student' AND student_id = ? AND token_hash NOT IN
        (SELECT token_hash FROM sessions WHERE role = 'student' AND student_id = ? ORDER BY expires_at DESC LIMIT ?)`).bind(st.id, st.id, MAX_DEVICES),
    ]);
    return json({ ok: true }, 200, { 'set-cookie': cookie('sid', token, STUDENT_SESSION_SEC, 'Lax') });
  }
  if (pathname === '/api/logout' && method === 'POST') return endSession(req, env, 'student');

  if (pathname === '/api/me' && method === 'GET') {
    const s = await getSession(req, env, 'student');
    if (!s) throw new HttpError(401, 'Entra con tu PIN');
    const [mods, less] = await env.DB.batch([
      env.DB.prepare('SELECT id, title, description FROM modules ORDER BY position, id'),
      env.DB.prepare(
        `SELECT l.id, l.module_id, l.title, l.description, (l.video_key IS NOT NULL) AS has_video, l.video_type AS media_type,
                COALESCE(p.position_sec, 0) AS position_sec, COALESCE(p.completed, 0) AS completed
         FROM lessons l LEFT JOIN progress p ON p.lesson_id = l.id AND p.student_id = ?
         WHERE l.published = 1 ORDER BY l.position, l.id`,
      ).bind(s.student_id),
    ]);
    const modules = mods.results
      .map((mod) => ({ ...mod, lessons: less.results.filter((l) => l.module_id === mod.id) }))
      .filter((mod) => mod.lessons.length);
    return json({ student: { name: s.name }, settings: await getSettings(env), modules });
  }

  if (pathname === '/api/progress' && method === 'POST') {
    const s = await getSession(req, env, 'student');
    if (!s) throw new HttpError(401, 'Entra con tu PIN');
    const b = await body(req);
    const lessonId = intId(b.lessonId);
    const lesson = await env.DB.prepare('SELECT id FROM lessons WHERE id = ? AND published = 1').bind(lessonId).first();
    if (!lesson) throw new HttpError(404, 'Clase no encontrada');
    const pos = Math.max(0, Math.min(Number(b.position) || 0, 86400));
    await env.DB.prepare(
      `INSERT INTO progress (student_id, lesson_id, position_sec, completed, updated_at) VALUES (?, ?, ?, ?, datetime('now'))
       ON CONFLICT (student_id, lesson_id) DO UPDATE SET position_sec = excluded.position_sec,
         completed = MAX(progress.completed, excluded.completed), updated_at = excluded.updated_at`,
    ).bind(s.student_id, lessonId, pos, b.completed ? 1 : 0).run();
    return json({ ok: true });
  }

  if ((m = pathname.match(/^\/api\/video\/(\d+)$/)) && (method === 'GET' || method === 'HEAD')) {
    return streamVideo(req, env, intId(m[1]));
  }

  // --- líder (admin) ---
  if (pathname === '/api/admin/login' && method === 'POST') {
    await checkRate(env, ip, 'admin');
    const { password } = await body(req);
    if (!(await safeEqual(password ?? '', env.ADMIN_PASSWORD))) {
      await failAttempt(env, ip, 'admin');
      throw new HttpError(401, 'Contraseña incorrecta');
    }
    const token = await createSession(env, 'admin', null, ADMIN_SESSION_SEC);
    return json({ ok: true }, 200, { 'set-cookie': cookie('adm', token, ADMIN_SESSION_SEC, 'Strict') });
  }
  if (pathname === '/api/admin/logout' && method === 'POST') return endSession(req, env, 'admin');
  if (pathname.startsWith('/api/admin/')) {
    if (!(await getSession(req, env, 'admin'))) throw new HttpError(401, 'Tu sesión ha caducado. Vuelve a entrar.');
    return adminRoute(req, env, url, pathname, method);
  }
  throw new HttpError(404, 'No encontrado');
}

async function streamVideo(req, env, lessonId) {
  const admin = await getSession(req, env, 'admin');
  const student = admin ? null : await getSession(req, env, 'student');
  if (!admin && !student) throw new HttpError(401, 'Entra con tu PIN');
  const lesson = await env.DB.prepare('SELECT video_key, video_type, published FROM lessons WHERE id = ?').bind(lessonId).first();
  if (!lesson || !lesson.video_key || (!admin && !lesson.published)) throw new HttpError(404, 'Archivo no disponible');

  let obj;
  try { obj = await env.VIDEOS.get(lesson.video_key, { range: req.headers }); } catch { throw new HttpError(416, 'Rango no válido'); }
  if (!obj) throw new HttpError(404, 'Vídeo no encontrado');

  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  if (!headers.get('content-type')) headers.set('content-type', lesson.video_type || 'application/octet-stream');
  headers.set('etag', obj.httpEtag);
  headers.set('accept-ranges', 'bytes');
  headers.set('cache-control', 'private, no-store');
  headers.set('content-disposition', 'inline');

  let status = 200;
  if (req.headers.has('range') && obj.range) {
    const r = obj.range;
    let offset, length;
    if ('suffix' in r) { length = Math.min(r.suffix, obj.size); offset = obj.size - length; }
    else { offset = r.offset ?? 0; length = r.length ?? obj.size - offset; }
    headers.set('content-range', `bytes ${offset}-${offset + length - 1}/${obj.size}`);
    headers.set('content-length', String(length));
    status = 206;
  } else {
    headers.set('content-length', String(obj.size));
  }
  return new Response(req.method === 'HEAD' ? null : obj.body, { status, headers });
}

async function addPayment(env, studentId, p) {
  const method = PAY_METHODS.includes(p.method) ? p.method : 'bizum';
  const amount = Math.round(Math.max(0, parseFloat(String(p.amount ?? '0').replace(',', '.')) || 0) * 100);
  const paidAt = /^\d{4}-\d{2}-\d{2}$/.test(p.paidAt || '') ? p.paidAt : new Date().toISOString().slice(0, 10);
  await env.DB.prepare('INSERT INTO payments (student_id, method, amount_cents, reference, paid_at) VALUES (?, ?, ?, ?, ?)')
    .bind(studentId, method, amount, str(p.reference, 120), paidAt).run();
}

async function newUniquePin(env) {
  for (let i = 0; i < 20; i++) {
    const pin = generatePin();
    const hash = await pinHash(env, pin);
    const taken = await env.DB.prepare('SELECT 1 FROM students WHERE pin_hash = ?').bind(hash).first();
    if (!taken) return { pin, hash };
  }
  throw new HttpError(500, 'No se pudo generar un PIN, inténtalo de nuevo');
}

async function adminRoute(req, env, url, pathname, method) {
  let m;
  const DB = env.DB;

  if (pathname === '/api/admin/overview' && method === 'GET') {
    const [mods, less, studs, pays, tests] = await DB.batch([
      DB.prepare('SELECT * FROM modules ORDER BY position, id'),
      DB.prepare('SELECT id, module_id, title, description, position, published, video_size, video_type AS media_type, (video_key IS NOT NULL) AS has_video FROM lessons ORDER BY position, id'),
      DB.prepare(
        `SELECT s.id, s.name, s.phone, s.email, s.notes, s.active, s.last_login, s.created_at,
           (SELECT COUNT(*) FROM progress p JOIN lessons l ON l.id = p.lesson_id WHERE p.student_id = s.id AND p.completed = 1 AND l.published = 1) AS completed_count
         FROM students s ORDER BY s.created_at DESC, s.id DESC`,
      ),
      DB.prepare('SELECT * FROM payments ORDER BY paid_at DESC, id DESC'),
      DB.prepare('SELECT * FROM testimonials ORDER BY position, id'),
    ]);
    return json({
      modules: mods.results, lessons: less.results, students: studs.results, payments: pays.results, testimonials: tests.results,
      settings: await getSettings(env),
    });
  }

  // Testimonios
  if (pathname === '/api/admin/testimonials' && method === 'POST') {
    const b = await body(req);
    const max = await DB.prepare('SELECT COALESCE(MAX(position), 0) AS p FROM testimonials').first();
    const r = await DB.prepare('INSERT INTO testimonials (name, role, text, position, published) VALUES (?, ?, ?, ?, 1) RETURNING id')
      .bind(str(b.name, 80, true), str(b.role, 80), str(b.text, 700, true), max.p + 1).first();
    return json({ id: r.id });
  }
  if ((m = pathname.match(/^\/api\/admin\/testimonials\/(\d+)$/))) {
    const id = intId(m[1]);
    const cur = await DB.prepare('SELECT * FROM testimonials WHERE id = ?').bind(id).first();
    if (!cur) throw new HttpError(404, 'Testimonio no encontrado');
    if (method === 'PUT') {
      const b = await body(req);
      await DB.prepare('UPDATE testimonials SET name = ?, role = ?, text = ?, published = ?, position = ? WHERE id = ?').bind(
        'name' in b ? str(b.name, 80, true) : cur.name,
        'role' in b ? str(b.role, 80) : cur.role,
        'text' in b ? str(b.text, 700, true) : cur.text,
        'published' in b ? (b.published ? 1 : 0) : cur.published,
        Number.isInteger(b.position) ? b.position : cur.position, id).run();
      return json({ ok: true });
    }
    if (method === 'DELETE') {
      await DB.prepare('DELETE FROM testimonials WHERE id = ?').bind(id).run();
      return json({ ok: true });
    }
  }

  // Ajustes
  if (pathname === '/api/admin/settings' && method === 'PUT') {
    const b = await body(req);
    const stmts = SETTING_KEYS.filter((k) => k in b).map((k) =>
      DB.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').bind(k, str(b[k], LONG_KEYS.includes(k) ? 4000 : 600)));
    if (stmts.length) await DB.batch(stmts);
    return json({ ok: true });
  }

  // Módulos
  if (pathname === '/api/admin/modules' && method === 'POST') {
    const b = await body(req);
    const max = await DB.prepare('SELECT COALESCE(MAX(position), 0) AS p FROM modules').first();
    const r = await DB.prepare('INSERT INTO modules (title, description, position) VALUES (?, ?, ?) RETURNING id')
      .bind(str(b.title, 120, true), str(b.description, 1000), max.p + 1).first();
    return json({ id: r.id });
  }
  if ((m = pathname.match(/^\/api\/admin\/modules\/(\d+)$/))) {
    const id = intId(m[1]);
    if (method === 'PUT') {
      const b = await body(req);
      const cur = await DB.prepare('SELECT * FROM modules WHERE id = ?').bind(id).first();
      if (!cur) throw new HttpError(404, 'Módulo no encontrado');
      await DB.prepare('UPDATE modules SET title = ?, description = ?, position = ? WHERE id = ?').bind(
        'title' in b ? str(b.title, 120, true) : cur.title,
        'description' in b ? str(b.description, 1000) : cur.description,
        Number.isInteger(b.position) ? b.position : cur.position, id).run();
      return json({ ok: true });
    }
    if (method === 'DELETE') {
      const { results } = await DB.prepare('SELECT video_key FROM lessons WHERE module_id = ? AND video_key IS NOT NULL').bind(id).all();
      if (results.length) await env.VIDEOS.delete(results.map((r) => r.video_key));
      await DB.prepare('DELETE FROM modules WHERE id = ?').bind(id).run();
      return json({ ok: true });
    }
  }

  // Clases
  if (pathname === '/api/admin/lessons' && method === 'POST') {
    const b = await body(req);
    const moduleId = intId(b.moduleId);
    if (!(await DB.prepare('SELECT 1 FROM modules WHERE id = ?').bind(moduleId).first())) throw new HttpError(404, 'Módulo no encontrado');
    const max = await DB.prepare('SELECT COALESCE(MAX(position), 0) AS p FROM lessons WHERE module_id = ?').bind(moduleId).first();
    const r = await DB.prepare('INSERT INTO lessons (module_id, title, description, position) VALUES (?, ?, ?, ?) RETURNING id')
      .bind(moduleId, str(b.title, 160, true), str(b.description, 4000), max.p + 1).first();
    return json({ id: r.id });
  }
  if ((m = pathname.match(/^\/api\/admin\/lessons\/(\d+)$/))) {
    const id = intId(m[1]);
    const cur = await DB.prepare('SELECT * FROM lessons WHERE id = ?').bind(id).first();
    if (!cur) throw new HttpError(404, 'Clase no encontrada');
    if (method === 'PUT') {
      const b = await body(req);
      await DB.prepare('UPDATE lessons SET title = ?, description = ?, position = ?, published = ? WHERE id = ?').bind(
        'title' in b ? str(b.title, 160, true) : cur.title,
        'description' in b ? str(b.description, 4000) : cur.description,
        Number.isInteger(b.position) ? b.position : cur.position,
        'published' in b ? (b.published ? 1 : 0) : cur.published, id).run();
      return json({ ok: true });
    }
    if (method === 'DELETE') {
      if (cur.video_key) await env.VIDEOS.delete(cur.video_key);
      await DB.prepare('DELETE FROM lessons WHERE id = ?').bind(id).run();
      return json({ ok: true });
    }
  }

  // Subida de vídeo por partes (sirve para vídeos de varios GB)
  if ((m = pathname.match(/^\/api\/admin\/lessons\/(\d+)\/upload\/start$/)) && method === 'POST') {
    const id = intId(m[1]);
    if (!(await DB.prepare('SELECT 1 FROM lessons WHERE id = ?').bind(id).first())) throw new HttpError(404, 'Clase no encontrada');
    const b = await body(req);
    const type = mediaType(b.contentType, b.fileName);
    const ext = (String(b.fileName || '').split('.').pop() || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || type.split('/')[1].slice(0, 5);
    const key = `videos/${id}/${Date.now()}-${randomHex(6)}.${ext}`;
    const mpu = await env.VIDEOS.createMultipartUpload(key, { httpMetadata: { contentType: type } });
    return json({ key: mpu.key, uploadId: mpu.uploadId });
  }
  if (pathname === '/api/admin/upload/part' && method === 'PUT') {
    const key = url.searchParams.get('key') || '';
    const uploadId = url.searchParams.get('uploadId') || '';
    const part = Number(url.searchParams.get('part'));
    if (!key.startsWith('videos/') || !uploadId || !Number.isInteger(part) || part < 1 || part > 10000) throw new HttpError(400, 'Parte no válida');
    const data = await req.arrayBuffer();
    if (!data.byteLength) throw new HttpError(400, 'Parte vacía');
    const uploaded = await env.VIDEOS.resumeMultipartUpload(key, uploadId).uploadPart(part, data);
    return json({ partNumber: uploaded.partNumber, etag: uploaded.etag });
  }
  if ((m = pathname.match(/^\/api\/admin\/lessons\/(\d+)\/upload\/complete$/)) && method === 'POST') {
    const id = intId(m[1]);
    const b = await body(req);
    if (typeof b.key !== 'string' || !b.key.startsWith(`videos/${id}/`) || !b.uploadId || !Array.isArray(b.parts) || !b.parts.length) {
      throw new HttpError(400, 'Subida no válida');
    }
    const parts = b.parts.map((p) => ({ partNumber: Number(p.partNumber), etag: String(p.etag) }));
    const obj = await env.VIDEOS.resumeMultipartUpload(b.key, String(b.uploadId)).complete(parts);
    const old = await DB.prepare('SELECT video_key FROM lessons WHERE id = ?').bind(id).first();
    const type = obj.httpMetadata?.contentType || mediaType(b.contentType, b.fileName);
    await DB.prepare('UPDATE lessons SET video_key = ?, video_type = ?, video_size = ? WHERE id = ?').bind(b.key, type, obj.size, id).run();
    if (old?.video_key && old.video_key !== b.key) await env.VIDEOS.delete(old.video_key);
    return json({ ok: true, size: obj.size });
  }
  if (pathname === '/api/admin/upload/abort' && method === 'POST') {
    const b = await body(req);
    if (typeof b.key === 'string' && b.key.startsWith('videos/') && b.uploadId) {
      try { await env.VIDEOS.resumeMultipartUpload(b.key, String(b.uploadId)).abort(); } catch { /* ya cerrada */ }
    }
    return json({ ok: true });
  }

  // Alumnos
  if (pathname === '/api/admin/students' && method === 'POST') {
    const b = await body(req);
    const { pin, hash } = await newUniquePin(env);
    const r = await DB.prepare('INSERT INTO students (name, phone, email, notes, pin_hash) VALUES (?, ?, ?, ?, ?) RETURNING id')
      .bind(str(b.name, 100, true), str(b.phone, 30), str(b.email, 120), str(b.notes, 1000), hash).first();
    if (b.payment) await addPayment(env, r.id, b.payment);
    return json({ id: r.id, pin });
  }
  if ((m = pathname.match(/^\/api\/admin\/students\/(\d+)(\/pin|\/payments)?$/))) {
    const id = intId(m[1]);
    const cur = await DB.prepare('SELECT * FROM students WHERE id = ?').bind(id).first();
    if (!cur) throw new HttpError(404, 'Alumno no encontrado');
    if (m[2] === '/pin' && method === 'POST') {
      const { pin, hash } = await newUniquePin(env);
      await DB.batch([
        DB.prepare('UPDATE students SET pin_hash = ? WHERE id = ?').bind(hash, id),
        DB.prepare('DELETE FROM sessions WHERE student_id = ?').bind(id),
      ]);
      return json({ pin });
    }
    if (m[2] === '/payments' && method === 'POST') {
      await addPayment(env, id, await body(req));
      return json({ ok: true });
    }
    if (!m[2] && method === 'PUT') {
      const b = await body(req);
      const active = 'active' in b ? (b.active ? 1 : 0) : cur.active;
      const stmts = [DB.prepare('UPDATE students SET name = ?, phone = ?, email = ?, notes = ?, active = ? WHERE id = ?').bind(
        'name' in b ? str(b.name, 100, true) : cur.name,
        'phone' in b ? str(b.phone, 30) : cur.phone,
        'email' in b ? str(b.email, 120) : cur.email,
        'notes' in b ? str(b.notes, 1000) : cur.notes, active, id)];
      if (!active) stmts.push(DB.prepare('DELETE FROM sessions WHERE student_id = ?').bind(id));
      await DB.batch(stmts);
      return json({ ok: true });
    }
    if (!m[2] && method === 'DELETE') {
      await DB.batch([
        DB.prepare('DELETE FROM sessions WHERE student_id = ?').bind(id),
        DB.prepare('DELETE FROM students WHERE id = ?').bind(id),
      ]);
      return json({ ok: true });
    }
  }
  if ((m = pathname.match(/^\/api\/admin\/payments\/(\d+)$/)) && method === 'DELETE') {
    await DB.prepare('DELETE FROM payments WHERE id = ?').bind(intId(m[1])).run();
    return json({ ok: true });
  }

  throw new HttpError(404, 'No encontrado');
}

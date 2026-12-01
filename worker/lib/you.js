// Members of LCKD Track (https://lckd.qa/you): signing in, and which G8TS member an email address belongs to.
//
// A member proves an email address (Google sign-in, or a 6-digit code sent to it). The address is then matched to a G8TS
// member through its keyed hash (the sync gives us only hashes, see lib/pid.js):
//   - exactly one G8TS member has that email  -> the member confirms "that is me" -> linked
//   - none (or several)                       -> they type their G8TS PIN + name; a coach approves in the admin
// The link (you_accounts) is what gives access, so a coach can take it away again. The session cookie only says which
// verified email the browser has; it never contains a student id.

import { b64uEncode, b64uDecode, hasSecret, hmacKey, safeEqual } from './auth.js';
import { ensureSchema, hasDb, normEmail, validEmail } from './coaches.js';
import { loadDirectory } from './directory.js';
import { makePid, makeEmailHash } from './pid.js';
import { phoneDigits } from './search.js';

const enc = new TextEncoder();
const COOKIE = 'lckd_you';
const SESSION_SECONDS = 60 * 24 * 3600; // stay signed in for 60 days
const CODE_SECONDS = 10 * 60;

export const youReady = (env) => hasSecret(env) && hasDb(env);

// "sara.a@hotmail.com" -> "s***@hotmail.com"
export function maskEmail(email) {
  const e = String(email || '');
  const at = e.lastIndexOf('@');
  if (at < 1) return '';
  return e[0] + '***' + e.slice(at);
}

// ---------- the session cookie ----------

function cookieString(request, value, maxAge) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${COOKIE}=${value}; Path=/api/you; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
}
export const clearYouCookie = (request) => cookieString(request, '', 0);

// A browser that has proved an email address. -> Set-Cookie string
export async function youCookie(request, env, { hash, hint, name }) {
  const now = Math.floor(Date.now() / 1000);
  const body = { h: hash, i: hint, n: String(name || '').slice(0, 80), iat: now, exp: now + SESSION_SECONDS };
  const payload = b64uEncode(enc.encode(JSON.stringify(body)));
  const sig = b64uEncode(await crypto.subtle.sign('HMAC', await hmacKey(env.SESSION_SECRET + '|you', ['sign']), enc.encode(payload)));
  return cookieString(request, payload + '.' + sig, SESSION_SECONDS);
}

// -> { hash, hint, name } or null
export async function readYou(request, env) {
  if (!hasSecret(env)) return null;
  const m = (request.headers.get('Cookie') || '').match(/(?:^|;\s*)lckd_you=([^;]+)/);
  if (!m) return null;
  const [payload, sig] = m[1].split('.');
  if (!payload || !sig) return null;
  try {
    const ok = await crypto.subtle.verify('HMAC', await hmacKey(env.SESSION_SECRET + '|you', ['verify']), b64uDecode(sig), enc.encode(payload));
    if (!ok) return null;
    const d = JSON.parse(new TextDecoder().decode(b64uDecode(payload)));
    if (!d.exp || d.exp < Math.floor(Date.now() / 1000) || !d.h) return null;
    return { hash: d.h, hint: d.i || '', name: d.n || '' };
  } catch (e) {
    return null;
  }
}

// ---------- slowing down guessing and spam ----------

// Counts one try for `key`; false once there were more than `limit` in the last `windowSec` seconds.
export async function hit(env, key, limit, windowSec) {
  await ensureSchema(env);
  const now = Math.floor(Date.now() / 1000);
  await env.DB.prepare(
    `INSERT INTO you_throttle (k, n, started) VALUES (?, 1, ?)
     ON CONFLICT(k) DO UPDATE SET n = CASE WHEN started < ? THEN 1 ELSE n + 1 END, started = CASE WHEN started < ? THEN ? ELSE started END`
  ).bind(key, now, now - windowSec, now - windowSec, now).run();
  const row = await env.DB.prepare('SELECT n FROM you_throttle WHERE k = ?').bind(key).first();
  return !!row && row.n <= limit;
}

export const clientIp = (request) => String(request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || 'local').split(',')[0].trim().slice(0, 64);

// ---------- email codes ----------

async function codeHash(env, hash, code) {
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(env.SESSION_SECRET + '|code', ['sign']), enc.encode(hash + ':' + code)));
  return b64uEncode(sig);
}

// Makes and stores a new code for this address (replacing any earlier one). -> the 6 digits
export async function newCode(env, hash) {
  await ensureSchema(env);
  const n = new Uint32Array(1);
  crypto.getRandomValues(n);
  const code = String(n[0] % 1000000).padStart(6, '0');
  const exp = Math.floor(Date.now() / 1000) + CODE_SECONDS;
  await env.DB.prepare(
    'INSERT INTO you_codes (email_hash, code_hash, expires_at, attempts) VALUES (?, ?, ?, 0) ON CONFLICT(email_hash) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0'
  ).bind(hash, await codeHash(env, hash, code), exp).run();
  return code;
}

export async function dropCode(env, hash) {
  await env.DB.prepare('DELETE FROM you_codes WHERE email_hash = ?').bind(hash).run();
}

// -> true when the code is right (it is then used up). A wrong guess counts; after 5 the code is dead.
export async function checkCode(env, hash, code) {
  await ensureSchema(env);
  const row = await env.DB.prepare('SELECT code_hash, expires_at, attempts FROM you_codes WHERE email_hash = ?').bind(hash).first();
  if (!row || row.expires_at < Math.floor(Date.now() / 1000) || row.attempts >= 5) return false;
  await env.DB.prepare('UPDATE you_codes SET attempts = attempts + 1 WHERE email_hash = ?').bind(hash).run();
  const ok = safeEqual(enc.encode(await codeHash(env, hash, String(code))), enc.encode(row.code_hash));
  if (ok) await dropCode(env, hash);
  return ok;
}

export { makeEmailHash, normEmail, validEmail };

// ---------- who is this browser? ----------

export const firstName = (n) => String(n || '').trim().split(/\s+/)[0] || '';
// "Sara Ahmed" -> "Sara A."
function shortName(n) {
  const parts = String(n || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '';
  return parts.length > 1 ? parts[0] + ' ' + parts[parts.length - 1][0].toUpperCase() + '.' : parts[0];
}

export async function accountFor(env, hash) {
  await ensureSchema(env);
  return env.DB.prepare('SELECT email_hash, pid, via, unlinked_at FROM you_accounts WHERE email_hash = ?').bind(hash).first();
}

export async function latestRequest(env, hash) {
  await ensureSchema(env);
  return env.DB.prepare('SELECT id, status, created_at, decided_at FROM you_requests WHERE email_hash = ? ORDER BY id DESC LIMIT 1').bind(hash).first();
}

// The G8TS members whose email has this hash (normally 0 or 1). Reads the search list (8 KV reads when it is not in memory).
export async function matchesByEmail(env, hash) {
  const list = await loadDirectory(env);
  return list.filter((e) => e.mail && e.mail === hash);
}

// Where is this verified email? -> one of
//   { status: 'linked', pid }
//   { status: 'confirm', pid, who: { name: 'Sara A.', phoneEnd: '34' } }   one G8TS member has this email: "is this you?"
//   { status: 'pin' }                                                        no match: ask for the PIN
//   { status: 'pending' } | { status: 'rejected' }                           a PIN request is waiting / was refused
export async function resolveAccount(env, hash) {
  const acc = await accountFor(env, hash);
  if (acc && !acc.unlinked_at) return { status: 'linked', pid: acc.pid };

  const req = await latestRequest(env, hash);
  if (req && req.status === 'pending') return { status: 'pending' };

  // Someone a coach unlinked is never re-linked by their email alone: a coach must approve again.
  if (!(acc && acc.unlinked_at)) {
    const found = await matchesByEmail(env, hash);
    if (found.length === 1) {
      const e = found[0];
      const d = phoneDigits(e.phone);
      return { status: 'confirm', pid: e.pid, who: { name: shortName(e.name), phoneEnd: d.length >= 4 ? d.slice(-2) : '' } };
    }
  }
  // a refused request stays visible until the member sends a new one
  if (req && req.status === 'rejected') return { status: 'rejected' };
  return { status: 'pin' };
}

// The member said "that is me" on the confirm screen. -> { ok, pid } or { ok:false }
export async function confirmLink(env, hash, hint) {
  const r = await resolveAccount(env, hash);
  if (r.status !== 'confirm') return { ok: false };
  await env.DB.prepare(
    "INSERT INTO you_accounts (email_hash, pid, hint, via, created_at) VALUES (?, ?, ?, 'auto', ?) ON CONFLICT(email_hash) DO NOTHING"
  ).bind(hash, r.pid, hint || '', new Date().toISOString()).run();
  return { ok: true, pid: r.pid };
}

export const validPin = (p) => /^\d{3,12}$/.test(String(p || ''));

// A member without a matching email sends their G8TS PIN and name. -> always ok (whether or not the PIN exists is
// never told to them; the coach sees it). One open request per address: sending again replaces it.
export async function createRequest(env, { hash, hint, pin, name }) {
  await ensureSchema(env);
  const pid = await makePid(env, pin);
  const list = await loadDirectory(env);
  const known = list.some((e) => e.pid === pid);
  const now = new Date().toISOString();
  const typed = String(name || '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  const open = await env.DB.prepare("SELECT id FROM you_requests WHERE email_hash = ? AND status = 'pending'").bind(hash).first();
  if (open) {
    await env.DB.prepare('UPDATE you_requests SET pid = ?, typed_name = ?, hint = ?, created_at = ? WHERE id = ?').bind(known ? pid : '', typed, hint, now, open.id).run();
  } else {
    await env.DB.prepare("INSERT INTO you_requests (email_hash, hint, typed_name, pid, status, created_at) VALUES (?, ?, ?, ?, 'pending', ?)")
      .bind(hash, hint, typed, known ? pid : '', now).run();
  }
}

// ---------- coach side: the requests list ----------

export async function pendingCount(env) {
  await ensureSchema(env);
  const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM you_requests WHERE status = 'pending'").first();
  return (r && r.n) || 0;
}

// Pending requests (newest first) and the latest few decided ones, each with who the PIN belongs to.
export async function listRequests(env) {
  await ensureSchema(env);
  const { results } = await env.DB.prepare(
    "SELECT id, hint, typed_name, pid, status, created_at, decided_at, decided_by FROM you_requests ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, id DESC LIMIT 40"
  ).all();
  const list = await loadDirectory(env);
  return (results || []).map((r) => {
    const m = r.pid ? list.find((e) => e.pid === r.pid) : null;
    return {
      id: r.id, status: r.status, email: r.hint, typedName: r.typed_name, at: r.created_at, decidedAt: r.decided_at, decidedBy: r.decided_by,
      found: !!m, memberName: m ? m.name : '', memberPhone: m ? m.phone : '', pid: m ? r.pid : '',
    };
  });
}

// -> { ok } | { error }
export async function decideRequest(env, id, approve, byEmail) {
  await ensureSchema(env);
  const req = await env.DB.prepare("SELECT id, email_hash, hint, pid FROM you_requests WHERE id = ? AND status = 'pending'").bind(id).first();
  if (!req) return { error: 'That request was already handled.' };
  const now = new Date().toISOString();
  if (!approve) {
    await env.DB.prepare("UPDATE you_requests SET status = 'rejected', decided_at = ?, decided_by = ? WHERE id = ?").bind(now, normEmail(byEmail), id).run();
    return { ok: true };
  }
  if (!req.pid) return { error: 'We do not know that PIN, so there is nobody to link. Reject it and ask them to check the PIN.' };
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO you_accounts (email_hash, pid, hint, via, approved_by, created_at) VALUES (?, ?, ?, 'approved', ?, ?)
       ON CONFLICT(email_hash) DO UPDATE SET pid = excluded.pid, hint = excluded.hint, via = 'approved', approved_by = excluded.approved_by, created_at = excluded.created_at, unlinked_at = NULL, unlinked_by = NULL`
    ).bind(req.email_hash, req.pid, req.hint, normEmail(byEmail), now),
    env.DB.prepare("UPDATE you_requests SET status = 'approved', decided_at = ?, decided_by = ? WHERE id = ?").bind(now, normEmail(byEmail), id),
  ]);
  return { ok: true };
}

// The email addresses signed in to a member's account (masked) -> [{ hint, via, since }]
export async function accountsOf(env, pid) {
  await ensureSchema(env);
  const { results } = await env.DB.prepare('SELECT hint, via, created_at FROM you_accounts WHERE pid = ? AND unlinked_at IS NULL ORDER BY created_at').bind(pid).all();
  return (results || []).map((r) => ({ email: r.hint, via: r.via, since: r.created_at }));
}

// A coach removes every sign-in of this member (they have to be approved again). -> how many were removed
export async function unlinkMember(env, pid, byEmail) {
  await ensureSchema(env);
  const r = await env.DB.prepare('UPDATE you_accounts SET unlinked_at = ?, unlinked_by = ? WHERE pid = ? AND unlinked_at IS NULL')
    .bind(new Date().toISOString(), normEmail(byEmail), pid).run();
  return (r && r.meta && r.meta.changes) || 0;
}

// The staff training guide, lckd.qa/admin/guide. Every staff member signs in with their own Google account, so a
// passed quiz has a name on it.
//
//   GET  /api/admin/guide             the lessons (without the answers) and how far I am      (signed in with Google)
//   POST /api/admin/guide             { lesson, answers: [n, ...] }  mark one quiz           (signed in with Google)
//   GET  /api/admin/guide/team        who has done the training                              (owner only)
//   GET  /api/admin/guide/img/<name>  a picture used in a lesson                             (signed in with Google)

import { readSession, json, sameOrigin } from '../lib/auth.js';
import { hasDb, ensureSchema, listCoaches, normEmail } from '../lib/coaches.js';
import { getLive } from '../lib/loyalty.js';
import { lessonsFor, publicLesson, mark } from '../lib/guide.js';

const IMG_PREFIX = '/api/admin/guide/img/';
const IMG_FOLDER = '/admin/guide/img/'; // closed to direct visitors in index.js

async function lessons(env) {
  let live = false;
  try { live = (await getLive(env)).live; } catch (e) { /* the loyalty lesson just stays out */ }
  return lessonsFor(live);
}

const rowOut = (r) => ({ attempts: r.attempts, firstRight: r.first_right, questions: r.questions, passedAt: r.passed_at || null, lastAt: r.last_at });

async function myProgress(env, email) {
  await ensureSchema(env);
  const { results } = await env.DB.prepare('SELECT lesson, attempts, first_right, questions, passed_at, last_at FROM training_progress WHERE email = ?')
    .bind(normEmail(email)).all();
  const out = {};
  (results || []).forEach((r) => { out[r.lesson] = rowOut(r); });
  return out;
}

// a lesson opens once every lesson before it is passed; the owner may open any
function isOpen(list, i, progress, owner) {
  return owner || list.slice(0, i).every((l) => progress[l.id] && progress[l.id].passedAt);
}

async function team(env, list) {
  const coaches = await listCoaches(env);
  const { results } = await env.DB.prepare('SELECT email, lesson, attempts, first_right, questions, passed_at, last_at FROM training_progress').all();
  const by = {};
  (results || []).forEach((r) => { (by[r.email] || (by[r.email] = {}))[r.lesson] = rowOut(r); });
  return {
    lessons: list.map((l) => ({ id: l.id, title: l.title })),
    people: coaches.map((c) => {
      const p = by[c.email] || {};
      const done = list.filter((l) => p[l.id] && p[l.id].passedAt);
      return {
        name: c.name || c.email,
        email: c.email,
        role: c.role,
        done: done.length,
        total: list.length,
        finishedAt: done.length === list.length ? done.map((l) => p[l.id].passedAt).sort().pop() : null,
        lessons: p,
      };
    }),
  };
}

async function picture(c, pathname) {
  const name = pathname.slice(IMG_PREFIX.length);
  if (!/^[a-z0-9-]{1,40}\.png$/.test(name)) return json({ error: 'Not found.' }, 404);
  const res = await c.env.ASSETS.fetch(new Request(new URL(IMG_FOLDER + name, c.request.url)));
  if (!res.ok) return json({ error: 'Not found.' }, 404);
  return new Response(res.body, {
    status: 200,
    headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=600', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex' },
  });
}

export async function guideRoute(c, pathname) {
  const { request, env } = c;
  const get = request.method === 'GET';
  const post = request.method === 'POST' && pathname === '/api/admin/guide';
  if (!get && !post) return json({ error: 'Method not allowed.' }, 405);
  if (post && !sameOrigin(request)) return json({ error: 'Not allowed.' }, 403);

  const s = await readSession(request, env);
  if (!s) return json({ error: 'Please sign in.' }, 401);
  if (s.kind !== 'coach') return json({ error: 'Sign in with Google, so the training is saved under your name.' }, 403);
  if (!hasDb(env)) return json({ error: 'The staff database is not connected.' }, 503);
  const owner = s.role === 'owner';

  if (get && pathname.startsWith(IMG_PREFIX)) return picture(c, pathname);

  const list = await lessons(env);

  if (get && pathname === '/api/admin/guide/team') {
    if (!owner) return json({ error: 'Only the owner can see who did the training.' }, 403);
    return json(await team(env, list));
  }
  if (get && pathname === '/api/admin/guide') {
    return json({ me: { name: s.name, owner }, lessons: list.map(publicLesson), progress: await myProgress(env, s.email) });
  }
  if (!post) return json({ error: 'Not found.' }, 404);

  let body;
  try {
    const text = await request.text();
    if (text.length > 2000) throw new Error('too big');
    body = JSON.parse(text);
  } catch (e) {
    return json({ error: 'Bad request.' }, 400);
  }
  const i = list.findIndex((l) => l.id === (body && body.lesson));
  if (i < 0) return json({ error: 'That lesson is not part of the training.' }, 404);
  const progress = await myProgress(env, s.email);
  if (!isOpen(list, i, progress, owner)) return json({ error: 'Finish the lessons before this one first.' }, 409);
  const result = mark(list[i], body.answers);
  if (!result) return json({ error: 'Answer every question first.' }, 400);

  const now = new Date().toISOString();
  const questions = list[i].quiz.length;
  // The first try is kept as it was; a pass is never taken away by a later practice run.
  await env.DB.prepare(
    `INSERT INTO training_progress (email, lesson, attempts, first_right, questions, passed_at, last_at) VALUES (?, ?, 1, ?, ?, ?, ?)
     ON CONFLICT(email, lesson) DO UPDATE SET attempts = attempts + 1, questions = excluded.questions,
       passed_at = COALESCE(training_progress.passed_at, excluded.passed_at), last_at = excluded.last_at`
  ).bind(normEmail(s.email), list[i].id, questions - result.wrong.length, questions, result.passed ? now : null, now).run();

  return json({ passed: result.passed, wrong: result.wrong, progress: await myProgress(env, s.email) });
}

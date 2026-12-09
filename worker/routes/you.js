// The members' side of LCKD Track (https://lckd.qa/you): everything under /api/you/*.
//
//   GET  /api/you/auth/options            what the sign-in screen may offer: { google, email }
//   GET  /api/you/auth/google             sends the browser to Google
//   GET  /api/you/auth/google/callback    Google sends the browser back here
//   POST /api/you/auth/code/send          { email }          emails a 6-digit code
//   POST /api/you/auth/code/verify        { email, code }    signs in
//   GET  /api/you/me                      who is this browser and where are they in the sign-up
//   POST /api/you/link                    "yes, that is me" on the confirm screen
//   POST /api/you/request                 { pin, name }      no email match: ask the coaches to approve
//   GET  /api/you/home                    the main lifts, the programme, their logs, their scans, their goal
//   GET  /api/you/week                    this week's classes by zone (Strength / Cardio / Hybrid) and their achievements
//   GET  /api/you/card                    their loyalty card: {active:false} for everyone while TRACK_SHOWS_LOYALTY is false (below)
//   POST /api/you/lift                    { entries: [{ lift, day, set, weight, reps }] }   a main lift, any day
//   POST /api/you/log                     { entries: [{ week, w, e, set, weight, reps }] }  the 6-week programme
//   POST /api/you/goal                    { goal }
//   POST /api/you/scan/read               { type, image(base64) }   reads an InBody printout photo -> numbers to check (photo not kept)
//   POST /api/you/scan                    { date, weight, fatPct, ... }  saves a result the member checked
//   POST /api/you/scan/delete             { id }                    hides a result the member saved themselves
//   POST /api/you/logout
//
// Google: YOU_GOOGLE_CLIENT_ID / YOU_GOOGLE_CLIENT_SECRET if the members have their own Google client, else the coaches' one
// (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET). Return address to register at Google: https://lckd.qa/api/you/auth/google/callback

import { json, hasSecret, sameOrigin, safeEqual } from '../lib/auth.js';
import { hasDb } from '../lib/coaches.js';
import { youRedirectUri, wrongAddressRedirect } from '../lib/origin.js';
import { decodeJwtPayload, checkIdToken, authUrl, tokenUrl, random } from './google.js';
import { emailReady, sendMail, codeEmail } from '../lib/mail.js';
import {
  youReady, youCookie, clearYouCookie, readYou, hit, clientIp, newCode, dropCode, checkCode, makeEmailHash, normEmail, validEmail,
  maskEmail, resolveAccount, confirmLink, createRequest, validPin, firstName,
} from '../lib/you.js';
import { loadDirectory, directoryEntry } from '../lib/directory.js';
import { loadStudent } from '../lib/studentdata.js';
import { achievementsFor, nextMilestone } from '../lib/achievements.js';
import { dohaToday } from '../lib/data.js';
import {
  parsePlan, cycleClock, currentCycle, logsFor, saveLogs, scansFor, setGoal, getMember, touchMember, weekMix, DEFAULT_GOALS,
  addScan, deleteScan, suggestGoal,
} from '../lib/track.js';
import { photoReady, readInbody } from '../lib/inbody.js';
import { LIFT_GROUPS, liftLogs, saveLiftLogs } from '../lib/lifts.js';
import { getLive, memberCard } from '../lib/loyalty.js';

const enc = new TextEncoder();
const STATE_COOKIE = 'lckd_you_oauth';

const googleId = (env) => env.YOU_GOOGLE_CLIENT_ID || env.GOOGLE_CLIENT_ID;
const googleSecret = (env) => env.YOU_GOOGLE_CLIENT_SECRET || env.GOOGLE_CLIENT_SECRET;
const googleReady = (env) => !!(googleId(env) && googleSecret(env) && youReady(env));

function redirect(location, cookies) {
  const h = new Headers({ Location: location, 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
  (cookies || []).forEach((c) => h.append('Set-Cookie', c));
  return new Response(null, { status: 302, headers: h });
}
const back = (code, cookies) => redirect('/you/?signin=' + code, cookies);

const isHttps = (request) => new URL(request.url).protocol === 'https:';
const stateCookie = (request, value, maxAge) =>
  `${STATE_COOKIE}=${value}; Path=/api/you/auth; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isHttps(request) ? '; Secure' : ''}`;

async function readBody(request, max = 4000) {
  try {
    const text = await request.text();
    if (text.length > max) return null;
    const b = JSON.parse(text);
    return b && typeof b === 'object' ? b : null;
  } catch (e) { return null; }
}

// ---------- Google ----------

async function googleStart({ request, env }) {
  const wrong = wrongAddressRedirect(request, env);
  if (wrong) return wrong;
  if (!googleReady(env)) return back('notsetup');
  const state = random(18), nonce = random(18);
  const url = new URL(authUrl(env));
  url.searchParams.set('client_id', googleId(env));
  url.searchParams.set('redirect_uri', youRedirectUri(env, request));
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'openid email profile');
  url.searchParams.set('state', state);
  url.searchParams.set('nonce', nonce);
  url.searchParams.set('prompt', 'select_account');
  return redirect(url.toString(), [stateCookie(request, state + '.' + nonce, 600)]);
}

export async function googleCallback({ request, env }, fetchImpl) {
  const doFetch = fetchImpl || fetch;
  const clear = stateCookie(request, '', 0);
  try {
    if (!googleReady(env)) return back('notsetup', [clear]);
    const url = new URL(request.url);
    if (url.searchParams.get('error')) return back('cancelled', [clear]);
    const m = (request.headers.get('Cookie') || '').match(new RegExp('(?:^|;\\s*)' + STATE_COOKIE + '=([^;]+)'));
    const [cState, cNonce] = m ? m[1].split('.') : [];
    const state = url.searchParams.get('state') || '', code = url.searchParams.get('code') || '';
    if (!cState || !cNonce || !state || !code || !safeEqual(enc.encode(cState), enc.encode(state))) return back('expired', [clear]);

    const res = await doFetch(tokenUrl(env), {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code, client_id: googleId(env), client_secret: googleSecret(env),
        redirect_uri: youRedirectUri(env, request), grant_type: 'authorization_code',
      }).toString(),
    });
    if (!res.ok) return back('failed', [clear]);
    const tok = await res.json();
    // checkIdToken wants the client id under GOOGLE_CLIENT_ID
    const who = checkIdToken(decodeJwtPayload(tok.id_token), { ...env, GOOGLE_CLIENT_ID: googleId(env) }, cNonce, Math.floor(Date.now() / 1000));
    if (!who) return back('failed', [clear]);
    const hash = await makeEmailHash(env, who.email);
    return redirect('/you/', [await youCookie(request, env, { hash, hint: maskEmail(who.email), name: who.name }), clear]);
  } catch (e) {
    return back('failed', [clear]);
  }
}

// ---------- email codes ----------

async function codeSend({ request, env }, fetchImpl) {
  if (!sameOrigin(request)) return json({ error: 'Not allowed.' }, 403);
  if (!youReady(env)) return json({ error: 'Sign-in is not set up yet.' }, 503);
  if (!emailReady(env)) return json({ error: 'Signing in with email is not available yet. Use Google for now.' }, 503);
  const b = await readBody(request);
  const email = normEmail(b && b.email);
  if (!validEmail(email)) return json({ error: 'Type a valid email address.' }, 400);
  const hash = await makeEmailHash(env, email);
  if (!(await hit(env, 'ip:send:' + clientIp(request), 20, 3600)) || !(await hit(env, 'mail:send:' + hash, 5, 3600))) {
    return json({ error: 'Too many tries. Please wait a little and try again.' }, 429);
  }
  const code = await newCode(env, hash);
  // the address as the member typed it (Gmail dots and tags kept), not our simplified form
  const to = String(b.email).trim();
  let sent = false;
  try { sent = await sendMail(env, { to, ...codeEmail(code) }, fetchImpl); } catch (e) { sent = false; }
  if (!sent) { await dropCode(env, hash); return json({ error: 'We could not send the email. Please try again in a minute.' }, 502); }
  return json({ ok: true });
}

async function codeVerify({ request, env }) {
  if (!sameOrigin(request)) return json({ error: 'Not allowed.' }, 403);
  if (!youReady(env)) return json({ error: 'Sign-in is not set up yet.' }, 503);
  const b = await readBody(request);
  const email = normEmail(b && b.email), code = String((b && b.code) || '').replace(/\D/g, '');
  if (!validEmail(email) || code.length !== 6) return json({ error: 'Type the 6-digit code from the email.' }, 400);
  if (!(await hit(env, 'ip:verify:' + clientIp(request), 40, 3600))) return json({ error: 'Too many tries. Please wait a little and try again.' }, 429);
  const hash = await makeEmailHash(env, email);
  if (!(await checkCode(env, hash, code))) return json({ error: 'That code is wrong or has expired. Ask for a new one.' }, 401);
  return json({ ok: true }, 200, { 'Set-Cookie': await youCookie(request, env, { hash, hint: maskEmail(String(b.email).trim()), name: '' }) });
}

// ---------- who am I ----------

async function me({ request, env }) {
  const who = await readYou(request, env);
  if (!who) return json({ error: 'Please sign in.' }, 401);
  if (!youReady(env)) return json({ error: 'Not set up.' }, 503);
  const r = await resolveAccount(env, who.hash);
  const out = { status: r.status, email: who.hint };
  if (r.status === 'confirm') out.who = r.who;
  if (r.status === 'linked') {
    let e = null;
    try { e = await directoryEntry(env, r.pid); } catch (x) { e = null; }
    out.first = e ? firstName(e.name) : '';
  }
  return json(out);
}

async function link({ request, env }) {
  if (!sameOrigin(request)) return json({ error: 'Not allowed.' }, 403);
  const who = await readYou(request, env);
  if (!who) return json({ error: 'Please sign in.' }, 401);
  const r = await confirmLink(env, who.hash, who.hint);
  if (!r.ok) return json({ error: 'That did not work. Reload the page.' }, 409);
  return json({ ok: true });
}

async function pinRequest({ request, env }) {
  if (!sameOrigin(request)) return json({ error: 'Not allowed.' }, 403);
  const who = await readYou(request, env);
  if (!who) return json({ error: 'Please sign in.' }, 401);
  const b = await readBody(request);
  if (!b || !validPin(b.pin)) return json({ error: 'Type your G8TS PIN (numbers only).' }, 400);
  const name = String(b.name || '').trim();
  if (name.length < 2) return json({ error: 'Type your name.' }, 400);
  const r = await resolveAccount(env, who.hash);
  if (r.status === 'linked' || r.status === 'pending') return json({ ok: true });
  if (!(await hit(env, 'req:' + who.hash, 5, 24 * 3600)) || !(await hit(env, 'ip:req:' + clientIp(request), 20, 3600))) {
    return json({ error: 'Too many tries today. Please ask at the studio.' }, 429);
  }
  await createRequest(env, { hash: who.hash, hint: who.hint, pin: b.pin, name });
  return json({ ok: true }); // the same answer whether or not the PIN exists
}

// ---------- the tracker ----------

// The signed-in, linked member's private id, or a Response to return
async function member({ request, env }) {
  const who = await readYou(request, env);
  if (!who) return { res: json({ error: 'Please sign in.' }, 401) };
  if (!youReady(env)) return { res: json({ error: 'Not set up.' }, 503) };
  const r = await resolveAccount(env, who.hash);
  if (r.status !== 'linked') return { res: json({ error: 'Your account is not linked yet.', status: r.status }, 403) };
  return { pid: r.pid, who };
}

// The loyalty card is a coaches' tool for now: nothing about it shows in LCKD Track, not even to the owner. To show it to
// members later, set TRACK_SHOWS_LOYALTY to true (then they get it once the owner has gone live; before that only the member
// account that signed in with the owner's email, OWNER_EMAIL, sees it as a preview).
// NOTE: the Rewards tab in you/you.js still draws the FIRST card (visit stamps, shakes, PT). Rewrite it for the three
// purchase cards (card.ladders, card.rewards, card.plans) before turning this on.
const TRACK_SHOWS_LOYALTY = false;
async function loyaltyFor(env, who) {
  if (!TRACK_SHOWS_LOYALTY) return { show: false, st: null };
  const st = await getLive(env);
  if (st.live) return { show: true, st };
  const owner = env.OWNER_EMAIL ? await makeEmailHash(env, env.OWNER_EMAIL) : '';
  return { show: !!owner && who.hash === owner, st };
}

export function cycleView(cycle, today) {
  if (!cycle) return null;
  const plan = parsePlan(cycle.planText);
  const clock = cycleClock(cycle.start, cycle.weeks, today);
  return {
    plan,
    view: {
      id: cycle.id, name: cycle.name, start: cycle.start, weeks: cycle.weeks, status: cycle.status,
      state: cycle.status === 'ended' ? 'ended' : clock.state, week: Math.min(clock.week, cycle.weeks), startsIn: clock.startsIn,
      workouts: plan.workouts,
    },
  };
}

async function home(c) {
  const m = await member(c);
  if (m.res) return m.res;
  const { env } = c;
  const today = dohaToday();
  let e = null;
  try { e = await directoryEntry(env, m.pid); } catch (x) { e = null; }
  const cycle = await currentCycle(env);
  const cv = cycleView(cycle, today);
  const mem = await getMember(env, m.pid);
  await touchMember(env, m.pid);
  const goals = cv ? cv.plan.goals : DEFAULT_GOALS;
  const scans = await scansFor(env, m.pid, false);
  let loyalty = false; // whether they get the Rewards tab
  try { loyalty = (await loyaltyFor(env, m.who)).show; } catch (x) { loyalty = false; }
  return json({
    loyalty,
    first: e ? firstName(e.name) : '',
    email: m.who.hint,
    goal: mem ? mem.goal : '',
    goals,
    today,
    liftGroups: LIFT_GROUPS,
    liftLogs: await liftLogs(env, m.pid),
    cycle: cv ? cv.view : null,
    logs: cv ? await logsFor(env, m.pid, cycle.id) : [],
    scans,
    photoReading: photoReady(env),
    suggest: suggestGoal(scans, goals),
  });
}

const HIST_CAP = 60; // the sync add-on keeps only each member's newest 60 bookings (every status), so a history this long may be cut off

// Their badges: the same ones the coaches see on the student sheet (lib/achievements.js), worked out from the history
// that is read for the week anyway, so they cost no extra lookups.
// The class count is the add-on's true lifetime total when it sent one (s.life, lib/history.js): the rows alone stop at 60 bookings.
function badges(s, today) {
  const classes = s.life.classes;
  const stored = s.profile && Array.isArray(s.profile.bookings) ? s.profile.bookings : [];
  let since = null; // set when older classes may be missing, so the page says so instead of showing a total with confidence
  if (!s.profile) since = s.saved.map((r) => r.date).filter((d) => d <= today).sort()[0] || null; // only the days we saved ourselves
  else if (stored.length >= HIST_CAP && !s.life.known) since = stored.map((r) => r && r.date).filter(Boolean).sort()[0] || null; // (known = the add-on counted the whole history)
  return {
    classes,
    next: nextMilestone(classes),
    achievements: achievementsFor(s.rows, s.profile && s.profile.plan, today, s.life)
      .map((a) => (a.key === 'm1' ? { ...a, text: 'First class done' } : a)), // the shared wording speaks about "their" class
    since,
  };
}

async function week(c) {
  const m = await member(c);
  if (m.res) return m.res;
  const today = dohaToday();
  const s = await loadStudent(c.env, m.pid, today);
  const mix = weekMix(s.rows, today);
  return json({ from: mix.from, to: mix.to, done: mix.done, booked: mix.booked, ...badges(s, today) });
}

// Their own loyalty card. Coach names stay on the coaches' side.
async function card(c) {
  const m = await member(c);
  if (m.res) return m.res;
  const l = await loyaltyFor(c.env, m.who);
  if (!l.show) return json({ active: false });
  const x = await memberCard(c.env, m.pid, dohaToday(), l.st);
  return json({ ...x, given: x.given.map((g) => ({ reward: g.reward, day: g.day })), plans: x.plans.map((p) => ({ bought: p.bought, plan: p.plan, counts: p.counts })) });
}

async function log(c) {
  if (!sameOrigin(c.request)) return json({ error: 'Not allowed.' }, 403);
  const m = await member(c);
  if (m.res) return m.res;
  const b = await readBody(c.request, 20000);
  if (!b || !Array.isArray(b.entries)) return json({ error: 'Bad request.' }, 400);
  const cycle = await currentCycle(c.env);
  if (!cycle) return json({ error: 'There is no programme right now.' }, 409);
  const r = await saveLogs(c.env, m.pid, cycle, parsePlan(cycle.planText), b.entries);
  if (r.error) return json({ error: r.error }, 400);
  return json({ ok: true, saved: r.saved });
}

async function lift(c) {
  if (!sameOrigin(c.request)) return json({ error: 'Not allowed.' }, 403);
  const m = await member(c);
  if (m.res) return m.res;
  const b = await readBody(c.request, 20000);
  if (!b || !Array.isArray(b.entries)) return json({ error: 'Bad request.' }, 400);
  const r = await saveLiftLogs(c.env, m.pid, b.entries);
  if (r.error) return json({ error: r.error }, 400);
  return json({ ok: true, saved: r.saved });
}

async function goal(c) {
  if (!sameOrigin(c.request)) return json({ error: 'Not allowed.' }, 403);
  const m = await member(c);
  if (m.res) return m.res;
  const b = await readBody(c.request);
  const cycle = await currentCycle(c.env);
  const goals = cycle ? parsePlan(cycle.planText).goals : DEFAULT_GOALS;
  const key = String((b && b.goal) || '');
  if (key && !goals.some((g) => g.key === key)) return json({ error: 'Unknown goal.' }, 400);
  await setGoal(c.env, m.pid, key);
  return json({ ok: true });
}

// Reads a photo of an InBody printout and hands back the numbers for the member to check. The photo is not kept.
async function scanRead(c) {
  if (!sameOrigin(c.request)) return json({ error: 'Not allowed.' }, 403);
  const m = await member(c);
  if (m.res) return m.res;
  if (!photoReady(c.env)) return json({ error: 'Reading photos is not switched on yet. Please type your results.', unavailable: true }, 503);
  const b = await readBody(c.request, 2.2 * 1024 * 1024);
  if (!b) return json({ error: 'That photo is too large. Try another one.' }, 413);
  if (!(await hit(c.env, 'scanread:' + m.pid, 6, 24 * 3600)) || !(await hit(c.env, 'ip:scanread:' + clientIp(c.request), 30, 3600))) {
    return json({ error: 'You have used all of today\'s photo reads. Please type your results, or try again tomorrow.' }, 429);
  }
  const r = await readInbody(c.env, { mediaType: String(b.type || ''), base64: String(b.image || '') });
  if (!r.ok) return json({ error: r.error, notPrintout: !!r.notPrintout }, r.notPrintout ? 422 : 502);
  return json({ ok: true, fields: r.fields, warnings: r.warnings });
}

// Saves a result the member has checked (typed, or read from their printout). Marked as self-reported.
async function scanSave(c) {
  if (!sameOrigin(c.request)) return json({ error: 'Not allowed.' }, 403);
  const m = await member(c);
  if (m.res) return m.res;
  const b = await readBody(c.request);
  if (!b) return json({ error: 'Bad request.' }, 400);
  if (!(await hit(c.env, 'scansave:' + m.pid, 12, 24 * 3600))) return json({ error: 'Too many results saved today.' }, 429);
  const r = await addScan(c.env, {
    pid: m.pid, source: 'member', date: b.date, weight: b.weight, fatPct: b.fatPct, fatMass: b.fatMass, muscle: b.muscle, bmi: b.bmi,
    visceral: b.visceral, score: b.score, heightCm: b.heightCm, evalPbf: b.evalPbf, evalBmi: b.evalBmi, note: '', byEmail: '', byName: '',
  });
  if (r.error) return json({ error: r.error }, 400);
  return json({ ok: true, scans: await scansFor(c.env, m.pid, false) });
}

async function scanDelete(c) {
  if (!sameOrigin(c.request)) return json({ error: 'Not allowed.' }, 403);
  const m = await member(c);
  if (m.res) return m.res;
  const b = await readBody(c.request);
  const id = parseInt(b && b.id, 10);
  if (!Number.isInteger(id) || !(await deleteScan(c.env, m.pid, id, 'member', true))) return json({ error: 'You can only remove results you saved yourself.' }, 409);
  return json({ ok: true, scans: await scansFor(c.env, m.pid, false) });
}

async function logout({ request }) {
  if (!sameOrigin(request)) return json({ error: 'Not allowed.' }, 403);
  return json({ ok: true }, 200, { 'Set-Cookie': clearYouCookie(request) });
}

// ---------- router ----------

const bad = () => json({ error: 'Method not allowed.' }, 405);

export async function youRoute(c, pathname) {
  const { request, env } = c;
  const get = request.method === 'GET', post = request.method === 'POST';
  switch (pathname) {
    case '/api/you/auth/options': return get ? json({ google: googleReady(env), email: youReady(env) && emailReady(env) }) : bad();
    case '/api/you/auth/google': return get ? googleStart(c) : bad();
    case '/api/you/auth/google/callback': return get ? googleCallback(c) : bad();
    case '/api/you/auth/code/send': return post ? codeSend(c) : bad();
    case '/api/you/auth/code/verify': return post ? codeVerify(c) : bad();
    case '/api/you/me': return get ? me(c) : bad();
    case '/api/you/link': return post ? link(c) : bad();
    case '/api/you/request': return post ? pinRequest(c) : bad();
    case '/api/you/home': return get ? home(c) : bad();
    case '/api/you/week': return get ? week(c) : bad();
    case '/api/you/card': return get ? card(c) : bad();
    case '/api/you/lift': return post ? lift(c) : bad();
    case '/api/you/log': return post ? log(c) : bad();
    case '/api/you/goal': return post ? goal(c) : bad();
    case '/api/you/scan/read': return post ? scanRead(c) : bad();
    case '/api/you/scan': return post ? scanSave(c) : bad();
    case '/api/you/scan/delete': return post ? scanDelete(c) : bad();
    case '/api/you/logout': return post ? logout(c) : bad();
    default: return json({ error: 'Not found.' }, 404);
  }
}

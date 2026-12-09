// The coaches' side of the loyalty card (see lib/loyalty.js).
//   GET  /api/admin/loyalty           live or preview, this week's double-stamp times, rewards waiting, who to send a note to
//   GET  /api/admin/loyalty?pid=...   one student's card
//   POST /api/admin/loyalty           { action: 'give', pid, reward: 'shake'|'pt'|'class'|'month' }   a reward was handed out
//                                     { action: 'note', pid }          the "we saved your spot" message was sent
//                                     { action: 'undo', id }           takes one of those back (who recorded it, or the owner)
//                                     { action: 'golive' }             owner only: show it to coaches (never to members: LCKD Track shows nothing, see routes/you.js)
//                                     { action: 'hide' }               owner only: back to only the owner
// Until it is live only the owner (Google sign-in) gets anything from here; everyone else is told it is not active.
// Once live, any signed-in person may look; recording needs a Google sign-in, so it is saved under a name.

import { readSession, json, sameOrigin } from '../lib/auth.js';
import { hasDb } from '../lib/coaches.js';
import { validPid } from '../lib/comments.js';
import { dohaToday, addDays } from '../lib/data.js';
import { loadDirectory, directoryEntry } from '../lib/directory.js';
import { phoneLabel, whatsappNumber } from '../lib/search.js';
import {
  getLive, goLive, hideCard, totals, ensureDoubles, memberCard, owedList, awayList, recentGiven, suggestClass, give, undoGiven, REWARDS,
} from '../lib/loyalty.js';

const notReady = () => json({ error: 'The loyalty database is not connected.' }, 503);

// before it is live, the card exists for the owner only
const canSee = (live, s) => live.live || s.role === 'owner';

// the placeholder customers made for ClassPass bookings are not members (their phone is the reception's)
const isPlaceholder = (name) => /\[\s*class\s*pass\s*\]|class\s*pass\s*$/i.test(String(name || ''));

// a recorded "given" or "note sent", as the page sees it (no email addresses): who may take it back is worked out here
function who(s, r) {
  const mine = !!s.email && r.email === s.email;
  return { id: r.id, day: r.day, by: r.by, mine, canUndo: s.kind === 'coach' && (s.role === 'owner' || mine) };
}

const cardView = (card, s) => ({ ...card, given: card.given.map((r) => ({ ...who(s, r), reward: r.reward })) });

// The classes of the coming week, from the day snapshots: what can be offered in the note, and who is already booked.
async function comingClasses(env, today) {
  const classes = [], booked = new Set();
  if (!env.BOOKINGS) return { classes, booked };
  const dates = [0, 1, 2, 3, 4, 5, 6].map((n) => addDays(today, n));
  const days = await Promise.all(dates.map((d) => env.BOOKINGS.get('day:' + d, 'json')));
  days.forEach((d) => {
    if (!d) return;
    d.classes.forEach((c) => {
      if (d.date > today) classes.push({ date: d.date, time: c.time, kind: c.kind });
      c.students.forEach((s) => { if (s.pid && s.status === 'enrolled') booked.add(s.pid); });
    });
  });
  return { classes, booked };
}

async function overview(env, s) {
  const today = dohaToday();
  const st = await getLive(env);
  const isOwner = s.role === 'owner';
  if (!canSee(st, s)) return { active: false, isOwner, canWrite: false, today, owed: [], away: [], recent: [] };
  const base = { active: true, live: st.live, liveDay: st.day, liveTime: st.time, liveBy: st.by, isOwner, canWrite: s.kind === 'coach', today };

  const doubles = await ensureDoubles(env, today);
  const owed = await owedList(env, today, st);
  const away = await awayList(env, today);
  const recent = await recentGiven(env);
  const counted = await totals(env);

  const dir = new Map();
  try { (await loadDirectory(env)).forEach((e) => dir.set(e.pid, e)); } catch (e) { /* names are missing this time */ }
  const person = (pid) => {
    const e = dir.get(pid);
    return { pid, name: e ? e.name : 'Unknown student', phone: e ? phoneLabel(e.phone) : '', wa: e ? whatsappNumber(e.phone) : '', gender: e ? e.gender : '' };
  };

  const owedOut = owed.map((o) => ({ ...person(o.pid), rewards: o.rewards })).filter((p) => !isPlaceholder(p.name))
    .sort((a, b) => a.name.localeCompare(b.name));

  let awayOut = [];
  if (away.length) {
    const coming = await comingClasses(env, today);
    awayOut = away.filter((a) => !coming.booked.has(a.pid)).map((a) => {
      const p = person(a.pid);
      return { ...p, lastDay: a.lastDay, days: a.days, visits: a.visits, offer: suggestClass(a.history, coming.classes, p.gender), sent: a.sent ? who(s, a.sent) : null };
    }).filter((p) => !isPlaceholder(p.name) && p.name !== 'Unknown student');
  }
  const recentOut = recent.map((r) => ({ ...who(s, r), pid: r.pid, name: person(r.pid).name, reward: r.reward }));
  return { ...base, doubles, counted, owed: owedOut, away: awayOut, recent: recentOut };
}

export async function onRequestGet({ request, env }) {
  const s = await readSession(request, env);
  if (!s) return json({ error: 'Please sign in.' }, 401);
  if (!hasDb(env)) return notReady();
  const pid = new URL(request.url).searchParams.get('pid');
  if (pid !== null) {
    if (!validPid(pid)) return json({ error: 'Bad student.' }, 400);
    const st = await getLive(env);
    if (!canSee(st, s)) return json({ card: { active: false }, canWrite: false });
    const card = await memberCard(env, pid, dohaToday(), st);
    return json({ card: cardView(card, s), canWrite: s.kind === 'coach' });
  }
  return json(await overview(env, s));
}

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ error: 'Not allowed.' }, 403);
  const s = await readSession(request, env);
  if (!s) return json({ error: 'Please sign in.' }, 401);
  if (s.kind !== 'coach') return json({ error: 'Sign in with Google so it is saved under your name.' }, 403);
  if (!hasDb(env)) return notReady();

  let b;
  try {
    const text = await request.text();
    if (text.length > 2000) throw new Error('too big');
    b = JSON.parse(text);
  } catch (e) {
    return json({ error: 'Bad request.' }, 400);
  }
  if (!b || typeof b !== 'object') return json({ error: 'Bad request.' }, 400);

  if (b.action === 'golive' || b.action === 'hide') {
    if (s.role !== 'owner') return json({ error: 'Only the owner can switch the loyalty card on or off.' }, 403);
    if (b.action === 'golive') await goLive(env, { byEmail: s.email, byName: s.name });
    else await hideCard(env);
    return json({ ok: true });
  }

  if (!canSee(await getLive(env), s)) return json({ error: 'The loyalty card is not available yet.' }, 403);

  if (b.action === 'give' || b.action === 'note') {
    if (!validPid(b.pid)) return json({ error: 'Bad student.' }, 400);
    const reward = b.action === 'note' ? 'note' : String(b.reward || '');
    if (b.action === 'give' && !REWARDS.includes(reward)) return json({ error: 'Bad reward.' }, 400);
    if (b.action === 'note') {
      // only for somebody we actually know
      let e = null;
      try { e = await directoryEntry(env, b.pid); } catch (x) { e = null; }
      if (!e) return json({ error: 'Unknown student.' }, 404);
    }
    const added = await give(env, { pid: b.pid, reward, byEmail: s.email, byName: s.name });
    if (!added) return json({ error: b.action === 'note' ? 'Already marked as sent today.' : 'There is no such reward waiting. It may have just been handed out.' }, 409);
    return json({ ok: true });
  }

  if (b.action === 'undo') {
    const pid = await undoGiven(env, { id: b.id, byEmail: s.email, isOwner: s.role === 'owner' });
    if (!pid) return json({ error: 'Only the coach who recorded it, or the owner, can take it back.' }, 403);
    return json({ ok: true });
  }

  return json({ error: 'Bad request.' }, 400);
}

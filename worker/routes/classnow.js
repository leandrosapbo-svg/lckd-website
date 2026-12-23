// GET /api/admin/class-now   (Authorization: Bearer <the reception-sheet key>, see derivedToken in lib/token.js)
//
// Who is in the class that is on now, for the "Class slips" tab of the reception Google Sheet (a button there fills it in).
// Read-only. It hands out only: first name + last initial, zone, spot, and "first class ever" / "birthday today" yes-or-no flags.
// No phone numbers, ages, birth dates, emails or student PINs. Team accounts (lib/hidden.js) are left out.
//
//   (no query)            the class that is on now (see pickTime)
//   ?time=HH:MM           the class(es) that start at that time today instead
//
// Answer: { date, now: 'HH:MM', synced, updated, found: true, when: 'running' | 'starts' | 'next', minutes,
//           classes: [{ time, kind, name, coaches?, students: [{ name, zone, zoneName, spot, first, birthday }] }] }
//     or  { date, now, synced, found: false, reason: 'no-data' | 'no-class' }
// when: 'running' = already started, 'starts' = starts within 20 minutes, 'next' = a later class today (nothing on right now);
// minutes = minutes since the start (running) or until it (starts / next).

import { json } from '../lib/auth.js';
import { getBookings, dohaToday, dohaMinutes } from '../lib/data.js';
import { derivedTokenOk } from '../lib/token.js';
import { isHidden } from '../lib/hidden.js';
import { firstName } from './tv.js';

export const PURPOSE = 'reception-sheet';
const LEAD = 20;     // slips can be printed from 20 minutes before the start (same as the studio TV pictures)
const LENGTH = 50;   // a class lasts 50 minutes
const ZONE_ORDER = ['S', 'C', 'H'];
const ZONE_NAME = { S: 'Strength', C: 'Cardio', H: 'Hybrid' };
const TITLES = new Set(['dr', 'mr', 'mrs', 'ms', 'miss', 'eng', 'prof']);

const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const hhmm = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');

// Which start time is "the class now"? Among the classes that started no more than 50 minutes ago or start within
// 20 minutes, the LATEST start wins (so as the next class's 20 minutes begin, the slips switch to it). With none of those,
// the next class today. Returns { time, when, minutes } or null.
export function pickTime(times, nowMin) {
  const ts = [...new Set(times)].sort();
  const on = ts.filter((t) => toMin(t) - LEAD <= nowMin && nowMin < toMin(t) + LENGTH);
  if (on.length) {
    const t = on[on.length - 1];
    return toMin(t) > nowMin ? { time: t, when: 'starts', minutes: toMin(t) - nowMin } : { time: t, when: 'running', minutes: nowMin - toMin(t) };
  }
  const next = ts.find((t) => toMin(t) > nowMin);
  return next ? { time: next, when: 'next', minutes: toMin(next) - nowMin } : null;
}

// "OMAR KHALID" -> "Omar K."   "[Class Pass] Fiona Smith" -> "Fiona S."   one word -> just that word
export function slipName(full) {
  const first = firstName(full);
  const words = String(full || '').replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/[[\]()]/g, ' ').trim().split(/\s+/)
    .filter((w) => w && !TITLES.has(w.toLowerCase().replace(/\.$/, '')));
  const at = words.findIndex((w) => w.slice(0, 24) === first || w.toLowerCase() === first.toLowerCase());
  const rest = at >= 0 ? words.slice(at + 1) : words.slice(1);
  const last = rest.length ? rest[rest.length - 1] : '';
  const initial = last ? last.charAt(0).toUpperCase() : '';
  return initial && /[\p{L}]/u.test(initial) ? first + ' ' + initial + '.' : first;
}

export function slipsFor(cls) {
  const live = (cls.students || []).filter((s) => s && s.name && s.status !== 'noshow')
    .filter((s) => !isHidden({ name: firstName(s.name), pid: s.pid || null }));
  const order = (z) => { const i = ZONE_ORDER.indexOf(z); return i < 0 ? 9 : i; };
  return live
    .map((s) => ({ name: slipName(s.name), zone: s.zone || '', zoneName: ZONE_NAME[s.zone] || '', spot: s.spot || null, first: s.first === true, birthday: !!s.bd, _full: String(s.name) }))
    .sort((a, b) => order(a.zone) - order(b.zone) || (a.spot || 999) - (b.spot || 999) || a._full.localeCompare(b._full))
    .map(({ _full, ...rest }) => rest);
}

export async function onRequestGet({ request, env }) {
  if (!env.INGEST_TOKEN) return json({ error: 'Not set up.' }, 503);
  if (!(await derivedTokenOk(request, env, PURPOSE))) return json({ error: 'Not allowed.' }, 401);

  const q = new URL(request.url).searchParams;
  const date = dohaToday();
  const nowMin = dohaMinutes();
  const head = { date, now: hhmm(nowMin) };

  const wantTime = q.get('time');
  if (wantTime !== null && !/^\d{2}:\d{2}$/.test(wantTime)) return json({ error: 'Bad time.' }, 400);

  let day;
  try { day = await getBookings(date, env, { skipFirstCheck: true }); } catch (e) { return json({ error: 'Could not load bookings.' }, 503); }
  Object.assign(head, { synced: day.synced || null, updated: day.updated || null });
  const classes = Array.isArray(day.classes) ? day.classes : [];
  if (!classes.length) return json({ ...head, found: false, reason: 'no-data' });

  let pick;
  if (wantTime !== null) {
    if (!classes.some((c) => c.time === wantTime)) return json({ ...head, found: false, reason: 'no-class' });
    const d = toMin(wantTime) - nowMin;
    pick = { time: wantTime, when: d > 0 ? (d <= LEAD ? 'starts' : 'next') : (-d < LENGTH ? 'running' : 'done'), minutes: Math.abs(d) };
  } else {
    pick = pickTime(classes.map((c) => c.time), nowMin);
  }
  if (!pick) return json({ ...head, found: false, reason: 'no-class' });

  // look at the "first class ever" flags of just the picked class (one kind) or the whole day (two kinds at the same time)
  let chosen = classes.filter((c) => c.time === pick.time);
  try {
    day = chosen.length === 1 ? await getBookings(date, env, { only: { time: chosen[0].time, kind: chosen[0].kind } }) : await getBookings(date, env);
    chosen = (day.classes || []).filter((c) => c.time === pick.time);
  } catch (e) { /* keep the first look */ }

  return json({
    ...head, found: true, when: pick.when, minutes: pick.minutes,
    classes: chosen.map((c) => ({ time: c.time, kind: c.kind, name: c.name || '', ...(Array.isArray(c.coaches) && c.coaches.length ? { coaches: c.coaches.slice(0, 4) } : {}), students: slipsFor(c) })),
  });
}

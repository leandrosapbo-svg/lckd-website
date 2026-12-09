// GET /api/admin/tv   (Authorization: Bearer <INGEST_TOKEN>, the same token the sync add-on uses)
//
// What the studio TV picture is made from: a program on the owner's computer asks for it shortly before each class.
// Read-only. It only ever hands out FIRST NAMES, badges and "is it their birthday / milestone class" yes-or-no flags:
// no phone numbers, no ages, no birth dates, no student PINs.
//
//   ?date=YYYY-MM-DD                         the day's classes:  { date, updated, synced, classes: [{ time, kind, booked }] }
//   ?date=YYYY-MM-DD&time=HH:MM[&kind=Ladies only]   one class:  { ..., students: [{ pid, name, firstClass, birthday, milestone }] }
//   ?pid=...                                 one student:        { pid, attended, next: { n, icon, title, togo } | null, badges: [{ key, icon, title, text, fresh }] }
//
// Each call stays inside the free plan's 50 lookups per request: the class calls read 2 records plus the histories of the
// students in that class flagged "first class ever" (to check the flag, at most 40), the student call 39.

import { json } from '../lib/auth.js';
import { getBookings, dohaToday, addDays } from '../lib/data.js';
import { loadStudent } from '../lib/studentdata.js';
import { achievementsFor, nextMilestone } from '../lib/achievements.js';
import { ingestTokenOk } from '../lib/token.js';

const MAX_STUDENTS = 60;

// Titles that come before the real first name in some bookings ("Dr. Sara Ali" -> Sara)
const TITLES = new Set(['dr', 'mr', 'mrs', 'ms', 'miss', 'eng', 'prof']);

// "OMAR KHALID" / "omar khalid" -> "Omar" (all-caps and all-lowercase names are tidied; names in other scripts are left as they are)
export function firstName(full) {
  // ClassPass guests are booked as "[Class Pass] Fiona Smith": drop that tag and any other [tag] or (note) first
  const plain = String(full || '').replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/[[\]()]/g, ' ');
  const words = plain.trim().split(/\s+/).filter(Boolean);
  const word = words.find((w) => !TITLES.has(w.toLowerCase().replace(/\.$/, ''))) || words[0] || '';
  const tidy = word.length > 1 && (word === word.toUpperCase() || word === word.toLowerCase()) ? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase() : word;
  return tidy.slice(0, 24);
}

export async function onRequestGet({ request, env }) {
  if (!env.INGEST_TOKEN) return json({ error: 'Not set up.' }, 503);
  if (!(await ingestTokenOk(request, env))) return json({ error: 'Not allowed.' }, 401);

  const q = new URL(request.url).searchParams;
  const today = dohaToday();

  // ---- one student's badges
  const pid = q.get('pid');
  if (pid !== null) {
    if (!/^[A-Za-z0-9_-]{8,32}$/.test(pid)) return json({ error: 'Bad student.' }, 400);
    if (env.DEMO !== '1' && !env.BOOKINGS) return json({ error: 'Bookings storage is not set up yet.' }, 503);
    const { profile, rows, life } = await loadStudent(env, pid, today);
    const badges = achievementsFor(rows, profile && profile.plan, today, life).map((a) => ({ key: a.key, icon: a.icon, title: a.title, text: a.text, fresh: a.fresh }));
    const attended = life.classes; // the true lifetime total when the sync add-on sent it (the rows stop at 60 bookings)
    return json({ pid, attended, next: nextMilestone(attended), badges });
  }

  // ---- a day, or one class of it
  const date = q.get('date') || today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date + 'T00:00:00Z'))) return json({ error: 'Bad date.' }, 400);
  if (date < addDays(today, -1) || date > addDays(today, 7)) return json({ error: 'Date out of range.' }, 400);

  let day;
  const wantTime = q.get('time'), wantKind = q.get('kind') === 'Ladies only' ? 'Ladies only' : 'Mixed';
  try { day = await getBookings(date, env, wantTime === null ? { skipFirstCheck: true } : { only: { time: wantTime, kind: wantKind } }); } catch (e) { return json({ error: 'Could not load bookings.' }, 503); }
  const head = { date, updated: day.updated || null, synced: day.synced || null };
  const classes = Array.isArray(day.classes) ? day.classes : [];
  const live = (s) => s && s.name && s.status !== 'noshow';

  const time = q.get('time');
  if (time === null) {
    return json({ ...head, classes: classes.map((c) => ({ time: c.time, kind: c.kind, booked: (c.students || []).filter(live).length })) });
  }

  if (!/^\d{2}:\d{2}$/.test(time)) return json({ error: 'Bad time.' }, 400);
  const kind = q.get('kind') === 'Ladies only' ? 'Ladies only' : 'Mixed';
  const cls = classes.find((c) => c.time === time && c.kind === kind);
  if (!cls) return json({ ...head, time, kind, found: false, students: [] });

  const students = (cls.students || []).filter(live).slice(0, MAX_STUDENTS).map((s) => ({
    pid: s.pid || null,
    name: firstName(s.name),
    firstClass: s.first === true,
    birthday: !!s.bd,            // the age is never passed on
    milestone: s.cn || null,     // 10, 25, 50, 75 ... when this booking is that class number
  })).filter((s) => s.name);
  return json({ ...head, time, kind, found: true, students });
}

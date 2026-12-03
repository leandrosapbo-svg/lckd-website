// LCKD Track: the exercises members log, any day, outside any programme: the main lifts and the erg machines.
//
// The list below is LCKD's own. A `key` files the members' numbers: an exercise may be renamed (change `name`),
// but never change or reuse a key, or the numbers already logged under it are no longer shown.
// `load` says what the member types. Lifts are kilos and reps: 'bar' = the total with the bar, 'db' = one dumbbell,
// 'smith' = the plates added to the Smith machine. 'erg' is time and meters, and its pace is shown per `per` meters
// (as the machines' own screens do: per 500 m on the Rower and SkiErg, per 1000 m on the BikeErg).

import { ensureSchema } from './coaches.js';
import { dohaToday, addDays } from './data.js';
import { isDate, num } from './track.js';

export const LIFT_GROUPS = [
  { key: 'deadlifts', name: 'Deadlifts', lifts: [
    { key: 'deadlift-conventional', name: 'Conventional Deadlift', load: 'bar' },
    { key: 'deadlift-sumo', name: 'Sumo Deadlift', load: 'bar' },
    { key: 'deadlift-romanian', name: 'Romanian Deadlift (RDL)', load: 'bar' },
  ] },
  { key: 'shoulder', name: 'Shoulder Press', lifts: [
    { key: 'shoulder-press-barbell', name: 'Barbell Shoulder Press', load: 'bar' },
    { key: 'shoulder-press-dumbbell', name: 'Dumbbell Shoulder Press', load: 'db' },
  ] },
  { key: 'squats', name: 'Squats', lifts: [
    { key: 'squat-barbell-back', name: 'Barbell Back Squat', load: 'bar' },
  ] },
  { key: 'chest', name: 'Chest Press', lifts: [
    { key: 'bench-flat-barbell', name: 'Flat Barbell Bench Press', load: 'bar' },
    { key: 'bench-incline-barbell', name: 'Incline Barbell Bench Press', load: 'bar' },
    { key: 'bench-flat-smith', name: 'Flat Smith Machine Bench Press', load: 'smith' },
    { key: 'bench-incline-smith', name: 'Incline Smith Machine Bench Press', load: 'smith' },
    { key: 'bench-flat-dumbbell', name: 'Flat Dumbbell Bench Press', load: 'db' },
    { key: 'bench-incline-dumbbell', name: 'Incline Dumbbell Bench Press', load: 'db' },
  ] },
  { key: 'back', name: 'Back', lifts: [
    { key: 'row-barbell-bent-over', name: 'Barbell Bent-Over Row', load: 'bar' },
  ] },
  { key: 'erg', name: 'Erg Machines', lifts: [
    { key: 'erg-rower', name: 'Rower', load: 'erg', per: 500 },
    { key: 'erg-ski', name: 'SkiErg', load: 'erg', per: 500 },
    { key: 'erg-bike', name: 'BikeErg', load: 'erg', per: 1000 },
  ] },
];

export const LIFTS = LIFT_GROUPS.flatMap((g) => g.lifts);
const BY_KEY = new Map(LIFTS.map((l) => [l.key, l]));

export const MAX_LIFT_SETS = 10;
export const MAX_KG = 600, MAX_REPS = 500;
export const MAX_SECS = 6 * 3600, MAX_METERS = 100000;
const BACKFILL_DAYS = 365; // a member may add a session they forgot, up to a year back

// where each kind of set is kept, and the names of its two numbers
const LIFT_TABLE = { table: 'lift_logs', id: 'lift', a: 'weight', b: 'reps' };
const ERG_TABLE = { table: 'erg_logs', id: 'erg', a: 'secs', b: 'meters' };

// Every set a member logged, compact, newest day first: [[key, day, set, a, b], ...]
// a, b = weight|null, reps|null for a lift; seconds|null, meters|null for an erg machine.
export async function liftLogs(env, pid) {
  await ensureSchema(env);
  const { results } = await env.DB.prepare(
    'SELECT lift, day, set_no, weight AS a, reps AS b FROM lift_logs WHERE pid = ?1 ' +
    'UNION ALL SELECT erg, day, set_no, secs, meters FROM erg_logs WHERE pid = ?1 ' +
    'ORDER BY day DESC, lift, set_no LIMIT 5000'
  ).bind(pid).all();
  return (results || []).map((r) => [r.lift, r.day, r.set_no, r.a, r.b]);
}

// a whole number the app worked out itself (seconds, meters): null = left empty, NaN = not acceptable
function whole(v, max) {
  if (v === null || v === undefined || v === '') return null;
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? Math.round(v) : NaN;
}

// entries: [{ lift, day, set, weight, reps }] for a lift, [{ lift, day, set, secs, meters }] for an erg machine.
// A set with both numbers empty is removed. -> { saved } or { error }
export async function saveLiftLogs(env, pid, entries, today = dohaToday()) {
  if (!Array.isArray(entries) || !entries.length || entries.length > 80) return { error: 'Nothing to save.' };
  const oldest = addDays(today, -BACKFILL_DAYS);
  const now = new Date().toISOString();
  const checked = [];
  for (const e of entries) {
    if (!e || typeof e !== 'object') return { error: 'Bad entry.' };
    const def = BY_KEY.get(e.lift);
    if (!def) return { error: 'That exercise is no longer on the list. Reload the page.' };
    if (!isDate(e.day)) return { error: 'Bad date.' };
    if (e.day > today) return { error: 'You cannot log a day that has not happened yet.' };
    if (e.day < oldest) return { error: 'That date is more than a year ago.' };
    if (!Number.isInteger(e.set) || e.set < 1 || e.set > MAX_LIFT_SETS) return { error: 'Bad set.' };
    let t, a, b;
    if (def.load === 'erg') {
      // a copy of the app from before the ergs would send kilos and reps here: refuse, so nothing gets wiped
      if (e.weight !== undefined || e.reps !== undefined) return { error: 'Reload the page to log the erg machines.' };
      t = ERG_TABLE; a = whole(e.secs, MAX_SECS); b = whole(e.meters, MAX_METERS);
      if (Number.isNaN(a) || Number.isNaN(b)) return { error: 'Check the numbers: time up to 6 hours, meters 0-' + MAX_METERS + '.' };
    } else {
      t = LIFT_TABLE; a = num(e.weight, MAX_KG, 2); b = num(e.reps, MAX_REPS, 0);
      if (Number.isNaN(a) || Number.isNaN(b)) return { error: 'Check the numbers: kilos 0-' + MAX_KG + ', reps 0-' + MAX_REPS + '.' };
    }
    checked.push({ t, key: e.lift, day: e.day, set: e.set, a, b });
  }
  await ensureSchema(env);
  await env.DB.batch(checked.map(({ t, key, day, set, a, b }) => (a === null && b === null
    ? env.DB.prepare(`DELETE FROM ${t.table} WHERE pid = ? AND ${t.id} = ? AND day = ? AND set_no = ?`).bind(pid, key, day, set)
    : env.DB.prepare(
      `INSERT INTO ${t.table} (pid, ${t.id}, day, set_no, ${t.a}, ${t.b}, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(pid, ${t.id}, day, set_no) DO UPDATE SET ${t.a} = excluded.${t.a}, ${t.b} = excluded.${t.b}, updated_at = excluded.updated_at`
    ).bind(pid, key, day, set, a, b, now))));
  return { saved: checked.length };
}

// For the coach's view of a member: per exercise they have trained, the best set, how many days they logged it and the
// last of those days. In the order of the list above. Best = the heaviest set of a lift (a set of 0 reps does not
// count); on an erg machine the fastest pace of a set that has both a time and meters.
export function summariseLifts(rows) {
  const by = new Map();
  (rows || []).forEach(([key, day, , a, b]) => {
    const def = BY_KEY.get(key);
    if (!def) return;
    let s = by.get(key);
    if (!s) { s = { days: new Set(), best: null, last: '' }; by.set(key, s); }
    s.days.add(day);
    if (day > s.last) s.last = day;
    const best = s.best;
    if (def.load === 'erg') {
      if (!(a > 0 && b > 0)) return;
      const pace = (a / b) * def.per;
      if (!best || pace < best.pace) s.best = { secs: a, meters: b, pace, day };
    } else {
      if (a === null || a <= 0 || b === 0) return;
      if (!best || a > best.weight || (a === best.weight && (b || 0) > (best.reps || 0))) s.best = { weight: a, reps: b, day };
    }
  });
  return LIFTS.filter((l) => by.has(l.key)).map((l) => {
    const s = by.get(l.key);
    const best = s.best && l.load === 'erg' ? { ...s.best, pace: Math.round(s.best.pace) } : s.best;
    return { key: l.key, name: l.name, load: l.load, per: l.per, sessions: s.days.size, last: s.last, best };
  });
}

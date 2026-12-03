// LCKD Track: the main lifts members log their weights on, any day, outside any programme.
//
// The list below is LCKD's own. A lift's `key` files the members' numbers: it may be renamed (change `name`),
// but never change or reuse a key, or the numbers already logged under it are no longer shown.
// `load` says what number the member types: 'bar' = the total with the bar, 'db' = one dumbbell,
// 'smith' = the plates added to the Smith machine.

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
];

export const LIFTS = LIFT_GROUPS.flatMap((g) => g.lifts);
const BY_KEY = new Map(LIFTS.map((l) => [l.key, l]));

export const MAX_LIFT_SETS = 10;
export const MAX_KG = 600, MAX_REPS = 500;
const BACKFILL_DAYS = 365; // a member may add a session they forgot, up to a year back

// Every set a member logged, compact, newest day first: [[lift, day, set, weight|null, reps|null], ...]
export async function liftLogs(env, pid) {
  await ensureSchema(env);
  const { results } = await env.DB.prepare(
    'SELECT lift, day, set_no, weight, reps FROM lift_logs WHERE pid = ? ORDER BY day DESC, lift, set_no LIMIT 5000'
  ).bind(pid).all();
  return (results || []).map((r) => [r.lift, r.day, r.set_no, r.weight, r.reps]);
}

// entries: [{ lift, day, set, weight, reps }]. A set with neither kilos nor reps is removed. -> { saved } or { error }
export async function saveLiftLogs(env, pid, entries, today = dohaToday()) {
  if (!Array.isArray(entries) || !entries.length || entries.length > 80) return { error: 'Nothing to save.' };
  const oldest = addDays(today, -BACKFILL_DAYS);
  const now = new Date().toISOString();
  const checked = [];
  for (const e of entries) {
    if (!e || typeof e !== 'object') return { error: 'Bad entry.' };
    if (!BY_KEY.has(e.lift)) return { error: 'That lift is no longer on the list. Reload the page.' };
    if (!isDate(e.day)) return { error: 'Bad date.' };
    if (e.day > today) return { error: 'You cannot log a day that has not happened yet.' };
    if (e.day < oldest) return { error: 'That date is more than a year ago.' };
    if (!Number.isInteger(e.set) || e.set < 1 || e.set > MAX_LIFT_SETS) return { error: 'Bad set.' };
    const weight = num(e.weight, MAX_KG, 2), reps = num(e.reps, MAX_REPS, 0);
    if (Number.isNaN(weight) || Number.isNaN(reps)) return { error: 'Check the numbers: kilos 0-' + MAX_KG + ', reps 0-' + MAX_REPS + '.' };
    checked.push({ lift: e.lift, day: e.day, set: e.set, weight, reps });
  }
  await ensureSchema(env);
  await env.DB.batch(checked.map((e) => (e.weight === null && e.reps === null
    ? env.DB.prepare('DELETE FROM lift_logs WHERE pid = ? AND lift = ? AND day = ? AND set_no = ?').bind(pid, e.lift, e.day, e.set)
    : env.DB.prepare(
      `INSERT INTO lift_logs (pid, lift, day, set_no, weight, reps, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(pid, lift, day, set_no) DO UPDATE SET weight = excluded.weight, reps = excluded.reps, updated_at = excluded.updated_at`
    ).bind(pid, e.lift, e.day, e.set, e.weight, e.reps, now))));
  return { saved: checked.length };
}

// For the coach's view of a member: per lift they have trained, the heaviest set (a set of 0 reps does not count),
// how many days they logged it and the last of those days. In the order of the list above.
export function summariseLifts(rows) {
  const by = new Map();
  (rows || []).forEach(([lift, day, , weight, reps]) => {
    if (!BY_KEY.has(lift)) return;
    let s = by.get(lift);
    if (!s) { s = { days: new Set(), best: null, last: '' }; by.set(lift, s); }
    s.days.add(day);
    if (day > s.last) s.last = day;
    if (weight === null || weight <= 0 || reps === 0) return;
    const b = s.best;
    if (!b || weight > b.weight || (weight === b.weight && (reps || 0) > (b.reps || 0))) s.best = { weight, reps, day };
  });
  return LIFTS.filter((l) => by.has(l.key)).map((l) => {
    const s = by.get(l.key);
    return { key: l.key, name: l.name, load: l.load, sessions: s.days.size, last: s.last, best: s.best };
  });
}

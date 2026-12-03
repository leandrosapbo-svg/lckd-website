// LCKD Track: the 6-week strength programmes, what members log against them, and the body scans.
//
// A coach types a programme as plain text (so it can be pasted from a sheet or a message):
//
//   Workout: Lower A
//   Back squat | 4 x 6 | https://youtu.be/xxxx | Pause for a second at the bottom
//   Romanian deadlift | 3 x 8-10
//
//   Workout: Upper A
//   Bench press | 4 x 6
//
//   Goal: Build muscle | strength 3, hybrid 1, cardio 1 | for: muscle     (optional, replaces the starter goals)
//   The classes of a goal always add up to 5 a week (WEEK_CLASSES).
//   "for: fat" / "for: muscle" (optional) marks the goal the app suggests when a member's InBody printout shows body fat
//   above the normal range / a BMI below it.
//
// Exercise line = name | sets x reps | video link (optional) | note (optional). "reps" is text ("6", "8-10", "30 s").
// The member logs the kilos and reps of every set, every week of the cycle, so they can see the same workout get easier.
// Logs are filed under the workout's and exercise's name (slug), so renaming an exercise in a running cycle starts it fresh.

import { ensureSchema } from './coaches.js';
import { dohaToday, addDays } from './data.js';

export const ZONE_KEYS = ['S', 'C', 'H'];
const MAX_WORKOUTS = 8, MAX_EXERCISES = 14, MAX_SETS = 10, MAX_GOALS = 8;

// Every goal is a plan of this many classes a week.
export const WEEK_CLASSES = 5;

// Starter goals for the weekly mix of classes (strength / cardio / hybrid per week). The coach team replaces them
// with "Goal:" lines in the programme text.
export const DEFAULT_GOALS = [
  { key: 'muscle', label: 'Build muscle', S: 3, C: 1, H: 1, for: 'muscle' },
  { key: 'lose', label: 'Lose weight', S: 2, C: 2, H: 1, for: 'fat' },
  { key: 'fit', label: 'General fitness', S: 2, C: 1, H: 2 },
  { key: 'race', label: 'Race / HYROX prep', S: 2, C: 2, H: 1 },
];

export const slug = (s) => String(s == null ? '' : s).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

function zoneWord(w) {
  const t = String(w).toLowerCase();
  if (t.startsWith('s')) return 'S';
  if (t.startsWith('c')) return 'C';
  if (t.startsWith('h')) return 'H';
  return '';
}

// -> { workouts: [{ key, name, exercises: [{ key, name, sets, reps, video, note }] }], goals: [{ key, label, S, C, H }], errors: [{ line, msg }] }
export function parsePlan(text) {
  const errors = [], workouts = [], goals = [];
  const err = (line, msg) => errors.push({ line, msg });
  let cur = null;
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  if (lines.length > 400) err(0, 'The programme is too long.');
  lines.slice(0, 400).forEach((raw, i) => {
    const n = i + 1;
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) return;

    let m = line.match(/^workout\s*:\s*(.*)$/i);
    if (m) {
      const name = clean(m[1], 40);
      if (!name) { err(n, 'Give the workout a name after "Workout:".'); cur = null; return; }
      if (workouts.length >= MAX_WORKOUTS) { err(n, 'At most ' + MAX_WORKOUTS + ' workouts.'); cur = null; return; }
      let key = slug(name) || 'w' + (workouts.length + 1);
      while (workouts.some((w) => w.key === key)) key += '-2';
      cur = { key, name, exercises: [] };
      workouts.push(cur);
      return;
    }

    m = line.match(/^goal\s*:\s*(.*)$/i);
    if (m) {
      const parts = m[1].split('|');
      const label = clean(parts[0], 40);
      if (!label || parts.length < 2) { err(n, 'A goal looks like: Goal: Build muscle | strength 3, hybrid 1, cardio 1'); return; }
      if (goals.length >= MAX_GOALS) { err(n, 'At most ' + MAX_GOALS + ' goals.'); return; }
      // members' choices are stored by key: a goal carrying a starter goal's name takes its key, so they stay on it
      const starter = DEFAULT_GOALS.find((d) => slug(d.label) === slug(label));
      const g = { key: starter ? starter.key : slug(label) || 'g' + (goals.length + 1), label, S: 0, C: 0, H: 0 };
      if (parts[2] !== undefined && parts[2].trim()) {
        const f = parts[2].trim().match(/^for\s*:\s*(fat|muscle)$/i);
        if (!f) { err(n, 'The last part of a goal can only be "for: fat" or "for: muscle".'); return; }
        g.for = f[1].toLowerCase();
      }
      let ok = true;
      parts[1].split(/[,;]+/).map((x) => x.trim()).filter(Boolean).forEach((chunk) => {
        const mm = chunk.match(/^([a-z]+)\s*[:=x×]?\s*(\d+)$/i);
        const z = mm ? zoneWord(mm[1]) : '';
        if (!z || +mm[2] > 7) { ok = false; return; }
        g[z] = +mm[2];
      });
      const total = g.S + g.C + g.H;
      if (!ok || total === 0) { err(n, 'Write the weekly classes like "strength 3, hybrid 1, cardio 1".'); return; }
      // reported, but the goal is kept, so a programme saved earlier still shows its own goals to members
      if (total !== WEEK_CLASSES) err(n, 'A goal must add up to ' + WEEK_CLASSES + ' classes a week. This one adds up to ' + total + '.');
      while (goals.some((x) => x.key === g.key)) g.key += '-2';
      goals.push(g);
      return;
    }

    // an exercise line
    if (!cur) { err(n, 'Start with "Workout: <name>" before the exercises.'); return; }
    if (cur.exercises.length >= MAX_EXERCISES) { err(n, 'At most ' + MAX_EXERCISES + ' exercises in a workout.'); return; }
    const parts = line.split('|').map((x) => x.trim());
    const name = clean(parts[0], 60);
    if (!name) { err(n, 'The exercise needs a name.'); return; }
    let sets = 3, reps = '';
    if (parts[1]) {
      const mm = parts[1].match(/^(\d+)\s*[x×*]\s*(.+)$/i);
      if (!mm) { err(n, 'Write sets and reps like "4 x 6" or "3 x 8-10".'); return; }
      sets = +mm[1];
      reps = clean(mm[2], 20);
      if (!(sets >= 1 && sets <= MAX_SETS)) { err(n, 'Sets must be between 1 and ' + MAX_SETS + '.'); return; }
    }
    let video = '';
    if (parts[2]) {
      try {
        const u = new URL(parts[2]);
        if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('scheme');
        video = u.toString().slice(0, 300);
      } catch (e) { err(n, 'The third part must be a link starting with https://.'); return; }
    }
    const note = clean(parts.slice(3).join(' | '), 160);
    let key = slug(name) || 'e' + (cur.exercises.length + 1);
    while (cur.exercises.some((x) => x.key === key)) key += '-2';
    cur.exercises.push({ key, name, sets, reps, video, note });
  });

  if (!workouts.length && !errors.length) err(0, 'Add at least one "Workout:" with its exercises.');
  workouts.forEach((w) => { if (!w.exercises.length) errors.push({ line: 0, msg: 'The workout "' + w.name + '" has no exercises.' }); });
  return { workouts, goals: goals.length ? goals : DEFAULT_GOALS.map((g) => ({ ...g })), customGoals: goals.length > 0, errors };
}

// ---------- weeks ----------

export const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) && !Number.isNaN(Date.parse(d + 'T00:00:00Z'));
const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);

// Where a cycle is today. week = 1..weeks while running (0 before it starts, weeks + 1 after it ended).
export function cycleClock(start, weeks, today = dohaToday()) {
  const d = daysBetween(start, today);
  const week = d < 0 ? 0 : Math.floor(d / 7) + 1;
  return { week, state: week === 0 ? 'upcoming' : week > weeks ? 'ended' : 'running', startsIn: d < 0 ? -d : 0 };
}

// Sunday .. Saturday week containing `date` (the studio week) -> { from, to }
export function studioWeek(date) {
  const dow = new Date(date + 'T00:00:00Z').getUTCDay(); // 0 = Sunday
  const from = addDays(date, -dow);
  return { from, to: addDays(from, 6) };
}

// Classes this studio week from a member's merged history rows: { done: {S,C,H}, booked: {S,C,H} }
export function weekMix(rows, today = dohaToday()) {
  const { from, to } = studioWeek(today);
  const done = { S: 0, C: 0, H: 0 }, booked = { S: 0, C: 0, H: 0 };
  (rows || []).forEach((r) => {
    if (!r || r.date < from || r.date > to || !ZONE_KEYS.includes(r.zone)) return;
    if (r.status === 'completed') done[r.zone]++;
    else if (r.status === 'booked') booked[r.zone]++;
  });
  return { from, to, done, booked };
}

// ---------- cycles ----------

const cycleRow = (r) => r && ({
  id: r.id, name: r.name, start: r.start_date, weeks: r.weeks, status: r.status, planText: r.plan_text,
  createdBy: r.created_by, updatedAt: r.updated_at, updatedBy: r.updated_by,
});

export async function getCycle(env, id) {
  await ensureSchema(env);
  return cycleRow(await env.DB.prepare('SELECT * FROM track_cycles WHERE id = ?').bind(id).first());
}

// The cycle members see: the running one, else the most recently ended one (read only), else null.
export async function currentCycle(env) {
  await ensureSchema(env);
  const active = await env.DB.prepare("SELECT * FROM track_cycles WHERE status = 'active' ORDER BY id DESC LIMIT 1").first();
  if (active) return cycleRow(active);
  return cycleRow(await env.DB.prepare("SELECT * FROM track_cycles WHERE status = 'ended' ORDER BY start_date DESC, id DESC LIMIT 1").first());
}

export async function listCycles(env) {
  await ensureSchema(env);
  const { results } = await env.DB.prepare('SELECT * FROM track_cycles ORDER BY start_date DESC, id DESC LIMIT 40').all();
  return (results || []).map(cycleRow);
}

export function validateCycleFields({ name, start, weeks }) {
  const n = clean(name, 60);
  if (!n) return 'Give the cycle a name.';
  if (!isDate(start)) return 'Pick the start date.';
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > 12) return 'Weeks must be between 1 and 12.';
  return '';
}

// Creates (no id) or updates a cycle. The previous text is kept in track_cycle_history. -> the saved cycle
export async function saveCycle(env, { id, name, start, weeks, plan, by }) {
  await ensureSchema(env);
  const now = new Date().toISOString();
  const nm = clean(name, 60);
  const text = String(plan || '').slice(0, 20000);
  if (!id) {
    const r = await env.DB.prepare(
      "INSERT INTO track_cycles (name, start_date, weeks, status, plan_text, created_by, created_at, updated_at, updated_by) VALUES (?, ?, ?, 'draft', ?, ?, ?, ?, ?)"
    ).bind(nm, start, weeks, text, by, now, now, by).run();
    return getCycle(env, r.meta.last_row_id);
  }
  const old = await getCycle(env, id);
  if (!old) return null;
  await env.DB.batch([
    env.DB.prepare('INSERT INTO track_cycle_history (cycle_id, name, start_date, weeks, plan_text, saved_at, saved_by) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(id, old.name, old.start, old.weeks, old.planText, now, by),
    env.DB.prepare('UPDATE track_cycles SET name = ?, start_date = ?, weeks = ?, plan_text = ?, updated_at = ?, updated_by = ? WHERE id = ?')
      .bind(nm, start, weeks, text, now, by, id),
  ]);
  return getCycle(env, id);
}

// Makes this cycle the one members see (any other running cycle is marked ended; its logs stay).
export async function activateCycle(env, id, by) {
  await ensureSchema(env);
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare("UPDATE track_cycles SET status = 'ended', updated_at = ? WHERE status = 'active' AND id <> ?").bind(now, id),
    env.DB.prepare("UPDATE track_cycles SET status = 'active', updated_at = ?, updated_by = ? WHERE id = ?").bind(now, by, id),
  ]);
  return getCycle(env, id);
}

export async function endCycle(env, id, by) {
  await ensureSchema(env);
  await env.DB.prepare("UPDATE track_cycles SET status = 'ended', updated_at = ?, updated_by = ? WHERE id = ?").bind(new Date().toISOString(), by, id).run();
  return getCycle(env, id);
}

// How many members have logged anything in this cycle (the editor warns before renaming exercises of a running cycle)
export async function cycleLogCount(env, id) {
  await ensureSchema(env);
  const r = await env.DB.prepare('SELECT COUNT(DISTINCT pid) AS n FROM track_logs WHERE cycle_id = ?').bind(id).first();
  return (r && r.n) || 0;
}

// ---------- logs ----------

// Every set a member logged in a cycle, compact: [[week, wkey, ekey, set, weight|null, reps|null], ...]
export async function logsFor(env, pid, cycleId) {
  await ensureSchema(env);
  const { results } = await env.DB.prepare(
    'SELECT week, wkey, ekey, set_no, weight, reps FROM track_logs WHERE pid = ? AND cycle_id = ? ORDER BY week, wkey, ekey, set_no'
  ).bind(pid, cycleId).all();
  return (results || []).map((r) => [r.week, r.wkey, r.ekey, r.set_no, r.weight, r.reps]);
}

export const num = (v, max, decimals) => {
  if (v === null || v === undefined || v === '') return null;
  const x = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.'));
  if (!Number.isFinite(x) || x < 0 || x > max) return NaN;
  const f = Math.pow(10, decimals);
  return Math.round(x * f) / f;
};

// entries: [{ week, w, e, set, weight, reps }]. Checks each against the cycle's programme and week, then saves them
// (a set with neither kilos nor reps is removed). -> { saved } or { error }
export async function saveLogs(env, pid, cycle, plan, entries, today = dohaToday()) {
  if (!Array.isArray(entries) || !entries.length || entries.length > 80) return { error: 'Nothing to save.' };
  if (cycle.status !== 'active') return { error: 'This cycle has ended, so it can no longer be changed.' };
  const clock = cycleClock(cycle.start, cycle.weeks, today);
  if (clock.state === 'upcoming') return { error: 'This cycle has not started yet.' };
  const maxWeek = Math.min(clock.week, cycle.weeks);
  const now = new Date().toISOString();
  const stmts = [];
  for (const e of entries) {
    if (!e || typeof e !== 'object') return { error: 'Bad entry.' };
    const week = e.week, set = e.set;
    if (!Number.isInteger(week) || week < 1 || week > maxWeek) return { error: week > maxWeek ? 'You cannot log a week that has not started yet.' : 'Bad week.' };
    const w = plan.workouts.find((x) => x.key === e.w);
    const ex = w && w.exercises.find((x) => x.key === e.e);
    if (!ex) return { error: 'That exercise is not in the programme (it may have just been changed). Reload the page.' };
    if (!Number.isInteger(set) || set < 1 || set > MAX_SETS) return { error: 'Bad set.' };
    const weight = num(e.weight, 1000, 1), reps = num(e.reps, 500, 0);
    if (Number.isNaN(weight) || Number.isNaN(reps)) return { error: 'Check the numbers: kilos 0-1000, reps 0-500.' };
    if (weight === null && reps === null) {
      stmts.push(env.DB.prepare('DELETE FROM track_logs WHERE pid = ? AND cycle_id = ? AND week = ? AND wkey = ? AND ekey = ? AND set_no = ?').bind(pid, cycle.id, week, e.w, e.e, set));
    } else {
      stmts.push(env.DB.prepare(
        `INSERT INTO track_logs (pid, cycle_id, week, wkey, ekey, set_no, weight, reps, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(pid, cycle_id, week, wkey, ekey, set_no) DO UPDATE SET weight = excluded.weight, reps = excluded.reps, updated_at = excluded.updated_at`
      ).bind(pid, cycle.id, week, e.w, e.e, set, weight, reps, now));
    }
  }
  await ensureSchema(env);
  await env.DB.batch(stmts);
  return { saved: stmts.length };
}

// What the coach sees about a member: how much they logged in the running cycle
export async function logSummary(env, pid, cycleId) {
  await ensureSchema(env);
  const r = await env.DB.prepare(
    'SELECT COUNT(*) AS sets, COUNT(DISTINCT week || wkey) AS sessions, MAX(updated_at) AS last FROM track_logs WHERE pid = ? AND cycle_id = ?'
  ).bind(pid, cycleId).first();
  return { sets: (r && r.sets) || 0, sessions: (r && r.sessions) || 0, last: (r && r.last) || null };
}

// ---------- goal ----------

export async function getMember(env, pid) {
  await ensureSchema(env);
  return env.DB.prepare('SELECT pid, goal FROM you_members WHERE pid = ?').bind(pid).first();
}

export async function setGoal(env, pid, goal) {
  await ensureSchema(env);
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO you_members (pid, goal, created_at, last_seen) VALUES (?, ?, ?, ?)
     ON CONFLICT(pid) DO UPDATE SET goal = excluded.goal, last_seen = excluded.last_seen`
  ).bind(pid, String(goal || '').slice(0, 40), now, now).run();
}

export async function touchMember(env, pid) {
  await ensureSchema(env);
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO you_members (pid, goal, created_at, last_seen) VALUES (?, '', ?, ?) ON CONFLICT(pid) DO UPDATE SET last_seen = excluded.last_seen`
  ).bind(pid, now, now).run();
}

// ---------- body scans ----------

export const EVALS = ['under', 'normal', 'slightly_over', 'over'];

const scanRow = (r) => ({
  id: r.id, date: r.scan_date, source: r.source || 'coach', weight: r.weight, fatPct: r.fat_pct, fatMass: r.fat_mass, muscle: r.muscle,
  bmi: r.bmi, visceral: r.visceral, score: r.score, heightCm: r.height_cm, evalPbf: r.eval_pbf || null, evalBmi: r.eval_bmi || null,
  note: r.note || '', by: r.by_name || '',
});

// Newest first. `withBy` = the coach view (names who typed it in).
export async function scansFor(env, pid, withBy) {
  await ensureSchema(env);
  const { results } = await env.DB.prepare(
    'SELECT * FROM track_scans WHERE pid = ? AND deleted_at IS NULL ORDER BY scan_date DESC, id DESC LIMIT 60'
  ).bind(pid).all();
  return (results || []).map((r) => { const s = scanRow(r); if (!withBy) delete s.by; return s; });
}

// source 'coach' (typed by a coach, byEmail/byName say who) or 'member' (checked and saved by the member). -> { id } or { error }
export async function addScan(env, { pid, source, date, weight, fatPct, fatMass, muscle, bmi, visceral, score, heightCm, evalPbf, evalBmi, note, byEmail, byName }) {
  if (!isDate(date)) return { error: 'Pick the scan date.' };
  if (date > addDays(dohaToday(), 1)) return { error: 'The scan date cannot be in the future.' };
  if (date < addDays(dohaToday(), -800)) return { error: 'That scan date is too long ago.' };
  const v = {
    weight: num(weight, 400, 1), fatPct: num(fatPct, 80, 1), fatMass: num(fatMass, 250, 1), muscle: num(muscle, 200, 1),
    bmi: num(bmi, 90, 1), visceral: num(visceral, 100, 0), score: num(score, 200, 0), heightCm: num(heightCm, 260, 0),
  };
  if (Object.values(v).some((x) => Number.isNaN(x))) return { error: 'Check the numbers.' };
  // at least one of the headline results
  if ([v.weight, v.fatPct, v.muscle, v.fatMass, v.bmi, v.visceral, v.score].every((x) => x === null)) return { error: 'Type at least one result.' };
  const ep = EVALS.includes(evalPbf) ? evalPbf : null, eb = EVALS.includes(evalBmi) ? evalBmi : null;
  await ensureSchema(env);
  const src = source === 'member' ? 'member' : 'coach';
  // the same printout saved twice
  const dup = await env.DB.prepare(
    'SELECT id FROM track_scans WHERE pid = ? AND scan_date = ? AND source = ? AND deleted_at IS NULL AND IFNULL(weight, -1) = IFNULL(?, -1) AND IFNULL(fat_pct, -1) = IFNULL(?, -1)'
  ).bind(pid, date, src, v.weight, v.fatPct).first();
  if (dup) return { error: 'That result is already saved.' };
  const r = await env.DB.prepare(
    `INSERT INTO track_scans (pid, scan_date, source, weight, fat_pct, fat_mass, muscle, bmi, visceral, score, height_cm, eval_pbf, eval_bmi, note, by_email, by_name, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(pid, date, src, v.weight, v.fatPct, v.fatMass, v.muscle, v.bmi, v.visceral, v.score, v.heightCm, ep, eb, clean(note, 200), byEmail || '', clean(byName, 80), new Date().toISOString()).run();
  return { id: r.meta.last_row_id };
}

// A coach can hide any result; `onlyMember` = the member hiding one of their own (only ones they saved themselves)
export async function deleteScan(env, pid, id, by, onlyMember) {
  await ensureSchema(env);
  const r = await env.DB.prepare(
    `UPDATE track_scans SET deleted_at = ?, deleted_by = ? WHERE id = ? AND pid = ? AND deleted_at IS NULL${onlyMember ? " AND source = 'member'" : ''}`
  ).bind(new Date().toISOString(), by, id, pid).run();
  return !!(r && r.meta && r.meta.changes);
}

// What to suggest as a starting goal, from the member's latest InBody result, using the printout's OWN evaluations
// (the "Normal / Over" boxes), not thresholds of ours. -> { key, label, why } or null. The member can ignore it.
export function suggestGoal(scans, goals) {
  const latest = (scans || []).slice().sort((a, b) => (b.date + String(b.id)).localeCompare(a.date + String(a.id)))[0];
  if (!latest) return null;
  const pick = (f) => (goals || []).find((g) => g.for === f);
  if (latest.evalPbf === 'over' || latest.evalPbf === 'slightly_over') {
    const g = pick('fat');
    if (g) return { key: g.key, label: g.label, why: 'Your InBody printout shows body fat above the normal range.' };
  }
  if (latest.evalBmi === 'under') {
    const g = pick('muscle');
    if (g) return { key: g.key, label: g.label, why: 'Your InBody printout shows a BMI below the normal range.' };
  }
  return null;
}

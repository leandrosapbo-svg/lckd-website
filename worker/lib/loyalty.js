// The LCKD loyalty card.
//
//   Every class attended and every paid membership counts, also those from before the card existed (the sync add-on reads
//   the past classes too).
//   Who sees it: until the owner presses "Go live" (admin > Loyalty) ONLY THE OWNER does (the staff pages, Google sign-in);
//   after that every signed-in coach does. Members never see it: LCKD Track shows nothing while TRACK_SHOWS_LOYALTY in
//   routes/you.js is false. The owner can hide it again; nothing earned or handed out is lost.
//
//   Visit card      one stamp per class attended (two in a double-stamp class).  5 = free protein shake, 10 = free PT session.
//   Membership card  one stamp per PAID membership month (a 3-month plan = 3).    6 = 10 free classes to give to friends,
//                                                                               10 = one month free.
//   Both cards start again after 10, and nothing already earned is lost.
//   Double stamps    in each studio week (Sunday to Saturday) the 3 class times that had the fewest bookings the week
//                    before count twice, Sunday to Thursday (Friday and Saturday have their own timetable). They start the
//                    moment the card first goes live: classes before that count once.
//   We saved your spot  someone with 3 or more classes who has not come for 10 days and has nothing booked is listed for a
//                    coach, who sends the note on WhatsApp.
//
// The sync add-on tells us who attended what (from the day snapshots and the student profiles) and who bought which
// membership (the G8TS membership export). Stored in D1: loy_visits, loy_months, loy_doubles, loy_given (tables in
// lib/coaches.js). A reward that is taken back only gets undone_at: rows are never removed from loy_given.

import { ensureSchema, normEmail } from './coaches.js';
import { addDays, dohaToday } from './data.js';
import { validPid } from './comments.js';

export const CARD = 10;
export const SHAKE_AT = 5, PT_AT = 10;           // visit card
export const CLASSES_AT = 6, MONTH_AT = 10;      // membership card
export const GIFT_CLASSES = 10;                  // free classes for friends, handed out one at a time
export const DOUBLE_TIMES = 3;
export const AWAY_DAYS = 10;
export const AWAY_MAX_DAYS = 60;                 // after two months away they drop off the list
export const REGULAR_VISITS = 3;                 // classes before somebody counts as a regular
export const REWARDS = ['shake', 'pt', 'class', 'month'];

const dowOf = (date) => new Date(date + 'T00:00:00Z').getUTCDay(); // 0 = Sunday
export const weekStart = (date) => addDays(date, -dowOf(date));
export const isWeekday = (date) => dowOf(date) <= 4;               // Sunday to Thursday
const dohaStamp = (iso) => new Date(Date.parse(iso) + 3 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' '); // Doha is UTC+3 all year
const dohaDay = (iso) => dohaStamp(iso).slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);

// "LCKD FOUNDING 3 MONTHS" -> 3, "LCKD IN FOR 1 MONTH" -> 1, "1 Month Friends" -> 1, "LCKD FOUNDING 1 YEAR" -> 12; unknown -> 0
export function monthsOf(plan) {
  const s = String(plan || '');
  let m = s.match(/(\d{1,2})[\s-]*months?\b/i);
  if (m) return +m[1] <= 36 ? +m[1] : 0;
  m = s.match(/(\d)[\s-]*years?\b/i);
  if (m) return 12 * +m[1];
  return /\b(annual|yearly)\b/i.test(s) ? 12 : 0;
}

// ---------- the rules ----------

// how many times a total has passed the mark `at` on cards of CARD stamps (at = 5: passed at 5, 15, 25 ...)
export const passed = (total, at) => Math.floor((total + CARD - at) / CARD);

function side(total, first, firstAt, second, secondAt) {
  const pos = total % CARD;
  const next = pos < firstAt ? { reward: first, at: firstAt } : { reward: second, at: secondAt };
  return { total, card: Math.floor(total / CARD) + 1, pos, next: { ...next, togo: next.at - pos } };
}

// stamps = visit stamps, months = paid months, given = { shake: n, pt: n, class: n, month: n } handed out already
export function summarise(stamps, months, given = {}) {
  const earned = {
    shake: passed(stamps, SHAKE_AT),
    pt: passed(stamps, PT_AT),
    class: passed(months, CLASSES_AT) * GIFT_CLASSES,
    month: passed(months, MONTH_AT),
  };
  const rewards = {};
  REWARDS.forEach((k) => { const g = given[k] || 0; rewards[k] = { earned: earned[k], given: g, owed: Math.max(0, earned[k] - g) }; });
  return {
    visit: side(stamps, 'shake', SHAKE_AT, 'pt', PT_AT),
    member: side(months, 'class', CLASSES_AT, 'month', MONTH_AT),
    rewards,
  };
}

export const anyOwed = (rewards) => REWARDS.some((k) => rewards[k].owed > 0);

// visits [{day,time}], doubles Set of 'weekStart|time', from = 'YYYY-MM-DD HH:MM' the double stamps started (null = they
// have not) -> { visits, doubled, stamps }
export function countStamps(visits, doubles, from) {
  let doubled = 0;
  visits.forEach((v) => { if (from && v.day + ' ' + v.time >= from && isWeekday(v.day) && doubles.has(weekStart(v.day) + '|' + v.time)) doubled++; });
  return { visits: visits.length, doubled, stamps: visits.length + doubled };
}

// The quietest class times, from the day snapshots of one week (Sunday to Thursday). A time must have run at least twice,
// and there must be more times than we pick, otherwise "quietest" means nothing. -> ['07:00', '10:30', '14:30'] or []
export function quietTimes(days) {
  const t = new Map();
  (days || []).forEach((d) => {
    if (!d || !Array.isArray(d.classes) || !isWeekday(d.date)) return;
    d.classes.forEach((c) => {
      const booked = (c.students || []).filter((s) => s.status === 'enrolled' || s.status === 'completed').length;
      const x = t.get(c.time) || { time: c.time, sum: 0, n: 0 };
      x.sum += booked; x.n++;
      t.set(c.time, x);
    });
  });
  const list = [...t.values()].filter((x) => x.n >= 2);
  if (list.length <= DOUBLE_TIMES) return [];
  return list.sort((a, b) => a.sum / a.n - b.sum / b.n || a.time.localeCompare(b.time)).slice(0, DOUBLE_TIMES).map((x) => x.time).sort();
}

// Which class to offer someone who has been away: their usual weekday and time if it runs in the coming week, else the
// same time on another day, else the same weekday at the nearest time. Ladies-only classes are only offered to women.
//   visits [{day,time}] theirs;  upcoming [{date,time,kind}] the classes of the next days (tomorrow onwards)
export function suggestClass(visits, upcoming, gender) {
  if (!visits.length) return null;
  const count = new Map();
  visits.forEach((v) => {
    const k = dowOf(v.day) + '|' + v.time;
    const x = count.get(k) || { dow: dowOf(v.day), time: v.time, n: 0, last: '' };
    x.n++; if (v.day > x.last) x.last = v.day;
    count.set(k, x);
  });
  const usual = [...count.values()].sort((a, b) => b.n - a.n || b.last.localeCompare(a.last))[0];
  const open = (upcoming || []).filter((c) => gender === 'F' || c.kind !== 'Ladies only')
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const mins = (s) => +s.slice(0, 2) * 60 + +s.slice(3);
  const pick = open.find((c) => dowOf(c.date) === usual.dow && c.time === usual.time)
    || open.find((c) => c.time === usual.time)
    || open.filter((c) => dowOf(c.date) === usual.dow).sort((a, b) => Math.abs(mins(a.time) - mins(usual.time)) - Math.abs(mins(b.time) - mins(usual.time)))[0];
  return pick ? { date: pick.date, time: pick.time } : null;
}

// ---------- saving what the sync tells us ----------

const CHUNK = 2000;
const J = (k) => "json_extract(value, '$." + k + "')";

async function inChunks(env, sql, rows) {
  for (let i = 0; i < rows.length; i += CHUNK) await env.DB.prepare(sql).bind(JSON.stringify(rows.slice(i, i + CHUNK))).run();
}

// list: [{ pid, done: [{day,time}], gone: [{day,time}] }]   gone = no-show or cancelled (takes back an earlier "attended")
export async function saveVisits(env, list, today = dohaToday()) {
  const add = [], del = [];
  const ok = (v) => v && /^\d{4}-\d{2}-\d{2}$/.test(v.day) && /^\d{2}:\d{2}$/.test(v.time) && v.day <= today;
  (list || []).forEach((m) => {
    if (!validPid(m.pid)) return;
    const done = (m.done || []).filter(ok);
    const keep = new Set(done.map((v) => v.day + v.time));
    done.forEach((v) => add.push({ p: m.pid, d: v.day, t: v.time }));
    (m.gone || []).filter(ok).forEach((v) => { if (!keep.has(v.day + v.time)) del.push({ p: m.pid, d: v.day, t: v.time }); });
  });
  if (!add.length && !del.length) return 0;
  await ensureSchema(env);
  await inChunks(env, `DELETE FROM loy_visits WHERE (pid, day, time) IN (SELECT ${J('p')}, ${J('d')}, ${J('t')} FROM json_each(?))`, del);
  await inChunks(env, `INSERT OR IGNORE INTO loy_visits (pid, day, time) SELECT ${J('p')}, ${J('d')}, ${J('t')} FROM json_each(?)`, add);
  return add.length;
}

// The whole list of paid membership purchases, as the G8TS export has it now: it replaces what we had.
// list: [{ pid, mid, bought, plan }] (paid ones only). An empty list never wipes anything (that would be a broken export).
export async function saveMemberships(env, list) {
  const rows = [], unknown = [];
  (list || []).forEach((m) => {
    if (!validPid(m.pid) || !m.mid || !/^\d{4}-\d{2}-\d{2}$/.test(m.bought)) return;
    const months = monthsOf(m.plan);
    if (!months) { unknown.push(m.plan); return; }
    rows.push({ i: m.mid, p: m.pid, b: m.bought, n: months, l: m.plan });
  });
  if (!rows.length) return { saved: 0, unknown: [...new Set(unknown)] };
  await ensureSchema(env);
  const stmts = [env.DB.prepare('DELETE FROM loy_months')];
  for (let i = 0; i < rows.length; i += CHUNK) {
    stmts.push(env.DB.prepare(`INSERT OR REPLACE INTO loy_months (mid, pid, bought, months, plan) SELECT ${J('i')}, ${J('p')}, ${J('b')}, ${J('n')}, ${J('l')} FROM json_each(?)`).bind(JSON.stringify(rows.slice(i, i + CHUNK))));
  }
  await env.DB.batch(stmts); // all or nothing
  return { saved: rows.length, unknown: [...new Set(unknown)] };
}

// This week's double-stamp times. Worked out once, from the week before, and then kept (so a stamp never changes later).
// Costs one query, plus 5 storage reads and a write the first time in a week.
export async function ensureDoubles(env, today = dohaToday()) {
  await ensureSchema(env);
  const week = weekStart(today);
  const { results } = await env.DB.prepare('SELECT time FROM loy_doubles WHERE week = ? ORDER BY time').bind(week).all();
  if (results && results.length) return { week, times: results.map((r) => r.time).filter(Boolean) };
  if (!env.BOOKINGS) return { week, times: [] };
  const dates = [-7, -6, -5, -4, -3].map((n) => addDays(week, n));
  const days = (await Promise.all(dates.map((d) => env.BOOKINGS.get('day:' + d, 'json')))).filter(Boolean);
  if (days.length < 3) return { week, times: [] }; // not enough to go on yet: try again next time
  const times = quietTimes(days);
  // the row with an empty time only says "this week has been worked out"
  await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO loy_doubles (week, time) SELECT ?1, value FROM json_each(?2) WHERE NOT EXISTS (SELECT 1 FROM loy_doubles WHERE week = ?1 AND time = '')").bind(week, JSON.stringify(times)),
    env.DB.prepare("INSERT OR IGNORE INTO loy_doubles (week, time) VALUES (?, '')").bind(week),
  ]);
  return { week, times };
}

// ---------- who sees it ----------

const whoName = (r) => r.by_name || String(r.by_email || '').split('@')[0];

// -> { live, since, day, time, by }. live = coaches see it (the owner always does; members never do, LCKD Track shows nothing). since = 'YYYY-MM-DD HH:MM'
// (Doha) it first went live, which is when the double stamps started; null if it never has.
export async function getLive(env) {
  await ensureSchema(env);
  const r = await env.DB.prepare('SELECT first_at, hidden_at, by_email, by_name FROM loy_live WHERE id = 1').first();
  if (!r) return { live: false, since: null, day: null, time: null, by: null };
  const since = dohaStamp(r.first_at);
  return { live: !r.hidden_at, since, day: since.slice(0, 10), time: since.slice(11), by: whoName(r) };
}

// Shows the card to coaches. The first time also starts the double stamps.
export async function goLive(env, { byEmail, byName }, now = new Date()) {
  await ensureSchema(env);
  await env.DB.prepare('INSERT INTO loy_live (id, first_at, by_email, by_name) VALUES (1, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET hidden_at = NULL')
    .bind(now.toISOString(), normEmail(byEmail), String(byName || '').slice(0, 80)).run();
}

// Back to owner-only. Nothing earned or handed out is lost.
export async function hideCard(env, now = new Date()) {
  await ensureSchema(env);
  await env.DB.prepare('UPDATE loy_live SET hidden_at = ? WHERE id = 1 AND hidden_at IS NULL').bind(now.toISOString()).run();
}

// ---------- reading ----------

// What has been counted so far, so the owner can see that the past classes have arrived.
export async function totals(env) {
  await ensureSchema(env);
  const [v, m] = await env.DB.batch([
    env.DB.prepare('SELECT COUNT(*) AS classes, COUNT(DISTINCT pid) AS members, MIN(day) AS first FROM loy_visits'),
    env.DB.prepare('SELECT COUNT(*) AS purchases FROM loy_months'),
  ]);
  const a = (v.results || [])[0] || {}, b = (m.results || [])[0] || {};
  return { classes: a.classes || 0, members: a.members || 0, first: a.first || null, purchases: b.purchases || 0 };
}

// One member's card.   state = getLive(), when the caller has it already
export async function memberCard(env, pid, today = dohaToday(), state) {
  const st = state || (await getLive(env));
  const doubles = await ensureDoubles(env, today);
  const [v, d, m, g] = await env.DB.batch([
    env.DB.prepare('SELECT day, time FROM loy_visits WHERE pid = ? AND day <= ? ORDER BY day, time').bind(pid, today),
    env.DB.prepare("SELECT week, time FROM loy_doubles WHERE week >= ? AND time <> ''").bind(weekStart(st.day || today)),
    env.DB.prepare('SELECT bought, months, plan FROM loy_months WHERE pid = ? ORDER BY bought, mid').bind(pid),
    env.DB.prepare('SELECT id, reward, by_email, by_name, created_at FROM loy_given WHERE pid = ? AND undone_at IS NULL ORDER BY id DESC').bind(pid),
  ]);
  const visits = v.results || [], plans = m.results || [], rows = g.results || [];
  const count = countStamps(visits, new Set((d.results || []).map((r) => r.week + '|' + r.time)), st.since);
  const months = plans.reduce((a, p) => a + p.months, 0);
  const given = {};
  rows.forEach((r) => { given[r.reward] = (given[r.reward] || 0) + 1; });
  return {
    active: true, live: st.live, doublesFrom: st.day, first: visits.length ? visits[0].day : null, today, doubles,
    visits: count.visits, doubled: count.doubled,
    ...summarise(count.stamps, months, given),
    plans,
    given: rows.filter((r) => REWARDS.includes(r.reward)).slice(0, 40).map((r) => ({ id: r.id, reward: r.reward, day: dohaDay(r.created_at), by: whoName(r), email: r.by_email })),
  };
}

// Everyone who has a reward waiting. -> [{ pid, rewards }]
export async function owedList(env, today = dohaToday(), state) {
  const st = state || (await getLive(env));
  const [v, m, g] = await env.DB.batch([
    env.DB.prepare(
      `SELECT v.pid AS pid, COUNT(*) + COUNT(d.time) AS stamps FROM loy_visits v
       LEFT JOIN loy_doubles d ON d.week = date(v.day, '-' || strftime('%w', v.day) || ' days') AND d.time = v.time AND strftime('%w', v.day) IN ('0','1','2','3','4') AND v.day || ' ' || v.time >= ?
       WHERE v.day <= ? GROUP BY v.pid`
    ).bind(st.since || '9999', today), // '9999': the double stamps have not started, so nothing counts double
    env.DB.prepare('SELECT pid, SUM(months) AS months FROM loy_months GROUP BY pid'),
    env.DB.prepare('SELECT pid, reward, COUNT(*) AS n FROM loy_given WHERE undone_at IS NULL GROUP BY pid, reward'),
  ]);
  const all = new Map();
  const of = (pid) => all.get(pid) || all.set(pid, { stamps: 0, months: 0, given: {} }).get(pid);
  (v.results || []).forEach((r) => { of(r.pid).stamps = r.stamps; });
  (m.results || []).forEach((r) => { of(r.pid).months = r.months; });
  (g.results || []).forEach((r) => { of(r.pid).given[r.reward] = r.n; });
  const out = [];
  all.forEach((x, pid) => {
    const s = summarise(x.stamps, x.months, x.given);
    if (anyOwed(s.rewards)) out.push({ pid, rewards: s.rewards });
  });
  return out;
}

// Regulars who have been away 10 days or more. -> [{ pid, lastDay, days, visits, sent: null | { id, day, by }, history: [{day,time}] }]
export async function awayList(env, today = dohaToday()) {
  await ensureSchema(env);
  const { results } = await env.DB.prepare(
    'SELECT pid, COUNT(*) AS n, MAX(day) AS last FROM loy_visits WHERE day <= ? GROUP BY pid HAVING n >= ? AND last <= ? AND last >= ? ORDER BY last DESC LIMIT 200'
  ).bind(today, REGULAR_VISITS, addDays(today, -AWAY_DAYS), addDays(today, -AWAY_MAX_DAYS)).all();
  const list = results || [];
  if (!list.length) return [];
  const pids = JSON.stringify(list.map((r) => r.pid));
  const [notes, hist] = await env.DB.batch([
    env.DB.prepare("SELECT id, pid, by_email, by_name, created_at FROM loy_given WHERE reward = 'note' AND undone_at IS NULL AND pid IN (SELECT value FROM json_each(?)) ORDER BY id").bind(pids),
    env.DB.prepare('SELECT pid, day, time FROM loy_visits WHERE pid IN (SELECT value FROM json_each(?)) AND day >= ? AND day <= ?').bind(pids, addDays(today, -150), today),
  ]);
  const sent = {}, rows = {};
  (notes.results || []).forEach((r) => { sent[r.pid] = { id: r.id, day: dohaDay(r.created_at), by: whoName(r), email: r.by_email }; });
  (hist.results || []).forEach((r) => (rows[r.pid] = rows[r.pid] || []).push({ day: r.day, time: r.time }));
  return list.map((r) => ({
    pid: r.pid, lastDay: r.last, days: daysBetween(r.last, today), visits: r.n,
    // one note per absence: a note from before their last class does not count any more
    sent: sent[r.pid] && sent[r.pid].day > r.last ? sent[r.pid] : null,
    history: rows[r.pid] || [],
  }));
}

// The latest rewards handed out, newest first (so a wrong tap can be taken back). -> [{ id, pid, reward, day, by, email }]
export async function recentGiven(env, limit = 10) {
  await ensureSchema(env);
  const { results } = await env.DB.prepare(
    "SELECT id, pid, reward, by_email, by_name, created_at FROM loy_given WHERE reward <> 'note' AND undone_at IS NULL ORDER BY id DESC LIMIT ?"
  ).bind(limit).all();
  return (results || []).map((r) => ({ id: r.id, pid: r.pid, reward: r.reward, day: dohaDay(r.created_at), by: whoName(r), email: r.by_email }));
}

// ---------- handing out ----------

// Records a reward as handed out (only while one is really waiting), or a "we saved your spot" note as sent.
// -> true if a row was added
export async function give(env, { pid, reward, byEmail, byName }, today = dohaToday()) {
  if (!validPid(pid)) return false;
  await ensureSchema(env);
  const now = new Date().toISOString();
  const row = [pid, reward, normEmail(byEmail), String(byName || '').slice(0, 80), now];
  if (reward === 'note') {
    const r = await env.DB.prepare(
      `INSERT INTO loy_given (pid, reward, by_email, by_name, created_at) SELECT ?, ?, ?, ?, ?
       WHERE NOT EXISTS (SELECT 1 FROM loy_given WHERE pid = ? AND reward = 'note' AND undone_at IS NULL AND created_at > ?)`
    ).bind(...row, pid, new Date(Date.parse(today + 'T00:00:00Z') - 3 * 3600 * 1000).toISOString()).run(); // once per Doha day
    return !!(r && r.meta && r.meta.changes);
  }
  if (!REWARDS.includes(reward)) return false;
  const card = await memberCard(env, pid, today);
  const earned = card.rewards[reward].earned;
  // counted again inside the insert, so two coaches tapping at once cannot hand out the same reward twice
  const r = await env.DB.prepare(
    `INSERT INTO loy_given (pid, reward, by_email, by_name, created_at) SELECT ?, ?, ?, ?, ?
     WHERE (SELECT COUNT(*) FROM loy_given WHERE pid = ? AND reward = ? AND undone_at IS NULL) < ?`
  ).bind(...row, pid, reward, earned).run();
  return !!(r && r.meta && r.meta.changes);
}

// Takes back a "given" (or "note sent"): the coach who recorded it, or the owner. -> the pid, or null
export async function undoGiven(env, { id, byEmail, isOwner }) {
  if (!Number.isInteger(id)) return null;
  await ensureSchema(env);
  const row = await env.DB.prepare('SELECT pid, by_email FROM loy_given WHERE id = ? AND undone_at IS NULL').bind(id).first();
  if (!row || (!isOwner && normEmail(row.by_email) !== normEmail(byEmail))) return null;
  await env.DB.prepare('UPDATE loy_given SET undone_at = ?, undone_by = ? WHERE id = ? AND undone_at IS NULL')
    .bind(new Date().toISOString(), normEmail(byEmail), id).run();
  return row.pid;
}

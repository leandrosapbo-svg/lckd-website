// The LCKD loyalty card.
//
//   It rewards PURCHASES, and only plans paid in FULL: the price on lckd.qa/prices, with no discount at all. A plan sold
//   cheaper (Friends, family, Qatar Airways, Cabin Crew, a promo code ...) or not paid for (ambassadors, free packs) does
//   not count. The one exception is the FOUNDING plans (the launch offer, sold at their own lower prices): the owner decided
//   on 2026-12-09 that they count as paid in full at whatever they were paid. Purchases from before the card existed count
//   too (the sync add-on sends the whole export).
//   There are three separate cards, never added together:
//
//     Paid months      every paid month is a stamp (a 3-month plan = 3).  3 = 1 week free, 6 = 2 weeks free, 10 = 3 weeks free.
//                      Then a new card starts.
//     10-class packs   every pack is a stamp.  3 = 5 free classes, 6 = 10 free classes.  Then a new card starts.
//     20-class packs   every pack is a stamp.  3 = 8 free classes, 6 = 12 free classes.  Then a new card starts.
//
//   Nothing earned is lost when a card starts again.
//   We saved your spot  someone with 3 or more classes who has not come for 10 days and has nothing booked is listed for a
//                    coach, who sends the note on WhatsApp.
//
//   Who sees it: until the owner presses "Go live" (admin > Loyalty) ONLY THE OWNER does (the staff pages, Google sign-in);
//   after that every signed-in coach does. Members never see it: LCKD Track shows nothing while TRACK_SHOWS_LOYALTY in
//   routes/you.js is false. The owner can hide it again; nothing earned or handed out is lost.
//
// The sync add-on tells us who attended what (from the day snapshots and the student profiles) and who bought which
// membership and class pack, and for how much (the G8TS UserMembershipPack and UserClassPack exports). Stored in D1:
// loy_visits, loy_buys, loy_given (tables in lib/coaches.js). A reward that is taken back only gets undone_at: rows are
// never removed from loy_given. (The older tables loy_months and loy_doubles are no longer used and are left alone.)

import { ensureSchema, normEmail } from './coaches.js';
import { addDays, dohaToday } from './data.js';
import { validPid } from './comments.js';

// What each plan costs when nobody gets a discount: the prices on lckd.qa/prices. A purchase counts only when it was paid at
// exactly this price (FOUNDING plans are the exception, see whyNot). If the price list changes, change it here too
// (purchases made at an older price stop counting).
export const LIST_PRICE = { month: { 1: 1200, 3: 3300, 6: 6000, 12: 11000 }, p10: 800, p20: 1500 };

// The cards. A card has `cycle` stamps, and every `at` is a stamp that earns a reward. The key of a reward is what is
// stored in loy_given, so never rename one.
export const LADDERS = {
  month: {
    title: 'Paid months', unit: 'month', cycle: 10,
    steps: [
      { key: 'm3', at: 3, label: '1 week free', why: '3 paid months' },
      { key: 'm6', at: 6, label: '2 weeks free', why: '6 paid months' },
      { key: 'm10', at: 10, label: '3 weeks free', why: '10 paid months' },
    ],
  },
  p10: {
    title: '10-class packs', unit: 'pack', cycle: 6,
    steps: [
      { key: 'p10a', at: 3, label: '5 free classes', why: '3 packs of 10 classes' },
      { key: 'p10b', at: 6, label: '10 free classes', why: '6 packs of 10 classes' },
    ],
  },
  p20: {
    title: '20-class packs', unit: 'pack', cycle: 6,
    steps: [
      { key: 'p20a', at: 3, label: '8 free classes', why: '3 packs of 20 classes' },
      { key: 'p20b', at: 6, label: '12 free classes', why: '6 packs of 20 classes' },
    ],
  },
};
export const REWARDS = Object.values(LADDERS).flatMap((l) => l.steps.map((s) => s.key));
export const LABELS = Object.fromEntries(Object.values(LADDERS).flatMap((l) => l.steps.map((s) => [s.key, s.label])));

export const AWAY_DAYS = 10;
export const AWAY_MAX_DAYS = 60;                 // after two months away they drop off the list
export const REGULAR_VISITS = 3;                 // classes before somebody counts as a regular

const dowOf = (date) => new Date(date + 'T00:00:00Z').getUTCDay(); // 0 = Sunday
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

// Which card a purchase belongs to. source 'm' = a membership, 'p' = a class pack.
// -> { kind: 'month' | 'p10' | 'p20', n } (n = months, or 1 pack) or null when no card takes it (a 5-class pack, a drop-in ...)
export function classify(source, plan) {
  if (source === 'm') {
    const n = monthsOf(plan);
    return n ? { kind: 'month', n } : null;
  }
  const m = String(plan || '').match(/\b(\d{1,3})[\s-]*class[\s-]*pack/i);
  const size = m ? +m[1] : 0;
  return size === 10 ? { kind: 'p10', n: 1 } : size === 20 ? { kind: 'p20', n: 1 } : null;
}

// ---------- the rules ----------

const DISCOUNT_WORDS = /friend|family|airways|crew|ambassador|staff|trainer|employee|student|corporate|gift|free|promo|discount|%|\boff\b/i;
const FOUNDING = /\bfounding\b/i; // the launch plans: "LCKD FOUNDING 1 MONTH", "FOUNDING 20 CLASS PACK" ...

// Why a purchase does NOT count, in a few words for the coaches; '' when it counts.
// b = { kind, n, plan, amount }
export function whyNot(b) {
  const amount = Number(b && b.amount);
  if (!b || !(amount > 0)) return b && b.amount == null ? 'No price recorded' : 'Not paid for';
  if (DISCOUNT_WORDS.test(String(b.plan || ''))) return 'Discounted plan';
  if (FOUNDING.test(String(b.plan || ''))) return ''; // sold at its own price (850 or 960 a month, 2,500 / 2,700 for 3 months, 9,000 a year, 1,300 for 20 classes): paid is paid
  const list = b.kind === 'month' ? LIST_PRICE.month[b.n] : LIST_PRICE[b.kind];
  if (!list) return 'Not a plan with a reward';
  if (Math.abs(amount - list) >= 0.5) return 'Paid ' + Math.round(amount) + ', full price is ' + list;
  return '';
}
export const countsFull = (b) => !whyNot(b);

// The purchases of one member -> { totals: { month, p10, p20 }, plans: [what the coach sees] }
export function tally(buys) {
  const totals = { month: 0, p10: 0, p20: 0 }, plans = [];
  (buys || []).forEach((b) => {
    const note = whyNot(b);
    if (!note) totals[b.kind] += b.n;
    plans.push({ bought: b.bought, plan: b.plan, kind: b.kind, n: b.n, amount: b.amount == null ? null : Number(b.amount), counts: !note, note });
  });
  return { totals, plans };
}

// totals = { month, p10, p20 } (stamps counted), given = { m3: n, ... } handed out already
export function summarise(totals, given = {}) {
  const ladders = [], rewards = {};
  Object.entries(LADDERS).forEach(([key, L]) => {
    const total = totals[key] || 0, pos = total % L.cycle, cycles = Math.floor(total / L.cycle);
    L.steps.forEach((s) => {
      // reached once in every finished card, plus once more in the card that is running if it is past that stamp
      const earned = cycles + (pos >= s.at ? 1 : 0);
      const g = given[s.key] || 0;
      rewards[s.key] = { earned, given: g, owed: Math.max(0, earned - g), label: s.label, why: s.why, ladder: key };
    });
    const next = L.steps.find((s) => s.at > pos);
    ladders.push({ key, title: L.title, unit: L.unit, total, card: cycles + 1, pos, cycle: L.cycle, marks: L.steps.map((s) => s.at), next: { label: next.label, togo: next.at - pos } });
  });
  return { ladders, rewards };
}

export const anyOwed = (rewards) => REWARDS.some((k) => rewards[k].owed > 0);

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

// The whole list of PAID memberships ('m') or class packs ('p') as the G8TS export has it now: it replaces what we had of
// that source. An empty list never wipes anything (that would be a broken export).
// list: [{ pid, id, bought, plan, amount }]. -> { saved, unknown: [plan names we could not place on a card] }
export async function saveBuys(env, source, list) {
  const rows = [], unknown = [];
  const seen = new Set();
  (list || []).forEach((m) => {
    if (!validPid(m.pid) || !m.id || !/^\d{4}-\d{2}-\d{2}$/.test(m.bought)) return;
    const c = classify(source, m.plan);
    if (!c) { if (source === 'm') unknown.push(m.plan); return; }
    const bid = source + ':' + m.id;
    if (seen.has(bid)) return;
    seen.add(bid);
    const amount = m.amount == null || m.amount === '' ? NaN : Number(m.amount); // no price (an add-on from before prices were sent) stays empty, it is not 0
    rows.push({ i: bid, p: m.pid, b: m.bought, k: c.kind, n: c.n, l: m.plan, a: Number.isFinite(amount) ? amount : null });
  });
  if (!rows.length) return { saved: 0, unknown: [...new Set(unknown)] };
  await ensureSchema(env);
  const stmts = [env.DB.prepare('DELETE FROM loy_buys WHERE substr(bid, 1, 2) = ?').bind(source + ':')];
  for (let i = 0; i < rows.length; i += CHUNK) {
    stmts.push(env.DB.prepare(`INSERT OR REPLACE INTO loy_buys (bid, pid, bought, kind, n, plan, amount) SELECT ${J('i')}, ${J('p')}, ${J('b')}, ${J('k')}, ${J('n')}, ${J('l')}, ${J('a')} FROM json_each(?)`).bind(JSON.stringify(rows.slice(i, i + CHUNK))));
  }
  await env.DB.batch(stmts); // all or nothing
  return { saved: rows.length, unknown: [...new Set(unknown)] };
}

// ---------- who sees it ----------

const whoName = (r) => r.by_name || String(r.by_email || '').split('@')[0];

// -> { live, since, day, time, by }. live = coaches see it (the owner always does; members never do, LCKD Track shows nothing).
// since = 'YYYY-MM-DD HH:MM' (Doha) it first went live; null if it never has.
export async function getLive(env) {
  await ensureSchema(env);
  const r = await env.DB.prepare('SELECT first_at, hidden_at, by_email, by_name FROM loy_live WHERE id = 1').first();
  if (!r) return { live: false, since: null, day: null, time: null, by: null };
  const since = dohaStamp(r.first_at);
  return { live: !r.hidden_at, since, day: since.slice(0, 10), time: since.slice(11), by: whoName(r) };
}

// Shows the card to coaches.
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

// What has been counted so far, so the owner can see that the past classes and purchases have arrived.
export async function totals(env) {
  await ensureSchema(env);
  const [v, b] = await env.DB.batch([
    env.DB.prepare('SELECT COUNT(*) AS classes, COUNT(DISTINCT pid) AS members, MIN(day) AS first FROM loy_visits'),
    env.DB.prepare('SELECT kind, n, plan, amount FROM loy_buys'),
  ]);
  const a = (v.results || [])[0] || {}, rows = b.results || [];
  return { classes: a.classes || 0, members: a.members || 0, first: a.first || null, purchases: rows.length, counted: rows.filter(countsFull).length };
}

// One member's card.   state = getLive(), when the caller has it already
export async function memberCard(env, pid, today = dohaToday(), state) {
  const st = state || (await getLive(env));
  const [b, g] = await env.DB.batch([
    env.DB.prepare('SELECT bought, kind, n, plan, amount FROM loy_buys WHERE pid = ? AND bought <= ? ORDER BY bought, bid').bind(pid, today),
    env.DB.prepare('SELECT id, reward, by_email, by_name, created_at FROM loy_given WHERE pid = ? AND undone_at IS NULL ORDER BY id DESC').bind(pid),
  ]);
  const rows = g.results || [];
  const { totals: t, plans } = tally(b.results || []);
  const given = {};
  rows.forEach((r) => { given[r.reward] = (given[r.reward] || 0) + 1; });
  return {
    active: true, live: st.live, today, labels: LABELS,
    ...summarise(t, given),
    plans,
    given: rows.filter((r) => REWARDS.includes(r.reward)).slice(0, 40).map((r) => ({ id: r.id, reward: r.reward, day: dohaDay(r.created_at), by: whoName(r), email: r.by_email })),
  };
}

// Everyone who has a reward waiting. -> [{ pid, rewards }]
export async function owedList(env, today = dohaToday()) {
  await ensureSchema(env);
  const [b, g] = await env.DB.batch([
    env.DB.prepare('SELECT pid, bought, kind, n, plan, amount FROM loy_buys WHERE bought <= ? ORDER BY pid, bought, bid').bind(today),
    env.DB.prepare('SELECT pid, reward, COUNT(*) AS n FROM loy_given WHERE undone_at IS NULL GROUP BY pid, reward'),
  ]);
  const byPid = new Map(), given = new Map();
  (b.results || []).forEach((r) => { if (!byPid.has(r.pid)) byPid.set(r.pid, []); byPid.get(r.pid).push(r); });
  (g.results || []).forEach((r) => { if (!given.has(r.pid)) given.set(r.pid, {}); given.get(r.pid)[r.reward] = r.n; });
  const out = [];
  byPid.forEach((rows, pid) => {
    const { rewards } = summarise(tally(rows).totals, given.get(pid) || {});
    if (anyOwed(rewards)) out.push({ pid, rewards });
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
    'SELECT id, pid, reward, by_email, by_name, created_at FROM loy_given WHERE reward IN (SELECT value FROM json_each(?)) AND undone_at IS NULL ORDER BY id DESC LIMIT ?'
  ).bind(JSON.stringify(REWARDS), limit).all();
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

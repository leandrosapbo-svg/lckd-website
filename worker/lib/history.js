// A student's history with LCKD: merges what G8TS knows about them (their profile: every class booked,
// collected by the sync add-on) with what we saved ourselves from the daily snapshots, then summarises it.

export function normStatus(s) {
  const t = String(s || '').toLowerCase().replace(/[^a-z]/g, '');
  if (!t) return '';
  if (t.startsWith('complet')) return 'completed';
  if (t.includes('noshow')) return 'noshow';
  if (t.includes('cancel')) return 'cancelled';
  return 'booked';
}

// Two rows for the same class (same date and time) are ONE booking seen twice: cancelled and booked again, or the
// profile and our own snapshot both listing it. The status that says the most about whether they came wins, whatever
// order the rows come in: completed over noshow over booked over cancelled. (An unknown status ranks lowest.)
const RANK = { cancelled: 0, booked: 1, noshow: 2, completed: 3 };
const rank = (s) => (RANK[s] === undefined ? -1 : RANK[s]);

function joinRows(a, b) {
  const [win, lose] = rank(b.status) > rank(a.status) ? [b, a] : [a, b];
  const out = { ...win };
  // the snapshot knows how they booked and where they stood; the profile knows the final status
  if (!out.type && lose.type) out.type = lose.type;
  if (!out.zone && lose.zone) { out.zone = lose.zone; out.spot = lose.spot; }
  if (!out.status && lose.status) out.status = lose.status;
  if (!out.kind && lose.kind) out.kind = lose.kind;
  return out;
}

// profileRows: [{date,time,status,type,zone,spot}] from the G8TS profile (may be empty)
// savedRows:   same shape, found in our own day snapshots
export function mergeRows(profileRows, savedRows) {
  const map = new Map();
  [...(profileRows || []), ...(savedRows || [])].forEach((r) => {
    if (!r) return;
    const k = r.date + '|' + r.time;
    const have = map.get(k);
    map.set(k, have ? joinRows(have, r) : { ...r });
  });
  return [...map.values()].sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
}

// The sync add-on keeps only each member's newest 60 bookings (every status), but it counts their completed classes
// over the WHOLE G8TS history before cutting it, and sends that as profile.total (+ profile.first, the day of the
// first completed class). No total = an add-on that was not reloaded yet, or a history that was never cut.
//   rows    the merged rows (mergeRows)
//   profile the hist:<pid> record, or null
// -> { classes, hidden, first, known }
//    classes  completed classes: the larger of the true total and the rows we hold
//    hidden   completed classes older than every row we hold, merged rows included (their dates are not known, except
//             the very first). The n-th class overall is then the (n - hidden)-th completed row of the merged rows.
//    first    day of the first completed class when the add-on told us (only given for a cut history), else null
//    known    true when the add-on gave a total, so the count is the member's whole history
export function classTotals(rows, profile) {
  const counted = (rows || []).filter((r) => r && r.status === 'completed' && r.date).length;
  const total = profile && Number.isInteger(profile.total) && profile.total >= 0 ? profile.total : null;
  if (total === null) return { classes: counted, hidden: 0, first: null, known: false };
  // The profile's total counts everything up to the day it was read, and the profile itself holds only the newest rows.
  // Completed classes older than ALL of its rows are the cut-off ones, but our own daily snapshots may still hold some
  // of those (they reach back before the profile's oldest row once they have piled up for weeks): those are known, not
  // hidden, and are part of `rows` already. Counting only the profile's own rows would take them off twice.
  const held = new Set(); // completed slots the profile holds
  let oldest = '';        // its oldest row, any status: 'YYYY-MM-DD HH:MM' ('' = it holds no row)
  ((profile && profile.bookings) || []).forEach((b) => {
    if (!b || !b.date || !b.time) return;
    const at = b.date + ' ' + b.time;
    if (!oldest || at < oldest) oldest = at;
    if (b.status === 'completed') held.add(at);
  });
  const older = new Set(); // completed slots of the merged rows from before the profile's oldest row
  (rows || []).forEach((r) => {
    if (!r || r.status !== 'completed' || !r.date || !r.time) return;
    const at = r.date + ' ' + r.time;
    if (!oldest || at < oldest) older.add(at);
  });
  const first = /^\d{4}-\d{2}-\d{2}$/.test(String(profile.first || '')) ? profile.first : null;
  return { classes: Math.max(total, counted), hidden: Math.max(0, total - held.size - older.size), first, known: true };
}

// "First class ever" is a flag the sync copies from G8TS's own counter ("1 st class" on a booking). That counter does not
// count classes that were marked completed in bulk, so some members (ambassadors, staff) are flagged again and again
// although their own history is full of completed classes. A flag is only believed when the member's history (the
// hist:<pid> record: their newest bookings + the add-on's true first completed day) shows NO completed class before
// that booking. A member with no history record, with nothing completed yet, or whose first completed class is this very
// one keeps the flag; so does one we cannot tell about (an older add-on that sent no first day, and rows that stop later).
//   profile = the hist:<pid> record (or null)
// -> { rows: 'YYYY-MM-DD HH:MM' of their earliest completed stored row ('' = none), first: 'YYYY-MM-DD' ('' = not given) }
export function doneInfo(profile) {
  let rows = '';
  ((profile && profile.bookings) || []).forEach((b) => {
    if (!b || b.status !== 'completed' || !b.date || !b.time) return;
    const at = b.date + ' ' + b.time;
    if (!rows || at < rows) rows = at;
  });
  const first = profile && /^\d{4}-\d{2}-\d{2}$/.test(String(profile.first || '')) ? profile.first : '';
  return { rows, first };
}

// Did they complete a class BEFORE the class on `date` at `time` ('HH:MM')? (info = doneInfo(profile), or null = no history)
export function doneBefore(info, date, time) {
  if (!info) return false;
  if (info.rows && info.rows < date + ' ' + time) return true;
  return !!info.first && info.first < date; // an older class the add-on counted but no longer sends (same day = cannot tell: believed)
}

function top(counts, min) {
  let best = null;
  Object.keys(counts).forEach((k) => { if (counts[k] >= min && (best === null || counts[k] > counts[best])) best = k; });
  return best;
}

// life = classTotals(rows, profile): when the add-on told us the member's true totals, they replace what the (cut) rows show
export function summarize(rows, today, life) {
  const live = rows.filter((r) => r.status !== 'cancelled');
  const attended = live.filter((r) => r.status === 'completed');
  const dates = live.map((r) => r.date).sort();
  let first = dates[0] || null;
  if (life && life.first && (!first || life.first < first)) first = life.first; // older classes the rows no longer hold
  const attendedCount = life ? life.classes : attended.length;
  const lastVisit = attended.map((r) => r.date).sort().pop() || null;
  const weeks = first ? Math.max(1, (Date.parse(today) - Date.parse(first)) / (7 * 86400000)) : 1;

  const types = {}, zones = {}, times = {};
  live.forEach((r) => {
    if (r.type) types[r.type] = (types[r.type] || 0) + 1;
    if (r.zone) zones[r.zone] = (zones[r.zone] || 0) + 1;
    if (r.time) times[r.time] = (times[r.time] || 0) + 1;
  });

  return {
    firstClass: first,
    lastVisit,
    booked: live.length,
    attended: attendedCount,
    noShows: live.filter((r) => r.status === 'noshow').length,
    cancelled: rows.length - live.length,
    upcoming: live.filter((r) => r.status === 'booked' && r.date >= today).length,
    perWeek: attendedCount ? Math.round((attendedCount / weeks) * 10) / 10 : 0,
    types,
    favZone: top(zones, 1),
    usualTime: top(times, 2),
  };
}

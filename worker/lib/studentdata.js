// Loads everything we know about ONE student's class history: the G8TS profile (kept by the sync add-on under
// hist:<pid>) merged with what we saved ourselves from the daily snapshots. Shared by the student page's route and
// the studio TV route, so both always show the same numbers.
//
// Lookups per call: 1 history + (LOOK_BACK + LOOK_AHEAD + 1) days = 39. The free plan allows 50 per request, so a
// route may call this once (plus a few small lookups of its own), not in a loop.

import { dohaToday, addDays, demoHistoryRows, demoBirthday } from './data.js';
import { normStatus, mergeRows, classTotals } from './history.js';

export const LOOK_BACK = 30;  // days of our own saved snapshots to search
export const LOOK_AHEAD = 7;

// -> { source, profile, saved, gender, bdDays, bdAge, rows, life }
//    life   = classTotals(rows, profile): the class count to show (the add-on's true total when it sent one), see lib/history.js
//    bdDays = days they were booked on that were their birthday (the sync marks those bookings)
//    bdAge  = day -> the age they turned on it (0 = not known)
export async function loadStudent(env, pid, today = dohaToday()) {
  let profile = null, saved = [], source = 'live', gender = '';
  const bdDays = [];
  const bdAge = {};

  if (env.DEMO === '1') {
    source = 'sample';
    profile = { plan: [{ kind: 'membership', name: 'LCKD FOUNDING 1 MONTH', until: addDays(today, 12) }], bookings: demoHistoryRows(pid, today) };
    const demoBd = demoBirthday(pid, today);
    if (demoBd) { bdDays.push(demoBd.date); bdAge[demoBd.date] = demoBd.age; }
  } else {
    profile = await env.BOOKINGS.get('hist:' + pid, 'json');

    // what we saved ourselves from the daily snapshots
    const days = [];
    for (let n = -LOOK_BACK; n <= LOOK_AHEAD; n++) days.push(addDays(today, n));
    const found = [];
    for (let i = 0; i < days.length; i += 10) {
      const batch = await Promise.all(days.slice(i, i + 10).map((d) => env.BOOKINGS.get('day:' + d, 'json')));
      found.push(...batch);
    }
    found.forEach((day) => {
      if (!day) return;
      day.classes.forEach((c) => c.students.forEach((s) => {
        if (s.pid !== pid) return;
        saved.push({ date: day.date, time: c.time, kind: c.kind, type: s.type, zone: s.zone, spot: s.spot, status: normStatus(s.status) });
        if (s.gender === 'F' || s.gender === 'M') gender = s.gender; // days run oldest to newest, so the latest one wins
        if (s.bd) { bdDays.push(day.date); bdAge[day.date] = Number.isInteger(s.bd) ? s.bd : 0; }
      }));
    });
  }

  const rows = mergeRows(profile && profile.bookings, saved);
  return { source, profile, saved, gender, bdDays, bdAge, rows, life: classTotals(rows, profile) };
}

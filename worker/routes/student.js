// GET /api/admin/student?pid=...   (needs the login cookie)
// The history of one student: summary + their most recent classes.

import { readSession, json } from '../lib/auth.js';
import { dohaToday } from '../lib/data.js';
import { summarize } from '../lib/history.js';
import { loadStudent } from '../lib/studentdata.js';
import { achievementsFor, pickBirthday } from '../lib/achievements.js';
import { directoryEntry } from '../lib/directory.js';
import { phoneLabel, whatsappNumber } from '../lib/search.js';
import { hasDb } from '../lib/coaches.js';
import { lastTalk } from '../lib/talks.js';
import { weekMix } from '../lib/track.js';

// Lookups per request: 39 for the history (see lib/studentdata.js), plus 8 when the search list is not in memory yet
// (phone and gender come from it). The free plan allows 50.
const RECENT = 15;

export async function onRequestGet({ request, env }) {
  if (!(await readSession(request, env))) return json({ error: 'Please sign in.' }, 401);

  const pid = new URL(request.url).searchParams.get('pid') || '';
  if (!/^[A-Za-z0-9_-]{8,32}$/.test(pid)) return json({ error: 'Bad student.' }, 400);

  const today = dohaToday();
  if (env.DEMO !== '1' && !env.BOOKINGS) return json({ error: 'Bookings storage is not set up yet.' }, 503);
  const { source, profile, saved, gender: savedGender, bdDays, bdAge, rows, life } = await loadStudent(env, pid, today);
  let gender = savedGender;

  // The search list knows their phone number, and their gender when they were not booked lately (found through
  // the search box). It is kept in memory for a minute, so this is usually free. Never fails the request.
  let entry = null;
  try { entry = await directoryEntry(env, pid); } catch (e) { entry = null; }
  if (!gender && entry) gender = entry.gender || '';

  // The last time a coach ticked them on the "Talk to these" card. Never fails the request.
  let chat = null;
  try { if (hasDb(env)) chat = await lastTalk(env, pid); } catch (e) { chat = null; }

  const summary = summarize(rows, today, life); // (the class count and first day use the add-on's true totals when it sent them)
  const birthday = pickBirthday(bdDays, today);
  const oldestSaved = saved.map((r) => r.date).sort()[0] || null;

  return json({
    source,
    hasProfile: !!profile,
    gender, // 'F', 'M' or '' when G8TS has none on file
    name: entry && entry.name ? String(entry.name) : '', // for a page opened from a link that holds only the private id
    phone: entry ? phoneLabel(entry.phone) : '',   // as shown to the coach
    wa: entry ? whatsappNumber(entry.phone) : '',  // for a WhatsApp chat link; '' = no usable number
    lastChat: chat, // { by, day } of the last "talked to" tick, or null
    // the day of their birthday when it is today or close (3 days ago .. a week ahead), else null. Only known for people
    // who were booked on that day (the sync marks the booking), so the page shows it only when this is set.
    birthday,
    turning: birthday && bdAge[birthday] ? bdAge[birthday] : null, // the age they turn on it, when the sync knows it
    // badges they have earned (none = the page shows no achievements section), worked out from their whole history
    achievements: achievementsFor(rows, profile && profile.plan, today, life),
    // for G8TS-app members there is no profile, so history only goes back as far as we saved it
    limitedSince: profile ? null : oldestSaved,
    plan: (profile && profile.plan) || [],
    summary,
    week: weekMix(rows, today), // this studio week's classes by zone, for the LCKD Track card (no extra lookups)
    recent: rows.slice(0, RECENT),
    total: rows.length,
  });
}

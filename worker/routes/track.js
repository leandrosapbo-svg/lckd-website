// The coaches' side of LCKD Track: /api/admin/track/*  (needs the coach login)
//
//   GET  /api/admin/track/overview          cycles + pending sign-in requests                 (any signed-in person)
//   GET  /api/admin/track/cycle?id=         one cycle with its text, parsed                   (any signed-in person)
//   POST /api/admin/track/cycle             { action: 'preview'|'save'|'activate'|'end', ... } (a coach signed in with Google)
//   GET  /api/admin/track/requests          the sign-in requests (PIN + name) waiting for a decision
//   POST /api/admin/track/requests          { action: 'approve'|'reject', id }
//   GET  /api/admin/track/member?pid=       one member's Track card for the student sheet
//   POST /api/admin/track/member            { action: 'unlink', pid } | { action: 'scan_add', pid, ... } | { action: 'scan_delete', pid, id }

import { readSession, json, sameOrigin } from '../lib/auth.js';
import { hasDb } from '../lib/coaches.js';
import { validPid } from '../lib/comments.js';
import {
  parsePlan, validateCycleFields, saveCycle, activateCycle, endCycle, getCycle, listCycles, currentCycle, cycleClock, cycleLogCount,
  logSummary, scansFor, addScan, deleteScan, isDate, getMember, DEFAULT_GOALS,
} from '../lib/track.js';
import { pendingCount, listRequests, decideRequest, accountsOf, unlinkMember } from '../lib/you.js';
import { liftLogs, summariseLifts } from '../lib/lifts.js';
import { dohaToday } from '../lib/data.js';

const notReady = () => json({ error: 'The database is not connected.' }, 503);
const bad = () => json({ error: 'Method not allowed.' }, 405);

async function readBody(request) {
  try {
    const text = await request.text();
    if (text.length > 40000) return null;
    const b = JSON.parse(text);
    return b && typeof b === 'object' ? b : null;
  } catch (e) { return null; }
}

const cycleOut = (c) => c && ({ id: c.id, name: c.name, start: c.start, weeks: c.weeks, status: c.status, updatedAt: c.updatedAt, updatedBy: c.updatedBy });

async function detail(env, c) {
  const plan = parsePlan(c.planText);
  return {
    ...cycleOut(c), planText: c.planText, plan: { workouts: plan.workouts, goals: plan.goals, customGoals: plan.customGoals, errors: plan.errors },
    clock: cycleClock(c.start, c.weeks, dohaToday()), members: await cycleLogCount(env, c.id),
  };
}

export async function trackRoute(c, pathname) {
  const { request, env } = c;
  const s = await readSession(request, env);
  if (!s) return json({ error: 'Please sign in.' }, 401);
  if (!hasDb(env)) return notReady();
  const get = request.method === 'GET', post = request.method === 'POST';
  const canWrite = s.kind === 'coach';
  // deciding who may see a member's log (approving a sign-in, or taking it away) is only for the people the owner chose
  const canApprove = canWrite && !!s.canApprove;
  const notApprover = () => json({ error: 'Only the people the owner chose can approve or remove sign-ins.' }, 403);
  if (post && !sameOrigin(request)) return json({ error: 'Not allowed.' }, 403);
  if (post && !canWrite) return json({ error: 'Sign in with Google to make changes under your name.' }, 403);

  if (pathname === '/api/admin/track/overview') {
    if (!get) return bad();
    const cycles = (await listCycles(env)).map(cycleOut);
    return json({ cycles, pending: canApprove ? await pendingCount(env) : 0, canWrite, canApprove });
  }

  if (pathname === '/api/admin/track/cycle') {
    if (get) {
      const id = parseInt(new URL(request.url).searchParams.get('id') || '', 10);
      const cyc = Number.isInteger(id) ? await getCycle(env, id) : await currentCycle(env);
      return json({ cycle: cyc ? await detail(env, cyc) : null, canWrite });
    }
    if (!post) return bad();
    const b = await readBody(request);
    if (!b) return json({ error: 'Bad request.' }, 400);

    if (b.action === 'preview') {
      const p = parsePlan(b.plan);
      return json({ plan: { workouts: p.workouts, goals: p.goals, customGoals: p.customGoals, errors: p.errors } });
    }
    if (b.action === 'save') {
      const weeks = parseInt(b.weeks, 10);
      const bad1 = validateCycleFields({ name: b.name, start: b.start, weeks });
      if (bad1) return json({ error: bad1 }, 400);
      const p = parsePlan(b.plan);
      if (p.errors.length) return json({ error: 'Fix the programme text first.', errors: p.errors }, 400);
      const id = b.id ? parseInt(b.id, 10) : 0;
      const saved = await saveCycle(env, { id: id || 0, name: b.name, start: b.start, weeks, plan: b.plan, by: s.email });
      if (!saved) return json({ error: 'That cycle no longer exists.' }, 404);
      return json({ cycle: await detail(env, saved) });
    }
    if (b.action === 'activate' || b.action === 'end') {
      const id = parseInt(b.id, 10);
      const cyc = Number.isInteger(id) ? await getCycle(env, id) : null;
      if (!cyc) return json({ error: 'That cycle no longer exists.' }, 404);
      if (b.action === 'activate') {
        if (parsePlan(cyc.planText).errors.length) return json({ error: 'Fix the programme text first.' }, 400);
        return json({ cycle: await detail(env, await activateCycle(env, id, s.email)) });
      }
      return json({ cycle: await detail(env, await endCycle(env, id, s.email)) });
    }
    return json({ error: 'Bad request.' }, 400);
  }

  if (pathname === '/api/admin/track/requests') {
    if (!canApprove) return notApprover();
    if (get) return json({ requests: await listRequests(env), canWrite });
    if (!post) return bad();
    const b = await readBody(request);
    const id = parseInt(b && b.id, 10);
    if (!b || !Number.isInteger(id) || (b.action !== 'approve' && b.action !== 'reject')) return json({ error: 'Bad request.' }, 400);
    const r = await decideRequest(env, id, b.action === 'approve', s.email);
    if (r.error) return json({ error: r.error }, 409);
    return json({ ok: true, requests: await listRequests(env), pending: await pendingCount(env) });
  }

  if (pathname === '/api/admin/track/member') {
    const pidOf = (v) => (validPid(v) ? v : '');
    if (get) {
      const pid = pidOf(new URL(request.url).searchParams.get('pid'));
      if (!pid) return json({ error: 'Bad student.' }, 400);
      return json(await memberCard(env, pid, canWrite, canApprove));
    }
    if (!post) return bad();
    const b = await readBody(request);
    const pid = pidOf(b && b.pid);
    if (!pid) return json({ error: 'Bad student.' }, 400);
    if (b.action === 'unlink') {
      if (!canApprove) return notApprover();
      await unlinkMember(env, pid, s.email);
    } else if (b.action === 'scan_add') {
      const r = await addScan(env, { pid, source: 'coach', date: b.date, weight: b.weight, fatPct: b.fatPct, fatMass: b.fatMass, muscle: b.muscle, bmi: b.bmi, visceral: b.visceral, score: b.score, heightCm: b.heightCm, evalPbf: b.evalPbf, evalBmi: b.evalBmi, note: b.note, byEmail: s.email, byName: s.name });
      if (r.error) return json({ error: r.error }, 400);
    } else if (b.action === 'scan_delete') {
      const id = parseInt(b.id, 10);
      if (!Number.isInteger(id) || !(await deleteScan(env, pid, id, s.email))) return json({ error: 'That result was already removed.' }, 409);
    } else {
      return json({ error: 'Bad request.' }, 400);
    }
    return json(await memberCard(env, pid, canWrite, canApprove));
  }

  return json({ error: 'Not found.' }, 404);
}

// What the student sheet shows: do they have a Track sign-in, the goal they chose, their main lifts, how much of the
// plan they logged, their body scans. (This week's classes come with the student's history: routes/student.js.)
async function memberCard(env, pid, canWrite, canApprove) {
  const accounts = await accountsOf(env, pid);
  const cyc = await currentCycle(env);
  let progress = null;
  if (cyc) {
    const sum = await logSummary(env, pid, cyc.id);
    const clock = cycleClock(cyc.start, cyc.weeks, dohaToday());
    progress = { cycle: cyc.name, status: cyc.status, week: Math.min(clock.week, cyc.weeks), weeks: cyc.weeks, sets: sum.sets, sessions: sum.sessions, last: sum.last };
  }
  // the same list of goals the member picks from, so both sides name it the same way
  const goals = cyc ? parsePlan(cyc.planText).goals : DEFAULT_GOALS;
  const mem = await getMember(env, pid);
  const chosen = mem && mem.goal ? goals.find((g) => g.key === mem.goal) : null;
  const goal = chosen ? { label: chosen.label, S: chosen.S, C: chosen.C, H: chosen.H } : null;
  return { accounts, goal, lifts: summariseLifts(await liftLogs(env, pid)), progress, scans: await scansFor(env, pid, true), canWrite, canApprove, today: dohaToday() };
}

export { isDate };

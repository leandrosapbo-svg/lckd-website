// The coaches: who may sign in with Google, kept in the D1 database (binding DB, database "lckd-admin").
//
// The tables are created by the Worker itself the first time it runs (CREATE TABLE IF NOT EXISTS), so there is no
// separate migration step: add a statement to SCHEMA when a new table is needed. Existing tables are never changed
// by these statements, so a new column needs its own careful ALTER.

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS coaches (
    email TEXT PRIMARY KEY,
    name TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL DEFAULT 'coach',
    active INTEGER NOT NULL DEFAULT 1,
    added_by TEXT NOT NULL DEFAULT '',
    added_at TEXT NOT NULL,
    last_login TEXT
  )`,
  // Coach notes about students (lib/comments.js). Kept forever: a deleted note only gets deleted_at, it is never removed.
  // pid = the student's private id (HMAC of their G8TS PIN with SESSION_SECRET, see lib/pid.js).
  `CREATE TABLE IF NOT EXISTS comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    pid TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'general',
    body TEXT NOT NULL,
    author_email TEXT NOT NULL,
    author_name TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    deleted_at TEXT,
    deleted_by TEXT,
    edited_at TEXT,
    edited_by TEXT
  )`,
  'CREATE INDEX IF NOT EXISTS comments_by_pid ON comments (pid, created_at)',
  // The earlier version of a note, saved every time its author edits it (so nothing is ever lost).
  // (A database created before notes could be edited gets the edited_at / edited_by columns from migrateComments in lib/comments.js.)
  `CREATE TABLE IF NOT EXISTS comment_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    comment_id INTEGER NOT NULL,
    category TEXT NOT NULL,
    body TEXT NOT NULL,
    saved_at TEXT NOT NULL
  )`,
  'CREATE INDEX IF NOT EXISTS comment_history_by_comment ON comment_history (comment_id)',
  // "Talked to": a coach ticks a student on the "Talk to these" card once they really had a chat (lib/talks.js).
  // One live row per student per class day; undoing only fills undone_at, so nothing is ever removed.
  `CREATE TABLE IF NOT EXISTS talks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    pid TEXT NOT NULL,
    day TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    by_email TEXT NOT NULL,
    by_name TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    undone_at TEXT,
    undone_by TEXT
  )`,
  'CREATE INDEX IF NOT EXISTS talks_by_day ON talks (day)',
  'CREATE INDEX IF NOT EXISTS talks_by_pid ON talks (pid, day)',

  // ---- LCKD Track (the members' web app at lckd.qa/you, see lib/you.js and lib/track.js) ----
  // Which G8TS member a verified email address belongs to. email_hash = keyed hash of the address (never the address),
  // pid = the member's private id. A coach "unlinking" only fills unlinked_at.
  `CREATE TABLE IF NOT EXISTS you_accounts (
    email_hash TEXT PRIMARY KEY,
    pid TEXT NOT NULL,
    hint TEXT NOT NULL DEFAULT '',
    via TEXT NOT NULL DEFAULT 'auto',
    approved_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    unlinked_at TEXT,
    unlinked_by TEXT
  )`,
  'CREATE INDEX IF NOT EXISTS you_accounts_by_pid ON you_accounts (pid)',
  // "My email does not match any G8TS account": the member types their G8TS PIN and name, a coach approves or rejects.
  // pid is '' when the PIN is not one we know.
  `CREATE TABLE IF NOT EXISTS you_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email_hash TEXT NOT NULL,
    hint TEXT NOT NULL DEFAULT '',
    typed_name TEXT NOT NULL DEFAULT '',
    pid TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL,
    decided_at TEXT,
    decided_by TEXT
  )`,
  'CREATE INDEX IF NOT EXISTS you_requests_by_status ON you_requests (status, created_at)',
  'CREATE INDEX IF NOT EXISTS you_requests_by_hash ON you_requests (email_hash, id)',
  // Who, besides the owner, may approve members' Track sign-ins. The owner ticks them under "Manage coaches".
  `CREATE TABLE IF NOT EXISTS track_approvers (
    email TEXT PRIMARY KEY,
    added_by TEXT NOT NULL DEFAULT '',
    added_at TEXT NOT NULL
  )`,
  // The one-time sign-in code emailed to a member (only a keyed hash of the code is kept).
  `CREATE TABLE IF NOT EXISTS you_codes (
    email_hash TEXT PRIMARY KEY,
    code_hash TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0
  )`,
  // Counters that slow down guessing and spamming (per email address and per device address).
  `CREATE TABLE IF NOT EXISTS you_throttle (
    k TEXT PRIMARY KEY,
    n INTEGER NOT NULL,
    started INTEGER NOT NULL
  )`,
  // What a member chose for themselves (their goal).
  `CREATE TABLE IF NOT EXISTS you_members (
    pid TEXT PRIMARY KEY,
    goal TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    last_seen TEXT
  )`,
  // The 6-week programmes. plan_text is what the coach typed (parsed again whenever it is read, lib/track.js).
  `CREATE TABLE IF NOT EXISTS track_cycles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    start_date TEXT NOT NULL,
    weeks INTEGER NOT NULL DEFAULT 6,
    status TEXT NOT NULL DEFAULT 'draft',
    plan_text TEXT NOT NULL DEFAULT '',
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    updated_by TEXT NOT NULL DEFAULT ''
  )`,
  // The earlier version of a programme, saved every time it is edited.
  `CREATE TABLE IF NOT EXISTS track_cycle_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    cycle_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    start_date TEXT NOT NULL,
    weeks INTEGER NOT NULL,
    plan_text TEXT NOT NULL,
    saved_at TEXT NOT NULL,
    saved_by TEXT NOT NULL DEFAULT ''
  )`,
  // One row per set a member logged.
  `CREATE TABLE IF NOT EXISTS track_logs (
    pid TEXT NOT NULL,
    cycle_id INTEGER NOT NULL,
    week INTEGER NOT NULL,
    wkey TEXT NOT NULL,
    ekey TEXT NOT NULL,
    set_no INTEGER NOT NULL,
    weight REAL,
    reps INTEGER,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (pid, cycle_id, week, wkey, ekey, set_no)
  )`,
  // One row per set of a main lift (lib/lifts.js), filed under the Doha day the member trained.
  `CREATE TABLE IF NOT EXISTS lift_logs (
    pid TEXT NOT NULL,
    lift TEXT NOT NULL,
    day TEXT NOT NULL,
    set_no INTEGER NOT NULL,
    weight REAL,
    reps INTEGER,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (pid, lift, day, set_no)
  )`,
  // The same for the erg machines, which are logged as time and meters.
  `CREATE TABLE IF NOT EXISTS erg_logs (
    pid TEXT NOT NULL,
    erg TEXT NOT NULL,
    day TEXT NOT NULL,
    set_no INTEGER NOT NULL,
    secs INTEGER,
    meters INTEGER,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (pid, erg, day, set_no)
  )`,
  // Body composition (InBody) results: typed in by a coach (source 'coach') or checked and saved by the member from their
  // printout (source 'member', lib/inbody.js). Kept forever; deleting only fills deleted_at.
  `CREATE TABLE IF NOT EXISTS track_scans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    pid TEXT NOT NULL,
    scan_date TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'coach',
    weight REAL,
    fat_pct REAL,
    fat_mass REAL,
    muscle REAL,
    bmi REAL,
    visceral REAL,
    score REAL,
    height_cm REAL,
    eval_pbf TEXT,
    eval_bmi TEXT,
    note TEXT NOT NULL DEFAULT '',
    by_email TEXT NOT NULL DEFAULT '',
    by_name TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    deleted_at TEXT,
    deleted_by TEXT
  )`,
  'CREATE INDEX IF NOT EXISTS track_scans_by_pid ON track_scans (pid, scan_date)',

  // ---- The loyalty card (lib/loyalty.js) ----
  // Who sees it: no row = only the owner. first_at = when it first went live (the double stamps start there),
  // hidden_at is filled while the owner has hidden it again.
  `CREATE TABLE IF NOT EXISTS loy_live (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    first_at TEXT NOT NULL,
    hidden_at TEXT,
    by_email TEXT NOT NULL DEFAULT '',
    by_name TEXT NOT NULL DEFAULT ''
  )`,
  // Classes a member attended.
  `CREATE TABLE IF NOT EXISTS loy_visits (
    pid TEXT NOT NULL,
    day TEXT NOT NULL,
    time TEXT NOT NULL,
    PRIMARY KEY (pid, day, time)
  )`,
  // (Old: paid membership purchases of the first loyalty card; no longer used, replaced by loy_buys.)
  `CREATE TABLE IF NOT EXISTS loy_months (
    mid TEXT PRIMARY KEY,
    pid TEXT NOT NULL,
    bought TEXT NOT NULL,
    months INTEGER NOT NULL,
    plan TEXT NOT NULL DEFAULT ''
  )`,
  'CREATE INDEX IF NOT EXISTS loy_months_by_pid ON loy_months (pid)',
  // Paid purchases of memberships ('m:' + membership id) and class packs ('p:' + a key made by the add-on), with the price paid:
  // the loyalty card only counts plans paid in full. kind = month | p10 | p20, n = months (1 for a pack). Replaced per source by the sync.
  `CREATE TABLE IF NOT EXISTS loy_buys (
    bid TEXT PRIMARY KEY,
    pid TEXT NOT NULL,
    bought TEXT NOT NULL,
    kind TEXT NOT NULL,
    n INTEGER NOT NULL,
    plan TEXT NOT NULL DEFAULT '',
    amount REAL
  )`,
  'CREATE INDEX IF NOT EXISTS loy_buys_by_pid ON loy_buys (pid)',
  // (Old: the double-stamp class times of the first loyalty card; no longer used.)
  `CREATE TABLE IF NOT EXISTS loy_doubles (
    week TEXT NOT NULL,
    time TEXT NOT NULL,
    PRIMARY KEY (week, time)
  )`,
  // Rewards handed out (the keys in LADDERS in lib/loyalty.js: m3, m6, m10, p10a ...; the first card used shake, pt, class, month) and "we saved your spot" notes sent (note). Undo only fills undone_at.
  `CREATE TABLE IF NOT EXISTS loy_given (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    pid TEXT NOT NULL,
    reward TEXT NOT NULL,
    by_email TEXT NOT NULL,
    by_name TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    undone_at TEXT,
    undone_by TEXT
  )`,
  'CREATE INDEX IF NOT EXISTS loy_given_by_pid ON loy_given (pid, reward)',

  // ---- The staff training guide (lib/guide.js, routes/guide.js) ----
  // One row per person per lesson: how many times they sent the quiz, how many they got right the first time, and when
  // they first passed it (every answer right).
  `CREATE TABLE IF NOT EXISTS training_progress (
    email TEXT NOT NULL,
    lesson TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    first_right INTEGER NOT NULL DEFAULT 0,
    questions INTEGER NOT NULL DEFAULT 0,
    passed_at TEXT,
    last_at TEXT NOT NULL,
    PRIMARY KEY (email, lesson)
  )`,
];

export function hasDb(env) {
  return !!(env && env.DB && typeof env.DB.prepare === 'function');
}

let schemaReady = null;
export function forgetSchema() { schemaReady = null; }

export function ensureSchema(env) {
  if (!hasDb(env)) return Promise.reject(new Error('The coaches database is not connected.'));
  if (!schemaReady) {
    schemaReady = env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s))).catch((e) => { schemaReady = null; throw e; });
  }
  return schemaReady;
}

// ---------- emails ----------

// One form per mailbox: lowercase, and for Gmail the dots and "+tag" do not matter (Google may report
// "sara.a@gmail.com" while the owner typed "saraa@gmail.com").
export function normEmail(s) {
  let e = String(s == null ? '' : s).trim().toLowerCase();
  const at = e.lastIndexOf('@');
  if (at < 1) return e;
  let local = e.slice(0, at), domain = e.slice(at + 1);
  if (domain === 'googlemail.com') domain = 'gmail.com';
  if (domain === 'gmail.com') local = local.split('+')[0].replace(/\./g, '');
  return local + '@' + domain;
}

export function validEmail(s) {
  const e = String(s == null ? '' : s);
  return e.length <= 254 && /^[^\s@]{1,64}@[^\s@.]+(\.[^\s@.]+)+$/.test(e);
}

// ---------- reading ----------

const CACHE_MS = 30 * 1000;
const cache = new Map(); // email -> { at, coach }
export function forgetCoachCache() { cache.clear(); }

const rowToCoach = (r) => ({
  email: r.email,
  name: r.name || '',
  role: r.role === 'owner' ? 'owner' : 'coach',
  active: !!r.active,
  // may approve members' Track sign-ins: the owner always, anyone else only when the owner ticked them
  canApprove: r.role === 'owner' || !!r.approver,
  addedBy: r.added_by || '',
  addedAt: r.added_at || '',
  lastLogin: r.last_login || '',
});

const COACH_COLUMNS = 'email, name, role, active, added_by, added_at, last_login, EXISTS (SELECT 1 FROM track_approvers a WHERE a.email = coaches.email) AS approver';

// One coach, or null. Kept for 30 seconds so a page that asks every minute does not hit the database every time.
export async function getCoach(env, email, fresh) {
  if (!hasDb(env)) return null;
  const key = normEmail(email);
  const hit = cache.get(key);
  if (!fresh && hit && Date.now() - hit.at < CACHE_MS) return hit.coach;
  await ensureSchema(env);
  const row = await env.DB.prepare(`SELECT ${COACH_COLUMNS} FROM coaches WHERE email = ?`).bind(key).first();
  const coach = row ? rowToCoach(row) : null;
  cache.set(key, { at: Date.now(), coach });
  return coach;
}

export async function listCoaches(env) {
  await ensureSchema(env);
  const { results } = await env.DB.prepare(
    `SELECT ${COACH_COLUMNS} FROM coaches WHERE active = 1 ORDER BY CASE role WHEN 'owner' THEN 0 ELSE 1 END, lower(CASE WHEN name = '' THEN email ELSE name END)`
  ).all();
  return (results || []).map(rowToCoach);
}

// ---------- changing ----------

// Add a coach, or bring back one who was removed. A name typed by the owner is kept until the coach signs in
// (then the name from their Google account replaces it).
export async function addCoach(env, { email, name, addedBy }) {
  await ensureSchema(env);
  const key = normEmail(email);
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO coaches (email, name, role, active, added_by, added_at) VALUES (?, ?, 'coach', 1, ?, ?)
     ON CONFLICT(email) DO UPDATE SET active = 1, name = CASE WHEN excluded.name <> '' THEN excluded.name ELSE coaches.name END`
  ).bind(key, String(name || '').trim().slice(0, 80), normEmail(addedBy), now).run();
  cache.delete(key);
  return getCoach(env, key, true);
}

// Take a coach off the list (their old comments keep their name). The owner cannot be removed.
export async function removeCoach(env, email) {
  await ensureSchema(env);
  const key = normEmail(email);
  const r = await env.DB.prepare("UPDATE coaches SET active = 0 WHERE email = ? AND role <> 'owner'").bind(key).run();
  const done = !!(r && r.meta && r.meta.changes);
  // someone brought back later starts without the right to approve
  if (done) await env.DB.prepare('DELETE FROM track_approvers WHERE email = ?').bind(key).run();
  cache.delete(key);
  return done;
}

// Give or take the right to approve members' Track sign-ins. Only for someone on the list; the owner always has it.
export async function setApprover(env, email, on, by) {
  await ensureSchema(env);
  const key = normEmail(email);
  const coach = await getCoach(env, key, true);
  if (!coach || !coach.active || coach.role === 'owner') return false;
  if (on) {
    await env.DB.prepare('INSERT INTO track_approvers (email, added_by, added_at) VALUES (?, ?, ?) ON CONFLICT(email) DO NOTHING')
      .bind(key, normEmail(by), new Date().toISOString()).run();
  } else {
    await env.DB.prepare('DELETE FROM track_approvers WHERE email = ?').bind(key).run();
  }
  cache.delete(key);
  return true;
}

// The person named in OWNER_EMAIL is always the owner (created on their first sign-in).
export async function ensureOwner(env, email, name) {
  await ensureSchema(env);
  const key = normEmail(email);
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO coaches (email, name, role, active, added_by, added_at) VALUES (?, ?, 'owner', 1, '', ?)
     ON CONFLICT(email) DO UPDATE SET role = 'owner', active = 1`
  ).bind(key, String(name || '').trim().slice(0, 80), now).run();
  cache.delete(key);
  return getCoach(env, key, true);
}

// Called at every Google sign-in: remembers the name on their Google account and when they came.
export async function touchCoach(env, email, name) {
  await ensureSchema(env);
  const key = normEmail(email);
  await env.DB.prepare("UPDATE coaches SET name = CASE WHEN ? <> '' THEN ? ELSE name END, last_login = ? WHERE email = ?")
    .bind(String(name || '').trim().slice(0, 80), String(name || '').trim().slice(0, 80), new Date().toISOString(), key).run();
  cache.delete(key);
}

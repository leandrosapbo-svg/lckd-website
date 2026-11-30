// Coach notes about students, kept in the D1 table `comments` (created in lib/coaches.js).
//
// Rules the owner chose (2026-11-25): every coach sees every note, each note has a category, notes are kept forever.
// So a "deleted" note is only hidden (deleted_at / deleted_by are filled in); the row stays in the database.
// A student is identified by their private id (pid). Do not rotate SESSION_SECRET: the pids would change and every
// note would lose its student.
// A note can be edited by its author, and by the owner (who can also hide any note). The earlier version is always kept
// in comment_history, and when someone other than the author edits, the note shows who (edited_by = that person's name).

import { ensureSchema, normEmail } from './coaches.js';

// Databases made before notes could be edited have no edited_at column (and before the owner could edit, no edited_by).
// SQLite cannot "add a column if missing", so look first. This runs once per Worker instance and only for the notes
// code, so a problem here can never stop anybody from signing in (sign-in only needs ensureSchema).
let ready = null;
let editable = true;    // false if edited_at could not be added: notes still work, only editing is switched off
let editorKnown = true; // false if edited_by could not be added: authors still edit their own notes, the owner cannot edit other people's
async function addColumn(env, name) {
  try {
    await env.DB.prepare('ALTER TABLE comments ADD COLUMN ' + name + ' TEXT').run();
  } catch (e) {
    if (!/duplicate column/i.test(String((e && e.message) || e))) throw e; // another instance got there first
  }
}
async function migrateComments(env) {
  const info = await env.DB.prepare('PRAGMA table_info(comments)').all();
  const have = new Set((info.results || []).map((c) => c.name));
  let at = have.has('edited_at'), by = have.has('edited_by');
  if (!at) { try { await addColumn(env, 'edited_at'); at = true; } catch (e) { at = false; } }
  if (!by) { try { await addColumn(env, 'edited_by'); by = true; } catch (e) { by = false; } }
  editable = at;
  editorKnown = by;
}
function ensureComments(env) {
  if (!ready) {
    ready = ensureSchema(env)
      .then(() => migrateComments(env).catch(() => { editable = false; editorKnown = false; }))
      .catch((e) => { ready = null; throw e; });
  }
  return ready;
}

// The categories coaches can pick. Change the labels here (or add one at the end): the page reads this list from the
// Worker. Do not rename a key that already has notes (they would show up as "General").
export const CATEGORIES = [
  { key: 'injury', label: 'Injury or health' },
  { key: 'goal', label: 'Goal' },
  { key: 'progress', label: 'Progress' },
  { key: 'followup', label: 'Follow up' },
  { key: 'membership', label: 'Membership' },
  { key: 'general', label: 'General' },
];
export const MAX_BODY = 1500;
const MAX_LIST = 300;   // notes shown per student (newest first)
const CHUNK = 90;       // D1 allows 100 values in one query

export const categoryKey = (k) => (CATEGORIES.some((c) => c.key === k) ? k : null);
export const validPid = (p) => /^[A-Za-z0-9_-]{8,32}$/.test(String(p || ''));

// Plain text only: no control characters, no more than one blank line in a row, at most MAX_BODY characters.
export function cleanBody(s) {
  return String(s == null ? '' : s)
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAX_BODY);
}

// Newest first. viewerEmail / viewerIsOwner decide which notes show Edit and Delete buttons (your own; the owner may edit
// and hide any note).
export async function listComments(env, pid, viewerEmail, viewerIsOwner) {
  await ensureComments(env);
  const me = normEmail(viewerEmail);
  const { results } = await env.DB.prepare(
    `SELECT id, category, body, author_email, author_name, created_at, ${editable ? 'edited_at' : 'NULL AS edited_at'}, ${editorKnown ? 'edited_by' : 'NULL AS edited_by'} FROM comments WHERE pid = ? AND deleted_at IS NULL ORDER BY created_at DESC, id DESC LIMIT ?`
  ).bind(pid, MAX_LIST).all();
  return (results || []).map((r) => {
    const mine = !!me && normEmail(r.author_email) === me;
    return {
      id: r.id,
      category: categoryKey(r.category) || 'general',
      body: r.body,
      author: r.author_name || String(r.author_email || '').split('@')[0],
      at: r.created_at,
      edited: r.edited_at || null,
      editedBy: r.edited_by || null,                                   // set only when somebody other than the author edited it
      mine,
      canEdit: editable && (mine || (!!viewerIsOwner && editorKnown)), // the author, and the owner
      canDelete: mine || !!viewerIsOwner,                              // the owner may hide any note
    };
  });
}

export async function addComment(env, { pid, category, body, authorEmail, authorName }) {
  await ensureComments(env);
  await env.DB.prepare(
    'INSERT INTO comments (pid, category, body, author_email, author_name, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).bind(pid, category, body, normEmail(authorEmail), String(authorName || '').slice(0, 80), new Date().toISOString()).run();
}

// Hides a note (never removes it). The author can hide their own; the owner can hide any. -> true if one was hidden
export async function deleteComment(env, { id, pid, byEmail, isOwner }) {
  await ensureComments(env);
  const now = new Date().toISOString();
  const by = normEmail(byEmail);
  const r = isOwner
    ? await env.DB.prepare('UPDATE comments SET deleted_at = ?, deleted_by = ? WHERE id = ? AND pid = ? AND deleted_at IS NULL').bind(now, by, id, pid).run()
    : await env.DB.prepare('UPDATE comments SET deleted_at = ?, deleted_by = ? WHERE id = ? AND pid = ? AND author_email = ? AND deleted_at IS NULL').bind(now, by, id, pid, by).run();
  return !!(r && r.meta && r.meta.changes);
}

// The author changes the text and/or category of their own note; the owner may do it for any note. The earlier version
// is saved in comment_history first (both statements run together as one transaction). When somebody other than the
// author edits, their name goes into edited_by (and goes away again when the author edits it next).
// -> true if it was changed, false if it is not theirs to change (or is gone), null if editing is switched off because
// the database could not be upgraded
export async function editComment(env, { id, pid, category, body, byEmail, byName, isOwner }) {
  await ensureComments(env);
  if (!editable) return null;
  const now = new Date().toISOString();
  const by = normEmail(byEmail);
  const any = isOwner && editorKnown ? 1 : 0; // 1 = may edit another person's note
  const name = String(byName || '').trim().slice(0, 80) || by.split('@')[0];
  const [, update] = await env.DB.batch([
    env.DB.prepare('INSERT INTO comment_history (comment_id, category, body, saved_at) SELECT id, category, body, ? FROM comments WHERE id = ? AND pid = ? AND (author_email = ? OR ? = 1) AND deleted_at IS NULL').bind(now, id, pid, by, any),
    editorKnown
      ? env.DB.prepare('UPDATE comments SET category = ?, body = ?, edited_at = ?, edited_by = CASE WHEN author_email = ? THEN NULL ELSE ? END WHERE id = ? AND pid = ? AND (author_email = ? OR ? = 1) AND deleted_at IS NULL').bind(category, body, now, by, name, id, pid, by, any)
      : env.DB.prepare('UPDATE comments SET category = ?, body = ?, edited_at = ? WHERE id = ? AND pid = ? AND author_email = ? AND deleted_at IS NULL').bind(category, body, now, id, pid, by),
  ]);
  return !!(update && update.meta && update.meta.changes);
}

// One line of a note for the "Talk to these" card: whitespace squeezed, cut at HINT_LEN characters.
const HINT_LEN = 110;
export function hintOf(body) {
  const t = String(body == null ? '' : body).replace(/\s+/g, ' ').trim();
  return t.length > HINT_LEN ? t.slice(0, HINT_LEN - 1).trimEnd() + '…' : t;
}

// For the little note icon in a class's student list: { [pid]: { n: how many notes, inj: has an injury/health note,
// ij?: the latest injury/health note as one line, fu?: the latest "Follow up" note as one line } }
// (ij and fu feed the "Talk to these" card: "Injury note: sore left knee. Ask how it is".)
// Only students who have notes appear. Uses the pid index, so it reads little however many notes exist overall.
export async function noteSummary(env, pids) {
  const list = [...new Set((pids || []).filter(validPid))];
  const out = {};
  if (!list.length) return out;
  await ensureSchema(env);
  for (let i = 0; i < list.length; i += CHUNK) {
    const part = list.slice(i, i + CHUNK);
    const marks = part.map(() => '?').join(',');
    const { results } = await env.DB.prepare(
      `SELECT pid, COUNT(*) AS n, MAX(CASE WHEN category = 'injury' THEN 1 ELSE 0 END) AS inj, MAX(CASE WHEN category = 'followup' THEN 1 ELSE 0 END) AS fu
       FROM comments WHERE deleted_at IS NULL AND pid IN (${marks}) GROUP BY pid`
    ).bind(...part).all();
    const wanted = [];
    (results || []).forEach((r) => {
      out[r.pid] = { n: r.n, inj: !!r.inj };
      if (r.inj || r.fu) wanted.push(r.pid);
    });
    if (!wanted.length) continue;
    // the newest injury and follow-up note of those students (newest first, so the first one seen per kind wins)
    const { results: texts } = await env.DB.prepare(
      `SELECT pid, category, body FROM comments
       WHERE deleted_at IS NULL AND category IN ('injury', 'followup') AND pid IN (${wanted.map(() => '?').join(',')})
       ORDER BY created_at DESC, id DESC`
    ).bind(...wanted).all();
    (texts || []).forEach((t) => {
      const o = out[t.pid];
      if (!o) return;
      const key = t.category === 'injury' ? 'ij' : 'fu';
      if (!o[key]) o[key] = hintOf(t.body);
    });
  }
  return out;
}

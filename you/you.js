/* LCKD Track: the members' web app (https://lckd.qa/you). No libraries; talks to /api/you/*. */
(function () {
  'use strict';

  var app = document.getElementById('app');
  var toastEl = document.getElementById('toast');

  /* ---------- small helpers ---------- */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function api(method, path, body) {
    var opt = { method: method, headers: {}, credentials: 'same-origin' };
    if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
    return fetch(path, opt).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) { return { status: res.status, ok: res.ok, data: data }; });
    });
  }

  var toastTimer = null;
  function toast(text) {
    toastEl.textContent = text; toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.hidden = true; }, 3200);
  }

  function store(key, val) { try { if (val === undefined) return localStorage.getItem(key); if (val === null) localStorage.removeItem(key); else localStorage.setItem(key, val); } catch (e) { /* private mode */ } return null; }

  function dayLabel(d) {
    if (!d) return '';
    return new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  }
  function num(v) { var x = parseFloat(String(v).replace(',', '.')); return isFinite(x) ? x : null; }
  function fmt(v, dp) { if (v === null || v === undefined) return ''; var r = Math.round(v * Math.pow(10, dp || 0)) / Math.pow(10, dp || 0); return String(r); }

  var ICON = {
    train: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 6.5v11M17.5 6.5v11M3 9v6M21 9v6M6.5 12h11"/></svg>',
    progress: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l6-6 4 4 8-9"/><path d="M15 6h6v6"/></svg>',
    week: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18"/></svg>',
    body: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="5" r="2.5"/><path d="M5 21l2-9 5-2 5 2 2 9M9 13v8M15 13v8"/></svg>',
    play: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>',
    google: '<svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>'
  };

  /* ---------- state ---------- */
  var S = {
    opts: { google: false, email: false },
    me: null,
    home: null,
    week: null, weekAt: 0,
    tab: 'train',
    wk: 0,            // week shown on the Train tab
    wo: '',           // workout key shown on the Train tab
    logs: {},         // 'week|wkey|ekey|set' -> [weight|null, reps|null]
    outbox: {},       // same keys -> entry waiting to be saved
    saving: false,
    draft: null       // a body result being checked before saving
  };

  /* ---------- boot ---------- */
  function boot() {
    registerWorker();
    loadOutbox();
    var q = new URLSearchParams(location.search);
    var signin = q.get('signin');
    if (signin) { try { history.replaceState(null, '', '/you/'); } catch (e) { /* ignore */ } }
    Promise.all([api('GET', '/api/you/auth/options'), api('GET', '/api/you/me')]).then(function (rs) {
      S.opts = rs[0].ok ? rs[0].data : { google: false, email: false };
      var me = rs[1];
      if (me.status === 401) { S.me = null; renderSignIn(signin); return; }
      if (!me.ok) { renderMessage('Something went wrong', (me.data && me.data.error) || 'Please try again in a minute.', true); return; }
      S.me = me.data;
      route();
    }).catch(function () {
      renderMessage('No connection', 'Check your signal and try again.', true);
    });
  }

  function registerWorker() {
    if (!('serviceWorker' in navigator)) return;
    window.addEventListener('load', function () { navigator.serviceWorker.register('/you/sw.js', { scope: '/you/' }).catch(function () { /* the app works without it */ }); });
  }

  function route() {
    var st = S.me && S.me.status;
    if (st === 'linked') return loadHome();
    if (st === 'confirm') return renderConfirm();
    if (st === 'pending') return renderPending();
    if (st === 'rejected') return renderPin('A coach could not match your request. Check your PIN and name and send it again, or ask at the studio.');
    return renderPin();
  }

  /* ---------- sign-in screens ---------- */
  var SIGNIN_MSG = {
    cancelled: 'Google sign-in was cancelled.',
    expired: 'That sign-in took too long. Please try again.',
    failed: 'Google sign-in did not work. Please try again.',
    notsetup: 'Google sign-in is not set up yet. Use the email code instead.'
  };

  function inAppBrowser() { return /Instagram|FBAN|FBAV|FB_IAB|TikTok|Snapchat|MicroMessenger|Line\//i.test(navigator.userAgent); }

  function renderMessage(title, text, retry) {
    app.innerHTML = '<div class="step"><div class="card"><div class="brand">LCKD</div><h1>' + esc(title) + '</h1><p class="lede">' + esc(text) + '</p>' +
      (retry ? '<button class="btn primary" data-act="reload">Try again</button>' : '') + '</div></div>';
  }

  function renderSignIn(code) {
    var o = S.opts;
    var html = '<div class="step"><div class="card"><div class="brand">LCKD</div><h1>Track your strength</h1>' +
      '<p class="lede">Log your weights and reps through your 6-week cycle and watch them go up.</p>';
    if (code && SIGNIN_MSG[code]) html += '<p class="msg error" role="alert">' + esc(SIGNIN_MSG[code]) + '</p>';
    var iab = inAppBrowser();
    if (o.google) {
      if (iab) html += '<div class="notice">Google blocks sign-in inside this app\'s browser. Open this page in Safari or Chrome (tap the menu, then Open in browser), or use an email code below.</div>';
      else html += '<a class="btn google" href="/api/you/auth/google">' + ICON.google + '<span>Continue with Google</span></a>';
    }
    if (o.google && o.email) html += '<div class="or">or</div>';
    if (o.email) {
      html += '<form id="emailForm" autocomplete="on" novalidate>' +
        '<label for="email">Your email</label><input class="input" id="email" name="email" type="email" inputmode="email" autocomplete="email" autocapitalize="none" spellcheck="false" required>' +
        '<button class="btn primary" type="submit" id="sendBtn">Email me a code</button></form>';
    }
    if (!o.google && !o.email) html += '<p class="msg">Sign-in is not available yet. Please check back soon.</p>';
    html += '<p id="signMsg" class="msg" role="alert" hidden></p>' +
      '<p class="fineprint">By signing in you agree to how we use your data in our <a href="/you/privacy/">privacy notice</a>.</p></div></div>';
    app.innerHTML = html;
  }

  function renderCodeStep(email) {
    app.innerHTML = '<div class="step"><div class="card"><div class="brand">LCKD</div><h1>Check your email</h1>' +
      '<p class="lede">We sent a 6-digit code to<br><b>' + esc(email) + '</b></p>' +
      '<form id="codeForm" novalidate><label for="code">Code</label>' +
      '<input class="input code" id="code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="000 000" required>' +
      '<button class="btn primary" type="submit" id="verifyBtn">Sign in</button></form>' +
      '<p id="signMsg" class="msg" role="alert" hidden></p>' +
      '<button class="linkbtn" data-act="resend" data-email="' + esc(email) + '">Send a new code</button>' +
      '<button class="linkbtn" data-act="reload">Use a different email</button></div></div>';
    var c = $('#code'); if (c) c.focus();
  }

  function setMsg(text, kind) {
    var m = $('#signMsg'); if (!m) return;
    m.textContent = text || ''; m.hidden = !text; m.className = 'msg' + (kind ? ' ' + kind : '');
  }

  function renderConfirm() {
    var w = S.me.who || {};
    app.innerHTML = '<div class="step"><div class="card"><div class="brand">LCKD</div><h1>Is this you?</h1>' +
      '<p class="lede">We found a member with your email.</p>' +
      '<p class="who">' + esc(w.name || '') + '</p>' + (w.phoneEnd ? '<p class="who-sub">Phone ending in ' + esc(w.phoneEnd) + '</p>' : '') +
      '<button class="btn primary" data-act="confirm">Yes, that is me</button>' +
      '<button class="btn quiet" data-act="notme">No, that is not me</button>' +
      '<p id="signMsg" class="msg" role="alert" hidden></p>' + signOutLink() + '</div></div>';
  }

  function renderPin(note) {
    app.innerHTML = '<div class="step"><div class="card"><div class="brand">LCKD</div><h1>Let\'s find your account</h1>' +
      '<p class="lede">' + esc(note || 'We could not match ' + (S.me && S.me.email ? S.me.email : 'your email') + ' to an LCKD member. Send us your G8TS PIN and name and a coach will check it.') + '</p>' +
      '<form id="pinForm" novalidate>' +
      '<label for="pin">Your G8TS PIN</label><input class="input" id="pin" name="pin" inputmode="numeric" autocomplete="off" maxlength="12" required>' +
      '<label for="pname">Your name</label><input class="input" id="pname" name="name" autocomplete="name" maxlength="80" required>' +
      '<button class="btn primary" type="submit" id="pinBtn">Send to the coaches</button></form>' +
      '<p id="signMsg" class="msg" role="alert" hidden></p><p class="fineprint">Not sure of your PIN? Ask at the studio.</p>' + signOutLink() + '</div></div>';
  }

  function renderPending() {
    app.innerHTML = '<div class="step"><div class="card"><div class="brand">LCKD</div><h1>Request sent</h1>' +
      '<p class="lede">A coach will check it the next time they are at the studio. Come back later: you are signed in as ' + esc((S.me && S.me.email) || '') + '.</p>' +
      '<button class="btn primary" data-act="reload">Check again</button>' + signOutLink() + '</div></div>';
  }

  function signOutLink() { return '<button class="linkbtn" data-act="signout">Sign out</button>'; }

  /* ---------- loading the member's data ---------- */
  function loadHome() {
    app.innerHTML = '<div class="page"><div class="skel"></div><div class="skel"></div><div class="skel"></div></div>';
    api('GET', '/api/you/home').then(function (r) {
      if (r.status === 401) { S.me = null; renderSignIn(); return; }
      if (r.status === 403) { S.me = { status: r.data.status || 'pin' }; route(); return; }
      if (!r.ok) { renderMessage('Something went wrong', 'Please try again in a minute.', true); return; }
      S.home = r.data;
      S.logs = {};
      (r.data.logs || []).forEach(function (l) { S.logs[l[0] + '|' + l[1] + '|' + l[2] + '|' + l[3]] = [l[4], l[5]]; });
      mergeOutbox();
      var c = r.data.cycle;
      S.wk = c ? Math.max(1, c.week || 1) : 0;
      S.wo = '';
      renderMain();
      flush();
    }).catch(function () { renderMessage('No connection', 'Check your signal and try again.', true); });
  }

  /* ---------- saving logs (works with a weak signal) ---------- */
  function loadOutbox() {
    try { S.outbox = JSON.parse(store('lckd_you_outbox') || '{}') || {}; } catch (e) { S.outbox = {}; }
  }
  function saveOutbox() { store('lckd_you_outbox', Object.keys(S.outbox).length ? JSON.stringify(S.outbox) : null); }
  function mergeOutbox() {
    // sets typed but not yet saved (last visit ended offline) win over what the server has
    Object.keys(S.outbox).forEach(function (k) { var e = S.outbox[k]; S.logs[k] = [e.weight, e.reps]; });
  }

  var flushTimer = null;
  function queue(k) {
    var p = k.split('|');
    var v = S.logs[k] || [null, null];
    S.outbox[k] = { week: +p[0], w: p[1], e: p[2], set: +p[3], weight: v[0], reps: v[1] };
    saveOutbox();
    setSaved('Saving...', '');
    clearTimeout(flushTimer);
    flushTimer = setTimeout(flush, 700);
  }

  function setSaved(text, cls) { var el = $('#saved'); if (el) { el.textContent = text; el.className = 'saved ' + (cls || ''); } }

  function flush() {
    if (S.saving) return;
    var keys = Object.keys(S.outbox);
    if (!keys.length) return;
    if (navigator.onLine === false) { setSaved('Offline. Will save later.', 'err'); return; }
    S.saving = true;
    var batch = keys.slice(0, 80).map(function (k) { return { k: k, e: S.outbox[k] }; });
    api('POST', '/api/you/log', { entries: batch.map(function (b) { return b.e; }) }).then(function (r) {
      S.saving = false;
      if (r.status === 401 || r.status === 403) { setSaved('Signed out', 'err'); toast('Please sign in again.'); S.me = null; renderSignIn(); return; }
      if (r.ok) {
        batch.forEach(function (b) {
          var cur = S.outbox[b.k];
          if (cur && cur.weight === b.e.weight && cur.reps === b.e.reps) delete S.outbox[b.k];
        });
        saveOutbox();
        setSaved(Object.keys(S.outbox).length ? 'Saving...' : 'Saved', Object.keys(S.outbox).length ? '' : 'ok');
        if (Object.keys(S.outbox).length) flush();
        return;
      }
      if (r.status === 400 || r.status === 409) {
        // the server will never accept these (week not open, exercise changed): drop them and reload
        batch.forEach(function (b) { delete S.outbox[b.k]; });
        saveOutbox();
        toast((r.data && r.data.error) || 'Could not save.');
        loadHome();
        return;
      }
      setSaved('Will retry', 'err');
      setTimeout(flush, 5000);
    }).catch(function () { S.saving = false; setSaved('Offline. Will save later.', 'err'); });
  }
  window.addEventListener('online', function () { flush(); });
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') flush(); });

  /* ---------- the app shell ---------- */
  function renderMain() {
    var h = S.home;
    var first = h.first || 'there';
    app.innerHTML = '<header class="top"><div><div class="brand">LCKD <small>Track</small></div><div class="hello">Hi ' + esc(first) + '</div></div>' +
      '<div style="display:flex;align-items:center;gap:10px"><span id="saved" class="saved"></span>' +
      '<button class="avatar" data-act="account" aria-label="Account">' + esc((first[0] || '?').toUpperCase()) + '</button></div></header>' +
      '<div id="page" class="page"></div>' +
      '<nav class="tabs" aria-label="Sections">' + tabBtn('train', 'Train') + tabBtn('progress', 'Progress') + tabBtn('week', 'This week') + tabBtn('body', 'Body') + '</nav>';
    renderTab();
  }

  function tabBtn(key, label) {
    return '<button class="tab" data-tab="' + key + '" aria-current="' + (S.tab === key) + '">' + ICON[key === 'week' ? 'week' : key] + '<span>' + label + '</span></button>';
  }

  function renderTab() {
    all('.tab').forEach(function (b) { b.setAttribute('aria-current', String(b.getAttribute('data-tab') === S.tab)); });
    var page = $('#page'); if (!page) return;
    var html = '';
    if (S.tab === 'train') html = trainHtml();
    else if (S.tab === 'progress') html = progressHtml();
    else if (S.tab === 'week') html = weekHtml();
    else html = bodyHtml();
    page.innerHTML = html;
    if (S.tab === 'week') ensureWeek();
    window.scrollTo(0, 0);
  }

  /* ---------- Train ---------- */
  function cycle() { return S.home && S.home.cycle; }

  function workoutOf(c, key) { for (var i = 0; i < c.workouts.length; i++) if (c.workouts[i].key === key) return c.workouts[i]; return c.workouts[0]; }

  function weekHasLogs(week, w) {
    var pre = week + '|' + w.key + '|';
    return Object.keys(S.logs).some(function (k) { var v = S.logs[k]; return k.indexOf(pre) === 0 && v && (v[0] !== null || v[1] !== null); });
  }

  function trainHtml() {
    var c = cycle();
    if (!c) return '<div class="empty"><b>No programme yet</b>Your coaches have not started a cycle. It will show up here as soon as they do.</div>';
    var h = '<div class="head"><h2>' + esc(c.name) + '</h2><p>' + cycleLine(c) + '</p></div>';
    if (c.state === 'upcoming') {
      h += '<div class="notice">This cycle has not started yet. Here is what is coming.</div>';
      c.workouts.forEach(function (w) { h += previewHtml(w); });
      return h;
    }
    var maxWeek = c.state === 'ended' ? c.weeks : Math.min(c.week, c.weeks);
    h += '<div><div class="label">Week</div><div class="pills" role="group" aria-label="Week">';
    for (var i = 1; i <= c.weeks; i++) {
      var any = c.workouts.some(function (w) { return weekHasLogs(i, w); });
      h += '<button class="pill" data-week="' + i + '" aria-pressed="' + (S.wk === i) + '"' + (i > maxWeek ? ' disabled' : '') + '>' + i + (any ? '<span class="tick">&#10003;</span>' : '') + '</button>';
    }
    h += '</div></div>';
    if (!S.wo || !c.workouts.some(function (w) { return w.key === S.wo; })) {
      var firstOpen = c.workouts.filter(function (w) { return !weekHasLogs(S.wk, w); })[0];
      S.wo = (firstOpen || c.workouts[0]).key;
    }
    h += '<div><div class="label">Workout</div><div class="pills" role="group" aria-label="Workout">';
    c.workouts.forEach(function (w) {
      h += '<button class="pill" data-wo="' + esc(w.key) + '" aria-pressed="' + (S.wo === w.key) + '">' + esc(w.name) + (weekHasLogs(S.wk, w) ? '<span class="tick">&#10003;</span>' : '') + '</button>';
    });
    h += '</div></div>';
    var w = workoutOf(c, S.wo);
    var readonly = c.state === 'ended';
    w.exercises.forEach(function (ex) { h += exerciseHtml(w, ex, readonly); });
    if (readonly) h += '<p class="empty">This cycle has finished, so it is view only.</p>';
    return h;
  }

  function cycleLine(c) {
    if (c.state === 'upcoming') return 'Starts in ' + c.startsIn + (c.startsIn === 1 ? ' day' : ' days');
    if (c.state === 'ended') return 'Finished. ' + c.weeks + ' weeks';
    return 'Week ' + c.week + ' of ' + c.weeks;
  }

  function previewHtml(w) {
    var h = '<div class="ex"><h3>' + esc(w.name) + '</h3>';
    w.exercises.forEach(function (ex) { h += '<div class="last"><b>' + esc(ex.name) + '</b> ' + esc(ex.sets + ' x ' + ex.reps) + '</div>'; });
    return h + '</div>';
  }

  // the most recent earlier week in which this exercise was logged -> { week, sets: [[w, r], ...] } or null
  function lastTime(w, ex, week) {
    for (var wk = week - 1; wk >= 1; wk--) {
      var sets = [], any = false;
      for (var s = 1; s <= ex.sets; s++) {
        var v = S.logs[wk + '|' + w.key + '|' + ex.key + '|' + s] || [null, null];
        sets.push(v); if (v[0] !== null || v[1] !== null) any = true;
      }
      if (any) return { week: wk, sets: sets };
    }
    return null;
  }

  function setText(v) {
    if (v[0] === null && v[1] === null) return '-';
    if (v[0] === null) return v[1] + ' reps';
    if (v[1] === null) return fmt(v[0], 1) + ' kg';
    return fmt(v[0], 1) + ' x ' + v[1];
  }

  function exerciseHtml(w, ex, readonly) {
    var prev = lastTime(w, ex, S.wk);
    var h = '<div class="ex"><div class="ex-head"><div><h3>' + esc(ex.name) + '</h3><div class="target">' + esc(ex.sets) + ' x ' + esc(ex.reps || '?') + '</div>' +
      (ex.note ? '<div class="note">' + esc(ex.note) + '</div>' : '') + '</div>' +
      (ex.video ? '<a class="vid" href="' + esc(ex.video) + '" target="_blank" rel="noopener noreferrer">' + ICON.play + 'Video</a>' : '') + '</div>';
    if (prev) h += '<div class="last">Week ' + prev.week + ': <b>' + prev.sets.map(setText).filter(function (t) { return t !== '-'; }).join(', ') + '</b></div>';
    h += '<div class="sets">';
    for (var s = 1; s <= ex.sets; s++) {
      var k = S.wk + '|' + w.key + '|' + ex.key + '|' + s;
      var v = S.logs[k] || [null, null];
      var pv = prev ? prev.sets[s - 1] : [null, null];
      h += '<div class="set"><span class="n">Set ' + s + '</span>' +
        '<div class="cell"><input type="text" inputmode="decimal" autocomplete="off" aria-label="' + esc(ex.name) + ' set ' + s + ' kilos" data-k="' + k + '" data-f="0" value="' + esc(v[0] === null ? '' : fmt(v[0], 1)) + '" placeholder="' + esc(pv[0] === null ? '' : fmt(pv[0], 1)) + '"' + (readonly ? ' readonly' : '') + '><span class="u">kg</span></div>' +
        '<div class="cell"><input type="text" inputmode="numeric" autocomplete="off" aria-label="' + esc(ex.name) + ' set ' + s + ' reps" data-k="' + k + '" data-f="1" value="' + esc(v[1] === null ? '' : String(v[1])) + '" placeholder="' + esc(pv[1] === null ? '' : String(pv[1])) + '"' + (readonly ? ' readonly' : '') + '><span class="u">reps</span></div></div>';
    }
    return h + '</div></div>';
  }

  function onSetInput(input) {
    var k = input.getAttribute('data-k'), f = +input.getAttribute('data-f');
    var raw = input.value.trim();
    var val = null;
    if (raw !== '') {
      val = num(raw);
      if (val === null || val < 0) { input.setCustomValidity('x'); return; }
      if (f === 1) val = Math.round(val);
    }
    var cur = S.logs[k] || [null, null];
    cur = [cur[0], cur[1]]; cur[f] = val;
    S.logs[k] = cur;
    queue(k);
  }

  /* ---------- Progress ---------- */
  function progressHtml() {
    var c = cycle();
    if (!c) return '<div class="empty"><b>Nothing to show yet</b>Once your coaches start a cycle and you log a workout, your progress shows up here.</div>';
    var sessions = {}, sets = 0, weeks = {};
    Object.keys(S.logs).forEach(function (k) {
      var v = S.logs[k]; if (!v || (v[0] === null && v[1] === null)) return;
      var p = k.split('|'); sets++; sessions[p[0] + '|' + p[1]] = 1; weeks[p[0]] = 1;
    });
    var h = '<div class="head"><h2>Your progress</h2><p>' + esc(c.name) + '</p></div>' +
      '<div class="stats"><div class="stat"><b>' + Object.keys(sessions).length + '</b><span>workouts</span></div><div class="stat"><b>' + sets + '</b><span>sets logged</span></div><div class="stat"><b>' + Object.keys(weeks).length + '</b><span>weeks active</span></div></div>';
    if (!sets) return h + '<div class="empty"><b>Log your first workout</b>Go to Train, pick this week and type in what you lifted.</div>';
    c.workouts.forEach(function (w) { w.exercises.forEach(function (ex) { h += progCard(c, w, ex); }); });
    return h;
  }

  function progCard(c, w, ex) {
    var perWeek = [], useWeight = false, i, s;
    for (i = 1; i <= c.weeks; i++) {
      var top = null, reps = 0, any = false, lines = [];
      for (s = 1; s <= ex.sets; s++) {
        var v = S.logs[i + '|' + w.key + '|' + ex.key + '|' + s];
        if (!v || (v[0] === null && v[1] === null)) continue;
        any = true; lines.push(setText(v));
        if (v[0] !== null && v[0] > 0) { useWeight = true; if (top === null || v[0] > top) top = v[0]; }
        if (v[1] !== null) reps += v[1];
      }
      perWeek.push({ week: i, any: any, top: top, reps: reps, lines: lines });
    }
    if (!perWeek.some(function (p) { return p.any; })) return '';
    var metric = function (p) { return useWeight ? p.top : p.reps; };
    var logged = perWeek.filter(function (p) { return p.any && metric(p) !== null && metric(p) > 0; });
    var max = 0; logged.forEach(function (p) { max = Math.max(max, metric(p)); });
    var delta = '', flat = true;
    if (logged.length >= 2) {
      var a = logged[0], b = logged[logged.length - 1], d = metric(b) - metric(a);
      var unit = useWeight ? ' kg' : ' reps';
      delta = (d > 0 ? '+' : d < 0 ? '' : '') + fmt(d, 1) + unit + ' since week ' + a.week; flat = d <= 0;
    }
    var h = '<div class="prog"><div class="prog-head"><h3>' + esc(ex.name) + '</h3>' + (delta ? '<span class="delta' + (flat ? ' flat' : '') + '">' + esc(delta) + '</span>' : '') + '</div>' +
      '<div class="bars" aria-hidden="true">';
    perWeek.forEach(function (p) {
      var m = metric(p), ht = p.any && m && max ? Math.max(6, Math.round(m / max * 100)) : 0;
      h += '<div class="bar' + (ht ? '' : ' none') + '">' + (ht ? '<em>' + esc(fmt(m, 1)) + '</em>' : '') + '<i style="height:' + (ht || 5) + '%"></i><span>' + p.week + '</span></div>';
    });
    h += '</div><details><summary>Week by week</summary>';
    perWeek.forEach(function (p) { if (p.any) h += '<div class="wk-line"><span>Week ' + p.week + '</span><span>' + esc(p.lines.join(', ')) + '</span></div>'; });
    return h + '</details></div>';
  }

  /* ---------- This week ---------- */
  function goals() { return (S.home && S.home.goals) || []; }
  function goalOf(key) { return goals().filter(function (g) { return g.key === key; })[0] || null; }

  function ensureWeek() {
    if (S.week && Date.now() - S.weekAt < 60000) return;
    api('GET', '/api/you/week').then(function (r) {
      if (!r.ok) { S.week = { error: true }; } else { S.week = r.data; S.weekAt = Date.now(); }
      if (S.tab === 'week') { var p = $('#page'); if (p) p.innerHTML = weekHtml(); }
    }).catch(function () { S.week = { error: true }; if (S.tab === 'week') { var p = $('#page'); if (p) p.innerHTML = weekHtml(); } });
  }

  var ZONES = [['S', 'Strength', 'zS'], ['C', 'Cardio', 'zC'], ['H', 'Hybrid', 'zH']];

  function weekHtml() {
    var g = goalOf(S.home.goal);
    var h = '<div class="head"><h2>This week</h2><p>Classes at LCKD, Sunday to Saturday</p></div>';
    var sg = S.home.suggest;
    if (!g && sg && goalOf(sg.key)) {
      h += '<div class="mix"><div class="label">Suggested for you</div><p><b>' + esc(sg.label) + '</b></p><p class="legend">' + esc(sg.why) + ' You can pick any goal you like.</p>' +
        '<button class="btn primary" data-goal="' + esc(sg.key) + '">Use this goal</button></div>';
    }
    h += '<div><div class="label">My goal</div><div class="goalbtns" role="group" aria-label="My goal">';
    goals().forEach(function (x) { h += '<button class="goalbtn" data-goal="' + esc(x.key) + '" aria-pressed="' + (S.home.goal === x.key) + '">' + esc(x.label) + '</button>'; });
    h += '</div></div>';
    var wk = S.week;
    if (!wk) return h + '<div class="skel"></div>';
    if (wk.error) return h + '<p class="empty">We could not load your classes. Pull down to try again later.</p>';
    h += '<div class="mix"><div class="label">' + (g ? 'Your mix for ' + esc(g.label) : 'Your classes so far') + '</div>';
    ZONES.forEach(function (z) {
      var k = z[0], done = wk.done[k] || 0, booked = wk.booked[k] || 0, target = g ? g[k] || 0 : 0;
      var dots = Math.max(target, done + booked);
      var d = '';
      for (var i = 0; i < dots; i++) d += '<span class="dot' + (i < done ? ' done' : i < done + booked ? ' booked' : '') + '"></span>';
      if (!g && !dots) d = '<span class="legend">None yet</span>';
      h += '<div class="mixrow ' + z[2] + '"><span class="zn">' + z[1] + '</span><span class="dots">' + d + '</span><span class="cnt"><b>' + done + '</b>' + (g ? ' / ' + target : '') + '</span></div>';
    });
    h += '<p class="legend">Filled = classes you attended. Dashed = booked, still to come.</p></div>';
    if (!g) h += '<p class="empty">Pick a goal to see how many Strength, Cardio and Hybrid classes to aim for each week.</p>';
    h += '<a class="btn" href="/schedule/">See the class schedule</a>';
    return h;
  }

  function chooseGoal(key) {
    var prev = S.home.goal;
    S.home.goal = key === S.home.goal ? '' : key;
    api('POST', '/api/you/goal', { goal: S.home.goal }).then(function (r) {
      if (!r.ok) { S.home.goal = prev; toast((r.data && r.data.error) || 'Could not save your goal.'); }
      if (S.tab === 'week') { var p = $('#page'); if (p) p.innerHTML = weekHtml(); }
    }).catch(function () { S.home.goal = prev; toast('No connection.'); });
    var p = $('#page'); if (p && S.tab === 'week') p.innerHTML = weekHtml();
  }

  /* ---------- Body ---------- */
  var EVAL_TEXT = { under: 'below normal', normal: 'normal', slightly_over: 'slightly above normal', over: 'above normal' };

  function bodyHtml() {
    var scans = S.home.scans || [];
    var h = '<div class="head"><h2>Body</h2><p>Your InBody results over time</p></div>';
    if (S.draft) return h + draftHtml();
    h += '<div class="scan"><div class="label">Add a result</div>' +
      '<p class="legend" style="margin-bottom:10px">' + (S.home.photoReading ? 'Take a photo of your InBody printout and we read the numbers for you. You check them before they are saved, and we do not keep the photo.' : 'Type in the numbers from your InBody printout.') + '</p>' +
      (S.home.photoReading ? '<label class="btn primary" for="photo" style="margin-top:0">Take or choose a photo</label><input id="photo" type="file" accept="image/*" hidden>' : '') +
      '<button class="btn' + (S.home.photoReading ? ' quiet' : ' primary') + '" data-act="typeScan">Type it in</button><p id="photoMsg" class="msg" hidden></p></div>';
    if (!scans.length) return h + '<div class="empty"><b>No results yet</b>Do an InBody test at the studio, then add your printout here to see your progress. Ask a coach about booking one.</div>';
    var latest = scans[0], first = scans[scans.length - 1], prev = scans[1];
    h += '<div class="scan"><div class="scan-date">Latest, ' + esc(dayLabel(latest.date)) + (latest.source === 'coach' ? ' (added by a coach)' : '') + '</div><div class="scan-grid">' +
      metric('Weight', latest.weight, prev && prev.weight, first.weight, 'kg', 1, 0) +
      metric('Muscle mass', latest.muscle, prev && prev.muscle, first.muscle, 'kg', 1, 1) +
      metric('Body fat', latest.fatPct, prev && prev.fatPct, first.fatPct, '%', 1, -1) +
      metric('Body fat mass', latest.fatMass, prev && prev.fatMass, first.fatMass, 'kg', 1, -1) +
      metric('Visceral fat', latest.visceral, prev && prev.visceral, first.visceral, '', 0, -1) +
      metric('InBody score', latest.score, prev && prev.score, first.score, '', 0, 1) + '</div>' +
      (latest.evalPbf ? '<p class="legend">Body fat is ' + esc(EVAL_TEXT[latest.evalPbf] || latest.evalPbf) + ' on your printout.</p>' : '') +
      (prev ? '<p class="legend">Arrows compare with your previous result (' + esc(dayLabel(prev.date)) + ').</p>' : '') + '</div>';
    h += '<div class="scan"><div class="label">History</div>';
    scans.forEach(function (s) {
      h += '<div class="hist"><span>' + esc(dayLabel(s.date)) + '</span><span>' + [s.weight !== null ? fmt(s.weight, 1) + ' kg' : '', s.fatPct !== null ? fmt(s.fatPct, 1) + '% fat' : '', s.muscle !== null ? fmt(s.muscle, 1) + ' kg muscle' : ''].filter(Boolean).join(' · ') +
        (s.source === 'member' ? ' <button class="linkbtn" style="display:inline;margin:0;padding:2px 6px" data-del="' + s.id + '">Remove</button>' : '') + '</span></div>';
    });
    return h + '</div>';
  }

  // good: +1 higher is better, -1 lower is better, 0 neutral
  function metric(label, v, prev, first, unit, dp, good) {
    if (v === null || v === undefined) return '';
    var d = '';
    if (prev !== null && prev !== undefined) {
      var diff = Math.round((v - prev) * 10) / 10;
      var cls = diff === 0 || good === 0 ? 'flat' : (diff > 0) === (good > 0) ? 'good' : 'bad';
      d = '<span class="d ' + cls + '">' + (diff > 0 ? '&#9650; ' : diff < 0 ? '&#9660; ' : '') + (diff === 0 ? 'no change' : esc(fmt(Math.abs(diff), dp)) + (unit ? ' ' + esc(unit) : '')) + '</span>';
    }
    return '<div class="metric"><b>' + esc(fmt(v, dp)) + (unit ? '<small style="font-size:13px;color:var(--dim)"> ' + esc(unit) + '</small>' : '') + '</b><span>' + esc(label) + '</span>' + d + '</div>';
  }

  var DRAFT_FIELDS = [
    ['weight', 'Weight', 'kg', 'decimal'], ['muscle', 'Muscle mass (SMM)', 'kg', 'decimal'], ['fatPct', 'Body fat (PBF)', '%', 'decimal'],
    ['fatMass', 'Body fat mass', 'kg', 'decimal'], ['bmi', 'BMI', '', 'decimal'], ['visceral', 'Visceral fat level', '', 'numeric'], ['score', 'InBody score', '', 'numeric']
  ];

  function draftHtml() {
    var d = S.draft, f = d.fields;
    var h = '<div class="scan"><div class="label">Check your numbers</div>' +
      (d.fromPhoto ? '<p class="legend">We read these from your photo. Compare each one with your printout and fix anything that is wrong.</p>' : '<p class="legend">Type the numbers from your printout. Leave out anything you do not have.</p>');
    (d.warnings || []).forEach(function (w) { h += '<div class="notice">' + esc(w) + '</div>'; });
    h += '<form id="scanForm" novalidate><label class="label" for="sd" style="margin-top:12px;display:block">Date of the test</label><input class="input" id="sd" type="date" value="' + esc(f.date || '') + '" max="' + esc(S.home.today) + '" required>';
    DRAFT_FIELDS.forEach(function (x) {
      h += '<label class="label" for="sf_' + x[0] + '" style="margin-top:12px;display:block">' + esc(x[1]) + (x[2] ? ' (' + x[2] + ')' : '') + '</label><input class="input" id="sf_' + x[0] + '" data-field="' + x[0] + '" type="text" inputmode="' + x[3] + '" autocomplete="off" value="' + esc(f[x[0]] === null || f[x[0]] === undefined ? '' : String(f[x[0]])) + '">';
    });
    h += '<p id="scanMsg" class="msg error" role="alert" hidden></p><button class="btn primary" type="submit" id="scanSave">Save result</button><button class="btn quiet" type="button" data-act="cancelScan">Cancel</button></form></div>';
    return h;
  }

  function shrinkImage(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        var max = 1800, s = Math.min(1, max / Math.max(img.width, img.height));
        var c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        var q = 0.85, data = c.toDataURL('image/jpeg', q);
        while (data.length > 1.9 * 1024 * 1024 && q > 0.4) { q -= 0.15; data = c.toDataURL('image/jpeg', q); }
        resolve(data.split(',')[1]);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('unreadable')); };
      img.src = url;
    });
  }

  function onPhoto(file) {
    var msg = $('#photoMsg'); if (!file || !msg) return;
    msg.hidden = false; msg.className = 'msg'; msg.textContent = 'Reading your printout. This takes a few seconds.';
    shrinkImage(file).then(function (b64) {
      return api('POST', '/api/you/scan/read', { type: 'image/jpeg', image: b64 });
    }).then(function (r) {
      if (r.status === 401 || r.status === 403) { S.me = null; renderSignIn(); return; }
      if (!r.ok) {
        msg = $('#photoMsg'); if (msg) { msg.className = 'msg error'; msg.textContent = (r.data && r.data.error) || 'We could not read that photo.'; }
        return;
      }
      S.draft = { fromPhoto: true, fields: r.data.fields, warnings: r.data.warnings || [] };
      renderTab();
    }).catch(function () {
      msg = $('#photoMsg'); if (msg) { msg.className = 'msg error'; msg.textContent = 'We could not open that photo. Try another one.'; }
    });
  }

  function saveDraft() {
    var d = S.draft, btn = $('#scanSave'), m = $('#scanMsg');
    var body = { date: $('#sd').value, heightCm: d.fields.heightCm, evalPbf: d.fields.evalPbf, evalBmi: d.fields.evalBmi };
    DRAFT_FIELDS.forEach(function (x) { var v = $('#sf_' + x[0]).value.trim(); body[x[0]] = v === '' ? null : v; });
    if (!body.date) { m.hidden = false; m.textContent = 'Pick the date of the test.'; return; }
    btn.disabled = true;
    api('POST', '/api/you/scan', body).then(function (r) {
      btn.disabled = false;
      if (!r.ok) { m.hidden = false; m.textContent = (r.data && r.data.error) || 'Could not save.'; return; }
      S.home.scans = r.data.scans; S.draft = null;
      // the suggestion may have changed: ask again quietly
      api('GET', '/api/you/home').then(function (h) { if (h.ok) { S.home.suggest = h.data.suggest; } });
      toast('Saved'); renderTab();
    }).catch(function () { btn.disabled = false; m.hidden = false; m.textContent = 'No connection. Try again.'; });
  }

  /* ---------- account ---------- */
  function accountSheet() {
    var d = document.createElement('div'); d.className = 'sheet'; d.id = 'sheet';
    d.innerHTML = '<div class="sheet-card" role="dialog" aria-modal="true" aria-label="Account"><h3>' + esc(S.home.first || 'Account') + '</h3><p>' + esc(S.home.email || '') + '</p>' +
      '<a href="/you/privacy/">Privacy notice</a><button class="btn" data-act="signout">Sign out</button><button class="btn quiet" data-act="closeSheet">Close</button></div>';
    document.body.appendChild(d);
  }
  function closeSheet() { var s = $('#sheet'); if (s) s.remove(); }

  function signOut() {
    flush();
    api('POST', '/api/you/logout', {}).then(function () { S.me = null; S.home = null; closeSheet(); renderSignIn(); });
  }

  /* ---------- events ---------- */
  app.addEventListener('click', function (e) {
    var t = e.target.closest('[data-act],[data-tab],[data-week],[data-wo],[data-goal],[data-del]');
    if (!t) return;
    if (t.hasAttribute('data-tab')) { S.tab = t.getAttribute('data-tab'); S.draft = null; renderTab(); return; }
    if (t.hasAttribute('data-week')) { S.wk = +t.getAttribute('data-week'); S.wo = ''; renderTab(); return; }
    if (t.hasAttribute('data-wo')) { S.wo = t.getAttribute('data-wo'); renderTab(); return; }
    if (t.hasAttribute('data-goal')) { chooseGoal(t.getAttribute('data-goal')); return; }
    if (t.hasAttribute('data-del')) {
      if (!confirm('Remove this result?')) return;
      api('POST', '/api/you/scan/delete', { id: +t.getAttribute('data-del') }).then(function (r) {
        if (r.ok) { S.home.scans = r.data.scans; renderTab(); } else toast((r.data && r.data.error) || 'Could not remove it.');
      });
      return;
    }
    var act = t.getAttribute('data-act');
    if (act === 'reload') { boot(); }
    else if (act === 'signout') signOut();
    else if (act === 'account') accountSheet();
    else if (act === 'typeScan') { S.draft = { fromPhoto: false, fields: { date: S.home.today }, warnings: [] }; renderTab(); }
    else if (act === 'cancelScan') { S.draft = null; renderTab(); }
    else if (act === 'confirm') {
      api('POST', '/api/you/link', {}).then(function (r) {
        if (r.ok) { S.me = { status: 'linked' }; loadHome(); } else setMsg((r.data && r.data.error) || 'That did not work.', 'error');
      });
    }
    else if (act === 'notme') renderPin();
    else if (act === 'resend') sendCode(t.getAttribute('data-email'), true);
  });

  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-act="signout"],[data-act="closeSheet"]');
    if (!t || app.contains(t)) return;
    if (t.getAttribute('data-act') === 'signout') signOut(); else closeSheet();
  });

  app.addEventListener('input', function (e) {
    var t = e.target;
    if (t.matches && t.matches('input[data-k]')) { t.setCustomValidity(''); onSetInput(t); }
  });
  app.addEventListener('change', function (e) {
    var t = e.target;
    if (t && t.id === 'photo' && t.files && t.files[0]) onPhoto(t.files[0]);
  });

  function sendCode(email, again) {
    var btn = $('#sendBtn'); if (btn) btn.disabled = true;
    api('POST', '/api/you/auth/code/send', { email: email }).then(function (r) {
      if (btn) btn.disabled = false;
      if (!r.ok) { setMsg((r.data && r.data.error) || 'We could not send the email.', 'error'); return; }
      if (again) { setMsg('A new code is on its way.', 'ok'); return; }
      renderCodeStep(email);
    }).catch(function () { if (btn) btn.disabled = false; setMsg('No connection. Try again.', 'error'); });
  }

  app.addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.target;
    if (f.id === 'emailForm') {
      var email = $('#email').value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setMsg('Type a valid email address.', 'error'); return; }
      sendCode(email, false);
    } else if (f.id === 'codeForm') {
      var code = $('#code').value.replace(/\D/g, '');
      var em = $('[data-act="resend"]').getAttribute('data-email');
      if (code.length !== 6) { setMsg('Type the 6-digit code.', 'error'); return; }
      $('#verifyBtn').disabled = true;
      api('POST', '/api/you/auth/code/verify', { email: em, code: code }).then(function (r) {
        var b = $('#verifyBtn'); if (b) b.disabled = false;
        if (r.ok) { boot(); } else setMsg((r.data && r.data.error) || 'That code did not work.', 'error');
      }).catch(function () { var b = $('#verifyBtn'); if (b) b.disabled = false; setMsg('No connection. Try again.', 'error'); });
    } else if (f.id === 'pinForm') {
      var pin = $('#pin').value.replace(/\D/g, ''), name = $('#pname').value.trim();
      if (pin.length < 3) { setMsg('Type your G8TS PIN (numbers only).', 'error'); return; }
      if (name.length < 2) { setMsg('Type your name.', 'error'); return; }
      $('#pinBtn').disabled = true;
      api('POST', '/api/you/request', { pin: pin, name: name }).then(function (r) {
        if (r.ok) { S.me = { status: 'pending', email: S.me && S.me.email }; renderPending(); }
        else { var b = $('#pinBtn'); if (b) b.disabled = false; setMsg((r.data && r.data.error) || 'Could not send it.', 'error'); }
      }).catch(function () { var b = $('#pinBtn'); if (b) b.disabled = false; setMsg('No connection. Try again.', 'error'); });
    } else if (f.id === 'scanForm') {
      saveDraft();
    }
  });

  boot();
})();

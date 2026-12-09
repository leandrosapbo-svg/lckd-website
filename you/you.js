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
    rewards: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7M7.5 8a2.5 2.5 0 0 1 0-5C11 3 12 8 12 8s1-5 4.5-5a2.5 2.5 0 0 1 0 5"/></svg>',
    play: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>',
    google: '<svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>'
  };

  /* ---------- state ---------- */
  var S = {
    opts: { google: false, email: false },
    me: null,
    home: null,
    week: null, weekAt: 0, weekReq: 0,   // weekReq: id of the /api/you/week request in flight (0 = none)
    card: null, cardAt: 0, // the loyalty card
    tab: 'train',
    view: 'lifts',    // Train tab: 'lifts' (the exercises) or 'plan' (the 6-week programme, when there is one)
    cat: '',          // key of the exercise category that is open ('' = the list of categories)
    lift: '',         // key of the exercise that is open
    day: '',          // the day being logged on the open exercise
    rows: 0,          // set rows asked for with "Add a set"
    pview: 'exercises', // Progress tab: 'exercises' (the weights they logged, shown first) or 'badges' (their achievements)
    lifts: {},        // 'exercise|day|set' -> [weight|null, reps|null], on an erg machine [seconds|null, meters|null]
    wk: 0,            // week shown on the 6-week plan
    wo: '',           // workout key shown on the 6-week plan
    logs: {},         // 'week|wkey|ekey|set' -> [weight|null, reps|null]
    outbox: {},       // 'L|' + lift key, or a plan key -> entry waiting to be saved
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
      '<p class="lede">Log your lifts and erg machine times and watch yourself improve.</p>';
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
      '<p id="signMsg" class="msg" role="alert" hidden></p>' + pinHelp() + '<p class="fineprint">Still stuck? Ask at the studio.</p>' + signOutLink() + '</div></div>';
  }

  // where the PIN is shown in the booking app (the picture is a made-up member, "john.doe")
  function pinHelp() {
    return '<div class="pinhelp"><h2>How to find your PIN</h2>' +
      '<ol><li>Open the LCKD app you book your classes in.</li><li>Tap <b>Profile</b>, the person icon at the bottom right.</li><li>Your PIN is under your name.</li></ol>' +
      '<img src="/you/pin-help.png" width="560" height="446" alt="Example of the Profile screen in the LCKD app: the PIN is under the name, and Profile is the person icon at the bottom right."></div>';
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
      S.week = null; S.weekAt = 0; S.weekReq = 0; // classes and badges are fetched again, never left over from another sign-in (nor an answer still on its way)
      S.logs = {};
      (r.data.logs || []).forEach(function (l) { S.logs[l[0] + '|' + l[1] + '|' + l[2] + '|' + l[3]] = [l[4], l[5]]; });
      S.lifts = {};
      (r.data.liftLogs || []).forEach(function (l) { S.lifts[l[0] + '|' + l[1] + '|' + l[2]] = [l[3], l[4]]; });
      if (!S.day || S.day > r.data.today) S.day = r.data.today;
      claimOutbox((r.data.email || '') + '/' + (r.data.first || ''));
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
  // unsent sets belong to whoever typed them: if someone else signs in on this phone, they must not receive them
  function claimOutbox(owner) {
    var was = store('lckd_you_owner');
    if (was && was !== owner) { S.outbox = {}; saveOutbox(); }
    store('lckd_you_owner', owner);
  }
  function isLiftKey(k) { return k.indexOf('L|') === 0; }
  function mergeOutbox() {
    // sets typed but not yet saved (last visit ended offline) win over what the server has
    Object.keys(S.outbox).forEach(function (k) {
      var e = S.outbox[k];
      if (isLiftKey(k)) S.lifts[k.slice(2)] = 'secs' in e ? [e.secs, e.meters] : [e.weight, e.reps];
      else S.logs[k] = [e.weight, e.reps];
    });
  }

  var flushTimer = null;
  function queue(k) {
    var p = k.split('|');
    if (isLiftKey(k)) {
      var l = S.lifts[k.slice(2)] || [null, null];
      S.outbox[k] = isErg(liftOf(p[1])) ? { lift: p[1], day: p[2], set: +p[3], secs: l[0], meters: l[1] }
        : { lift: p[1], day: p[2], set: +p[3], weight: l[0], reps: l[1] };
    } else {
      var v = S.logs[k] || [null, null];
      S.outbox[k] = { week: +p[0], w: p[1], e: p[2], set: +p[3], weight: v[0], reps: v[1] };
    }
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
    // main lifts and the 6-week plan are saved by different addresses: one kind per request
    var lifting = isLiftKey(keys[0]);
    var batch = keys.filter(function (k) { return isLiftKey(k) === lifting; }).slice(0, 80).map(function (k) { return { k: k, e: S.outbox[k] }; });
    api('POST', lifting ? '/api/you/lift' : '/api/you/log', { entries: batch.map(function (b) { return b.e; }) }).then(function (r) {
      S.saving = false;
      if (r.status === 401 || r.status === 403) { setSaved('Signed out', 'err'); toast('Please sign in again.'); S.me = null; renderSignIn(); return; }
      if (r.ok) {
        batch.forEach(function (b) {
          var cur = S.outbox[b.k];
          if (cur && JSON.stringify(cur) === JSON.stringify(b.e)) delete S.outbox[b.k]; // not typed over meanwhile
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
      '<nav class="tabs" aria-label="Sections">' + tabBtn('train', 'Train') + tabBtn('progress', 'Progress') + tabBtn('week', 'This week') + (h.loyalty ? tabBtn('rewards', 'Rewards') : '') + tabBtn('body', 'Body') + '</nav>';
    if (S.tab === 'rewards' && !h.loyalty) S.tab = 'train';
    renderTab();
  }

  function tabBtn(key, label) {
    return '<button class="tab" data-tab="' + key + '" aria-current="' + (S.tab === key) + '">' + ICON[key] + '<span>' + label + '</span></button>';
  }

  function renderTab(stay) {
    all('.tab').forEach(function (b) { b.setAttribute('aria-current', String(b.getAttribute('data-tab') === S.tab)); });
    var page = $('#page'); if (!page) return;
    var html = '';
    if (S.tab === 'train') html = trainHtml();
    else if (S.tab === 'progress') html = progressHtml();
    else if (S.tab === 'week') html = weekHtml();
    else if (S.tab === 'rewards') html = rewardsHtml();
    else html = bodyHtml();
    page.innerHTML = html;
    // the Progress tab opens on Exercises now, so its achievements are fetched ahead and are ready when that button is tapped
    if (S.tab === 'week' || S.tab === 'progress') ensureWeek();
    if (S.tab === 'rewards') ensureCard();
    if (!stay) window.scrollTo(0, 0);
  }

  /* ---------- Train ---------- */
  function cycle() { return S.home && S.home.cycle; }

  // Exercises are three taps deep: the categories, then the exercises in one, then the exercise itself.
  function trainHtml() {
    var c = cycle(), l = S.lift && liftOf(S.lift), g = S.cat && groupOf(S.cat);
    if (l) return liftHtml(l);
    if (g) return categoryHtml(g);
    if (!c) return categoriesHtml();
    var sw = '<div class="seg" role="group" aria-label="What to log">' +
      '<button data-view="lifts" aria-pressed="' + (S.view !== 'plan') + '">Exercises</button>' +
      '<button data-view="plan" aria-pressed="' + (S.view === 'plan') + '">6-week plan</button></div>';
    return sw + (S.view === 'plan' ? planHtml() : categoriesHtml());
  }

  /* ---------- Exercises (main lifts and erg machines): any day, no programme needed ---------- */
  var LOAD_HINT = {
    bar: 'Type the total weight, bar included.',
    db: 'Type the weight of one dumbbell.',
    smith: 'Type the plates you added to the Smith machine.',
    erg: 'Copy your time and meters from the machine. Type 730 for 7:30.'
  };
  function isErg(l) { return !!l && l.load === 'erg'; }

  function liftGroups() { return (S.home && S.home.liftGroups) || []; }
  function liftOf(key) {
    var found = null;
    liftGroups().forEach(function (g) { g.lifts.forEach(function (l) { if (l.key === key) found = l; }); });
    return found;
  }
  function groupOf(key) { return liftGroups().filter(function (g) { return g.key === key; })[0] || null; }
  function groupOfLift(key) { return liftGroups().filter(function (g) { return g.lifts.some(function (l) { return l.key === key; }); })[0] || null; }

  function shortDay(d) {
    if (S.home && d === S.home.today) return 'today';
    return new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  }
  function addDays(d, n) { var t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); }

  // every day this lift was logged, oldest first: [{ day, bySet: { n: [w, r] }, sets: [[w, r]], maxSet }]
  function sessionsOf(key) {
    var days = {};
    Object.keys(S.lifts).forEach(function (k) {
      var p = k.split('|'); if (p[0] !== key) return;
      var v = S.lifts[k]; if (!v || (v[0] === null && v[1] === null)) return;
      (days[p[1]] = days[p[1]] || {})[p[2]] = v;
    });
    return Object.keys(days).sort().map(function (d) {
      var nums = Object.keys(days[d]).map(Number).sort(function (a, b) { return a - b; });
      return { day: d, bySet: days[d], sets: nums.map(function (n) { return days[d][n]; }), maxSet: nums[nums.length - 1] };
    });
  }

  // the heaviest set of a session or of all sessions -> { weight, reps, day } or null. A set of 0 reps does not count.
  function bestOf(sessions) {
    var best = null;
    sessions.forEach(function (s) {
      s.sets.forEach(function (v) {
        if (v[0] === null || v[0] <= 0 || v[1] === 0) return;
        if (!best || v[0] > best.weight || (v[0] === best.weight && (v[1] || 0) > (best.reps || 0))) best = { weight: v[0], reps: v[1], day: s.day };
      });
    });
    return best;
  }

  function setsText(sets, l) { return sets.map(isErg(l) ? ergText : setText).join(', '); }

  /* ---------- erg machines: a set is [seconds, meters] ---------- */
  // a time as typed: "7:30", "7.30", or digits only, like on a microwave ("730" = 7:30, "45" = 45 seconds).
  // The tenths the machines show are left off ("1:52.3" is 1:52).
  function readTime(v) {
    var t = String(v).trim().replace(/^(.*[:.,].*)[.,]\d$/, '$1').replace(/[:.,]$/, '');
    if (/^\d{1,6}$/.test(t)) return t.length <= 2 ? +t : +t.slice(0, -2) * 60 + +t.slice(-2);
    var p = t.split(/[:.,]/);
    if (p.length < 2 || p.length > 3 || !p.every(function (x) { return /^\d{1,3}$/.test(x); })) return null;
    return p.reduce(function (sum, x) { return sum * 60 + +x; }, 0);
  }
  function fmtTime(secs) {
    var s = Math.round(secs), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60);
    var two = function (n) { return (n < 10 ? '0' : '') + n; };
    return (h ? h + ':' + two(m) : m) + ':' + two(s % 60);
  }
  // meters are whole, and may be typed with a thousands comma or space ("2,000")
  function readMeters(v) { var t = String(v).replace(/[\s,]/g, ''); return /^\d+$/.test(t) ? +t : null; }
  function ergText(v) {
    if (v[0] === null && v[1] === null) return '-';
    if (v[0] === null) return v[1] + ' m';
    if (v[1] === null) return fmtTime(v[0]);
    return v[1] + ' m in ' + fmtTime(v[0]);
  }
  // seconds per `per` meters (lower is faster); null unless the set has both a time and meters
  function paceOf(v, per) { return v[0] > 0 && v[1] > 0 ? v[0] / v[1] * per : null; }
  function bestPace(sessions, per) {
    var best = null;
    sessions.forEach(function (s) {
      s.sets.forEach(function (v) {
        var p = paceOf(v, per);
        if (p !== null && (!best || p <= best.pace)) best = { pace: p, secs: v[0], meters: v[1], day: s.day };
      });
    });
    return best;
  }

  /* ---------- set boxes: type the number, or step it with − and + ---------- */
  // the kinds of box. step: what − and + move by (they land on multiples of it); start: what + gives an empty box
  var BOX = {
    kg: { head: 'Weight (kg)', what: ' kilos', mode: 'decimal', step: 5, start: 5, max: 600, dp: 2, read: num, show: function (v) { return fmt(v, 2); } },
    reps: { head: 'Reps', what: ' reps', mode: 'numeric', step: 1, start: 1, max: 500, dp: 0, read: num, show: function (v) { return fmt(v, 0); } },
    time: { head: 'Time (min:sec)', what: ' time', mode: 'numeric', step: 5, start: 60, max: 21600, dp: 0, read: readTime, show: fmtTime },
    meters: { head: 'Meters', what: ' meters', mode: 'numeric', step: 50, start: 500, max: 100000, dp: 0, read: readMeters, show: function (v) { return fmt(v, 0); } }
  };
  var KG_REPS = ['kg', 'reps'], TIME_METERS = ['time', 'meters'];

  function setHead(kinds) { return '<div class="sethead" aria-hidden="true"><span>#</span><span>' + BOX[kinds[0]].head + '</span><span>' + BOX[kinds[1]].head + '</span></div>'; }

  // f: 0 = first box of the set, 1 = second; attr is the data attribute the box is saved by (data-l exercise, data-k plan)
  function stepBox(attr, key, f, kind, value, last, label, readonly) {
    var box = BOX[kind], what = label + box.what;
    var btn = function (dir) {
      return '<button type="button" class="sb" data-step="' + dir + '" aria-label="' + esc((dir > 0 ? 'More: ' : 'Less: ') + what) + '"' + (readonly ? ' disabled' : '') + '>' + (dir > 0 ? '+' : '&minus;') + '</button>';
    };
    return '<div class="stp">' + btn(-1) +
      '<input type="text" inputmode="' + box.mode + '" autocomplete="off" aria-label="' + esc(what) + '" ' + attr + '="' + esc(key) + '" data-f="' + f + '" data-u="' + kind + '" value="' + esc(value === null ? '' : box.show(value)) + '" placeholder="' + esc(last === null ? '' : box.show(last)) + '"' + (readonly ? ' readonly' : '') + '>' +
      btn(1) + '</div>';
  }

  function setRow(attr, key, n, v, last, label, readonly, kinds) {
    return '<div class="set"><span class="n">' + n + '</span>' + stepBox(attr, key, 0, kinds[0], v[0], last[0], label, readonly) + stepBox(attr, key, 1, kinds[1], v[1], last[1], label, readonly) + '</div>';
  }

  // Weight moves between multiples of 5 (82.5 goes up to 85 or down to 80), reps one by one, time by 5 seconds and meters
  // by 50. The first tap on an empty box brings in a starting number: last time's (the grey one), else the set above.
  function onStep(btn) {
    var input = btn.parentNode.querySelector('input');
    if (!input || input.readOnly) return;
    var f = +input.getAttribute('data-f'), dir = +btn.getAttribute('data-step'), box = BOX[input.getAttribute('data-u')];
    var cur = box.read(input.value), next;
    if (cur === null) {
      var start = box.read(input.placeholder);
      if (start === null) {
        var row = btn.closest('.set'), above = row && row.previousElementSibling;
        var other = above && above.querySelector('input[data-f="' + f + '"]');
        if (other) start = box.read(other.value);
      }
      if (start !== null) next = start;
      else if (dir > 0) next = box.start;
      else return;
    } else if (box.step === 1) {
      next = Math.round(cur) + dir;
    } else {
      next = box.step * (dir > 0 ? Math.floor(cur / box.step) + 1 : Math.ceil(cur / box.step) - 1);
    }
    input.value = box.show(Math.min(box.max, Math.max(0, next)));
    input.dispatchEvent(new Event('input', { bubbles: true })); // saved the same way as a typed number
  }

  // the number on the right of an exercise in the list: the heaviest lift, or the fastest pace on an erg
  function rowBest(l, ses) {
    if (isErg(l)) {
      var p = bestPace(ses, l.per);
      return p ? { big: fmtTime(p.pace), small: 'best /' + l.per + ' m' } : null;
    }
    var b = bestOf(ses);
    return b ? { big: fmt(b.weight, 2), small: 'best kg' } : null;
  }

  // the first screen: one tile per category, so the list is short. Each tile says how many of its exercises have numbers.
  function categoriesHtml() {
    var h = '<div class="head"><h2>Exercises</h2><p>Pick a category, then an exercise.</p></div><div class="cats">';
    var seen = {};
    Object.keys(S.lifts).forEach(function (k) { var v = S.lifts[k]; if (v && (v[0] !== null || v[1] !== null)) seen[k.split('|')[0]] = 1; });
    liftGroups().forEach(function (g) {
      var total = g.lifts.length, done = g.lifts.filter(function (l) { return seen[l.key]; }).length;
      var text = !done ? total + (total === 1 ? ' exercise' : ' exercises') : done === total ? (total === 1 ? 'Logged' : 'All ' + total + ' logged') : done + ' of ' + total + ' logged';
      h += '<button class="cat" data-cat="' + esc(g.key) + '"><b>' + esc(g.name) + '</b><small' + (done ? ' class="on"' : '') + '>' + esc(text) + '</small></button>';
    });
    return h + '</div>';
  }

  // the exercises of one category
  function categoryHtml(g) {
    var h = '<button class="backbtn" data-act="backCats">&#8249; Categories</button>' +
      '<div class="head"><h2>' + esc(g.name) + '</h2><p>Tap one and type what you did.</p></div><div class="lifts">';
    g.lifts.forEach(function (l) {
      var ses = sessionsOf(l.key), best = rowBest(l, ses), last = ses[ses.length - 1];
      h += '<button class="liftrow" data-lift="' + esc(l.key) + '"><span class="ln"><b>' + esc(l.name) + '</b><small>' +
        (last ? esc('Last, ' + shortDay(last.day) + ': ' + setsText(last.sets, l)) : 'Not logged yet') + '</small></span>' +
        (best ? '<span class="best"><b>' + esc(best.big) + '</b><small>' + esc(best.small) + '</small></span>' : '<span class="chev" aria-hidden="true">&#8250;</span>') + '</button>';
    });
    return h + '</div>';
  }

  function bestHtml(ses, l) {
    var b = isErg(l) ? bestPace(ses, l.per) : bestOf(ses);
    if (!b) return '';
    var what = isErg(l) ? fmtTime(b.pace) + ' /' + l.per + ' m' : fmt(b.weight, 2) + ' kg' + (b.reps !== null ? ' x ' + b.reps : '');
    var when = (isErg(l) ? ergText([b.secs, b.meters]) + ', ' : '') + shortDay(b.day);
    return '<div class="bestbox"><span>' + (isErg(l) ? 'Best pace so far' : 'Best so far') + '</span><b>' + esc(what) + '</b><small>' + esc(when) + '</small></div>';
  }

  function liftHtml(l) {
    var ses = sessionsOf(l.key), day = S.day, erg = isErg(l), kinds = erg ? TIME_METERS : KG_REPS;
    var cur = ses.filter(function (s) { return s.day === day; })[0];
    var prev = ses.filter(function (s) { return s.day < day; }).pop();
    var rows = Math.min(10, Math.max(erg ? 1 : 3, S.rows, cur ? cur.maxSet : 0, prev ? prev.maxSet : 0));
    var g = groupOfLift(l.key);
    var h = '<button class="backbtn" data-act="backLifts">&#8249; ' + esc(g ? g.name : 'Exercises') + '</button>' +
      '<div class="head"><h2>' + esc(l.name) + '</h2><p>' + esc(LOAD_HINT[l.load] || '') + '</p></div>' +
      '<div id="bestBox">' + bestHtml(ses, l) + '</div>' +
      '<div><label class="label" for="liftDay">Day</label><input class="input" id="liftDay" type="date" value="' + esc(day) + '" max="' + esc(S.home.today) + '" min="' + esc(addDays(S.home.today, -365)) + '"></div>' +
      '<div class="ex"><div class="last" style="margin-top:0">' + (prev ? 'Last time, ' + esc(shortDay(prev.day)) + ': <b>' + esc(setsText(prev.sets, l)) + '</b>' : 'No earlier session. Enter your sets below.') + '</div><div class="sets">' + setHead(kinds);
    for (var s = 1; s <= rows; s++) {
      var k = 'L|' + l.key + '|' + day + '|' + s;
      h += setRow('data-l', k, s, S.lifts[k.slice(2)] || [null, null], (prev && prev.bySet[s]) || [null, null], 'Set ' + s, false, kinds);
    }
    h += '</div>' + (rows < 10 ? '<button class="btn quiet" data-act="addSet" data-rows="' + rows + '">Add a set</button>' : '') +
      '<p class="legend">Type a number, or use &minus; and + (' + (erg ? '5 seconds, 50 m' : '5 kg, 1 rep') + '). Saved automatically. Clear both boxes to remove a set.</p></div>' +
      '<div id="liftHist">' + (ses.length ? liftCard(l, ses, 'Your history') : '') + '</div>';
    return h;
  }

  function onLiftInput(input) {
    var k = input.getAttribute('data-l'), f = +input.getAttribute('data-f'), box = BOX[input.getAttribute('data-u')];
    var raw = input.value.trim(), val = null;
    if (raw !== '') {
      val = box.read(raw);
      if (val === null || val < 0 || val > box.max) { input.classList.add('bad'); setSaved('Check that number', 'err'); return; }
      var round = Math.pow(10, box.dp);
      val = Math.round(val * round) / round;
    }
    input.classList.remove('bad');
    var cur = S.lifts[k.slice(2)] || [null, null];
    cur = [cur[0], cur[1]]; cur[f] = val;
    S.lifts[k.slice(2)] = cur;
    queue(k);
    // the best and the history follow along, without redrawing the boxes being typed in
    var l = liftOf(S.lift); if (!l) return;
    var ses = sessionsOf(l.key);
    var b = $('#bestBox'); if (b) b.innerHTML = bestHtml(ses, l);
    var hist = $('#liftHist'); if (hist) hist.innerHTML = ses.length ? liftCard(l, ses, 'Your history') : '';
  }

  // a bar's fill: its share (0-100) of the tallest bar, in pixels so it keeps that proportion; 0 = nothing logged
  var BAR_PX = 48;
  function barFill(share) { return '<i style="height:' + (share ? Math.max(3, Math.round(share / 100 * BAR_PX)) : 3) + 'px"></i>'; }

  // bars for the best set of each of the last 8 sessions, and every session underneath. A lift: the heaviest set.
  // An erg machine: the fastest pace, and a taller bar is faster.
  function liftCard(l, ses, title) {
    var erg = isErg(l);
    var top = function (s) { var b = erg ? bestPace([s], l.per) : bestOf([s]); return b ? (erg ? b.pace : b.weight) : null; };
    var shown = ses.slice(-8), ref = null; // the heaviest weight, or the fastest pace, among the bars
    shown.forEach(function (s) { var m = top(s); if (m !== null && (ref === null || (erg ? m < ref : m > ref))) ref = m; });
    var counted = ses.filter(function (s) { return top(s) !== null; });
    var delta = '', flat = true;
    if (counted.length >= 2) {
      var first = top(counted[0]), latest = top(counted[counted.length - 1]), d;
      if (erg) {
        d = Math.round(first) - Math.round(latest); // seconds gained on the pace
        delta = d ? Math.abs(d) + ' s ' + (d > 0 ? 'faster' : 'slower') : 'Same pace';
      } else {
        d = Math.round((latest - first) * 100) / 100;
        delta = (d > 0 ? '+' : '') + fmt(d, 2) + ' kg';
      }
      delta += ' since ' + shortDay(counted[0].day); flat = d <= 0;
    }
    var h = '<div class="prog"><div class="prog-head"><h3>' + esc(title) + '</h3>' + (delta ? '<span class="delta' + (flat ? ' flat' : '') + '">' + esc(delta) + '</span>' : '') + '</div>';
    if (ref !== null) {
      h += '<div class="bars" aria-hidden="true">';
      shown.forEach(function (s) {
        var m = top(s), ht = m ? Math.max(6, Math.round((erg ? ref / m : m / ref) * 100)) : 0;
        var date = +s.day.slice(8) + '/' + +s.day.slice(5, 7);
        h += '<div class="bar' + (ht ? '' : ' none') + '">' + (ht ? '<em>' + esc(erg ? fmtTime(m) : fmt(m, 2)) + '</em>' : '') + barFill(ht) + '<span>' + date + '</span></div>';
      });
      h += '</div>' + (erg ? '<p class="legend">Pace per ' + l.per + ' m. A taller bar is faster.</p>' : '');
    } else {
      h += '<p class="legend">' + (erg ? 'Add both time and meters to see your pace.' : 'Add the kilos to see your bars.') + '</p>';
    }
    h += '<details><summary>All sessions</summary>';
    ses.slice().reverse().slice(0, 60).forEach(function (s) { h += '<div class="wk-line"><span>' + esc(shortDay(s.day)) + '</span><span>' + esc(setsText(s.sets, l)) + '</span></div>'; });
    return h + '</details></div>';
  }

  // Each step in gets a history entry, so the phone's back button goes one step out: exercise, category, categories.
  function openCat(key) {
    S.cat = key;
    try { history.pushState({ cat: key }, ''); } catch (e) { /* the back button on the page still works */ }
    renderTab();
  }
  function closeCat() { S.cat = ''; renderTab(); }
  function openLift(key) {
    var g = groupOfLift(key);
    S.lift = key; S.cat = g ? g.key : S.cat; S.rows = 0; S.day = S.home.today;
    try { history.pushState({ cat: S.cat, lift: key }, ''); } catch (e) { /* the back button on the page still works */ }
    renderTab();
  }
  function closeLift() { var g = S.lift && groupOfLift(S.lift); S.lift = ''; if (g) S.cat = g.key; renderTab(); }
  // The phone's back button goes one step out, whatever entry of the history it lands on: the entries left behind by
  // leaving through another tab are old, so what the screen shows never comes from the entry itself.
  window.addEventListener('popstate', function () {
    if (!S.home || S.tab !== 'train') return;
    if (S.lift) closeLift(); else if (S.cat) closeCat();
  });

  /* ---------- the 6-week plan ---------- */

  function workoutOf(c, key) { for (var i = 0; i < c.workouts.length; i++) if (c.workouts[i].key === key) return c.workouts[i]; return c.workouts[0]; }

  function weekHasLogs(week, w) {
    var pre = week + '|' + w.key + '|';
    return Object.keys(S.logs).some(function (k) { var v = S.logs[k]; return k.indexOf(pre) === 0 && v && (v[0] !== null || v[1] !== null); });
  }

  function planHtml() {
    var c = cycle();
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
    if (v[1] === null) return fmt(v[0], 2) + ' kg';
    return fmt(v[0], 2) + ' x ' + v[1];
  }

  function exerciseHtml(w, ex, readonly) {
    var prev = lastTime(w, ex, S.wk);
    var h = '<div class="ex"><div class="ex-head"><div><h3>' + esc(ex.name) + '</h3><div class="target">' + esc(ex.sets) + ' x ' + esc(ex.reps || '?') + '</div>' +
      (ex.note ? '<div class="note">' + esc(ex.note) + '</div>' : '') + '</div>' +
      (ex.video ? '<a class="vid" href="' + esc(ex.video) + '" target="_blank" rel="noopener noreferrer">' + ICON.play + 'Video</a>' : '') + '</div>';
    if (prev) h += '<div class="last">Week ' + prev.week + ': <b>' + prev.sets.map(setText).filter(function (t) { return t !== '-'; }).join(', ') + '</b></div>';
    h += '<div class="sets">' + setHead(KG_REPS);
    for (var s = 1; s <= ex.sets; s++) {
      var k = S.wk + '|' + w.key + '|' + ex.key + '|' + s;
      h += setRow('data-k', k, s, S.logs[k] || [null, null], prev ? prev.sets[s - 1] : [null, null], ex.name + ' set ' + s, readonly, KG_REPS);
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
    var badges = S.pview === 'badges';
    return '<div class="seg" role="group" aria-label="What to see">' +
      '<button data-pview="exercises" aria-pressed="' + !badges + '">Exercises</button>' +
      '<button data-pview="badges" aria-pressed="' + badges + '">Achievements</button></div>' +
      (badges ? badgesHtml() : exerciseProgressHtml());
  }

  // badges from the classes they attended (the same ones the coaches see), and how far the next class badge is
  function badgesHtml() {
    var h = '<div class="head"><h2>Your achievements</h2><p>Badges from your classes at LCKD</p></div>';
    var wk = S.week;
    if (!wk || (wk.error && S.weekReq)) return h + '<div class="skel"></div><div class="skel"></div>';
    if (wk.error) return h + '<p class="empty">We could not load your achievements. Try again later.</p>';
    var list = wk.achievements || [], n = wk.classes || 0, next = wk.next;
    h += '<div class="ach-sum"><div class="ach-count"><b>' + n + '</b><span>' + (n === 1 ? 'class' : 'classes') + ' attended</span></div>';
    if (next) {
      h += '<div class="ach-meter" aria-hidden="true"><i style="width:' + Math.round(n / next.n * 100) + '%"></i></div>' +
        '<p><span aria-hidden="true">' + esc(next.icon) + '</span> <b>' + next.togo + ' more ' + (next.togo === 1 ? 'class' : 'classes') + '</b> for your ' + esc(next.title) + ' badge</p>';
    } else h += '<p><b>You have every class badge.</b></p>';
    h += '</div>';
    if (list.length) {
      h += '<ul class="ach-grid">';
      list.forEach(function (a) {
        h += '<li class="ach' + (a.fresh ? ' fresh' : '') + '"><span class="ach-icon" aria-hidden="true">' + esc(a.icon) + '</span><b>' + esc(a.title) + '</b>' +
          '<span class="ach-text">' + esc(a.text) + '</span>' + (a.date ? '<small>' + esc(dayLabel(a.date)) + '</small>' : '') + (a.fresh ? '<em>New</em>' : '') + '</li>';
      });
      h += '</ul>';
    }
    h += '<p class="legend">' + (wk.since ? 'We only have your classes since ' + esc(dayLabel(wk.since)) + ', so older ones may not be counted yet.' : 'A class you have just finished can take a while to show here.') + '</p>';
    if (!list.length) h += '<a class="btn" href="/schedule/">See the class schedule</a>';
    return h;
  }

  function exerciseProgressHtml() {
    var days = {}, sets = 0, lifts = 0, cards = '';
    liftGroups().forEach(function (g) {
      g.lifts.forEach(function (l) {
        var ses = sessionsOf(l.key); if (!ses.length) return;
        lifts++;
        ses.forEach(function (s) { days[s.day] = 1; sets += s.sets.length; });
        cards += liftCard(l, ses, l.name);
      });
    });
    var plan = planProgressHtml();
    var h = '<div class="head"><h2>Your progress</h2><p>The best set of each session</p></div>';
    if (!lifts && !plan) return h + '<div class="empty"><b>Log your first exercise</b>Go to Train, pick a category, tap an exercise and type what you did.</div>';
    if (lifts) h += '<div class="stats"><div class="stat"><b>' + Object.keys(days).length + '</b><span>days logged</span></div><div class="stat"><b>' + sets + '</b><span>sets logged</span></div><div class="stat"><b>' + lifts + '</b><span>exercises</span></div></div>' + cards;
    return h + plan;
  }

  // the 6-week plan's own section, only once something is logged in it
  function planProgressHtml() {
    var c = cycle();
    if (!c) return '';
    var sessions = {}, sets = 0, weeks = {};
    Object.keys(S.logs).forEach(function (k) {
      var v = S.logs[k]; if (!v || (v[0] === null && v[1] === null)) return;
      var p = k.split('|'); sets++; sessions[p[0] + '|' + p[1]] = 1; weeks[p[0]] = 1;
    });
    if (!sets) return '';
    var h = '<div class="head section"><h2>6-week plan</h2><p>' + esc(c.name) + '</p></div>' +
      '<div class="stats"><div class="stat"><b>' + Object.keys(sessions).length + '</b><span>workouts</span></div><div class="stat"><b>' + sets + '</b><span>sets logged</span></div><div class="stat"><b>' + Object.keys(weeks).length + '</b><span>weeks active</span></div></div>';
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
      h += '<div class="bar' + (ht ? '' : ' none') + '">' + (ht ? '<em>' + esc(fmt(m, 1)) + '</em>' : '') + barFill(ht) + '<span>' + p.week + '</span></div>';
    });
    h += '</div><details><summary>Week by week</summary>';
    perWeek.forEach(function (p) { if (p.any) h += '<div class="wk-line"><span>Week ' + p.week + '</span><span>' + esc(p.lines.join(', ')) + '</span></div>'; });
    return h + '</details></div>';
  }

  /* ---------- This week ---------- */
  function goals() { return (S.home && S.home.goals) || []; }
  function goalOf(key) { return goals().filter(function (g) { return g.key === key; })[0] || null; }

  // this week's classes and the badges come in one answer, shown on This week and on Progress > Achievements
  var weekSeq = 0;
  function ensureWeek() {
    if (S.week && !S.week.error && Date.now() - S.weekAt < 60000) return;
    if (S.weekReq) return; // one request at a time
    var id = ++weekSeq;
    S.weekReq = id;
    if (S.week && S.week.error) showWeek(); // trying again: the loading bars replace the error line
    function land(data) {
      if (S.weekReq !== id) return; // signed out, or another member signed in, since this was asked: the answer is not theirs
      S.weekReq = 0;
      if (data) { S.week = data; S.weekAt = Date.now(); }
      else if (!S.week || S.week.error) { S.week = { error: true }; S.weekAt = 0; } // a failed refresh keeps the numbers already on screen
      showWeek();
    }
    api('GET', '/api/you/week').then(function (r) { land(r.ok ? r.data : null); }).catch(function () { land(null); });
  }
  function showWeek() {
    var p = $('#page'); if (!p) return;
    if (S.tab === 'week') p.innerHTML = weekHtml();
    else if (S.tab === 'progress' && S.pview === 'badges') p.innerHTML = progressHtml();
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
    if (!wk || (wk.error && S.weekReq)) return h + '<div class="skel"></div>';
    if (wk.error) return h + '<p class="empty">We could not load your classes. Pull down to try again later.</p>';
    h += '<div class="mix"><div class="label">' + (g ? 'Ideal weekly plan for your goal' : 'Your classes so far') + '</div>';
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

  /* ---------- Rewards (the loyalty card) ---------- */
  function ensureCard() {
    if (S.card && !S.card.error && Date.now() - S.cardAt < 60000) return;
    var show = function () { if (S.tab === 'rewards') { var p = $('#page'); if (p) p.innerHTML = rewardsHtml(); } };
    api('GET', '/api/you/card').then(function (r) {
      S.card = r.ok ? r.data : { error: true }; S.cardAt = Date.now(); show();
    }).catch(function () { S.card = { error: true }; show(); });
  }

  var PRIZE = {
    shake: { icon: '&#129380;', short: 'Shake', one: 'Free protein shake', many: 'free protein shakes' },
    pt: { icon: '&#127947;', short: 'PT', one: 'Free PT session', many: 'free PT sessions' },
    class: { icon: '&#127873;', short: '10 classes', one: 'Free class for a friend', many: 'free classes for friends' },
    month: { icon: '&#127942;', short: 'Free month', one: 'Free month', many: 'free months' }
  };
  var NEXT_TEXT = { shake: 'a free protein shake', pt: 'a free PT session', class: '10 free classes to give to friends', month: 'a free month' };

  // ten stamps; the two that win something carry their prize
  function stampsHtml(side, first, firstAt, second, what) {
    var h = '<ol class="stamps" aria-label="' + side.pos + ' of 10 ' + what + '">';
    for (var i = 1; i <= 10; i++) {
      var prize = i === firstAt ? PRIZE[first] : i === 10 ? PRIZE[second] : null;
      h += '<li class="' + (i <= side.pos ? 'on' : '') + (prize ? ' prize' : '') + '"><span aria-hidden="true">' + (prize ? prize.icon : i <= side.pos ? '&#10003;' : i) + '</span>' +
        (prize ? '<small>' + esc(prize.short) + '</small>' : '') + '</li>';
    }
    return h + '</ol>';
  }

  function cardBlock(title, side, first, firstAt, second, unit) {
    var togo = side.next.togo;
    return '<div class="mix"><div class="cardhead"><div class="label">' + esc(title) + '</div><span>' + side.pos + ' / 10' + (side.card > 1 ? ', card ' + side.card : '') + '</span></div>' +
      stampsHtml(side, first, firstAt, second, unit + 's') +
      '<p class="nextline"><b>' + togo + ' more ' + unit + (togo === 1 ? '' : 's') + '</b> for ' + esc(NEXT_TEXT[side.next.reward]) + '.</p></div>';
  }

  function rewardsHtml() {
    var c = S.card;
    var h = '<div class="head"><h2>Your rewards</h2><p>Your LCKD loyalty card</p></div>';
    if (!c) return h + '<div class="skel"></div><div class="skel"></div>';
    if (c.error) return h + '<p class="empty">We could not load your card. Try again later.</p>';
    if (!c.active) return h + '<p class="empty">The loyalty card is not available yet.</p>';
    if (!c.live) h += '<p class="previewbar"><b>Preview.</b> Only you can see this tab. Members get it once you go live.</p>';
    var ready = Object.keys(PRIZE).filter(function (k) { return c.rewards[k].owed > 0; });
    if (ready.length) {
      h += '<div class="ready"><div class="label">Ready for you</div>' + ready.map(function (k) {
        var n = c.rewards[k].owed;
        return '<p><span aria-hidden="true">' + PRIZE[k].icon + '</span><b>' + esc(n === 1 ? PRIZE[k].one : n + ' ' + PRIZE[k].many) + '</b></p>';
      }).join('') + '<p class="legend">Show this to a coach at the studio.</p></div>';
    }
    h += cardBlock('Classes', c.visit, 'shake', 5, 'pt', 'stamp');
    if (c.doubles && c.doubles.times.length) {
      h += '<div class="mix doubles"><div class="label">Double stamps this week</div><div class="times">' + c.doubles.times.map(function (t) { return '<span>' + esc(t) + '</span>'; }).join('') +
        '</div><p class="legend">' + (c.doublesFrom ? 'Book one of these classes, Sunday to Thursday, and it counts as 2.' : 'These start counting double once the card goes live.') + '</p></div>';
    }
    h += cardBlock('Membership months', c.member, 'class', 6, 'month', 'month');
    h += '<div class="mix"><div class="label">How it works</div><ul class="how">' +
      '<li>Every class you attend is 1 stamp. 5 stamps: a protein shake. 10 stamps: a PT session.</li>' +
      '<li>Every paid membership month is 1 stamp. A 3-month membership is 3. At 6: 10 free classes for your friends. At 10: a free month.</li>' +
      '<li>The classes you have already attended and the memberships you have already bought count too.</li>' +
      '<li>Both cards start again after 10.</li></ul></div>';
    if (c.given && c.given.length) {
      h += '<div class="mix"><div class="label">Already enjoyed</div>' + c.given.map(function (g) {
        return '<div class="wk-line"><span>' + esc(dayLabel(g.day)) + '</span><span>' + esc(PRIZE[g.reward] ? PRIZE[g.reward].one : g.reward) + '</span></div>';
      }).join('') + '</div>';
    }
    return h;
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
    api('POST', '/api/you/logout', {}).then(function () { S.me = null; S.home = null; S.week = null; S.weekReq = 0; S.card = null; S.lift = ''; S.cat = ''; S.tab = 'train'; closeSheet(); renderSignIn(); });
  }

  /* ---------- events ---------- */
  app.addEventListener('click', function (e) {
    var t = e.target.closest('[data-step],[data-act],[data-tab],[data-view],[data-pview],[data-cat],[data-lift],[data-week],[data-wo],[data-goal],[data-del]');
    if (!t) return;
    if (t.hasAttribute('data-step')) { onStep(t); return; }
    if (t.hasAttribute('data-tab')) { S.tab = t.getAttribute('data-tab'); S.draft = null; S.lift = ''; S.cat = ''; renderTab(); return; }
    if (t.hasAttribute('data-view')) { S.view = t.getAttribute('data-view'); renderTab(); return; }
    if (t.hasAttribute('data-pview')) { S.pview = t.getAttribute('data-pview'); renderTab(); return; }
    if (t.hasAttribute('data-cat')) { openCat(t.getAttribute('data-cat')); return; }
    if (t.hasAttribute('data-lift')) { openLift(t.getAttribute('data-lift')); return; }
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
    // go back in the history when its latest entry is this screen's own (the popstate above then closes it); else just close
    else if (act === 'backLifts') { if (history.state && history.state.lift === S.lift) history.back(); else closeLift(); }
    else if (act === 'backCats') { if (history.state && !history.state.lift && history.state.cat === S.cat) history.back(); else closeCat(); }
    else if (act === 'addSet') { S.rows = +t.getAttribute('data-rows') + 1; renderTab(true); }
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
    else if (t.matches && t.matches('input[data-l]')) onLiftInput(t);
  });
  app.addEventListener('change', function (e) {
    var t = e.target;
    // once they leave a time box, show how it was understood ("730" becomes 7:30)
    if (t && t.getAttribute && t.getAttribute('data-u') === 'time') { var secs = readTime(t.value); if (secs !== null && secs <= BOX.time.max) t.value = fmtTime(secs); }
    if (t && t.id === 'photo' && t.files && t.files[0]) onPhoto(t.files[0]);
    if (t && t.id === 'liftDay') {
      var d = t.value;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d > S.home.today || d < addDays(S.home.today, -365)) { t.value = S.day; toast('Pick a day from the past year.'); return; }
      S.day = d; S.rows = 0; renderTab(true);
    }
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

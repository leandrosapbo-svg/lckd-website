/* LCKD loyalty card, coach side: the owner's preview and "go live", hand out rewards, send "we saved your spot". Talks to /api/admin/loyalty. */
(function () {
  'use strict';
  var main = document.getElementById('main');
  var D = null, busy = false, loadedAt = 0;

  var REWARD = { shake: 'Free protein shake', pt: 'Free PT session', 'class': 'Free class for a friend', month: 'One month free' };
  var ORDER = ['month', 'pt', 'class', 'shake'];

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(d, opts) { opts.timeZone = 'UTC'; return new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', opts); }
  function day(d) { return fmt(d, { day: 'numeric', month: 'short' }); }
  function weekday(d) { return fmt(d, { weekday: 'long' }); }
  function plural(n, one, many) { return n.toLocaleString('en-GB') + ' ' + (n === 1 ? one : many || one + 's'); }
  function firstName(name) { return String(name || '').trim().split(/\s+/)[0] || 'there'; }

  function api(method, body) {
    var opt = { method: method, headers: {}, credentials: 'same-origin' };
    if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
    return fetch('/api/admin/loyalty', opt).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) { return { status: res.status, ok: res.ok, data: data }; });
    });
  }

  function signInNeeded() {
    main.innerHTML = '<div class="card"><h2>Please sign in</h2><p class="muted">Open the <a href="/admin/">LCKD CRM</a> and sign in with Google, then come back here.</p></div>';
  }

  function load() {
    return api('GET').then(function (r) {
      if (r.status === 401) return signInNeeded();
      if (!r.ok) { main.innerHTML = '<p class="err">' + esc(r.data.error || 'Could not load.') + '</p>'; return; }
      D = r.data; loadedAt = Date.now();
      render();
    }).catch(function () { main.innerHTML = '<p class="err">No connection.</p>'; });
  }

  // not live yet, and this is not the owner
  function unavailableHtml() {
    return '<section class="card"><h2>The loyalty card is not available yet</h2>' +
      '<p class="muted">It will appear here once the owner switches it on. If you are the owner, sign in with the owner\'s Google account in the CRM.</p></section>';
  }

  function rulesHtml() {
    return '<ul class="rules">' +
      '<li><b>What counts:</b> every class attended and every paid membership, also those from before the card. Free memberships do not count.</li>' +
      '<li><b>Visit card:</b> one stamp for every class attended. 5 stamps give a free protein shake, 10 a free PT session. Then a new card starts.</li>' +
      '<li><b>Double stamps:</b> each week (Sunday to Saturday) the 3 quietest class times of the week before count twice, Sunday to Thursday. They start the day the card goes live.</li>' +
      '<li><b>Membership card:</b> one stamp for every paid month (a 3-month plan is 3). 6 stamps give 10 free classes to give to friends, 10 give one month free.</li>' +
      '<li><b>We saved your spot:</b> someone with 3 or more classes who has not come for 10 days and has nothing booked is listed for a coach to message.</li>' +
      '</ul>';
  }

  // what has arrived so far (the past classes come in over the first syncs)
  function countedHtml() {
    var c = D.counted;
    if (!c) return '';
    if (!c.classes && !c.purchases) return '<p class="muted" style="margin-top:6px">Nothing counted yet. Classes and memberships arrive with the next sync from the add-on.</p>';
    return '<p class="muted" style="margin-top:6px">Counted so far: <b>' + esc(plural(c.classes, 'class', 'classes')) + '</b> by ' + esc(plural(c.members, 'member')) +
      (c.first ? ', back to ' + esc(day(c.first)) : '') + ', and ' + esc(plural(c.purchases, 'paid membership')) + '.</p>';
  }

  function statusHtml() {
    var h = '<section class="card">';
    if (D.live) {
      h += '<div class="status"><span class="tag active">Live</span><span>Coaches and members can see it</span></div>' +
        '<p class="muted" style="margin-top:6px">Double stamps count since <b>' + esc(day(D.liveDay)) + ', ' + esc(D.liveTime) + '</b>.</p>';
    } else {
      h += '<div class="status"><span class="tag draft">Preview</span><span><b>Only you can see this</b></span></div>' +
        '<p class="muted" style="margin-top:6px">Coaches and members see nothing yet. Classes attended and memberships bought before today already count. ' +
        (D.liveDay ? 'It was live before, so double stamps still count from ' + esc(day(D.liveDay)) + '.' : 'Double stamps start when you go live.') + '</p>';
    }
    h += countedHtml();
    if (!D.canWrite) h += '<p class="warnbox" style="margin-top:12px">You are signed in with the shared password. Sign in with Google in the CRM to record rewards and messages.</p>';
    if (!D.live && D.isOwner) h += '<button type="button" class="btn primary big" data-golive>Go live for coaches and members</button>';
    return h + '</section>';
  }

  function doublesHtml() {
    var t = (D.doubles && D.doubles.times) || [];
    var h = '<section class="card"><h2>Double stamps this week</h2>';
    if (t.length) {
      h += '<div class="chips">' + t.map(function (x) { return '<span class="chip">' + esc(x) + '</span>'; }).join('') + '</div>' +
        '<p class="muted">These class times had the fewest bookings last week. ' + (D.liveDay ? 'Sunday to Thursday, each class at these times counts as two stamps.' : 'Once the card is live, each class at these times counts as two stamps, Sunday to Thursday.') + '</p>';
    } else {
      h += '<p class="muted">None this week: there are not enough saved bookings from last week to tell which times were quietest.</p>';
    }
    return h + '</section>';
  }

  function owedHtml() {
    var list = D.owed || [];
    var h = '<section class="card"><h2>Rewards to hand out' + (list.length ? ' <span class="count">' + list.length + '</span>' : '') + '</h2>';
    if (!list.length) return h + '<p class="muted">Nobody is waiting for a reward.</p></section>';
    h += '<p class="muted">Tap "Given" only once they have it. A free month, PT session or friend class also has to be added for them in G8TS.' +
      (D.live ? '' : ' Also in preview, "Given" is recorded for real.') + '</p>';
    list.forEach(function (p) {
      h += '<div class="person"><span class="name">' + esc(p.name) + '</span>' + (p.phone ? '<span class="muted">' + esc(p.phone) + '</span>' : '');
      ORDER.forEach(function (k) {
        var n = p.rewards[k] ? p.rewards[k].owed : 0;
        if (!n) return;
        var label = k === 'class' ? REWARD[k] + ' · ' + n + ' left' : REWARD[k] + (n > 1 ? ' × ' + n : '');
        h += '<div class="prize"><span>' + esc(label) + '</span><button type="button" class="btn good" data-give="' + k + '" data-pid="' + esc(p.pid) + '"' + (D.canWrite ? '' : ' disabled') + '>Given</button></div>';
      });
      h += '</div>';
    });
    return h + '</section>';
  }

  function message(p) {
    return 'Hi ' + firstName(p.name) + ', this is LCKD. We saved your spot. ' + (p.offer ? weekday(p.offer.date) + ' at ' + p.offer.time + '?' : 'When are we seeing you next?');
  }

  function awayHtml() {
    var list = (D.away || []).slice().sort(function (a, b) { return (a.sent ? 1 : 0) - (b.sent ? 1 : 0); });
    var waiting = list.filter(function (p) { return !p.sent; }).length;
    var h = '<section class="card"><h2>We saved your spot' + (waiting ? ' <span class="count">' + waiting + '</span>' : '') + '</h2>' +
      '<p class="muted">3 or more classes, none for 10 days, nothing booked.</p>';
    if (!list.length) return h + '<p class="muted" style="margin-top:10px">Nobody to message right now.</p></section>';
    list.forEach(function (p) {
      h += '<div class="person"><span class="name">' + esc(p.name) + '</span>' +
        '<span class="muted">Last class ' + esc(day(p.lastDay)) + ', ' + plural(p.days, 'day') + ' ago · ' + plural(p.visits, 'class', 'classes') + '</span>';
      if (p.sent) {
        h += '<div class="acts"><span class="tag sent">Sent ' + esc(day(p.sent.day)) + ' by ' + esc(p.sent.by) + '</span>' +
          (p.sent.canUndo ? '<button type="button" class="btn" data-undo="' + p.sent.id + '" data-what="note">Undo</button>' : '') + '</div>';
      } else {
        h += '<p class="msg">' + esc(message(p)) + '</p><div class="acts">';
        if (!D.canWrite) h += '<span class="muted">Sign in with Google to send it.</span>';
        else if (p.wa) h += '<a class="btn good" href="https://wa.me/' + esc(p.wa) + '?text=' + encodeURIComponent(message(p)) + '" target="_blank" rel="noopener noreferrer" data-note="' + esc(p.pid) + '">Send on WhatsApp</a>';
        else h += '<span class="muted">No WhatsApp number on file.</span><button type="button" class="btn" data-note="' + esc(p.pid) + '">Mark as sent</button>';
        h += '</div>';
      }
      h += '</div>';
    });
    return h + '</section>';
  }

  function recentHtml() {
    var list = D.recent || [];
    if (!list.length) return '';
    var h = '<section class="card"><h2>Last handed out</h2>';
    list.forEach(function (r) {
      h += '<div class="person"><div class="prize" style="margin:0"><span><b>' + esc(r.name) + '</b><br><span class="muted">' + esc(REWARD[r.reward] || r.reward) + ' · ' + esc(day(r.day)) + ' · ' + esc(r.by) + '</span></span>' +
        (r.canUndo ? '<button type="button" class="btn" data-undo="' + r.id + '" data-what="reward">Undo</button>' : '') + '</div></div>';
    });
    return h + '</section>';
  }

  function howHtml() {
    var h = '<section class="card"><details><summary>How the card works</summary>' + rulesHtml();
    if (D.isOwner && D.live) h += '<p class="muted off">You can hide it again at any time. Nothing earned or handed out is lost.</p><button type="button" class="btn bad" style="margin-top:8px" data-hide>Hide from coaches and members</button>';
    return h + '</details></section>';
  }

  function render() {
    main.innerHTML = D.active ? statusHtml() + owedHtml() + awayHtml() + doublesHtml() + recentHtml() + howHtml() : unavailableHtml();
  }

  /* ---------- actions ---------- */
  function send(body) {
    if (busy) return;
    busy = true;
    api('POST', body).then(function (r) {
      if (r.status === 401) { signInNeeded(); return null; }
      if (!r.ok) alert(r.data.error || 'That did not work.');
      return load();
    }).catch(function () { alert('No connection. Nothing was saved.'); }).then(function () { busy = false; });
  }

  function nameOf(pid) {
    var p = (D.owed || []).concat(D.away || []).filter(function (x) { return x.pid === pid; })[0];
    return p ? p.name : 'this member';
  }

  main.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target.closest('[data-golive],[data-hide],[data-give],[data-note],[data-undo]') : null;
    if (!t || !D) return;
    if (t.hasAttribute('data-golive')) {
      if (confirm('Go live now? Coaches will see the loyalty card in the CRM, members get a Rewards tab in LCKD Track, and double stamps start counting.')) send({ action: 'golive' });
    } else if (t.hasAttribute('data-hide')) {
      if (confirm('Hide the loyalty card from coaches and members? Only you will see it.')) send({ action: 'hide' });
    } else if (t.hasAttribute('data-give')) {
      var reward = t.getAttribute('data-give'), pid = t.getAttribute('data-pid');
      if (confirm(REWARD[reward] + ': mark as given to ' + nameOf(pid) + '?')) send({ action: 'give', pid: pid, reward: reward });
    } else if (t.hasAttribute('data-note')) {
      // a WhatsApp link opens by itself; we only note that it was sent
      send({ action: 'note', pid: t.getAttribute('data-note') });
    } else {
      if (confirm(t.getAttribute('data-what') === 'note' ? 'Take back the "sent" mark?' : 'Take this back? The reward will be waiting again.')) send({ action: 'undo', id: +t.getAttribute('data-undo') });
    }
  });

  // coming back to a page left open: fetch fresh numbers (and fresh class times for the messages)
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && D && !busy && Date.now() - loadedAt > 5 * 60 * 1000) load();
  });

  load();
})();

// lckd.qa/admin/guide: the staff training. The lessons and the marking live in the Worker (worker/lib/guide.js);
// this page only shows them. Address: /admin/guide/ (the steps), #step-<id> (one lesson), #team (owner: who did it).
(function () {
  'use strict';

  var main = document.getElementById('main');
  var S = { me: null, lessons: [], progress: {}, team: null };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  // lesson text: **two stars** = bold
  function rich(s) { return esc(s).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>'); }

  function api(path, options) {
    return fetch(path, Object.assign({ credentials: 'same-origin' }, options || {})).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (body) { return { ok: r.ok, status: r.status, body: body }; });
    });
  }

  function day(iso) { return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Qatar' }); }
  function passed(id) { return !!(S.progress[id] && S.progress[id].passedAt); }
  function doneCount() { return S.lessons.filter(function (l) { return passed(l.id); }).length; }
  // a lesson opens once all before it are passed (the owner can open any)
  function isOpen(i) { return S.me.owner || S.lessons.slice(0, i).every(function (l) { return passed(l.id); }); }
  function nextIndex() {
    for (var i = 0; i < S.lessons.length; i++) if (!passed(S.lessons[i].id)) return i;
    return -1;
  }

  /* ---------- sign in ---------- */
  function showSignIn(message) {
    main.innerHTML = '<section class="card"><h1>Staff guide</h1>' +
      '<p>Sign in with your own Google account, so your training is saved under your name.</p>' +
      (message ? '<p class="error">' + esc(message) + '</p>' : '') +
      '<a class="btn google" href="/api/admin/auth/google?next=guide">Sign in with Google</a>' +
      '<p class="muted">Only staff the owner has added can sign in.</p></section>';
  }
  function showError(text) {
    main.innerHTML = '<section class="card"><p>' + esc(text) + '</p><button type="button" class="btn" data-reload>Try again</button></section>';
  }

  /* ---------- the list of steps ---------- */
  function showHome() {
    var total = S.lessons.length, done = doneCount(), next = nextIndex();
    var first = String(S.me.name || '').split(/\s+/)[0];
    var html = '<h1>' + (done === total ? 'Training finished' : 'Hi ' + esc(first)) + '</h1>' +
      '<p>' + (done === total
        ? 'You passed all ' + total + ' steps. Open any step to read it again.'
        : 'Read each step, then answer its quiz. You need every answer right to move on, and you can try as often as you like.') + '</p>' +
      '<div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="' + total + '" aria-valuenow="' + done + '"><i style="width:' + Math.round(done / total * 100) + '%"></i></div>' +
      '<p class="muted">' + done + ' of ' + total + ' steps done</p>';
    if (S.me.owner) html += '<a class="btn" href="#team">Who did the training</a>';
    html += '<ol class="steps">' + S.lessons.map(function (l, i) {
      var isDone = passed(l.id), open = isOpen(i);
      var note = isDone ? 'Passed ' + day(S.progress[l.id].passedAt) : !open ? 'Finish the step before this one' : i === next ? 'Start here' : 'Not done yet';
      return '<li><button type="button" class="step' + (isDone ? ' done' : '') + (i === next ? ' next' : '') + '" data-open="' + esc(l.id) + '"' + (open ? '' : ' disabled') + '>' +
        '<span class="num">' + (isDone ? '✓' : i + 1) + '</span><span class="stxt"><b>' + esc(l.title) + '</b><span>' + esc(note) + '</span></span></button></li>';
    }).join('') + '</ol>';
    main.innerHTML = html;
  }

  /* ---------- one lesson ---------- */
  function blockHtml(b) {
    if (b.h) return '<h2>' + rich(b.h) + '</h2>';
    if (b.p) return '<p>' + rich(b.p) + '</p>';
    if (b.tip) return '<p class="tip">' + rich(b.tip) + '</p>';
    if (b.list) return '<ul class="pts">' + b.list.map(function (x) { return '<li>' + rich(x) + '</li>'; }).join('') + '</ul>';
    if (b.pic) return '<figure><img src="/api/admin/guide/img/' + esc(b.pic) + '.png" alt="' + esc(b.alt) + '" loading="lazy"></figure>';
    return '';
  }

  // the choices in a new order every time, each keeping its own number
  function shuffled(n) {
    var order = [];
    for (var i = 0; i < n; i++) order.push(i);
    for (var j = n - 1; j > 0; j--) { var k = Math.floor(Math.random() * (j + 1)), t = order[j]; order[j] = order[k]; order[k] = t; }
    return order;
  }

  function quizHtml(l) {
    return '<h2>Quiz</h2>' +
      (passed(l.id) ? '<p class="muted">You passed this step on ' + esc(day(S.progress[l.id].passedAt)) + '. You can do the quiz again for practice.</p>' : '') +
      '<form id="quiz" data-lesson="' + esc(l.id) + '" novalidate>' + l.quiz.map(function (q, i) {
        return '<fieldset data-q="' + i + '"><legend>' + (i + 1) + '. ' + esc(q.q) + '</legend>' + shuffled(q.a.length).map(function (n) {
          return '<label class="opt"><input type="radio" name="q' + i + '" value="' + n + '"><span>' + esc(q.a[n]) + '</span></label>';
        }).join('') + '</fieldset>';
      }).join('') +
      '<p class="error" id="quizErr" role="alert" hidden></p>' +
      '<button type="submit" class="btn primary" id="check">Check my answers</button>' +
      '<div id="result" aria-live="polite"></div></form>';
  }

  function showLesson(i) {
    var l = S.lessons[i];
    main.innerHTML = '<button type="button" class="crumb" data-home>&lsaquo; All steps</button>' +
      '<p class="kicker">Step ' + (i + 1) + ' of ' + S.lessons.length + '</p><h1>' + esc(l.title) + '</h1>' +
      l.blocks.map(blockHtml).join('') + quizHtml(l);
  }

  function quizError(text) {
    var el = document.getElementById('quizErr');
    el.textContent = text || '';
    el.hidden = !text;
  }

  function sendQuiz(form) {
    var id = form.getAttribute('data-lesson');
    var i = S.lessons.map(function (l) { return l.id; }).indexOf(id);
    var answers = [], missing = null;
    S.lessons[i].quiz.forEach(function (q, k) {
      var picked = form.querySelector('input[name="q' + k + '"]:checked');
      if (!picked && missing === null) missing = k;
      answers.push(picked ? Number(picked.value) : -1);
    });
    Array.prototype.forEach.call(form.querySelectorAll('fieldset'), function (f) {
      f.classList.remove('wrong');
      var why = f.querySelector('.why');
      if (why) why.parentNode.removeChild(why);
    });
    document.getElementById('result').innerHTML = '';
    if (missing !== null) {
      quizError('Answer every question first.');
      form.querySelector('fieldset[data-q="' + missing + '"]').scrollIntoView({ block: 'center' });
      return;
    }
    quizError('');
    var btn = document.getElementById('check');
    btn.disabled = true;
    api('/api/admin/guide', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lesson: id, answers: answers }) }).then(function (r) {
      btn.disabled = false;
      if (r.status === 401) { showSignIn('You were signed out. Sign in again.'); return; }
      if (!r.ok) { quizError(r.body.error || 'That did not work. Try again.'); return; }
      S.progress = r.body.progress || S.progress;
      var out = document.getElementById('result');
      if (!out) return;
      if (r.body.passed) {
        var next = i + 1 < S.lessons.length ? S.lessons[i + 1] : null;
        var all = doneCount() === S.lessons.length;
        out.innerHTML = '<div class="result ok"><b>All correct. Step ' + (i + 1) + ' passed.</b>' +
          (all ? '<span>You finished the training. Well done.</span>' : '') + '</div>' +
          (next && !all ? '<button type="button" class="btn primary" data-open="' + esc(next.id) + '">Next step: ' + esc(next.title) + '</button>' : '') +
          '<button type="button" class="btn" data-home>All steps</button>';
      } else {
        r.body.wrong.forEach(function (k) {
          var f = form.querySelector('fieldset[data-q="' + k + '"]');
          f.classList.add('wrong');
          f.insertAdjacentHTML('beforeend', '<p class="why">Not right. Read the step again and pick another answer.</p>');
        });
        var right = S.lessons[i].quiz.length - r.body.wrong.length;
        out.innerHTML = '<div class="result no"><b>' + right + ' of ' + S.lessons[i].quiz.length + ' correct</b><span>Fix the ones marked in red, then check again.</span></div>';
      }
      out.scrollIntoView({ block: 'nearest' });
    }).catch(function () {
      btn.disabled = false;
      quizError('No connection. Your answers are still here: try again.');
    });
  }

  /* ---------- who did the training (owner) ---------- */
  function teamHtml() {
    var t = S.team;
    var finished = t.people.filter(function (p) { return p.finishedAt; }).length;
    var html = '<button type="button" class="crumb" data-home>&lsaquo; All steps</button><h1>Who did the training</h1>' +
      '<p class="muted">' + finished + ' of ' + t.people.length + ' finished. Tap a name to see each step. “Right first time” counts the answers of their first try.</p>';
    html += t.people.map(function (p) {
      var started = Object.keys(p.lessons).length > 0;
      var chip = p.finishedAt ? '<span class="chip done">Finished ' + esc(day(p.finishedAt)) + '</span>'
        : started ? '<span class="chip part">' + p.done + ' of ' + p.total + ' steps</span>'
          : '<span class="chip">Not started</span>';
      return '<details class="person"><summary><span class="pname"><b>' + esc(p.name) + '</b><span>' + esc(p.email) + (p.role === 'owner' ? ' · Owner' : '') + '</span></span>' + chip + '</summary>' +
        '<ul class="plist">' + t.lessons.map(function (l, i) {
          var x = p.lessons[l.id];
          var info = !x ? 'Not done'
            : (x.passedAt ? '<span class="ok">Passed ' + esc(day(x.passedAt)) + '</span>' : 'Not passed yet') +
              '<br>' + x.firstRight + ' of ' + x.questions + ' right first time, ' + x.attempts + (x.attempts === 1 ? ' try' : ' tries');
          return '<li><span>' + (i + 1) + '. ' + esc(l.title) + '</span><span>' + info + '</span></li>';
        }).join('') + '</ul></details>';
    }).join('');
    html += '<p class="muted">Someone missing? Add them in the CRM: your initial, then Manage coaches.</p>';
    return html;
  }

  function showTeam() {
    main.innerHTML = '<button type="button" class="crumb" data-home>&lsaquo; All steps</button><p class="muted">Loading</p>';
    api('/api/admin/guide/team').then(function (r) {
      if (location.hash !== '#team') return;
      if (r.status === 401) { showSignIn(); return; }
      if (!r.ok) { showError(r.body.error || 'Could not load that.'); return; }
      S.team = r.body;
      main.innerHTML = teamHtml();
    }).catch(function () { showError('No connection.'); });
  }

  /* ---------- which view ---------- */
  function route() {
    if (!S.me) return;
    var hash = location.hash;
    if (hash === '#team' && S.me.owner) showTeam();
    else {
      var i = hash.indexOf('#step-') === 0 ? S.lessons.map(function (l) { return l.id; }).indexOf(hash.slice(6)) : -1;
      if (i >= 0 && isOpen(i)) showLesson(i);
      else showHome();
    }
    window.scrollTo(0, 0);
  }

  function go(hash) {
    if (location.hash === hash || (!hash && !location.hash)) { route(); return; }
    location.hash = hash;
  }

  document.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target.closest('[data-open],[data-home],[data-reload]') : null;
    if (!t) return;
    if (t.hasAttribute('data-reload')) { location.reload(); return; }
    if (t.hasAttribute('data-home')) { go(''); return; }
    go('#step-' + t.getAttribute('data-open'));
  });
  document.addEventListener('submit', function (e) {
    if (e.target.id !== 'quiz') return;
    e.preventDefault();
    sendQuiz(e.target);
  });
  window.addEventListener('hashchange', route);

  api('/api/admin/guide').then(function (r) {
    if (r.status === 401) { showSignIn(); return; }
    if (r.status === 403) { showSignIn(r.body.error); return; }
    if (!r.ok) { showError(r.body.error || 'Could not load the guide.'); return; }
    S.me = r.body.me;
    S.lessons = r.body.lessons || [];
    S.progress = r.body.progress || {};
    route();
  }).catch(function () { showError('No connection.'); });
})();

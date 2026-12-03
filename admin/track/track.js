/* LCKD Track, coach side: approve sign-in requests and edit the 6-week programme. Talks to /api/admin/track/*. */
(function () {
  'use strict';
  var main = document.getElementById('main');
  var S = { cycles: [], pending: 0, canWrite: false, canApprove: false, requests: [], cur: null, edit: null, previewT: null };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function $(sel) { return document.querySelector(sel); }

  function api(method, path, body) {
    var opt = { method: method, headers: {}, credentials: 'same-origin' };
    if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
    return fetch(path, opt).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) { return { status: res.status, ok: res.ok, data: data }; });
    });
  }

  function dayLabel(d) { return d ? new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : ''; }
  function ago(iso) {
    var t = new Date(iso).getTime(); if (isNaN(t)) return '';
    var m = Math.round((Date.now() - t) / 60000);
    if (m < 2) return 'just now'; if (m < 90) return m + ' min ago';
    var h = Math.round(m / 60); if (h < 36) return h + ' h ago';
    return Math.round(h / 24) + ' days ago';
  }

  function signInNeeded() {
    main.innerHTML = '<div class="card"><h2>Please sign in</h2><p class="muted">Open the <a href="/admin/">LCKD CRM</a> and sign in with Google, then come back here.</p></div>';
  }

  function load() {
    Promise.all([api('GET', '/api/admin/track/overview'), api('GET', '/api/admin/track/requests')]).then(function (rs) {
      if (rs[0].status === 401) return signInNeeded();
      if (!rs[0].ok) { main.innerHTML = '<p class="err">' + esc(rs[0].data.error || 'Could not load.') + '</p>'; return; }
      S.cycles = rs[0].data.cycles; S.pending = rs[0].data.pending; S.canWrite = rs[0].data.canWrite; S.canApprove = rs[0].data.canApprove;
      S.requests = rs[1].ok ? rs[1].data.requests : [];
      render();
    }).catch(function () { main.innerHTML = '<p class="err">No connection.</p>'; });
  }

  /* ---------- requests ---------- */
  function requestsHtml() {
    if (!S.canApprove) return '<section class="card"><h2>Sign-in requests</h2><p class="muted">Only the people the owner has chosen can see and approve these. Ask the owner if you should be one of them.</p></section>';
    var pend =S.requests.filter(function (r) { return r.status === 'pending'; });
    var done = S.requests.filter(function (r) { return r.status !== 'pending'; }).slice(0, 6);
    var h = '<section class="card"><h2>Sign-in requests' + (pend.length ? ' (' + pend.length + ')' : '') + '</h2>' +
      '<p class="muted">Members whose email does not match their G8TS account type their PIN and name. Approve only when the name they typed matches the member behind the PIN, ideally someone you know.</p>';
    if (!pend.length) h += '<p class="muted" style="margin-top:12px">Nobody is waiting.</p>';
    pend.forEach(function (r) {
      h += '<div class="row"><div><div class="reqname">' + esc(r.typedName || '(no name)') + '</div>' +
        '<div class="muted">' + esc(r.email) + ' &middot; ' + esc(ago(r.at)) + '</div>' +
        (r.found
          ? '<div>PIN belongs to <b>' + esc(r.memberName) + '</b>' + (r.memberPhone ? ' &middot; ' + esc(r.memberPhone) : '') + '</div>'
          : '<div class="err">We do not know that PIN. Ask them to check it.</div>') + '</div>' +
        '<div style="display:flex;gap:8px"><button class="btn bad" data-rej="' + r.id + '">Reject</button>' + (r.found ? '<button class="btn good" data-app="' + r.id + '">Approve</button>' : '') + '</div></div>';
    });
    if (done.length) {
      h += '<details style="margin-top:12px"><summary>Recently decided</summary>';
      done.forEach(function (r) { h += '<div class="row"><span>' + esc(r.typedName) + ' &middot; ' + esc(r.email) + '</span><span class="tag">' + esc(r.status) + '</span></div>'; });
      h += '</details>';
    }
    return h + '</section>';
  }

  /* ---------- cycles ---------- */
  function cyclesHtml() {
    var h = '<section class="card"><div class="row" style="margin:0;padding:0;border:0"><h2 style="margin:0">Programmes</h2>' + (S.canWrite ? '<button class="btn primary" id="newCycle">New cycle</button>' : '') + '</div>';
    if (!S.cycles.length) h += '<p class="muted" style="margin-top:12px">No cycle yet. Create the first one and paste in the plan from Allan.</p>';
    S.cycles.forEach(function (c) {
      h += '<div class="row"><div><b>' + esc(c.name) + '</b> <span class="tag ' + esc(c.status) + '">' + (c.status === 'active' ? 'live for members' : c.status) + '</span>' +
        '<div class="muted">Starts ' + esc(dayLabel(c.start)) + ' &middot; ' + c.weeks + ' weeks</div></div><button class="btn" data-open="' + c.id + '">Open</button></div>';
    });
    return h + '</section>';
  }

  function render() {
    main.innerHTML = requestsHtml() + (S.edit ? editorHtml() : cyclesHtml());
    if (S.edit) runPreview();
  }

  /* ---------- editor ---------- */
  var EXAMPLE = 'Workout: Lower A\nBack squat | 4 x 6 | https://youtu.be/xxxxxxxx | Pause for a second at the bottom\nRomanian deadlift | 3 x 8-10\n\nWorkout: Upper A\nBench press | 4 x 6\nPull-up | 3 x AMRAP\n\nGoal: Build muscle | strength 3, hybrid 1, cardio 1 | for: muscle\nGoal: Lose weight | strength 2, cardio 2, hybrid 1 | for: fat';

  function editorHtml() {
    var e = S.edit, locked = !S.canWrite;
    var h = '<section class="card"><div class="row" style="margin:0;padding:0;border:0"><h2 style="margin:0">' + (e.id ? 'Edit cycle' : 'New cycle') + '</h2><button class="btn" id="closeEdit">Close</button></div>';
    if (e.id && e.status === 'active' && e.members > 0) {
      h += '<div class="warnbox" style="margin-top:12px">' + e.members + (e.members === 1 ? ' member has' : ' members have') + ' already logged workouts in this cycle. Changing a workout or exercise name starts that exercise fresh for them (the old numbers are kept but no longer shown). Changing sets, reps, video links or notes is safe.</div>';
    }
    h += '<div class="grid2"><div><label for="cName">Name</label><input type="text" id="cName" maxlength="60" value="' + esc(e.name) + '"></div>' +
      '<div><label for="cStart">Starts</label><input type="date" id="cStart" value="' + esc(e.start) + '"></div>' +
      '<div><label for="cWeeks">Weeks</label><input type="number" id="cWeeks" min="1" max="12" value="' + esc(e.weeks) + '"></div></div>' +
      '<label for="cPlan">The programme</label><textarea id="cPlan" spellcheck="false" placeholder="' + esc(EXAMPLE) + '">' + esc(e.plan) + '</textarea>' +
      '<details class="help" style="margin-top:8px"><summary>How to write it</summary>' +
      '<p>One line per exercise: <b>name | sets x reps | video link | note</b>. The link and note are optional. Start each workout with <b>Workout: name</b>. Members log the weight and reps of every set, every week, so the same workout repeats for the whole cycle.</p>' +
      '<p>Optional goal lines set the weekly class mix shown on the member\'s This week tab (strength / cardio / hybrid), and each goal must add up to <b>5 classes a week</b>. Add <b>| for: fat</b> or <b>| for: muscle</b> to the goal the app should suggest when a member\'s InBody printout shows body fat above the normal range, or a BMI below it. Without goal lines the app uses the starter goals (Build muscle, Lose weight, General fitness, Race / HYROX prep). With goal lines, members see only yours, and keep their choice where the name stays the same.</p><pre>' + esc(EXAMPLE) + '</pre></details>' +
      '<div id="prev" class="prev"></div><p id="eMsg" class="err" role="alert" hidden></p>' +
      '<div class="row" style="border:0;padding:0;margin-top:14px">' +
      '<span class="muted">' + (e.id ? 'Saved ' + esc(ago(e.updatedAt)) + (e.updatedBy ? ' by ' + esc(String(e.updatedBy).split('@')[0]) : '') : 'Not saved yet') + '</span>' +
      '<span style="display:flex;gap:8px;flex-wrap:wrap">' +
      (locked ? '' : '<button class="btn primary" id="saveBtn">Save</button>') +
      (!locked && e.id && e.status !== 'active' ? '<button class="btn good" id="liveBtn">Make it live</button>' : '') +
      (!locked && e.id && e.status === 'active' ? '<button class="btn bad" id="endBtn">End cycle</button>' : '') + '</span></div></section>';
    return h;
  }

  function runPreview() {
    clearTimeout(S.previewT);
    S.previewT = setTimeout(function () {
      var ta = $('#cPlan'); if (!ta) return;
      api('POST', '/api/admin/track/cycle', { action: 'preview', plan: ta.value }).then(function (r) {
        var box = $('#prev'); if (!box) return;
        if (!r.ok) { box.innerHTML = ''; return; }
        var p = r.data.plan, h = '';
        if (p.errors.length) h += '<div class="errs"><b>Fix these first</b><ul>' + p.errors.map(function (x) { return '<li>' + (x.line ? 'Line ' + x.line + ': ' : '') + esc(x.msg) + '</li>'; }).join('') + '</ul></div>';
        p.workouts.forEach(function (w) {
          h += '<h3>' + esc(w.name) + '</h3><ul>' + w.exercises.map(function (x) { return '<li>' + esc(x.name) + ' &middot; ' + x.sets + ' x ' + esc(x.reps || '?') + (x.video ? ' &middot; video' : '') + (x.note ? ' &middot; ' + esc(x.note) : '') + '</li>'; }).join('') + '</ul>';
        });
        if (p.workouts.length) {
          h += '<h3>Goals' + (p.customGoals ? '' : ' (starter goals, replace them with Goal lines)') + '</h3>' + p.goals.map(function (g) {
            return '<div class="goal"><span>' + esc(g.label) + (g.for ? ' <span class="tag">suggested for ' + esc(g.for) + '</span>' : '') + '</span><span class="muted">S ' + g.S + ' &middot; C ' + g.C + ' &middot; H ' + g.H + '</span></div>';
          }).join('');
        }
        box.innerHTML = h;
      });
    }, 400);
  }

  function msg(text, ok) { var m = $('#eMsg'); if (!m) return; m.textContent = text || ''; m.hidden = !text; m.className = ok ? 'ok' : 'err'; }

  function fields() { return { name: $('#cName').value.trim(), start: $('#cStart').value, weeks: parseInt($('#cWeeks').value, 10), plan: $('#cPlan').value }; }

  function openCycle(id) {
    api('GET', '/api/admin/track/cycle?id=' + id).then(function (r) {
      if (!r.ok || !r.data.cycle) return;
      var c = r.data.cycle;
      S.edit = { id: c.id, name: c.name, start: c.start, weeks: c.weeks, plan: c.planText, status: c.status, members: c.members, updatedAt: c.updatedAt, updatedBy: c.updatedBy };
      render();
    });
  }

  function newCycle() {
    var d = new Date(); var dow = d.getUTCDay();
    d.setUTCDate(d.getUTCDate() + ((7 - dow) % 7 || 7)); // the coming Sunday
    S.edit = { id: 0, name: 'Strength Cycle ' + (S.cycles.length + 1), start: d.toISOString().slice(0, 10), weeks: 6, plan: '', status: 'draft', members: 0 };
    render();
  }

  function save(thenActivate) {
    var f = fields(); f.action = 'save'; if (S.edit.id) f.id = S.edit.id;
    $('#saveBtn') && ($('#saveBtn').disabled = true);
    api('POST', '/api/admin/track/cycle', f).then(function (r) {
      $('#saveBtn') && ($('#saveBtn').disabled = false);
      if (r.status === 401) return signInNeeded();
      if (!r.ok) { msg(r.data.error || 'Could not save.'); return; }
      var c = r.data.cycle;
      S.edit = { id: c.id, name: c.name, start: c.start, weeks: c.weeks, plan: c.planText, status: c.status, members: c.members, updatedAt: c.updatedAt, updatedBy: c.updatedBy };
      if (thenActivate) return activate(c.id);
      load2(true);
    }).catch(function () { msg('No connection.'); });
  }

  function load2(keepEdit) {
    api('GET', '/api/admin/track/overview').then(function (r) { if (r.ok) { S.cycles = r.data.cycles; S.pending = r.data.pending; } render(); if (keepEdit) msg('Saved.', true); });
  }

  function activate(id) {
    api('POST', '/api/admin/track/cycle', { action: 'activate', id: id }).then(function (r) {
      if (!r.ok) { msg(r.data.error || 'Could not make it live.'); return; }
      var c = r.data.cycle; S.edit.status = c.status;
      load2(false); setTimeout(function () { msg('Live: members see this cycle now.', true); }, 100);
    });
  }

  /* ---------- events ---------- */
  main.addEventListener('click', function (e) {
    var t = e.target.closest('button'); if (!t) return;
    if (t.id === 'newCycle') return newCycle();
    if (t.id === 'closeEdit') { S.edit = null; return render(); }
    if (t.id === 'saveBtn') return save(false);
    if (t.id === 'liveBtn') {
      if (!confirm('Make "' + $('#cName').value + '" the cycle members see? Any other live cycle will end.')) return;
      return save(true);
    }
    if (t.id === 'endBtn') {
      if (!confirm('End this cycle? Members will still see it but can no longer log.')) return;
      api('POST', '/api/admin/track/cycle', { action: 'end', id: S.edit.id }).then(function (r) { if (r.ok) { S.edit.status = 'ended'; load2(false); } });
      return;
    }
    if (t.hasAttribute('data-open')) return openCycle(+t.getAttribute('data-open'));
    if (t.hasAttribute('data-app') || t.hasAttribute('data-rej')) {
      var approve = t.hasAttribute('data-app'), id = +(t.getAttribute('data-app') || t.getAttribute('data-rej'));
      if (approve && !confirm('Approve this person? They will see this member\'s training log and results.')) return;
      t.disabled = true;
      api('POST', '/api/admin/track/requests', { action: approve ? 'approve' : 'reject', id: id }).then(function (r) {
        if (r.ok) { S.requests = r.data.requests; S.pending = r.data.pending; render(); }
        else { t.disabled = false; alert(r.data.error || 'Could not do that.'); }
      });
    }
  });
  main.addEventListener('input', function (e) { if (e.target.id === 'cPlan') runPreview(); });

  load();
})();

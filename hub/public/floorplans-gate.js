// Floor Plans login gate for the hub copy at /floorplans/. Added at build time; T's Tables' own source is untouched.
// Open tool: shows at once. Login on: needs a hub session that has Floor Plans, or goes to sign-in.
(function () {
  var URL = 'https://rwwequdlmndyitlsyhjb.supabase.co', KEY = 'sb_publishable_d_xblB57nnyjJkdNSCcjGQ_mqXH0tfI';
  var de = document.documentElement, shown = false;
  function show() { if (!shown) { shown = true; de.style.visibility = ''; } }
  de.style.visibility = 'hidden';
  var tok = null;
  try {
    var s = JSON.parse(localStorage.getItem('sb-rwwequdlmndyitlsyhjb-auth-token') || 'null');
    if (s && s.access_token && (!s.expires_at || s.expires_at * 1000 > Date.now() + 30000)) tok = s.access_token;
  } catch (e) { /* no session */ }
  var h = { apikey: KEY, 'Content-Type': 'application/json', 'Content-Profile': 'shell', 'Accept-Profile': 'shell' };
  if (tok) h.Authorization = 'Bearer ' + tok;
  fetch(URL + '/rest/v1/rpc/can_use', { method: 'POST', headers: h, body: JSON.stringify({ tool: 'floorplans' }) })
    .then(function (r) { return r.ok ? r.json() : Promise.reject(r.status); })
    .then(function (ok) {
      if (ok === true) return show();
      var here = location.pathname + location.search;
      location.replace(tok ? '/' : '/sign-in?next=' + encodeURIComponent(here));
    })
    .catch(show);
  setTimeout(show, 8000);
})();

// Exit this app: a top-left button on every Floor Plans screen in the hub copy, confirming before it goes back to the hub.
(function () {
  function dialog() {
    var d = document.getElementById('hubExitDlg');
    if (d) return d;
    d = document.createElement('dialog');
    d.id = 'hubExitDlg';
    d.style.width = 'min(360px, calc(100vw - 32px))';
    d.innerHTML = '<h2 style="margin:0 0 16px;cursor:move">Exit this app?</h2>' +
      '<div class="actions" style="display:flex;justify-content:flex-end;gap:8px">' +
      '<button class="btn" type="button" data-x="no">Cancel</button><button class="btn primary" type="button" data-x="yes">Exit</button></div>';
    d.addEventListener('click', function (e) {
      var x = e.target.getAttribute && e.target.getAttribute('data-x');
      if (x === 'no' || e.target === d) d.close();
      if (x === 'yes') location.assign('/');
    });
    // Drag by the title, like every hub modal.
    var h = d.querySelector('h2'), ox = 0, oy = 0, sx = 0, sy = 0;
    h.addEventListener('pointerdown', function (e) {
      sx = e.clientX - ox; sy = e.clientY - oy; h.setPointerCapture(e.pointerId);
      function mv(ev) { ox = ev.clientX - sx; oy = ev.clientY - sy; d.style.transform = 'translate(' + ox + 'px,' + oy + 'px)'; }
      function up() { h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); }
      h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up);
    });
    document.body.appendChild(d);
    return d;
  }
  function button() {
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'btn hubexit'; b.textContent = 'Exit';
    b.addEventListener('click', function () {
      // In the editor, T's Tables' own Close runs first (Save / Save to drafts / Discard / Cancel); once it lets go, back to the hub.
      var close = document.getElementById('hdClose');
      if (close && close.offsetParent) { close.click(); followClose(close); return; }
      var d = dialog(); d.style.transform = ''; d.showModal();
    });
    return b;
  }
  function followClose(close) {
    var dlg = document.getElementById('closeDlg'), cancel = document.getElementById('clCancel'), seen = false, t0 = Date.now(), iv;
    function stop() { clearInterval(iv); if (cancel) cancel.removeEventListener('click', stop); if (dlg) dlg.removeEventListener('cancel', stop); }
    if (cancel) cancel.addEventListener('click', stop);
    if (dlg) dlg.addEventListener('cancel', stop);   // Escape
    iv = setInterval(function () {
      if (dlg && dlg.open) { seen = true; return; }
      if (!close.offsetParent) { stop(); location.assign('/'); return; }
      // Nothing to save and nothing happened, or a save that never finished: stay put.
      if ((!seen && Date.now() - t0 > 1500) || Date.now() - t0 > 120000) stop();
    }, 150);
  }
  function add() {
    if (!document.getElementById('hubExitCss')) { var st = document.createElement('style'); st.id = 'hubExitCss'; st.textContent = '@media print { .hubexit { display: none !important; } }'; document.head.appendChild(st); }
    var spots = document.querySelectorAll('header.phead > .l, header.top > .topl');
    for (var i = 0; i < spots.length; i++) if (!spots[i].querySelector('.hubexit')) spots[i].insertBefore(button(), spots[i].firstChild);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', add); else add();
})();

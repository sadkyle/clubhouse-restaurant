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

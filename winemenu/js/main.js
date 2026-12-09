(function () {
  const $ = (id) => document.getElementById(id);
  const msg = (t) => { $("msg").textContent = t || ""; };
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* storage unavailable */ } }
  };
  const isPhone = () => window.innerWidth < 900;
  let dbWarn = [], layoutWarn = [], extraWarn = [], toc = [], view = "preview", signedIn = false;

  function friendly(err) {
    const text = (err && (err.message || err.details)) || String(err);
    if (err && (err.code === "PGRST106" || /schema must be one of/i.test(text))) {
      return "The winemenu schema is not exposed yet. In Supabase, open Settings, Data API, and add winemenu to Exposed schemas.";
    }
    return text;
  }

  // ---------- menu ----------
  function setMenu(open) {
    document.body.classList.toggle("menu-open", open);
    $("menuBtn").setAttribute("aria-expanded", String(open));
    LS.set("wm.menu", open ? "1" : "0");
    setTimeout(() => Preview.relayout(), 220);
  }
  function closeOnPhone() { if (isPhone()) setMenu(false); }

  function renderToc() {
    const ul = $("toc");
    ul.replaceChildren();
    for (const t of toc) {
      if (t.level > 3) continue;
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.type = "button";
      b.className = "toc-item lvl" + t.level;
      const n = document.createElement("span");
      n.textContent = t.name;
      const p = document.createElement("span");
      p.className = "toc-p";
      p.textContent = String(t.sheet);
      b.append(n, p);
      b.addEventListener("click", () => { setView("preview"); Preview.jump(t.id); closeOnPhone(); });
      li.append(b);
      ul.append(li);
    }
  }

  // ---------- warnings ----------
  function renderWarnings() {
    Warnings.render(dbWarn, layoutWarn, {
      dismiss: async (id) => { try { await Warnings.dismiss(id); await reloadAll(); } catch (e) { msg(friendly(e)); } },
      fix: (w) => {
        if (w.kind === "no_product") { $("warnings").classList.add("hidden"); $("warnBtn").setAttribute("aria-expanded", "false"); Linker.open({ wineId: w.wine_id }); }
        else Tree.openWineById(w.wine_id);
      },
      show: (w) => { setView("preview"); $("warnings").classList.add("hidden"); $("warnBtn").setAttribute("aria-expanded", "false"); Preview.jumpSheet(w.span); },
      suggest: (w) => Preview.suggest(w)
    }, extraWarn);
  }

  function buildExtras() {
    extraWarn = [];
    const n = Unlisted.loaded() ? Unlisted.count() : 0;
    const badge = $("ulBadge");
    badge.textContent = String(n);
    badge.classList.toggle("hidden", n === 0);
    if (n > 0) {
      extraWarn.push({
        kind: "unlisted", message: n + (n === 1 ? " stocked wine is" : " stocked wines are") + " not on the list.",
        sub: Unlisted.sample().join(", ") + (n > 3 ? " and more" : ""), label: "Open",
        run: () => { $("warnings").classList.add("hidden"); $("warnBtn").setAttribute("aria-expanded", "false"); setView("unlisted"); }
      });
    }
    for (const w of Store.wines) {
      if ((w.status === "live" || w.status === "out_of_stock") && !String(w.sku || "").trim()) {
        extraWarn.push({ kind: "no_sku", message: w.menu_name, label: "Fix", run: () => Tree.openWineById(w.id) });
      }
    }
  }

  let syncing = false, syncAt = null, syncErr = "";
  const agoText = () => {
    if (syncErr) return "Sync failed";
    if (!syncAt) return "";
    const m = Math.floor((Date.now() - syncAt) / 60000);
    return m < 1 ? "Synced just now" : m === 1 ? "Synced 1 min ago" : m < 60 ? "Synced " + m + " min ago" : "Synced " + Math.floor(m / 60) + " h ago";
  };
  const showAgo = () => { $("syncAgo").textContent = agoText(); $("syncBtn").classList.toggle("err", !!syncErr); };
  setInterval(showAgo, 30000);
  $("syncAgo").addEventListener("click", () => { if (syncErr) toast("Sync failed: " + syncErr, 8000); });
  // Menu wines read straight from Inventory products, so a sync is a reload.
  async function syncAll(quiet) {
    if (syncing) return;
    if (!Offline.online()) {
      await reloadAll();
      if (!quiet) toast("No signal. Changes are held on this device until Wi-Fi returns.", 6000);
      return;
    }
    syncing = true;
    $("syncBtn").classList.add("spin");
    let err = null;
    try { await reloadAll(); } catch (e) { err = e; }
    $("syncBtn").classList.remove("spin");
    syncing = false;
    if (err) syncErr = err.message || String(err);
    else { syncErr = ""; syncAt = Date.now(); }
    showAgo();
    if (quiet) return;
    if (err) toast("Sync failed: " + syncErr, 6000);
    else toast("Up to date.");
  }

  async function reloadAll() {
    try {
      await Store.load();
      try { await Unlisted.load(); } catch (e) { console.error("Not on list", e); }
      buildExtras();
      if (view === "unlisted") Unlisted.render();
      Styles.apply(Store.styles);
      Tree.setData(Store.sections, Store.wines);
      try { dbWarn = await Warnings.loadOpen(); }
      catch (e) { if (window.Offline && (Offline.fromCache || !Offline.online())) dbWarn = []; else throw e; }
      Tree.setWarnWines(dbWarn.map((w) => w.wine_id).filter(Boolean));
      Preview.render();
      Tree.render();
      renderWarnings();
      Hist.note();
      msg("");
    } catch (e) {
      msg(friendly(e));
    }
  }

  // ---------- views and search ----------
  function setView(v) {
    view = v;
    if (v === "preview" || v === "outline") LS.set("wm.view", v);
    $("previewView").classList.toggle("hidden", v !== "preview");
    $("outline").classList.toggle("hidden", v !== "outline");
    $("unlistedView").classList.toggle("hidden", v !== "unlisted");
    $("addView").classList.toggle("hidden", v !== "add");
    $("searchBox").classList.toggle("hidden", !signedIn || v === "unlisted" || v === "add");
    $("modeSeg").classList.toggle("hidden", v !== "preview" || !signedIn);
    if (v === "unlisted") Unlisted.render();
    if (v === "add") AddWines.show();
    if (v !== "preview") Arrange.setMode(false);
    document.querySelectorAll("[data-view]").forEach((b) => b.classList.toggle("on", b.dataset.view === v));
    $("searchPop").classList.add("hidden");
    runSearch();
    if (v === "preview") Preview.relayout();
  }
  function runSearch() {
    const q = $("search").value;
    if (view === "preview") Preview.setQuery(q);
    else if (view === "outline") Tree.setQuery(q);
  }
  function wireSearch() {
    const input = $("search"), box = $("searchBox");
    let t = null, dirty = false;
    const showPop = () => { if (view === "preview" && signedIn) $("searchPop").classList.remove("hidden"); };
    input.addEventListener("focus", showPop);
    input.addEventListener("input", () => { showPop(); dirty = true; clearTimeout(t); t = setTimeout(() => { dirty = false; runSearch(); }, 200); });
    box.addEventListener("focusout", (ev) => {
      if (!box.contains(ev.relatedTarget) && !input.value) $("searchPop").classList.add("hidden");
    });
    input.addEventListener("keydown", (ev) => {
      if (view !== "preview") return;
      if (ev.key === "Enter") {
        ev.preventDefault();
        if (dirty) { clearTimeout(t); dirty = false; runSearch(); }
        else Preview.step(ev.shiftKey ? -1 : 1);
      }
      else if (ev.key === "ArrowDown") { ev.preventDefault(); Preview.step(1); }
      else if (ev.key === "ArrowUp") { ev.preventDefault(); Preview.step(-1); }
      else if (ev.key === "Escape") { input.value = ""; runSearch(); input.blur(); $("searchPop").classList.add("hidden"); }
    });
    $("sNext").addEventListener("click", () => Preview.step(1));
    $("sPrev").addEventListener("click", () => Preview.step(-1));
    $("sSmart").addEventListener("change", (ev) => Preview.setSmart(ev.target.checked));
  }

  // ---------- sign in ----------
  function showSignedIn(on) {
    signedIn = on;
    $("login").classList.toggle("hidden", on);
    for (const id of ["menuBtn", "searchBox", "warnBtn", "syncBox", "undoBtn", "redoBtn"]) $(id).classList.toggle("hidden", !on);
    if (!on) { $("modeSeg").classList.add("hidden"); Arrange.setMode(false); }
    $("side").classList.toggle("hidden", !on);
    $("scrim").classList.toggle("hidden", !on);
    if (!on) {
      document.body.classList.remove("menu-open");
      $("warnings").classList.add("hidden");
      $("previewView").classList.add("hidden");
      $("outline").classList.add("hidden");
      $("unlistedView").classList.add("hidden");
      $("addView").classList.add("hidden");
      Tree.clear();
      $("sheets").replaceChildren();
    } else {
      setView(view);
    }
  }

  $("login").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    msg("Signing in...");
    const { error } = await sb.auth.signInWithPassword({ email: $("email").value.trim(), password: $("password").value });
    $("password").value = "";
    if (error) { msg(error.message); return; }
    showSignedIn(true);
    await syncAll(true);
  });
  $("syncBtn").addEventListener("click", () => syncAll(false));
  $("signOut").addEventListener("click", async () => { Hist.reset(); await sb.auth.signOut(); showSignedIn(false); msg(""); });

  $("warnBtn").addEventListener("click", () => {
    const open = $("warnings").classList.toggle("hidden") === false;
    $("warnBtn").setAttribute("aria-expanded", String(open));
    if (open) window.scrollTo(0, 0);
  });

  $("menuBtn").addEventListener("click", () => setMenu(!document.body.classList.contains("menu-open")));
  $("scrim").addEventListener("click", () => setMenu(false));
  document.querySelectorAll("[data-view]").forEach((b) => b.addEventListener("click", () => { setView(b.dataset.view); closeOnPhone(); }));
  $("mPrint").addEventListener("click", () => {
    setView("preview");
    closeOnPhone();
    Arrange.setMode(false);
    setTimeout(async () => { try { if (document.fonts) await document.fonts.ready; } catch (e) {} Preview.relayout(); window.print(); }, 300);
  });
  const marFill = (m, g) => {
    $("marT").value = String(m.top); $("marB").value = String(m.bottom); $("marL").value = String(m.left); $("marR").value = String(m.right);
    $("marG").value = String(g.gutter); $("marSide").value = g.side === "right" ? "right" : "left"; $("marAlt").checked = !!g.alt; $("marNum").checked = g.num != null ? !!g.num : g.footer !== false; $("marDate").checked = g.date != null ? !!g.date : g.footer !== false;
    $("marCover").checked = !!g.cover; $("marToc").checked = !!g.contents; $("marTitle").value = g.title || ""; $("marSub").value = g.subtitle || "";
    $("marCoverBox").classList.toggle("hidden", !g.cover);
  };
  $("marCover").addEventListener("change", () => $("marCoverBox").classList.toggle("hidden", !$("marCover").checked));
  $("mMargins").addEventListener("click", () => {
    closeOnPhone();
    marFill(Object.assign({}, Store.DEFAULTS.margins, Store.settings.margins), Object.assign({}, Store.DEFAULTS.page, Store.settings.page));
    $("marMsg").textContent = "";
    $("marDlg").showModal();
  });
  $("marReset").addEventListener("click", () => marFill(Store.DEFAULTS.margins, Store.DEFAULTS.page));
  $("marCancel").addEventListener("click", () => $("marDlg").close());
  $("marSave").addEventListener("click", async () => {
    const v = ["marT", "marB", "marL", "marR", "marG"].map((id) => Number(String($(id).value).trim() || 0));
    if (v.some((n) => !isFinite(n) || n < 0 || n > 2) || v[0] + v[1] > 8 || v[2] + v[3] + v[4] > 6) { $("marMsg").textContent = "Use 0 to 2 inches."; return; }
    try {
      await Store.saveSettings({
        margins: { top: v[0], bottom: v[1], left: v[2], right: v[3] },
        page: { gutter: v[4], side: $("marSide").value, alt: $("marAlt").checked, num: $("marNum").checked, date: $("marDate").checked, cover: $("marCover").checked, contents: $("marToc").checked, title: $("marTitle").value.trim(), subtitle: $("marSub").value.trim() }
      });
      $("marDlg").close();
      Preview.render();
    } catch (e) { $("marMsg").textContent = (e && e.message) || String(e); }
  });
  // print always uses whole sheets, whichever view is showing
  let contBeforePrint = false;
  if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener("loadingdone", () => Preview.relayout());
  window.addEventListener("beforeprint", () => { contBeforePrint = Preview.cont; if (contBeforePrint) Preview.setCont(false); });
  window.addEventListener("afterprint", () => { if (contBeforePrint) { contBeforePrint = false; Preview.setCont(true); } });
  const setCont = (on) => {
    LS.set("wm.cont", on ? "1" : "0");
    $("pvSheets").classList.toggle("on", !on);
    $("pvCont").classList.toggle("on", on);
    Preview.setCont(on);
  };
  $("pvSub").addEventListener("click", () => { const on = !Preview.hideSub; $("pvSub").classList.toggle("on", !on); Preview.setHideSub(on); });
  $("pvSheets").addEventListener("click", () => setCont(false));
  $("pvCont").addEventListener("click", () => setCont(true));
  $("recentBtn").addEventListener("click", () => { const on = !$("recentBtn").classList.contains("on"); $("recentBtn").classList.toggle("on", on); Tree.setRecent(on); });
  $("mPublish").addEventListener("click", () => {
    closeOnPhone();
    Publish.open(dbWarn.concat(layoutWarn.map((w) => ({ message: w.message })), extraWarn.map((w) => ({ message: w.message }))));
  });
  $("mPages").addEventListener("click", () => { closeOnPhone(); Pages.open(); });
  $("mAddHeading").addEventListener("click", () => { closeOnPhone(); Headings.openNew(null); });
  $("mFonts").addEventListener("click", () => { closeOnPhone(); Styles.open(); });
  $("mPlain").addEventListener("change", (ev) => { LS.set("wm.plain", ev.target.checked ? "1" : "0"); Preview.setPlain(ev.target.checked); });
  $("mThr").addEventListener("change", (ev) => { LS.set("wm.thr", ev.target.value); Preview.setThreshold(ev.target.value); });

  // ---------- start ----------
  const safe = (name, fn) => { try { fn(); } catch (e) { console.error(name, e); toast(name + " failed to start: " + (e && e.message), 12000); } };
  safe("Drag", () => Drag.init(["editor", "secDlg", "brkDlg", "pubDlg", "confirmDlg", "noteDlg", "fsDlg", "fontDlg", "awSecDlg", "awInvDlg", "awSetDlg"]));
  safe("Fonts", () => Styles.init());
  safe("Notes", () => Notes.init(reloadAll));
  safe("Arrange", () => Arrange.init({ onChange: reloadAll }));
  safe("Linker", () => Linker.init({ onDone: reloadAll }));
  safe("Offline", () => Offline.setOnSynced(reloadAll));
  safe("Highlight", () => Highlight.init({ onChange: reloadAll }));
  safe("Pages", () => Pages.init({ onChange: reloadAll }));
  safe("Undo", () => Hist.init(reloadAll));
  safe("Not on list", () => Unlisted.init({
    onChange: () => { buildExtras(); renderWarnings(); },
    onAssign: (r) => { AddWines.addProduct(r); setView("add"); closeOnPhone(); }
  }));
  safe("Add wines", () => AddWines.init({ onSaved: reloadAll, onClose: () => setView("preview") }));
  // the mode toggle listens on the document so it works whatever else did or did not start
  document.addEventListener("click", (ev) => {
    const b = ev.target.closest && ev.target.closest("[data-mode]");
    if (!b) return;
    try { if (b.dataset.mode === "rearrange") Highlight.setMode(false); Arrange.setMode(b.dataset.mode === "rearrange"); } catch (e) { toast("Mode switch failed: " + (e && e.message), 12000); }
  });
  const hint = $("modeHint");
  $("modeHelp").addEventListener("click", (ev) => { ev.stopPropagation(); hint.classList.toggle("hidden"); $("modeHelp").setAttribute("aria-expanded", String(!hint.classList.contains("hidden"))); });
  document.addEventListener("click", (ev) => { if (!ev.target.closest("#modeSeg")) hint.classList.add("hidden"); });
  $("ver").textContent = "v" + window.WINEMENU_CONFIG.version;
  window.addEventListener("unhandledrejection", (ev) => toast("Error: " + ((ev.reason && ev.reason.message) || ev.reason), 12000));
  window.addEventListener("error", (ev) => toast("Error: " + ev.message, 12000));
  Tree.init(reloadAll);
  safe("Section chooser", () => SecPick.init({ onChanged: reloadAll }));
  Headings.init(reloadAll);
  Publish.init();
  Preview.init({
    onLayout: (warns, t) => {
      layoutWarn = warns; toc = t; renderToc(); renderWarnings();
      const flagged = warns.filter((w) => w.kind === "page_overflow" || w.kind === "page_sparse").length;
      const n = Preview.sheetCount;
      $("printInfo").textContent = n ? n + (n === 1 ? " sheet" : " sheets") + (flagged ? " | " + flagged + " flagged" : "") : "";
    },
    onChange: reloadAll
  });
  wireSearch();

  view = LS.get("wm.view", "preview");
  if (view !== "preview" && view !== "outline") view = "preview";
  const plain = LS.get("wm.plain", "0") === "1";
  $("mPlain").checked = plain;
  Preview.setPlain(plain);
  $("mThr").value = LS.get("wm.thr", "0.3333");
  Preview.setThreshold($("mThr").value);
  if (LS.get("wm.cont", "0") === "1") { $("pvSheets").classList.remove("on"); $("pvCont").classList.add("on"); Preview.setCont(true); }
  document.body.classList.toggle("menu-open", LS.get("wm.menu", isPhone() ? "0" : "1") === "1");
  $("menuBtn").setAttribute("aria-expanded", String(document.body.classList.contains("menu-open")));

  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => { /* the app still works online */ });
  (async function init() {
    let session = null;
    try { const r = await sb.auth.getSession(); session = r.data && r.data.session; } catch (e) { /* offline */ }
    if (!session && (!navigator.onLine || Offline.fromCache) && Offline.hasAuth()) session = true;
    if (session) { showSignedIn(true); await syncAll(true); }
    // Sign-in happens in the Clubhouse hub, which sends people back here signed in.
    else if (navigator.onLine !== false) location.replace("/sign-in?next=/winemenu/");
    else showSignedIn(false);
  })();
})();

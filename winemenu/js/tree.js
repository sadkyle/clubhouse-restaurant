(function () {
  const $ = (id) => document.getElementById(id);
  const S = { sections: [], wines: [], warnWines: new Set(), open: new Set(), q: "", recent: false, onSaved: null };

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  const norm = (s) => String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const skuCmp = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true });
  function money(p) {
    if (p == null) return "";
    const n = Number(p);
    return "$" + n.toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
  }
  function wineCmp(a, b) {
    const pa = a.price == null ? -1 : Number(a.price);
    const pb = b.price == null ? -1 : Number(b.price);
    return pa !== pb ? pb - pa : skuCmp(a.sku, b.sku);
  }
  // "2016, 17" -> [2016, 2017]; "NV" -> null
  function parseYears(v) {
    const toks = String(v || "").split(/[,\/&]|\band\b/i).map((t) => t.trim()).filter(Boolean);
    let century = null;
    const out = [];
    for (const t of toks) {
      if (/^\d{4}$/.test(t)) { out.push(Number(t)); century = Math.floor(Number(t) / 100) * 100; }
      else if (/^\d{2}$/.test(t) && century != null) out.push(century + Number(t));
    }
    return out.length ? out : null;
  }

  // ---- data ----
  function setData(sections, wines) {
    S.sections = sections;
    S.wines = wines;
  }

  function index() {
    const byId = new Map(), kids = new Map(), winesBy = new Map();
    for (const s of S.sections) { byId.set(s.id, s); const k = s.parent_id || "root"; if (!kids.has(k)) kids.set(k, []); kids.get(k).push(s); }
    for (const list of kids.values()) list.sort((a, b) => a.sort_order - b.sort_order);
    for (const w of S.wines) { const k = w.section_id || "none"; if (!winesBy.has(k)) winesBy.set(k, []); winesBy.get(k).push(w); }
    for (const list of winesBy.values()) list.sort((a, b) => Order.cmpItems({ t: "w", w: a }, { t: "w", w: b }));
    const counts = new Map();
    const count = (id) => {
      if (counts.has(id)) return counts.get(id);
      let n = (winesBy.get(id) || []).filter((w) => w.status === "live").length;
      for (const c of kids.get(id) || []) n += count(c.id);
      counts.set(id, n);
      return n;
    };
    const path = (id) => {
      const parts = [];
      let cur = byId.get(id);
      while (cur) { parts.unshift(cur.name); cur = cur.parent_id ? byId.get(cur.parent_id) : null; }
      return parts.join(" / ");
    };
    return { byId, kids, winesBy, count, path };
  }

  // ---- render ----
  function wineRow(w, ix, showPath) {
    const b = el("button", "wine" + (w.status !== "live" ? " dim" : ""));
    b.type = "button";
    const left = el("div", "wine-main");
    const name = el("div", "wine-name", w.menu_name);
    if (S.warnWines.has(w.id)) name.prepend(el("span", "dot", ""));
    left.append(name);
    const meta = [w.sku ? "SKU " + w.sku : "No SKU", w.vintage || "No vintage"];
    if (w.status !== "live") meta.push(w.status);
    left.append(el("div", "sku", meta.join(" | ")));
    if (showPath && w.section_id) left.append(el("div", "sku", ix.path(w.section_id)));
    b.append(left, el("div", "price", w.price == null ? "No price" : money(w.price)));
    b.addEventListener("click", () => openEditor(w));
    return b;
  }

  function sectionBlock(sec, ix) {
    const wrap = el("div", "sec lvl" + sec.level);
    const open = S.open.has(sec.id);
    const head = el("button", "sec-head");
    head.type = "button";
    head.setAttribute("aria-expanded", String(open));
    head.append(el("span", "chev", open ? "v" : ">"), el("span", "sec-name", sec.name), el("span", "count", String(ix.count(sec.id))));
    head.addEventListener("click", () => { if (open) S.open.delete(sec.id); else S.open.add(sec.id); render(); });
    wrap.append(head);
    if (open) {
      const body = el("div", "sec-body");
      for (const w of ix.winesBy.get(sec.id) || []) body.append(wineRow(w, ix, false));
      for (const c of ix.kids.get(sec.id) || []) body.append(sectionBlock(c, ix));
      const add = el("button", "link add", "Add wine here");
      add.type = "button";
      add.addEventListener("click", () => openEditor(null, sec.id));
      body.append(add);
      wrap.append(body);
    }
    return wrap;
  }

  function matches(w, tokens) {
    const hay = norm([w.sku, w.menu_name, w.vintage, (w.vintage_years || []).join(" "), w.price == null ? "" : String(Number(w.price))].join(" "));
    return tokens.every((t) => hay.includes(t));
  }

  function render() {
    const root = $("tree");
    const note = $("searchNote");
    root.replaceChildren();
    const ix = index();
    const q = norm(S.q).replace(/\$/g, "").trim();
    if (q || S.recent) {
      const tokens = q ? q.split(/\s+/) : [];
      const since = Date.now() - 7 * 86400000;
      let hits = S.wines.filter((w) => (!tokens.length || matches(w, tokens)) && (!S.recent || (w.updated_at && Date.parse(w.updated_at) >= since)));
      if (S.recent) hits = hits.sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
      else hits = hits.sort(wineCmp);
      note.textContent = hits.length + (hits.length === 1 ? " match" : " matches") + (hits.length > 100 ? " (showing 100)" : "");
      for (const w of hits.slice(0, 100)) root.append(wineRow(w, ix, true));
      return;
    }
    note.textContent = "";
    for (const sec of ix.kids.get("root") || []) root.append(sectionBlock(sec, ix));
    const loose = ix.winesBy.get("none") || [];
    if (loose.length) {
      const wrap = el("div", "sec lvl1");
      wrap.append(el("div", "sec-head static", "No section (" + loose.length + ")"));
      for (const w of loose) wrap.append(wineRow(w, ix, false));
      root.append(wrap);
    }
  }

  // ---- editor ----
  let editing = null;
  const FL = { path: [], open: null }; // chosen section chain and which step's list is open

  function pathOf(ix, id) {
    const p = [];
    let cur = ix.byId.get(id);
    while (cur) { p.unshift(cur.id); cur = cur.parent_id ? ix.byId.get(cur.parent_id) : null; }
    return p;
  }

  function renderFlow() {
    const ix = index();
    const b = $("secBtn");
    const names = FL.path.map((id) => (ix.byId.get(id) ? ix.byId.get(id).name : "")).filter(Boolean);
    b.textContent = names.length ? names.join(" / ") : "No section";
    b.classList.toggle("none", !names.length);
  }

  const inactive = (w) => !!w && (w.status === "hidden" || w.status === "archived");

  function openEditor(wine, sectionId) {
    editing = wine;
    const ix = index();
    const f = $("wineForm").elements;
    $("edTitle").textContent = wine ? "Edit wine" : "Add wine";
    f.sku.value = wine ? wine.sku : "";
    f.menu_name.value = wine ? wine.menu_name : "";
    f.vintage.value = wine && wine.vintage ? wine.vintage : "";
    f.price.value = wine && wine.price != null ? String(Number(wine.price)) : "";
    const sid = wine ? wine.section_id : sectionId;
    FL.path = sid && ix.byId.get(sid) ? pathOf(ix, sid) : [];
    FL.open = null;
    renderFlow();
    f.oos.checked = !!wine && wine.status === "out_of_stock";
    const off = inactive(wine);
    $("edInsert").classList.toggle("hidden", !wine || off);
    $("edOos").classList.toggle("hidden", off);
    $("edHide").classList.toggle("hidden", off || !wine);
    $("edArchive").classList.toggle("hidden", off || !wine);
    $("edRestore").classList.toggle("hidden", !off);
    $("edState").textContent = off ? (wine.status === "hidden" ? "This wine is hidden." : "This wine is archived.") : "";
    $("edMsg").textContent = "";
    $("edLinkBtn").classList.toggle("hidden", !wine);
    $("edLinkBtn").textContent = wine && wine.product_pid ? "Link to a different inventory wine" : "Link to inventory";
    $("edLink").textContent = wine && !wine.product_pid ? "Not linked." : (wine ? "Linked." : "");
    $("editor").showModal();
  }

  async function doSave(statusOverride) {
    const f = $("wineForm").elements;
    const msg = (t) => { $("edMsg").textContent = t; };
    const sku = f.sku.value.trim();
    const name = f.menu_name.value.trim();
    if (!name) return msg("Menu name is required.");
    const raw = f.price.value.replace(/[$,\s]/g, "");
    const price = raw === "" ? null : Number(raw);
    if (raw !== "" && (!isFinite(price) || price < 0)) return msg("Price must be a number.");
    const vintage = f.vintage.value.trim() || null;
    const status = statusOverride || (inactive(editing) ? editing.status : (f.oos.checked ? "out_of_stock" : "live"));
    const row = {
      sku, menu_name: name, vintage, vintage_years: parseYears(vintage), price,
      section_id: FL.path.length ? FL.path[FL.path.length - 1] : null, status
    };
    if (editing && editing.section_id !== row.section_id) row.sort_order = null;
    $("edSave").disabled = true;
    msg("Saving...");
    try {
      const moved = !editing || editing.section_id !== row.section_id;
      const q = editing ? sb.from("wines").update(row).eq("id", editing.id).select("id") : sb.from("wines").insert(row).select("id");
      const { data: saved, error } = await q;
      if (error) throw error;
      const rec = Array.isArray(saved) ? saved[0] : saved;
      const wid = editing ? editing.id : rec && rec.id;
      if (moved && row.section_id && wid && status !== "hidden" && status !== "archived") await Place.bySku(row.section_id, wid);
      const r = await sb.rpc("refresh_warnings");
      if (r.error) throw r.error;
      $("editor").close();
      if (S.onSaved) await S.onSaved();
    } catch (e) {
      msg(e && e.code === "23505" ? "That SKU is already used by another wine." : ((e && e.message) || String(e)));
    } finally {
      $("edSave").disabled = false;
    }
  }

  function confirmBox(title, text, okLabel, fn) {
    $("cfTitle").textContent = title;
    $("cfText").textContent = text;
    $("cfOk").textContent = okLabel;
    $("cfOk").onclick = () => { $("confirmDlg").close(); fn(); };
    $("confirmDlg").showModal();
  }

  // ---- public ----
  function openWineById(id) {
    const w = S.wines.find((x) => x.id === id);
    if (!w) return false;
    const ix = index();
    let cur = w.section_id ? ix.byId.get(w.section_id) : null;
    while (cur) { S.open.add(cur.id); cur = cur.parent_id ? ix.byId.get(cur.parent_id) : null; }
    render();
    openEditor(w);
    return true;
  }

  function init(onSaved) {
    S.onSaved = onSaved;
    $("wineForm").addEventListener("submit", (ev) => { ev.preventDefault(); doSave(null); });
    $("edHide").addEventListener("click", () => confirmBox("Hide this wine?", "It leaves the preview, print and share link. Its data stays, and you can restore it.", "Hide", () => doSave("hidden")));
    $("edArchive").addEventListener("click", () => confirmBox("Archive this wine?", "It leaves every list and moves to the archive. You can restore it later.", "Archive", () => doSave("archived")));
    $("edAddSpace").addEventListener("click", () => { if (!editing) return; const it = { t: "w", id: editing.id }; $("editor").close(); Notes.insert("space", { after: it }); });
    $("edAddText").addEventListener("click", () => { if (!editing) return; const it = { t: "w", id: editing.id }; $("editor").close(); Notes.insert("text", { after: it }); });
    $("edRestore").addEventListener("click", () => doSave("live"));
    $("cfCancel").addEventListener("click", () => $("confirmDlg").close());
    $("edCancel").addEventListener("click", () => $("editor").close());
    $("edLinkBtn").addEventListener("click", () => { if (!editing) return; const id = editing.id; $("editor").close(); if (window.Linker) Linker.open({ wineId: id }); });
    $("secBtn").addEventListener("click", () => {
      const cur = FL.path.length ? FL.path[FL.path.length - 1] : null;
      SecPick.open(cur, (id) => { FL.path = id ? pathOf(index(), id) : []; renderFlow(); });
    });
  }

  window.Tree = {
    init, setData, render, openWineById, parseYears,
    editWine(w) { openEditor(w); },
    addWine(sectionId) { openEditor(null, sectionId); },
    setQuery(q) { S.q = q || ""; render(); },
    setRecent(on) { S.recent = !!on; render(); },
    setWarnWines(ids) { S.warnWines = new Set(ids); },
    clear() { S.sections = []; S.wines = []; $("tree").replaceChildren(); }
  };
})();

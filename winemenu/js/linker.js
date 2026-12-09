(function () {
  const $ = (id) => document.getElementById(id);
  const L = { wine: null, prod: null, rows: [], onDone: null, timer: null, busy: false, mode: "wine" };
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const s = (v) => (v == null ? "" : String(v).trim());
  const num = (v) => { const t = s(v).replace(/[$,\s]/g, ""); if (t === "") return null; const n = Number(t); return isFinite(n) ? n : NaN; };
  const money = (n) => (n == null || isNaN(n) ? "" : String(Number(n)));
  const COLS = "pid,sku,desc,vintage,vendor,cost,pretax,menu_price";
  const linkedPids = () => new Set(Store.wines.filter((w) => w.product_pid && w.status !== "archived").map((w) => w.product_pid));
  const msg = (t) => { $("lnkMsg").textContent = t || ""; };

  function show(pane) {
    $("lnkPick").classList.toggle("hidden", pane !== "pick");
    $("lnkCmp").classList.toggle("hidden", pane !== "cmp");
  }

  function offlineBlock() {
    if (window.Offline && !Offline.online()) { toast("Linking needs a connection."); return true; }
    return false;
  }

  // ---------- step 1: pick the other side ----------
  function openPick() {
    msg("");
    $("lnkQ").value = "";
    $("lnkList").replaceChildren();
    $("lnkTitle").textContent = L.mode === "wine" ? "Link to an inventory wine" : "Link to a list wine";
    $("lnkQ").placeholder = L.mode === "wine" ? "Search inventory" : "Search the list";
    $("lnkNew").classList.toggle("hidden", L.mode !== "wine");
    $("lnkWho").textContent = L.mode === "wine" ? (L.wine.menu_name + (L.wine.sku ? " | SKU " + L.wine.sku : "")) : (L.prod.desc || "") + (L.prod.sku ? " | SKU " + L.prod.sku : "");
    show("pick");
    if (!$("lnkDlg").open) $("lnkDlg").showModal();
    runSearch();
    $("lnkQ").focus();
  }

  function runSearch() {
    clearTimeout(L.timer);
    L.timer = setTimeout(async () => {
      const q = $("lnkQ").value.replace(/[,()%*\\]/g, " ").trim();
      const list = $("lnkList");
      list.replaceChildren();
      if (L.mode === "wine") {
        if (q.length < 2) return;
        const { data, error } = await sb.schema("inventory").from("products").select(COLS).eq("dept", "Wine")
          .or("sku.ilike.*" + q + "*,desc.ilike.*" + q + "*").limit(10);
        if (error) { list.append(el("li", "muted", error.message)); return; }
        if (!data.length) { list.append(el("li", "muted", "Nothing found.")); return; }
        const taken = linkedPids();
        for (const p of data) {
          const li = el("li");
          const b = el("button", "inv-pick");
          b.type = "button";
          const used = taken.has(p.pid);
          b.append(el("div", null, p.desc || "(no name)"), el("div", "sku", "SKU " + (p.sku || "none") + (p.vintage ? " | " + p.vintage : "") + (used ? " | Already linked" : "")));
          b.disabled = used;
          b.addEventListener("click", () => openCompare(L.wine, p));
          li.append(b);
          list.append(li);
        }
      } else {
        const t = q.toLowerCase().split(/\s+/).filter(Boolean);
        const hits = Store.wines.filter((w) => !w.product_pid && w.status !== "archived" && t.every((k) => (w.menu_name + " " + w.sku).toLowerCase().includes(k))).slice(0, 12);
        if (!hits.length) { list.append(el("li", "muted", "Nothing found.")); return; }
        for (const w of hits) {
          const li = el("li");
          const b = el("button", "inv-pick");
          b.type = "button";
          b.append(el("div", null, w.menu_name), el("div", "sku", "SKU " + (w.sku || "none") + (w.vintage ? " | " + w.vintage : "")));
          b.addEventListener("click", async () => {
            const r = await sb.schema("inventory").from("products").select(COLS).eq("pid", L.prod.pid).single();
            openCompare(w, r.error ? L.prod : r.data);
          });
          li.append(b);
          list.append(li);
        }
      }
    }, 200);
  }

  // ---------- step 2: compare ----------
  function openCompare(wine, prod) {
    if (offlineBlock()) return;
    L.wine = wine; L.prod = prod;
    msg("");
    const fields = [
      { k: "sku", label: "SKU", a: s(wine.sku), b: s(prod.sku), same: (x, y) => x === y },
      { k: "vintage", label: "Vintage", a: s(wine.vintage), b: s(prod.vintage), same: (x, y) => x === y },
      { k: "price", label: "Menu price", a: wine.price == null ? "" : money(wine.price), b: money(num(prod.menu_price)) || s(prod.menu_price), same: (x, y) => num(x) === num(y) }
    ];
    for (const f of fields) {
      f.conflict = f.a !== "" && f.b !== "" && !f.same(f.a, f.b);
      f.val = f.conflict ? "" : (f.a !== "" ? f.a : f.b);
    }
    L.rows = fields;
    const tb = $("lnkTbl");
    tb.replaceChildren();
    const head = el("tr");
    for (const h of ["", "List", "Inventory", "Final"]) head.append(el("th", null, h));
    tb.append(head);
    const info = (label, a, b) => { const tr = el("tr", "info"); tr.append(el("th", null, label), el("td", null, a), el("td", null, b), el("td")); tb.append(tr); };
    info("Name", wine.menu_name, s(prod.desc));
    for (const f of fields) {
      const tr = el("tr", f.conflict ? "bad" : "");
      const ca = el("td"), cb = el("td"), cf = el("td");
      const inp = el("input");
      inp.value = f.val;
      inp.autocomplete = "off";
      inp.setAttribute("aria-label", f.label + " final value");
      const pick = (src, btn) => { inp.value = src; ca.firstChild && ca.firstChild.classList.toggle("on", btn === "a"); cb.firstChild && cb.firstChild.classList.toggle("on", btn === "b"); f.val = src; update(); };
      const ba = el("button", "lnk-cell", f.a || "Blank"); ba.type = "button";
      const bb = el("button", "lnk-cell", f.b || "Blank"); bb.type = "button";
      if (f.conflict) {
        ba.addEventListener("click", () => pick(f.a, "a"));
        bb.addEventListener("click", () => pick(f.b, "b"));
      } else { ba.disabled = true; bb.disabled = true; }
      inp.addEventListener("input", () => { f.val = inp.value; ba.classList.remove("on"); bb.classList.remove("on"); update(); });
      ca.append(ba); cb.append(bb); cf.append(inp);
      tr.append(el("th", null, f.label), ca, cb, cf);
      tb.append(tr);
    }
    info("Vendor", "", s(prod.vendor));
    info("Cost", "", prod.pretax != null ? "$" + money(prod.pretax) + " pretax" : "");
    $("lnkCmpWho").textContent = f_conflicts() ? "Conflicts found. Pick one side or type the right value." : "No conflicts.";
    update();
    show("cmp");
    if (!$("lnkDlg").open) $("lnkDlg").showModal();
  }
  const f_conflicts = () => L.rows.some((f) => f.conflict);
  function update() { $("lnkApply").disabled = L.busy || L.rows.some((f) => f.conflict && s(f.val) === ""); }

  async function apply() {
    if (L.busy || offlineBlock()) return;
    const w = L.wine, p = L.prod;
    const v = {};
    for (const f of L.rows) v[f.k] = s(f.val);
    const price = num(v.price);
    if (isNaN(price)) return msg("Price must be a number.");
    if (v.sku) {
      const dupW = Store.wines.find((x) => x.id !== w.id && x.status !== "archived" && s(x.sku) === v.sku);
      if (dupW) return msg("SKU " + v.sku + " is already on the list (" + dupW.menu_name + ").");
    }
    L.busy = true; update(); msg("Linking...");
    try {
      if (v.sku) {
        const { data, error } = await sb.schema("inventory").from("products").select("pid,desc").eq("sku", v.sku).neq("pid", p.pid).limit(1);
        if (error) throw error;
        if (data && data.length) throw new Error("SKU " + v.sku + " is used in inventory by " + data[0].desc + ".");
      }
      const pp = {};
      if (v.sku !== s(p.sku)) pp.sku = v.sku || null;
      if (v.vintage !== s(p.vintage)) pp.vintage = v.vintage || null;
      if (price != null && price !== num(p.menu_price)) pp.menu_price = money(price);
      if (Object.keys(pp).length) {
        const r = await sb.schema("inventory").from("products").update(pp).eq("pid", p.pid);
        if (r.error) throw r.error;
      }
      const wp = { product_pid: p.pid };
      if (v.sku !== s(w.sku)) wp.sku = v.sku;
      if (v.vintage !== s(w.vintage)) { wp.vintage = v.vintage || null; wp.vintage_years = Tree.parseYears(v.vintage); }
      if (price !== (w.price == null ? null : Number(w.price))) wp.price = price;
      const r2 = await sb.from("wines").update(wp).eq("id", w.id);
      if (r2.error) throw r2.error;
      await sb.rpc("refresh_warnings");
      $("lnkDlg").close();
      toast("Linked.");
      if (L.onDone) await L.onDone();
    } catch (e) { msg((e && e.message) || String(e)); }
    L.busy = false; update();
  }

  async function createNew() {
    if (L.busy || offlineBlock()) return;
    const w = L.wine;
    L.busy = true; msg("Creating...");
    try {
      const sku = s(w.sku);
      if (sku) {
        const { data, error } = await sb.schema("inventory").from("products").select("pid,desc").eq("sku", sku).limit(1);
        if (error) throw error;
        if (data && data.length) { $("lnkQ").value = sku; runSearch(); throw new Error("SKU " + sku + " already exists in inventory (" + data[0].desc + "). Pick it from the list to link."); }
      }
      const pid = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
      const row = { pid, sku: sku || null, dept: "Wine", desc: w.menu_name, vintage: s(w.vintage) || null, cost_mode: "custom", menu_price: w.price == null ? null : money(w.price) };
      const r = await sb.schema("inventory").from("products").insert(row);
      if (r.error) throw r.error;
      const r2 = await sb.from("wines").update({ product_pid: pid }).eq("id", w.id);
      if (r2.error) throw r2.error;
      await sb.rpc("refresh_warnings");
      $("lnkDlg").close();
      toast("Created in inventory and linked.");
      if (L.onDone) await L.onDone();
    } catch (e) { msg((e && e.message) || String(e)); }
    L.busy = false;
  }

  // open({wineId}) links a list wine to inventory, open({product}) links an inventory wine to a list wine
  function open(o) {
    if (offlineBlock()) return;
    if (o.wineId) {
      const w = Store.wines.find((x) => x.id === o.wineId);
      if (!w) return;
      L.mode = "wine"; L.wine = w; L.prod = null;
    } else {
      L.mode = "product"; L.prod = o.product; L.wine = null;
    }
    openPick();
  }

  function init(opts) {
    L.onDone = opts.onDone;
    $("lnkQ").addEventListener("input", runSearch);
    $("lnkNew").addEventListener("click", createNew);
    $("lnkCancel").addEventListener("click", () => $("lnkDlg").close());
    $("lnkCancel2").addEventListener("click", () => $("lnkDlg").close());
    $("lnkBack").addEventListener("click", openPick);
    $("lnkApply").addEventListener("click", apply);
  }
  window.Linker = { init, open };
})();

(function () {
  const $ = (id) => document.getElementById(id);
  const S = { rows: [], seq: 0, pickFor: null, invVendors: [], busy: false, onSaved: null, onClose: null };

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  const num = (v) => { const s = String(v == null ? "" : v).replace(/[$,\s]/g, ""); if (s === "") return null; const n = Number(s); return isFinite(n) ? n : NaN; };
  const r2 = (n) => Math.round(n * 100) / 100;
  const fmt = (n) => (Math.round(n * 100) / 100).toString();

  // ---------- price chain ----------
  // all-in = cost x tax + freight; suggested = all-in x multiplier, to the whole dollar.
  function chain(row) {
    const d = Store.settings;
    const cost = num(row.cost);
    if (cost == null || isNaN(cost)) return null;
    const pick = (o, def) => { const v = num(o); return v == null || isNaN(v) ? def : v; };
    const tax = pick(row.o.tax, Number(d.tax));
    const vf = (d.freights || {})[String(row.vendor || "").trim()];
    const fr = pick(row.o.freight, vf != null && isFinite(Number(vf)) ? Number(vf) : Number(d.freight));
    const mu = pick(row.o.mult, Number(d.mult));
    const allIn = r2(cost * tax + fr);
    return { allIn, suggested: Math.round(allIn * mu) };
  }

  // ---------- Auto SKU ----------
  // Within a section the lowest SKU is the highest price. A new wine goes between its price neighbours.
  function suggestSku(row) {
    const price = num(row.price) != null && !isNaN(num(row.price)) ? num(row.price) : (chain(row) || {}).suggested;
    if (price == null) return { none: "Enter a price or a cost first." };
    if (!row.sid) return { none: "Choose a section first." };
    const peers = [];
    for (const w of Store.wines) {
      if (w.status === "archived" || w.section_id !== row.sid) continue;
      if (/^\d+$/.test(String(w.sku)) && w.price != null) peers.push({ sku: Number(w.sku), price: Number(w.price) });
    }
    for (const r of S.rows) {
      if (r === row || r.saved || r.sid !== row.sid) continue;
      const p = num(r.price);
      if (/^\d+$/.test(String(r.sku || "")) && p != null && !isNaN(p)) peers.push({ sku: Number(r.sku), price: p });
    }
    if (!peers.length) return { none: "No numbered wines in this section to place it between." };
    peers.sort((a, b) => a.sku - b.sku);
    const higher = peers.filter((p) => p.price >= price);
    const lower = peers.filter((p) => p.price < price);
    const lo = higher.length ? Math.max(...higher.map((p) => p.sku)) : null; // next SKU up from here
    const hi = lower.length ? Math.min(...lower.map((p) => p.sku)) : null;
    const gaps = [];
    for (let i = 1; i < peers.length; i++) gaps.push(peers[i].sku - peers[i - 1].sku);
    gaps.sort((a, b) => a - b);
    const step = Math.max(1, gaps.length ? gaps[Math.floor(gaps.length / 2)] : 10);
    const taken = new Set(peers.map((p) => p.sku));
    for (const w of Store.wines) if (/^\d+$/.test(String(w.sku))) taken.add(Number(w.sku));
    let cand;
    if (lo != null && hi != null) {
      if (hi - lo < 2) return { none: "No free number between " + lo + " and " + hi + "." };
      cand = lo + Math.floor((hi - lo) / 2);
    } else if (lo != null) cand = lo + step;
    else cand = Math.max(1, hi - step);
    while (taken.has(cand) && (hi == null || cand < hi)) cand++;
    if (taken.has(cand)) return { none: "No free number between " + lo + " and " + hi + "." };
    return { sku: String(cand) };
  }

  // ---------- rows ----------
  function newRow(seed) {
    seed = seed || {};
    return {
      key: ++S.seq, sid: seed.sid || null, pid: seed.pid || null, sku: seed.sku || "", origSku: seed.pid ? (seed.sku || "") : null,
      name: seed.name || "", vintage: seed.vintage || "", vendor: seed.vendor || "", cost: seed.cost == null ? "" : fmt(seed.cost),
      lcb: seed.lcb || "", price: seed.price || "", o: { tax: "", freight: "", mult: "" },
      open: false, skuOpen: false, err: "", saved: false
    };
  }
  function snap(row) { row.seed = { lcb: row.lcb, vendor: row.vendor, vintage: row.vintage, price: row.price, cost: row.cost }; return row; }

  function priceText(v) { return v == null || v === "" ? "" : (/^\$/.test(String(v)) ? String(v).slice(1) : String(v)); }

  // a captioned field; the caption stays visible once the box has a value
  function labeled(cap, input, cls) {
    const w = el("label", "aw-f" + (cls ? " " + cls : ""));
    w.append(el("span", "cap", cap), input);
    return w;
  }

  function fieldInput(label, val, cls, on, attrs, ph) {
    const i = el("input", cls || "");
    if (ph) i.placeholder = ph;
    i.setAttribute("aria-label", label);
    i.value = val;
    i.autocomplete = "off";
    if (attrs) for (const k of Object.keys(attrs)) i.setAttribute(k, attrs[k]);
    i.addEventListener("input", () => on(i.value));
    return i;
  }

  function dupMsg(row) {
    const sku = String(row.sku || "").trim();
    if (!sku) return "";
    for (const w of Store.wines) {
      if (w.status !== "archived" && w.sku === sku && (!row.pid || w.product_pid !== row.pid)) return "SKU " + sku + " is already on the list (" + w.menu_name + ").";
    }
    for (const r of S.rows) if (r !== row && !r.saved && String(r.sku || "").trim() === sku) return "SKU " + sku + " is used twice in this batch.";
    return "";
  }

  function readout(cap, cls) {
    const b = el("div", "aw-ro " + (cls || ""));
    const v = el("div", "aw-rov");
    b.append(el("span", "cap", cap), v);
    return { box: b, set: (t) => { v.textContent = t; b.classList.toggle("empty", !t); } };
  }

  function rowEl(row) {
    const box = el("div", "aw-row");
    const l1 = el("div", "aw-l1");
    const l2 = el("div", "aw-l2");
    const msg = el("p", "err aw-err");
    const more = el("div", "aw-more");

    const sug = el("button", "aw-ro aw-sugf");
    sug.type = "button";
    const sugCap = el("span", "cap", "Suggested");
    const sugVal = el("div", "aw-rov");
    sug.append(sugCap, sugVal);
    const allin = readout("All-in");

    let price;
    const refresh = () => {
      const c = chain(row);
      allin.set(c ? "$" + fmt(c.allIn) : "");
      sugVal.textContent = c ? "$" + c.suggested : "";
      sug.disabled = !c;
      msg.textContent = row.err || dupMsg(row);
    };

    // line one: SKU, name, vintage, section, final menu price
    const sku = fieldInput("SKU", row.sku, "", (v) => { row.sku = v; row.err = ""; skuProp.textContent = ""; refresh(); });
    const locked = row.pid && row.origSku && !row.skuOpen;
    sku.readOnly = !!locked;
    const name = fieldInput("Name", row.name, "aw-name", (v) => { row.name = v; });
    const vint = fieldInput("Vintage", row.vintage, "", (v) => { row.vintage = v; });
    const secBtn = el("button", "aw-secbtn" + (row.sid ? "" : " none"), row.sid ? Store.index().path(row.sid).split(" / ").slice(-2).join(" / ") : "Choose");
    secBtn.type = "button";
    secBtn.title = row.sid ? Store.index().path(row.sid) : "";
    secBtn.addEventListener("click", () => openSecPick(row));
    const secF = el("div", "aw-f aw-secf");
    secF.append(el("span", "cap", "Section"), secBtn);
    price = fieldInput("Final menu price", row.price, "", (v) => { row.price = v; row.err = ""; refresh(); }, { inputmode: "decimal" });
    l1.append(labeled("SKU", sku, "aw-skuf"), labeled("Name", name, "aw-namef"), labeled("Vintage", vint, "aw-vintf"), secF, labeled("Final price", price, "aw-pricef"));

    // line two: vendor, cost, all-in, suggested
    const vendor = fieldInput("Vendor", row.vendor, "", (v) => { row.vendor = v; }, { list: "awVendors" });
    const cost = fieldInput("Cost", row.cost, "", (v) => { row.cost = v; row.err = ""; refresh(); }, { inputmode: "decimal" });
    sug.addEventListener("click", () => { const c = chain(row); if (c) { row.price = String(c.suggested); price.value = row.price; refresh(); } });
    const toggle = el("button", "aw-tg link", row.open ? "Less" : "More");
    toggle.type = "button";
    toggle.addEventListener("click", () => { row.open = !row.open; more.classList.toggle("hidden", !row.open); toggle.textContent = row.open ? "Less" : "More"; });
    const del = el("button", "aw-x link", "Remove");
    del.type = "button";
    del.addEventListener("click", () => { S.rows = S.rows.filter((r) => r !== row); if (!S.rows.length) S.rows.push(newRow()); render(); });
    l2.append(labeled("Vendor", vendor, "aw-vendf"), labeled("Cost", cost, "aw-costf"), allin.box, sug, toggle, del);

    // behind More: LCB, SKU help, per-wine pricing overrides
    const lcb = fieldInput("LCB", row.lcb, "", (v) => { row.lcb = v; });
    const skuAct = el("div", "aw-skuact");
    const skuProp = el("span", "muted");
    if (locked) {
      const ch = el("button", "link", "Change SKU");
      ch.type = "button";
      ch.addEventListener("click", () => { row.skuOpen = true; sku.readOnly = false; ch.remove(); sku.focus(); });
      skuAct.append(ch);
    } else {
      const auto = el("button", "link", "Suggest SKU");
      auto.type = "button";
      auto.addEventListener("click", () => {
        const r = suggestSku(row);
        skuProp.replaceChildren();
        if (r.none) { skuProp.textContent = r.none; return; }
        const use = el("button", "primary small", "Use " + r.sku);
        use.type = "button";
        use.addEventListener("click", () => { row.sku = r.sku; sku.value = r.sku; skuProp.replaceChildren(); refresh(); });
        skuProp.append(use);
      });
      skuAct.append(auto, skuProp);
    }
    const d = Store.settings;
    const ov = el("div", "aw-ov");
    ov.append(
      labeled("Tax", fieldInput("Tax", row.o.tax, "", (v) => { row.o.tax = v; refresh(); }, { inputmode: "decimal" }, String(d.tax))),
      labeled("Freight", fieldInput("Freight", row.o.freight, "", (v) => { row.o.freight = v; refresh(); }, { inputmode: "decimal" }, String(((d.freights || {})[String(row.vendor || "").trim()] != null ? d.freights[String(row.vendor || "").trim()] : d.freight)))),
      labeled("Multiplier", fieldInput("Multiplier", row.o.mult, "", (v) => { row.o.mult = v; refresh(); }, { inputmode: "decimal" }, String(d.mult)))
    );
    more.append(labeled("LCB", lcb, "aw-lcbf"), skuAct, ov);
    more.classList.toggle("hidden", !row.open);

    box.append(l1, l2, msg, more);
    refresh();
    return box;
  }

  function focusLast() {
    const rows = document.querySelectorAll("#awRows .aw-name");
    if (rows.length) rows[rows.length - 1].focus();
  }

  function render() {
    const box = $("awRows");
    box.replaceChildren();
    for (const r of S.rows) box.append(rowEl(r));
    $("awSave").disabled = S.busy;
    $("awSaveClose").disabled = S.busy;
  }

  // ---------- section picker ----------
  function openSecPick(row) {
    SecPick.open(row.sid, (id) => { row.sid = id; render(); });
  }

  // ---------- inventory picker ----------
  let invTimer = null;
  function openInv() {
    $("awInvQ").value = "";
    $("awInvList").replaceChildren();
    $("awInvDlg").showModal();
    $("awInvQ").focus();
  }
  function invSearch() {
    clearTimeout(invTimer);
    invTimer = setTimeout(async () => {
      const q = $("awInvQ").value.replace(/[,()%*\\]/g, " ").trim();
      const list = $("awInvList");
      list.replaceChildren();
      if (q.length < 2) return;
      const { data, error } = await sb.schema("inventory").from("products")
        .select("pid,sku,desc,vintage,vendor,lcb,pretax,menu_price").eq("dept", "Wine")
        .or("sku.ilike.*" + q + "*,desc.ilike.*" + q + "*").limit(20);
      if (error) { list.append(el("li", "muted", error.message)); return; }
      if (!data.length) { list.append(el("li", "muted", "Nothing found.")); return; }
      for (const p of data) {
        const li = el("li");
        const b = el("button", "inv-pick");
        b.type = "button";
        b.append(el("div", null, p.desc || "(no name)"), el("div", "sku", (p.sku ? "SKU " + p.sku : "No SKU") + (p.vintage ? " | " + p.vintage : "") + (p.vendor ? " | " + p.vendor : "")));
        b.addEventListener("click", () => { $("awInvDlg").close(); addFromProduct(p); });
        li.append(b);
        list.append(li);
      }
    }, 250);
  }

  function seedFromProduct(p) {
    const mp = priceText(p.menu_price);
    return { pid: p.pid, sku: p.sku || "", name: p.desc || p.name || "", vintage: p.vintage || "", vendor: p.vendor || "", cost: p.pretax, lcb: p.lcb || "", price: num(mp) != null && !isNaN(num(mp)) ? mp : "" };
  }
  const blank = (r) => !(r.name || r.sku || r.cost || r.price);
  function addFromProduct(p) {
    const sid = S.rows.length ? S.rows[S.rows.length - 1].sid : null;
    S.rows = S.rows.filter((r) => !blank(r));
    S.rows.push(snap(newRow(Object.assign(seedFromProduct(p), { sid }))));
    render();
  }

  // ---------- settings ----------
  function openSettings() {
    const d = Store.settings;
    $("asTax").value = String(d.tax);
    $("asFreight").value = String(d.freight);
    const vb = $("asVend");
    vb.replaceChildren();
    const names = Array.from(new Set((Store.vendors || []).concat(Object.keys(d.freights || {})))).sort((a, b) => a.localeCompare(b));
    for (const n of names) {
      const l = document.createElement("label");
      l.textContent = n + " ";
      const i = document.createElement("input");
      i.inputMode = "decimal"; i.autocomplete = "off"; i.dataset.vendor = n;
      i.placeholder = String(d.freight);
      i.value = (d.freights || {})[n] != null ? String(d.freights[n]) : "";
      l.append(i);
      vb.append(l);
    }
    $("asVendBox").classList.toggle("hidden", !names.length);
    $("asMult").value = String(d.mult);
    $("asMsg").textContent = "";
    $("awSetDlg").showModal();
  }
  async function saveSettings() {
    const tax = num($("asTax").value), fr = num($("asFreight").value), mu = num($("asMult").value);
    if ([tax, fr, mu].some((v) => v == null || isNaN(v) || v < 0)) { $("asMsg").textContent = "Enter numbers only."; return; }
    try {
      const freights = {};
      for (const i of $("asVend").querySelectorAll("input")) {
        const t = i.value.trim();
        if (!t) continue;
        const v = num(t);
        if (v == null || isNaN(v) || v < 0) { $("asMsg").textContent = "Enter numbers only."; return; }
        freights[i.dataset.vendor] = v;
      }
      await Store.saveSettings({ tax, freight: fr, mult: mu, freights });
      $("awSetDlg").close();
      render();
    } catch (e) { $("asMsg").textContent = (e && e.message) || String(e); }
  }

  // ---------- save ----------
  const newPid = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();

  async function inventorySkuClash(rows) {
    const skus = rows.map((r) => String(r.sku || "").trim()).filter(Boolean);
    if (!skus.length) return new Map();
    const { data, error } = await sb.schema("inventory").from("products").select("pid,sku,desc").in("sku", skus);
    if (error) throw error;
    return new Map((data || []).map((p) => [p.sku, p]));
  }

  async function saveAll(close) {
    if (S.busy) return;
    const all = S.rows.filter((r) => !r.saved && !blank(r));
    if (!all.length) { toast("Nothing to save."); if (close) closeView(); return; }
    let bad = false;
    for (const r of all) {
      r.err = "";
      if (!r.sid) r.err = "Choose a section.";
      else if (!r.name.trim()) r.err = "Name is required.";
      else if (isNaN(num(r.price))) r.err = "Price must be a number.";
      else if (isNaN(num(r.cost))) r.err = "Cost must be a number.";
      else r.err = dupMsg(r);
      if (r.err) bad = true;
    }
    S.busy = true;
    render();
    try {
      if (!bad) {
        const clash = await inventorySkuClash(all);
        for (const r of all) {
          const p = clash.get(String(r.sku || "").trim());
          if (p && p.pid !== r.pid) { r.err = "SKU " + r.sku + " is used in inventory by " + p.desc + "."; bad = true; }
        }
      }
      if (bad) { S.busy = false; render(); toast("Fix the marked wines first."); return; }

      const newVendors = new Set();
      let done = 0;
      for (const r of all) {
        try {
          await saveOne(r);
          r.saved = true;
          done++;
          if (r.vendor.trim() && !Store.vendors.includes(r.vendor.trim())) newVendors.add(r.vendor.trim());
        } catch (e) {
          r.err = (e && e.message) || String(e);
        }
      }
      if (newVendors.size) {
        // New vendors go into Inventory contacts, the one vendor list.
        await sb.schema("inventory").from("contact_records").insert([...newVendors].map((name) => ({ id: "ct_" + Math.random().toString(36).slice(2, 12), kind: "entity", etype: "Vendor", name })));
        for (const v of newVendors) Store.vendors.push(v);
      }
      const rf = await sb.rpc("refresh_warnings");
      if (rf.error) toast(rf.error.message);
      const sid = (all[all.length - 1] || {}).sid || null;
      S.rows = S.rows.filter((r) => !r.saved);
      if (!S.rows.length) S.rows.push(newRow({ sid }));
      if (S.onSaved) await S.onSaved();
      if (done) toast(done + (done === 1 ? " wine" : " wines") + " added.");
      if (done && close && !S.rows.some((r) => !blank(r))) closeView();
    } catch (e) {
      toast((e && e.message) || String(e), 8000);
    } finally {
      S.busy = false;
      render();
    }
  }

  async function saveOne(r) {
    const price = num(r.price);
    const c = chain(r);
    const cost = num(r.cost);
    const sku = String(r.sku || "").trim();
    const inv = sb.schema("inventory").from("products");
    const priceStr = r.price.trim().replace(/^\$/, "");
    if (!r.pid) {
      const pid = newPid();
      const row = { pid, sku: sku || null, lcb: r.lcb.trim() || null, dept: "Wine", desc: r.name.trim(), vendor: r.vendor.trim() || null,
        vintage: r.vintage.trim() || null, cost_mode: "custom", menu_price: priceStr || null };
      if (cost != null) { row.pretax = cost; row.cost = c.allIn; }
      const { error } = await sb.schema("inventory").from("products").insert(row);
      if (error) throw error;
      r.pid = pid;
    } else {
      const patch = {};
      const sd = r.seed || {};
      if (sku && sku !== r.origSku) patch.sku = sku;
      if (r.lcb.trim() && r.lcb !== sd.lcb) patch.lcb = r.lcb.trim();
      if (r.vendor.trim() && r.vendor !== sd.vendor) patch.vendor = r.vendor.trim();
      if (r.vintage.trim() && r.vintage !== sd.vintage) patch.vintage = r.vintage.trim();
      if (priceStr && r.price !== sd.price) patch.menu_price = priceStr;
      if (cost != null && r.cost !== sd.cost) { patch.pretax = cost; patch.cost = c.allIn; patch.cost_mode = "custom"; }
      if (Object.keys(patch).length) {
        const { error } = await sb.schema("inventory").from("products").update(patch).eq("pid", r.pid);
        if (error) throw error;
      }
    }
    const wine = {
      sku, menu_name: r.name.trim(), vintage: r.vintage.trim() || null, vintage_years: Tree.parseYears(r.vintage.trim()),
      price: price == null ? null : price, section_id: r.sid, status: "live", product_pid: r.pid, sort_order: null
    };
    const ins = await sb.from("wines").insert(wine).select("id").single();
    if (ins.error) throw ins.error;
    r.wineId = ins.data && ins.data.id;
    await Place.bySku(r.sid, r.wineId);
  }

  // ---------- open / close ----------
  async function loadVendors() {
    const set = new Set(Store.vendors);
    try {
      const { data } = await sb.schema("inventory").from("products").select("vendor").eq("dept", "Wine");
      for (const p of data || []) if (p.vendor) set.add(p.vendor);
    } catch (e) { /* the saved list is enough */ }
    const dl = $("awVendors");
    dl.replaceChildren();
    for (const v of [...set].sort((a, b) => a.localeCompare(b))) { const o = document.createElement("option"); o.value = v; dl.append(o); }
  }

  function closeView() { if (S.onClose) S.onClose(); }

  function show() {
    if (!S.rows.length) S.rows.push(newRow());
    render();
    loadVendors();
  }

  // Seed from a Not on list row.
  function addProduct(p) {
    if (S.rows.some((r) => r.pid === p.pid)) return;
    const sid = S.rows.length ? S.rows[S.rows.length - 1].sid : null;
    S.rows = S.rows.filter((r) => !blank(r));
    S.rows.push(snap(newRow(Object.assign(seedFromProduct(p), { sid }))));
  }

  function init(h) {
    S.onSaved = h.onSaved;
    S.onClose = h.onClose;
    $("awInv").addEventListener("click", openInv);
    $("awInvQ").addEventListener("input", invSearch);
    $("awInvClose").addEventListener("click", () => $("awInvDlg").close());
    $("awGear").addEventListener("click", openSettings);
    $("asCancel").addEventListener("click", () => $("awSetDlg").close());
    $("asSave").addEventListener("click", saveSettings);
    // a new wine keeps the section of the one above it
    $("awAddRow").addEventListener("click", () => { const sid = S.rows.length ? S.rows[S.rows.length - 1].sid : null; S.rows.push(newRow({ sid })); render(); focusLast(); });
    $("awSave").addEventListener("click", () => saveAll(false));
    $("awSaveClose").addEventListener("click", () => saveAll(true));
  }

  window.AddWines = { init, show, addProduct, chain, suggestSku, hasRows: () => S.rows.some((r) => !r.saved && (r.name || r.sku)) };
})();

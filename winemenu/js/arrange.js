(function () {
  const $ = (id) => document.getElementById(id);
  const A = { on: false, sel: null, drag: null, pending: null, onChange: null };
  const state = () => ({ sections: Store.sections, wines: Store.wines, notes: Store.notes });
  const idOf = (it) => (it.t === "h" ? it.sec.id : it.t === "w" ? it.w.id : it.n.id);
  const ref = (it) => (it ? { t: it.t, id: idOf(it) } : null);
  const itemSel = ".h:not(.cat), .line, .note";

  function labelOf(it) {
    if (it.t === "h") return it.sec.name;
    if (it.t === "w") return it.w.sku + "  " + it.w.menu_name;
    return it.n.kind === "space" ? "Space line" : (it.n.body || "Free text").slice(0, 40);
  }

  // ---------- selection (double click a heading in Rearrange mode) ----------
  function selIds() { return A.sel ? Layout.subtreeIds(state(), A.sel) : null; }
  function inSel(it, ids) {
    if (!ids) return false;
    if (it.t === "h") return ids.has(it.sec.id);
    return ids.has(it.t === "w" ? it.w.section_id : it.n.section_id);
  }
  function applySel() {
    if (A.sel && !Store.sections.some((s) => s.id === A.sel)) A.sel = null;
    const ids = selIds();
    for (const it of Preview.items()) if (it.el) it.el.classList.toggle("sel", inSel(it, ids));
  }
  function select(id) {
    A.sel = A.sel === id ? null : id;
    applySel();
    if (A.sel) {
      const s = Store.sections.find((x) => x.id === id);
      toast("\"" + s.name + "\" selected.", 3000);
    }
  }

  function setMode(on) {
    A.on = !!on;
    cancel();
    A.sel = null;
    document.body.classList.toggle("rearrange", A.on);
    document.querySelectorAll("[data-mode]").forEach((b) => b.classList.toggle("on", (b.dataset.mode === "rearrange") === A.on));
    $("modeHint").classList.add("hidden");
    applySel();
  }

  // ---------- dragging ----------
  function ensureUi() {
    if (!$("dropInd")) {
      const d = document.createElement("div");
      d.id = "dropInd"; d.className = "hidden";
      document.body.append(d);
      const g = document.createElement("div");
      g.id = "ghost"; g.className = "hidden";
      document.body.append(g);
    }
  }
  function cancel() {
    const d = A.drag;
    A.pending = null;
    if (!d) return;
    cancelAnimationFrame(d.raf);
    A.drag = null;
    $("dropInd").classList.add("hidden");
    $("ghost").classList.add("hidden");
    document.body.classList.remove("dragging");
    for (const it of Preview.items()) if (it.el) it.el.classList.remove("dragsrc");
  }

  function begin(p, e) {
    ensureUi();
    const items = Preview.items();
    const ids = selIds();
    let mode = "line", label = labelOf(p.it);
    if (A.sel && inSel(p.it, ids)) {
      mode = "section";
      const s = Store.sections.find((x) => x.id === A.sel);
      label = "Section: " + s.name;
    } else if (p.it.t === "h") {
      mode = "heading";
      label = "Heading only: " + p.it.sec.name;
    }
    A.drag = { mode, label, x: e.clientX, y: e.clientY, key: null, plan: null, raf: 0, it: p.it };
    for (const it of items) if (it.el && (mode === "section" ? inSel(it, ids) : it === p.it)) it.el.classList.add("dragsrc");
    document.body.classList.add("dragging");
    const g = $("ghost");
    g.classList.remove("hidden");
    g.textContent = label;
    loop();
  }

  function planFor(before) {
    const d = A.drag;
    if (d.mode === "section") return Layout.plan(state(), { type: "section", id: A.sel, before });
    if (d.mode === "heading") return Layout.plan(state(), { type: "heading", id: d.it.sec.id, before });
    return Layout.plan(state(), { type: "line", item: ref(d.it), before });
  }

  function update() {
    const d = A.drag;
    if (!d) return;
    const items = Preview.items().filter((it) => it.el && it.el.isConnected);
    const rects = items.map((it) => it.el.getBoundingClientRect());
    let xi = items.length;
    for (let i = 0; i < items.length; i++) if (d.y < (rects[i].top + rects[i].bottom) / 2) { xi = i; break; }
    const X = items[xi] || null, P = items[xi - 1] || null;
    const key = X ? idOf(X) : "end";
    const g = $("ghost");
    g.style.left = d.x + 14 + "px";
    g.style.top = d.y + 14 + "px";
    if (d.key !== key) {
      d.key = key;
      d.plan = planFor(ref(X));
      const bad = !!d.plan.error || !!d.plan.inside;
      g.classList.toggle("bad", bad);
      g.textContent = d.label + (d.plan.error ? "  (" + d.plan.error + ")" : d.plan.inside ? "  (can't go inside itself)" : "");
    }
    const ind = $("dropInd");
    const none = d.plan.noop && !d.plan.inside;
    ind.classList.toggle("hidden", none);
    ind.classList.toggle("bad", !!d.plan.error || !!d.plan.inside);
    const cand = [];
    if (P) cand.push({ y: rects[xi - 1].bottom + 2, r: rects[xi - 1] });
    if (X) cand.push({ y: rects[xi].top - 2, r: rects[xi] });
    cand.sort((a, b) => Math.abs(a.y - d.y) - Math.abs(b.y - d.y));
    const c = cand[0];
    if (c) {
      ind.style.top = c.y - 1 + "px";
      ind.style.left = c.r.left - 6 + "px";
      ind.style.width = c.r.width + 12 + "px";
    }
  }

  function loop() {
    const d = A.drag;
    if (!d) return;
    let dy = 0;
    if (d.y < 90) dy = -Math.ceil((90 - d.y) / 5);
    else if (d.y > window.innerHeight - 90) dy = Math.ceil((d.y - (window.innerHeight - 90)) / 5);
    if (dy) { window.scrollBy(0, dy); update(); }
    d.raf = requestAnimationFrame(loop);
  }

  async function drop() {
    const d = A.drag;
    const plan = d && d.plan;
    cancel();
    if (!plan) return;
    if (plan.error) { toast(plan.error); return; }
    if (plan.noop) return;
    const res = await sb.rpc("apply_layout", { p_secs: plan.secs, p_wines: plan.wines, p_notes: plan.notes });
    if (res.error) { toast(res.error.message); return; }
    if (plan.message) toast(plan.message, 6000);
    if (A.onChange) await A.onChange();
  }

  function init(opts) {
    A.onChange = opts.onChange;
    const sheets = $("sheets");
    sheets.addEventListener("pointerdown", (e) => {
      if (!A.on) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      const node = e.target.closest(itemSel);
      if (!node) return;
      if (e.pointerType !== "mouse" && !e.target.closest(".grip")) return;
      const it = Preview.items().find((x) => x.el === node);
      if (!it) return;
      A.pending = { it, x: e.clientX, y: e.clientY, id: e.pointerId };
    });
    document.addEventListener("pointermove", (e) => {
      if (A.drag) { A.drag.x = e.clientX; A.drag.y = e.clientY; update(); return; }
      const p = A.pending;
      if (!p || e.pointerId !== p.id) return;
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 6) { begin(p, e); update(); }
    });
    document.addEventListener("pointerup", () => { if (A.drag) drop(); else A.pending = null; });
    document.addEventListener("pointercancel", cancel);
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || !A.on) return;
      if (A.drag) cancel();
      else if (A.sel) { A.sel = null; applySel(); }
    });
    sheets.addEventListener("dblclick", (e) => {
      if (!A.on) return;
      const h = e.target.closest(".h:not(.cat)");
      if (h) { e.preventDefault(); select(h.dataset.sec); }
    });
    sheets.addEventListener("click", (e) => {
      if (A.on && A.sel && !e.target.closest(itemSel)) { A.sel = null; applySel(); }
    });
  }

  window.Arrange = { init, setMode, applySel, get on() { return A.on; } };
})();

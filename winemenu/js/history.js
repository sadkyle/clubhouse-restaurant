(function () {
  const $ = (id) => document.getElementById(id);
  const MAX = 40;
  const H = { undo: [], redo: [], cur: null, busy: false, restoring: false, onDone: null };

  const byId = (l) => l.slice().sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const take = () => JSON.stringify({
    sections: byId(Store.sections), wines: byId(Store.wines), notes: byId(Store.notes), styles: Store.styles || {}
  });

  function buttons() {
    $("undoBtn").disabled = H.busy || !H.undo.length;
    $("redoBtn").disabled = H.busy || !H.redo.length;
  }

  // Called after every reload from the database: a changed state becomes a new undo step.
  function note() {
    const now = take();
    if (H.cur == null) H.cur = now;
    else if (now !== H.cur) {
      if (!H.restoring) {
        H.undo.push(H.cur);
        if (H.undo.length > MAX) H.undo.shift();
        H.redo = [];
      }
      H.cur = now;
    }
    H.restoring = false;
    buttons();
  }

  function reset() { H.undo = []; H.redo = []; H.cur = null; buttons(); }

  const diff = (cur, target, key) => {
    const cm = new Map(cur.map((r) => [r.id, JSON.stringify(r)]));
    const tm = new Set(target.map((r) => r.id));
    return {
      write: target.filter((r) => cm.get(r.id) !== JSON.stringify(r)),
      remove: cur.filter((r) => !tm.has(r.id))
    };
  };

  async function apply(targetJson) {
    const cur = JSON.parse(H.cur), t = JSON.parse(targetJson);
    const ds = diff(cur.sections, t.sections), dw = diff(cur.wines, t.wines), dn = diff(cur.notes, t.notes);
    const ck = (r) => { if (r.error) throw r.error; };
    if (ds.write.length) ck(await sb.from("sections").upsert(ds.write.slice().sort((a, b) => a.level - b.level)));
    // Wines are a view over Inventory products, so each row is an update or an insert, not an upsert.
    const had = new Set(cur.wines.map((r) => r.id));
    for (const r of dw.write) {
      const { id, updated_at, vintage_years, ...row } = r;
      ck(had.has(id) ? await sb.from("wines").update(row).eq("id", id) : await sb.from("wines").insert(Object.assign({ id }, row)));
    }
    if (dn.write.length) ck(await sb.from("notes").upsert(dn.write));
    if (dn.remove.length) ck(await sb.from("notes").delete().in("id", dn.remove.map((r) => r.id)));
    if (dw.remove.length) ck(await sb.from("wines").delete().in("id", dw.remove.map((r) => r.id)));
    for (const s of ds.remove.slice().sort((a, b) => b.level - a.level)) ck(await sb.from("sections").delete().eq("id", s.id));
    if (JSON.stringify(cur.styles) !== JSON.stringify(t.styles)) ck(await sb.from("menu_settings").upsert({ id: 1, styles: t.styles }));
    ck(await sb.rpc("refresh_warnings"));
  }

  async function step(from, to) {
    if (H.busy || !from.length) return;
    H.busy = true;
    buttons();
    const target = from[from.length - 1];
    try {
      await apply(target);
      from.pop();
      to.push(H.cur);
      H.restoring = true;
      if (H.onDone) await H.onDone();
      if (H.restoring) { H.cur = target; H.restoring = false; }
    } catch (e) {
      toast("Could not do that: " + ((e && e.message) || e), 8000);
      if (H.onDone) await H.onDone();
    } finally {
      H.busy = false;
      buttons();
    }
  }

  function init(onDone) {
    H.onDone = onDone;
    $("undoBtn").addEventListener("click", () => step(H.undo, H.redo));
    $("redoBtn").addEventListener("click", () => step(H.redo, H.undo));
    document.addEventListener("keydown", (ev) => {
      if (!(ev.ctrlKey || ev.metaKey) || ev.altKey) return;
      const t = ev.target;
      if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
      if (document.querySelector("dialog[open]")) return;
      const k = ev.key.toLowerCase();
      if (k === "z" && !ev.shiftKey) { ev.preventDefault(); $("undoBtn").click(); }
      else if (k === "y" || (k === "z" && ev.shiftKey)) { ev.preventDefault(); $("redoBtn").click(); }
    });
    buttons();
  }

  window.Hist = { init, note, reset };
})();

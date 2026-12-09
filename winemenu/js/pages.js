(function () {
  const $ = (id) => document.getElementById(id);
  const P = { onChange: null, busy: false };

  // Sections that start a page, in print order, with the page they land on.
  function rows() {
    const out = [];
    const total = Preview.sheetCount - (Store.settings.page && Store.settings.page.cover ? 1 : 0) - (Store.settings.page && Store.settings.page.contents ? 1 : 0);
    const ix = Store.index();
    const walk = (sec) => {
      const info = sec.page_break_before ? Preview.spanInfo(sec.id) : null;
      if (info && info.isStart) out.push({ sec, page: info.sheet });
      for (const k of ix.kids.get(sec.id) || []) walk(k);
    };
    for (const s of ix.kids.get("root") || []) walk(s);
    out.forEach((r, i) => { r.end = i + 1 < out.length ? Math.max(r.page, out[i + 1].page - 1) : total; });
    return out;
  }

  function sibs(sec) {
    return Store.sections.filter((s) => (s.parent_id || null) === (sec.parent_id || null)).sort((a, b) => a.sort_order - b.sort_order);
  }

  async function move(sec, dir) {
    if (P.busy) return;
    const list = sibs(sec);
    const i = list.findIndex((s) => s.id === sec.id);
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    const secs = [];
    list.forEach((s, n) => { if (s.sort_order !== n) secs.push({ id: s.id, parent_id: s.parent_id || null, sort_order: n }); });
    P.busy = true;
    try {
      const res = await sb.rpc("apply_layout", { p_secs: secs, p_wines: [], p_notes: [] });
      if (res.error) throw res.error;
      if (P.onChange) await P.onChange();
    } catch (e) { toast((e && e.message) || String(e)); }
    P.busy = false;
    render();
  }

  function render() {
    const box = $("pgList");
    box.replaceChildren();
    for (const r of rows()) {
      const li = document.createElement("li");
      li.className = "pg-row lvl" + r.sec.level;
      const span = document.createElement("span");
      span.className = "pg-name";
      span.textContent = r.sec.name;
      const pg = document.createElement("span");
      pg.className = "pg-no";
      pg.textContent = r.end > r.page ? "Pages " + r.page + "-" + r.end : "Page " + r.page;
      const list = sibs(r.sec);
      const i = list.findIndex((s) => s.id === r.sec.id);
      const up = document.createElement("button");
      up.type = "button"; up.className = "icon"; up.textContent = "↑"; up.setAttribute("aria-label", "Move up"); up.disabled = i <= 0;
      const dn = document.createElement("button");
      dn.type = "button"; dn.className = "icon"; dn.textContent = "↓"; dn.setAttribute("aria-label", "Move down"); dn.disabled = i >= list.length - 1;
      up.addEventListener("click", () => move(r.sec, -1));
      dn.addEventListener("click", () => move(r.sec, 1));
      li.append(span, pg, up, dn);
      box.append(li);
    }
  }

  function open() { render(); $("pgDlg").showModal(); }
  function init(opts) {
    P.onChange = opts.onChange;
    $("pgDone").addEventListener("click", () => $("pgDlg").close());
  }
  window.Pages = { init, open };
})();

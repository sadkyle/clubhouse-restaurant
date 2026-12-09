(function () {
  const $ = (id) => document.getElementById(id);
  const S = { sel: [], depth: 0, onDone: null, onChanged: null, adding: false, dir: 1 };

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  const chain = (ix, id) => { const p = []; let c = id ? ix.byId.get(id) : null; while (c) { p.unshift(c.id); c = c.parent_id ? ix.byId.get(c.parent_id) : null; } return p; };
  const parentId = () => (S.depth ? S.sel[S.depth - 1] || null : null);

  function render() {
    const ix = Store.index();
    S.sel = S.sel.filter((id) => ix.byId.has(id));
    if (S.depth > S.sel.length) S.depth = S.sel.length;
    const parent = parentId();
    $("spTitle").textContent = parent ? ix.byId.get(parent).name : "Section";
    $("spBack").classList.toggle("hidden", !S.depth);
    const ul = $("spList");
    ul.replaceChildren();
    ul.classList.remove("in-fwd", "in-back");
    void ul.offsetWidth;
    ul.classList.add(S.dir > 0 ? "in-fwd" : "in-back");
    if (S.adding) {
      const li = el("li", "sp-add");
      const inp = el("input"); inp.id = "spNew"; inp.type = "text"; inp.autocomplete = "off"; inp.setAttribute("aria-label", "New category name");
      const ok = el("button", "primary small", "Create"); ok.type = "button";
      const no = el("button", "link", "Cancel"); no.type = "button";
      ok.addEventListener("click", create);
      no.addEventListener("click", () => { S.adding = false; render(); });
      inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); create(); } });
      li.append(inp, ok, no);
      ul.append(li);
      setTimeout(() => inp.focus(), 0);
    }
    for (const s of ix.kids.get(parent || "root") || []) {
      const kids = (ix.kids.get(s.id) || []).length;
      const on = S.sel[S.depth] === s.id;
      const b = el("button", "opt" + (on ? " cur" : ""), s.name + (kids ? "  >" : ""));
      b.type = "button";
      b.addEventListener("click", () => {
        S.sel = S.sel.slice(0, S.depth).concat([s.id]);
        if (kids) { S.depth++; S.dir = 1; S.adding = false; render(); }
        else finish();
      });
      const li = el("li"); li.append(b); ul.append(li);
    }
    const p = parent ? ix.byId.get(parent) : null;
    $("spAdd").classList.toggle("hidden", !!(p && p.level >= 5));
  }

  function finish() {
    const id = S.sel.length ? S.sel[S.sel.length - 1] : null;
    $("spDlg").close();
    if (S.onDone) S.onDone(id);
  }

  async function create() {
    const name = ($("spNew").value || "").trim();
    if (!name) return;
    const ix = Store.index();
    const parent = parentId();
    const p = parent ? ix.byId.get(parent) : null;
    const level = p ? p.level + 1 : 1;
    const sibs = ix.kids.get(parent || "root") || [];
    const order = sibs.length ? Math.max(...sibs.map((x) => x.sort_order)) + 1 : 0;
    const r = await sb.from("sections").insert({ parent_id: parent, level, name, category_header: null, sort_order: order, is_large_format: false, page_break_before: false, space_above: 0 }).select("id").single();
    if (r.error) { toast(r.error.message); return; }
    if (S.onChanged) await S.onChanged();
    S.sel = S.sel.slice(0, S.depth).concat([r.data.id]);
    S.depth++;
    S.dir = 1;
    S.adding = false;
    render();
  }

  // sid: current section id or null. onDone(id|null) runs on Done or when a section with no subsections is picked.
  function open(sid, onDone) {
    const ix = Store.index();
    S.sel = chain(ix, sid);
    S.depth = 0;
    S.dir = 1;
    S.adding = false;
    S.onDone = onDone;
    render();
    $("spDlg").showModal();
  }

  function init(h) {
    S.onChanged = h && h.onChanged;
    $("spCancel").addEventListener("click", () => $("spDlg").close());
    $("spDone").addEventListener("click", finish);
    $("spBack").addEventListener("click", () => { S.depth = Math.max(0, S.depth - 1); S.dir = -1; S.adding = false; render(); });
    $("spAdd").addEventListener("click", () => { S.adding = true; render(); });
  }

  window.SecPick = { init, open };
})();

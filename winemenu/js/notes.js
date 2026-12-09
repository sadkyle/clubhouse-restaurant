(function () {
  const $ = (id) => document.getElementById(id);
  const F = () => $("noteForm").elements;
  let editing = null, onSaved = null;
  const msg = (t) => { $("noteMsg").textContent = t || ""; };

  const itemOf = (n) => ({ t: "n", id: n.id });
  const state = () => ({ sections: Store.sections, wines: Store.wines, notes: Store.notes });

  async function commit(r) {
    if (r.error) { toast(r.error); return null; }
    const res = await sb.rpc("apply_layout", { p_secs: r.secs, p_wines: r.wines, p_notes: r.notes });
    if (res.error) { toast(res.error.message); return null; }
    return res.data;
  }

  // kind: 'space' | 'text'. Exactly one of after/before is an item {t,id}; neither means the very end.
  async function insert(kind, where) {
    const st = state();
    let before = where && where.before ? where.before : null;
    if (where && where.after) {
      const nx = Layout.nextAfter(st, where.after);
      if (nx === undefined) { toast("That spot is no longer on the menu."); return; }
      before = nx ? { t: nx.t, id: nx.id } : null;
    }
    const note = kind === "space"
      ? { kind: "space", body: "", style: { height: Layout.SPACE_H }, no_print: false, no_search: false }
      : { kind: "text", body: "New text", style: {}, no_print: false, no_search: false };
    const data = await commit(Layout.plan(st, { type: "note", note, before }));
    if (!data) return;
    if (onSaved) await onSaved();
    const id = data.new_notes && data.new_notes[0];
    if (kind === "text" && id) edit(id);
    else toast("Space line added.");
  }

  function show() {
    const sp = editing.kind === "space";
    for (const n of document.querySelectorAll("#noteDlg .textOnly")) n.classList.toggle("hidden", sp);
    for (const n of document.querySelectorAll("#noteDlg .spaceOnly")) n.classList.toggle("hidden", !sp);
    $("noteTitle").textContent = sp ? "Space line" : "Free text";
    msg("");
    $("noteDlg").showModal();
  }

  function edit(id) {
    const n = Store.notes.find((x) => x.id === id);
    if (!n) return;
    editing = n;
    const f = F(), s = n.style || {};
    const sel = f.font;
    if (!sel.options.length) for (const [k, v] of Object.entries(Styles.FONTS)) { const o = document.createElement("option"); o.value = k; o.textContent = v.label; sel.append(o); }
    f.body.value = n.body || "";
    f.font.value = s.font || "";
    f.size.value = s.size != null ? s.size : 13.5;
    f.bold.checked = !!s.bold;
    f.italic.checked = !!s.italic;
    f.align.value = s.align || "left";
    f.indent.value = s.indent || 0;
    f.above.value = s.above || 0;
    f.below.value = s.below || 0;
    f.height.value = s.height != null ? s.height : Layout.SPACE_H;
    f.no_print.checked = !!n.no_print;
    f.no_search.checked = !!n.no_search;
    show();
  }

  const num = (v, d) => (v === "" || !isFinite(Number(v)) ? d : Number(v));

  async function save(ev) {
    ev.preventDefault();
    const f = F();
    let style;
    if (editing.kind === "space") {
      style = { height: Math.max(0, num(f.height.value, Layout.SPACE_H)) };
    } else {
      style = { size: num(f.size.value, 13.5), align: f.align.value, indent: num(f.indent.value, 0), above: num(f.above.value, 0), below: num(f.below.value, 0) };
      if (f.font.value) style.font = f.font.value;
      if (f.bold.checked) style.bold = true;
      if (f.italic.checked) style.italic = true;
    }
    const row = { style, no_print: f.no_print.checked, no_search: editing.kind === "text" ? f.no_search.checked : false };
    if (editing.kind === "text") row.body = f.body.value;
    $("noteSave").disabled = true;
    const { error } = await sb.from("notes").update(row).eq("id", editing.id);
    $("noteSave").disabled = false;
    if (error) return msg(error.message);
    $("noteDlg").close();
    if (onSaved) await onSaved();
  }

  function remove() {
    const id = editing.id;
    $("cfTitle").textContent = "Delete this line?";
    $("cfText").textContent = editing.kind === "space" ? "The space line is removed." : "The free text is removed.";
    $("cfOk").textContent = "Delete";
    $("cfOk").onclick = async () => {
      $("confirmDlg").close();
      const { error } = await sb.from("notes").delete().eq("id", id);
      if (error) return toast(error.message);
      $("noteDlg").close();
      if (onSaved) await onSaved();
    };
    $("confirmDlg").showModal();
  }

  function init(cb) {
    onSaved = cb;
    $("noteForm").addEventListener("submit", save);
    $("noteCancel").addEventListener("click", () => $("noteDlg").close());
    $("noteDelete").addEventListener("click", remove);
    $("noteAddSpace").addEventListener("click", () => { const it = itemOf(editing); $("noteDlg").close(); insert("space", { after: it }); });
    $("noteAddText").addEventListener("click", () => { const it = itemOf(editing); $("noteDlg").close(); insert("text", { after: it }); });
  }

  window.Notes = { init, edit, insert };
})();

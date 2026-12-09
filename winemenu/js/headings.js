(function () {
  const $ = (id) => document.getElementById(id);
  const F = () => $("secForm").elements;
  let editing = null; // section row, or null when creating
  let onSaved = null;
  let origParent = null, origLevel = null;

  function el(tag, text, value) {
    const n = document.createElement(tag);
    if (text != null) n.textContent = text;
    if (value != null) n.value = value;
    return n;
  }
  const msg = (t) => { $("secMsg").textContent = t || ""; };

  const depthOf = (ix, id) => { let d = 0, cur = ix.byId.get(id); while (cur) { d++; cur = cur.parent_id ? ix.byId.get(cur.parent_id) : null; } return d; };
  function heightOf(ix, id) {
    const walk = (x) => Math.max(0, ...(ix.kids.get(x) || []).map((c) => 1 + walk(c.id)));
    return walk(id);
  }

  // Headings can sit inside any heading as long as nesting stays within five deep.
  function fillParents(ix) {
    const sel = F().parent;
    sel.replaceChildren(el("option", "Top level (region)", ""));
    const banned = editing ? new Set(ix.subtree(editing.id)) : new Set();
    const h = editing ? heightOf(ix, editing.id) : 0;
    const walk = (parent) => {
      for (const s of ix.kids.get(parent) || []) {
        if (!banned.has(s.id) && depthOf(ix, s.id) + 1 + h <= 5) sel.append(el("option", ix.path(s.id), s.id));
        walk(s.id);
      }
    };
    walk("root");
  }

  // Level is the heading style, from 1 to 5, whatever it sits inside.
  function fillLevels(want) {
    const sel = F().level;
    sel.replaceChildren();
    for (let l = 1; l <= 5; l++) sel.append(el("option", "Level " + l, String(l)));
    sel.value = String(want);
  }
  function defaultLevel(ix, parentId) {
    return parentId ? Math.min(ix.byId.get(parentId).level + 1, 5) : 1;
  }

  function siblings(ix, parentId, excludeId) {
    return (ix.kids.get(parentId || "root") || []).filter((s) => s.id !== excludeId);
  }

  // the spacing choices are fixed steps; an older value that is not a step shows as the nearest one
  function setSpace(v) {
    const sel = F().space;
    let best = sel.options[0].value, d = Infinity;
    for (const o of sel.options) { const k = Math.abs(Number(o.value) - v); if (k < d) { d = k; best = o.value; } }
    sel.value = best;
  }

  // new heading: where it goes among its siblings, and which of them it takes inside
  function fillPlacement() {
    const ix = Store.index();
    const parent = F().parent.value || null;
    const sibs = siblings(ix, parent, null);
    const sel = F().before;
    sel.replaceChildren(el("option", "At the end", ""));
    for (const s of sibs) sel.append(el("option", s.name, s.id));
    const box = $("secAdopt");
    box.replaceChildren();
    for (const s of sibs) {
      const l = document.createElement("label");
      l.className = "chk";
      const c = document.createElement("input");
      c.type = "checkbox";
      c.value = s.id;
      l.append(c, document.createTextNode(" " + s.name));
      box.append(l);
    }
    $("secAdoptBox").classList.toggle("hidden", !sibs.length);
  }

  function updateBreakNote() {
    const note = $("secBrkNote");
    note.textContent = "";
    if (!editing) return;
    const on = F().brk.checked;
    if (on === !!editing.page_break_before) return;
    const info = Preview.spanInfo(editing.id);
    if (!info) return;
    if (on && !info.isStart) note.textContent = "Adds a page break here. Sheet " + info.sheet + " splits in two.";
    else if (!on && info.isStart && info.sheet > 1) note.textContent = "Removes this page break. Sheets " + (info.sheet - 1) + " and " + info.sheet + " merge.";
  }

  function show() {
    msg("");
    $("secDlg").showModal();
    updateBreakNote();
    const ix = Store.index();
    $("secAddHeading").disabled = !editing || depthOf(ix, editing.id) >= 5;
  }

  function open(id) {
    const ix = Store.index();
    const s = ix.byId.get(id);
    if (!s) return;
    editing = s;
    origParent = s.parent_id || null;
    origLevel = s.level;
    const f = F();
    $("secTitle").textContent = "Edit heading";
    fillParents(ix);
    f.name.value = s.name;
    f.category.value = s.category_header || "";
    f.parent.value = origParent || "";
    fillLevels(s.level);
    f.brk.checked = !!s.page_break_before;
    f.large.checked = !!s.is_large_format;
    setSpace(s.space_above || 0);
    $("secBeforeBox").classList.add("hidden");
    $("secAdoptBox").classList.add("hidden");
    const sibs = siblings(ix, origParent, null);
    const idx = sibs.findIndex((x) => x.id === s.id);
    $("secUp").disabled = idx <= 0;
    $("secDown").disabled = idx >= sibs.length - 1;
    $("secOrder").classList.remove("hidden");
    $("secActions").classList.remove("hidden");
    $("secInsert").classList.remove("hidden");
    $("secDelete").classList.remove("hidden");
    show();
  }

  function openNew(parentId) {
    const ix = Store.index();
    editing = null;
    origParent = parentId || null;
    const f = F();
    $("secTitle").textContent = "Add heading";
    fillParents(ix);
    f.name.value = "";
    f.category.value = "";
    f.parent.value = parentId || "";
    fillLevels(defaultLevel(ix, parentId || null));
    f.brk.checked = false;
    f.large.checked = false;
    setSpace(0);
    $("secBeforeBox").classList.remove("hidden");
    $("secAdoptBox").classList.remove("hidden");
    $("secAdoptBox").open = false;
    fillPlacement();
    $("secOrder").classList.add("hidden");
    $("secActions").classList.add("hidden");
    $("secInsert").classList.add("hidden");
    $("secDelete").classList.add("hidden");
    show();
    f.name.focus();
  }

  async function save(ev) {
    ev.preventDefault();
    const f = F();
    const name = f.name.value.trim();
    if (!name) return msg("Heading is required.");
    const parent = f.parent.value || null;
    const level = Number(f.level.value);
    const category = f.category.value.trim() || null;
    $("secSave").disabled = true;
    msg("Saving...");
    try {
      const ix = Store.index();
      if (editing) {
        const parentSame = parent === origParent;
        const row = { name, category_header: category, is_large_format: f.large.checked, page_break_before: f.brk.checked, space_above: Number(f.space.value) };
        if (parentSame) row.level = level;
        let r = await sb.from("sections").update(row).eq("id", editing.id);
        if (r.error) throw r.error;
        if (!parentSame) {
          r = await sb.rpc("move_section", { p_id: editing.id, p_parent: parent, p_level: level, p_index: 9999 });
          if (r.error) throw r.error;
        }
      } else {
        const sibs = siblings(ix, parent, null);
        const order = sibs.length ? Math.max(...sibs.map((x) => x.sort_order)) + 1 : 0;
        const r = await sb.from("sections").insert({ parent_id: parent, level, name, category_header: category, sort_order: order, is_large_format: f.large.checked, page_break_before: f.brk.checked, space_above: Number(f.space.value) }).select("id").single();
        if (r.error) throw r.error;
        const newId = r.data.id;
        const adopt = [...$("secAdopt").querySelectorAll("input:checked")].map((c) => c.value);
        const beforeId = f.before.value || null;
        if (beforeId && !adopt.includes(beforeId)) {
          const idx = siblings(ix, parent, null).findIndex((x) => x.id === beforeId);
          const m = await sb.rpc("move_section", { p_id: newId, p_parent: parent, p_level: level, p_index: Math.max(0, idx) });
          if (m.error) throw m.error;
        }
        for (const id of adopt) {
          const c = ix.byId.get(id);
          const m = await sb.rpc("move_section", { p_id: id, p_parent: newId, p_level: Math.max(c.level, level + 1), p_index: 9999 });
          if (m.error) throw m.error;
        }
      }
      $("secDlg").close();
      if (onSaved) await onSaved();
    } catch (e) {
      msg((e && e.message) || String(e));
    } finally {
      $("secSave").disabled = false;
    }
  }

  async function nudge(dir) {
    if (!editing) return;
    const ix = Store.index();
    const sibs = siblings(ix, origParent, null);
    const idx = sibs.findIndex((x) => x.id === editing.id);
    const target = idx + dir;
    if (target < 0 || target >= sibs.length) return;
    const r = await sb.rpc("move_section", { p_id: editing.id, p_parent: origParent, p_level: origLevel, p_index: target });
    if (r.error) return msg(r.error.message);
    $("secDlg").close();
    if (onSaved) await onSaved();
  }

  function doDelete() {
    const ix = Store.index();
    const name = editing.name;
    const nWines = (ix.winesBy.get(editing.id) || []).length;
    const kids = ix.kids.get(editing.id) || [];
    const nNotes = (ix.notesBy.get(editing.id) || []).length;
    const parent = origParent ? ix.byId.get(origParent).name : null;
    const where = parent ? "\"" + parent + "\"" : "the top level";
    const parts = [];
    if (kids.length) parts.push(kids.map((k) => k.name).join(", "));
    if (nWines) parts.push(nWines + (nWines === 1 ? " wine" : " wines"));
    if (nNotes) parts.push(nNotes + (nNotes === 1 ? " space or text line" : " space or text lines"));
    let text = parts.length ? parts.join(" and ") + " move up to " + where + "." : "Nothing is inside it.";
    if (kids.length && !parent) text += " Subheadings left at the top level keep their own style.";
    $("cfTitle").textContent = "Delete \"" + name + "\"?";
    $("cfText").textContent = text;
    $("cfOk").textContent = "Delete";
    $("cfOk").onclick = async () => {
      $("confirmDlg").close();
      let r = await sb.rpc("delete_section", { p_id: editing.id });
      if (r.error) return msg(r.error.message);
      r = await sb.rpc("refresh_warnings");
      if (r.error) return msg(r.error.message);
      $("secDlg").close();
      if (onSaved) await onSaved();
    };
    $("confirmDlg").showModal();
  }

  function init(cb) {
    onSaved = cb;
    $("secForm").addEventListener("submit", save);
    $("secCancel").addEventListener("click", () => $("secDlg").close());
    $("secUp").addEventListener("click", () => nudge(-1));
    $("secDown").addEventListener("click", () => nudge(1));
    $("secDelete").addEventListener("click", doDelete);
    $("secAddHeading").addEventListener("click", () => { const id = editing && editing.id; $("secDlg").close(); if (id) openNew(id); });
    $("secAddWine").addEventListener("click", () => { const id = editing && editing.id; $("secDlg").close(); if (id) Tree.addWine(id); });
    const hItem = () => ({ t: "h", id: editing.id });
    $("secTextBelow").addEventListener("click", () => { const it = hItem(); $("secDlg").close(); Notes.insert("text", { after: it }); });
    F().parent.addEventListener("change", () => { if (!editing) { fillLevels(defaultLevel(Store.index(), F().parent.value || null)); fillPlacement(); } });
    F().brk.addEventListener("change", updateBreakNote);
  }

  window.Headings = { init, open, openNew };
})();

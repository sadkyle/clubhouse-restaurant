(function () {
  const $ = (id) => document.getElementById(id);
  const FONTS = {
    "": { label: "Default (Georgia)", css: "" },
    georgia: { label: "Georgia", css: 'Georgia,"Times New Roman",serif' },
    times: { label: "Times New Roman", css: '"Times New Roman",Times,serif' },
    palatino: { label: "Palatino", css: '"Palatino Linotype",Palatino,"Book Antiqua",serif' },
    garamond: { label: "Garamond", css: 'Garamond,"EB Garamond","Times New Roman",serif' },
    baskerville: { label: "Baskerville", css: 'Baskerville,"Baskerville Old Face",Georgia,serif' },
    helvetica: { label: "Helvetica / Arial", css: 'Helvetica,Arial,sans-serif' },
    verdana: { label: "Verdana", css: 'Verdana,Geneva,sans-serif' },
    trebuchet: { label: "Trebuchet", css: '"Trebuchet MS",sans-serif' },
    courier: { label: "Courier", css: '"Courier New",Courier,monospace' },
    cormorant: { g: 1, label: "Cormorant Garamond", css: '"Cormorant Garamond",Garamond,"Times New Roman",serif' },
    ebgaramond: { g: 1, label: "EB Garamond", css: '"EB Garamond",Garamond,"Times New Roman",serif' },
    playfair: { g: 1, label: "Playfair Display", css: '"Playfair Display",Georgia,serif' },
    bodoni: { g: 1, label: "Bodoni Moda", css: '"Bodoni Moda",Didot,"Bodoni MT",Georgia,serif' },
    caslon: { g: 1, label: "Libre Caslon Text", css: '"Libre Caslon Text","Adobe Caslon Pro",Georgia,serif' },
    cinzel: { g: 1, label: "Cinzel", css: 'Cinzel,"Trajan Pro",Georgia,serif' },
    marcellus: { g: 1, label: "Marcellus", css: 'Marcellus,Georgia,serif' },
    italiana: { g: 1, label: "Italiana", css: 'Italiana,Didot,Georgia,serif' },
    jost: { g: 1, label: "Jost", css: 'Jost,"Century Gothic",Helvetica,Arial,sans-serif' },
    josefin: { g: 1, label: "Josefin Sans", css: '"Josefin Sans","Century Gothic",Helvetica,Arial,sans-serif' },
    cinzeld: { g: 2, label: "Cinzel Decorative", css: '"Cinzel Decorative",Cinzel,Georgia,serif' },
    forum: { g: 2, label: "Forum", css: 'Forum,Georgia,serif' },
    gilda: { g: 2, label: "Gilda Display", css: '"Gilda Display",Georgia,serif' },
    bellefair: { g: 2, label: "Bellefair", css: 'Bellefair,Georgia,serif' },
    poiret: { g: 2, label: "Poiret One", css: '"Poiret One","Century Gothic",Arial,sans-serif' },
    limelight: { g: 2, label: "Limelight", css: 'Limelight,Georgia,serif' },
    petit: { g: 2, label: "Petit Formal Script", css: '"Petit Formal Script","Brush Script MT",cursive' },
    waters: { g: 2, label: "Waters Titling Pro", css: '"Waters Titling Pro",Cinzel,Georgia,serif' },
    cormup: { g: 2, label: "Cormorant Upright", css: '"Cormorant Upright","Cormorant Garamond",Georgia,serif' }
  };
  const H = (size, above, below, extra) => Object.assign({ font: "", size, bold: false, italic: false, indent: 0, above, below }, extra || {});
  const W = (extra) => Object.assign({ font: "", size: 13.5, bold: false, italic: false }, extra || {});
  // What the sheets use today. A setting is only saved when it differs from these.
  const ELS = [
    { key: "cat", label: "Category header", sel: ".sheet .h.cat", box: true, d: H(25, 4, 14) },
    { key: "l1", label: "Level 1 heading", sel: ".sheet .h.lvl1:not(.cat)", box: true, d: H(25, 4, 14) },
    { key: "l2", label: "Level 2 heading", sel: ".sheet .h.lvl2", box: true, d: H(20, 18, 8, { bold: true }) },
    { key: "l3", label: "Level 3 heading", sel: ".sheet .h.lvl3", box: true, d: H(16, 13, 6, { bold: true }) },
    { key: "l4", label: "Level 4 heading", sel: ".sheet .h.lvl4", box: true, d: H(14.5, 10, 4, { bold: true, italic: true, indent: 24 }) },
    { key: "l5", label: "Level 5 heading", sel: ".sheet .h.lvl5", box: true, d: H(14, 8, 3, { italic: true, indent: 42 }) },
    { key: "sku", label: "SKU", sel: ".sheet .line .sku", box: false, d: W() },
    { key: "name", label: "Wine name", sel: ".sheet .line .name", box: false, d: W() },
    { key: "vint", label: "Vintage", sel: ".sheet .line .vt", box: false, d: W() },
    { key: "price", label: "Price", sel: ".sheet .line .price", box: false, d: W() }
  ];
  const DEF_GAP = 3;
  let saved = {}, draft = {}, current = {};

  const num = (v) => (v === "" || v == null || !isFinite(Number(v)) ? null : Number(v));
  const merged = (el, o) => Object.assign({}, el.d, (o && o[el.key]) || {});

  function css(st) {
    let out = "";
    for (const el of ELS) {
      const o = st[el.key];
      if (!o) continue;
      const p = [];
      if (o.font && FONTS[o.font]) p.push("font-family:" + FONTS[o.font].css);
      if (o.size != null) p.push("font-size:" + o.size + "px");
      if (o.bold != null) p.push("font-weight:" + (o.bold ? "bold" : "normal"));
      if (o.italic != null) p.push("font-style:" + (o.italic ? "italic" : "normal"));
      if (el.box) {
        if (o.indent != null) p.push("margin-left:" + o.indent + "px");
        if (o.above != null) p.push("margin-top:" + o.above + "px");
        if (o.below != null) p.push("margin-bottom:" + o.below + "px");
      }
      if (p.length) out += el.sel + "{" + p.join(";") + "}\n";
    }
    if (st.gap != null) out += ".sheet .line{padding-top:" + st.gap / 2 + "px;padding-bottom:" + st.gap / 2 + "px}\n";
    out += ".sheet .flow>.h:first-child{margin-top:0!important}\n";
    return out;
  }
  function apply(st) {
    let tag = $("userStyles");
    if (!tag) { tag = document.createElement("style"); tag.id = "userStyles"; document.head.append(tag); }
    current = st || {};
    tag.textContent = css(current);
  }

  // keep only values that differ from the defaults
  function compact(rows, gap) {
    const out = {};
    for (const el of ELS) {
      const v = rows[el.key], o = {};
      for (const k of Object.keys(el.d)) if (v[k] !== el.d[k] && !(k === "font" && !v[k] && !el.d[k])) o[k] = v[k];
      if (Object.keys(o).length) out[el.key] = o;
    }
    if (gap != null && gap !== DEF_GAP) out.gap = gap;
    return out;
  }

  function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  const ROWS = ELS.concat([{ key: "gap", label: "Space between wine lines" }]);
  let fdKey = null, fdSnap;

  function summary(e) {
    if (e.key === "gap") return (draft.gap != null ? draft.gap : DEF_GAP) + " px";
    const v = merged(e, draft);
    return [FONTS[v.font || ""].label.replace("Default (Georgia)", "Georgia"), v.size + " pt", v.bold ? "Bold" : "", v.italic ? "Italic" : "", e.key === "price" && draft.dollar === false ? "No $" : ""].filter(Boolean).join(", ");
  }
  function buildList() {
    const ul = $("fsList");
    ul.replaceChildren();
    for (const e of ROWS) {
      const li = el("li");
      const b = el("button", "fs-row");
      b.type = "button";
      const changed = draft[e.key] != null || (e.key === "price" && draft.dollar === false);
      b.append(el("span", "fs-name", e.label), el("span", "fs-sum" + (changed ? " chg" : ""), summary(e)), el("span", "fs-go", "›"));
      b.addEventListener("click", () => openFont(e.key));
      li.append(b);
      ul.append(li);
    }
  }
  function live() { apply(draft); if (window.Preview) Preview.render(); }

  // ---- the font box for one element
  function fillFonts() {
    const sel = $("fdFont");
    if (sel.options.length) return;
    const fine = document.createElement("optgroup");
    fine.label = "Fine dining";
    const heads = document.createElement("optgroup");
    heads.label = "Headings";
    for (const [k, f] of Object.entries(FONTS)) { const o = el("option", null, f.label); o.value = k; (f.g === 2 ? heads : f.g ? fine : sel).append(o); }
    sel.append(fine, heads);
  }
  function sample(v) {
    const s = $("fdSample");
    s.style.fontFamily = v.font && FONTS[v.font] ? FONTS[v.font].css : "Georgia,serif";
    s.style.fontSize = Math.min(v.size, 40) + "px";
    s.style.fontWeight = v.bold ? "bold" : "normal";
    s.style.fontStyle = v.italic ? "italic" : "normal";
  }
  function fdValues() {
    const e = ELS.find((x) => x.key === fdKey);
    const v = Object.assign({}, e.d);
    v.font = $("fdFont").value;
    const sz = num($("fdSize").value); if (sz != null) v.size = sz;
    v.bold = $("fdBold").classList.contains("on");
    v.italic = $("fdItalic").classList.contains("on");
    if (e.box) {
      const i = num($("fdIndent").value), a = num($("fdAbove").value), b = num($("fdBelow").value);
      if (i != null) v.indent = i; if (a != null) v.above = a; if (b != null) v.below = b;
    }
    return v;
  }
  function fdApply() {
    if (fdKey === "gap") {
      const g = num($("fdGap").value);
      if (g == null || g === DEF_GAP) delete draft.gap; else draft.gap = g;
      live();
      return;
    }
    const e = ELS.find((x) => x.key === fdKey);
    if (fdKey === "price") { if ($("fdDollar").checked) delete draft.dollar; else draft.dollar = false; }
    const v = fdValues(), o = {};
    for (const k of Object.keys(e.d)) if (v[k] !== e.d[k]) o[k] = v[k];
    if (Object.keys(o).length) draft[fdKey] = o; else delete draft[fdKey];
    sample(v);
    live();
  }
  function openFont(key) {
    fdKey = key;
    fdSnap = { v: draft[key] == null ? undefined : JSON.parse(JSON.stringify(draft[key])), d: draft.dollar };
    fillFonts();
    const row = ROWS.find((r) => r.key === key);
    $("fdTitle").textContent = row.label;
    const isGap = key === "gap";
    document.querySelector("#fontDlg .fd-top").classList.toggle("hidden", isGap);
    $("fdSample").classList.toggle("hidden", isGap);
    $("fdGapL").classList.toggle("hidden", !isGap);
    $("fdDollarL").classList.toggle("hidden", key !== "price");
    $("fdDollar").checked = draft.dollar !== false;
    if (isGap) {
      $("fdBox").classList.add("hidden");
      $("fdGap").value = draft.gap != null ? draft.gap : DEF_GAP;
    } else {
      const e = ELS.find((x) => x.key === key), v = merged(e, draft);
      $("fdFont").value = v.font || "";
      $("fdSize").value = v.size;
      $("fdBold").classList.toggle("on", !!v.bold);
      $("fdItalic").classList.toggle("on", !!v.italic);
      $("fdBox").classList.toggle("hidden", !e.box);
      $("fdIndent").value = v.indent != null ? v.indent : 0;
      $("fdAbove").value = v.above != null ? v.above : 0;
      $("fdBelow").value = v.below != null ? v.below : 0;
      sample(v);
    }
    $("fontDlg").showModal();
  }
  function closeFont(keep) {
    if (!keep) {
      if (fdSnap.v === undefined) delete draft[fdKey]; else draft[fdKey] = fdSnap.v;
      if (fdSnap.d === undefined) delete draft.dollar; else draft.dollar = fdSnap.d;
      live();
    }
    $("fontDlg").close();
    buildList();
  }

  async function save() {
    $("fsSave").disabled = true;
    $("fsMsg").textContent = "Saving...";
    const { error } = await sb.from("menu_settings").upsert({ id: 1, styles: draft });
    $("fsSave").disabled = false;
    if (error) { $("fsMsg").textContent = error.message; return; }
    saved = JSON.parse(JSON.stringify(draft));
    Store.styles = saved;
    $("fsDlg").close();
    toast("Fonts and spacing saved.");
  }

  function open() {
    saved = JSON.parse(JSON.stringify(Store.styles || {}));
    draft = JSON.parse(JSON.stringify(saved));
    $("fsMsg").textContent = "";
    buildList();
    $("fsDlg").showModal();
  }

  function init() {
    const dlg = $("fsDlg"), fd = $("fontDlg");
    $("fsSave").addEventListener("click", save);
    $("fsCancel").addEventListener("click", () => dlg.close());
    $("fsResetAll").addEventListener("click", () => { draft = {}; live(); buildList(); });
    fd.addEventListener("input", fdApply);
    fd.addEventListener("change", fdApply);
    for (const id of ["fdBold", "fdItalic"]) $(id).addEventListener("click", () => { $(id).classList.toggle("on"); fdApply(); });
    $("fdOk").addEventListener("click", () => closeFont(true));
    $("fdCancel").addEventListener("click", () => closeFont(false));
    fd.addEventListener("cancel", (ev) => { ev.preventDefault(); closeFont(false); });
    $("fdReset").addEventListener("click", () => { delete draft[fdKey]; if (fdKey === "price") delete draft.dollar; live(); openFont(fdKey); });
    // closing the list without saving puts the saved look back
    dlg.addEventListener("close", () => { apply(Store.styles || {}); if (window.Preview) Preview.render(); });
  }

  window.Styles = { init, open, apply, FONTS, DEF_GAP, showDollar: () => current.dollar !== false };
})();

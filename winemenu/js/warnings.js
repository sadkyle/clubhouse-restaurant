(function () {
  const KIND_LABEL = {
    missing_vintage: "Missing vintage",
    missing_price: "Missing price",
    missing_field: "Missing required field",
    no_section: "No section",
    too_deep: "Nested past five levels",
    sku_order: "SKU order out of sync",
    no_product: "No matching inventory product",
    page_overflow: "Page too full",
    page_sparse: "Page nearly empty",
    orphan_heading: "Heading alone at page bottom",
    unlisted: "Stocked wines not on the list",
    no_sku: "No SKU"
  };

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  async function loadOpen() {
    const { data, error } = await sb
      .from("warnings")
      .select("id, kind, message, created_at, wine_id")
      .eq("status", "open")
      .order("created_at", { ascending: true });
    if (error) throw error;
    const byId = new Map(Store.wines.map((w) => [w.id, w]));
    return (data || []).map((x) => Object.assign(x, { wines: byId.get(x.wine_id) || null }));
  }

  async function dismiss(id) {
    const { error } = await sb
      .from("warnings")
      .update({ status: "dismissed", resolved_at: new Date().toISOString() })
      .eq("id", id);
    if (error) throw error;
  }

  // rows: stored warnings. layout: live page warnings from the preview. h: {dismiss, fix, show, suggest}
  function render(rows, layout, h, extra) {
    extra = extra || [];
    const list = document.getElementById("warnList");
    list.replaceChildren();
    const total = rows.length + layout.length + extra.length;
    document.getElementById("warnEmpty").classList.toggle("hidden", total > 0);

    for (const w of extra) {
      const li = el("li");
      const left = el("div");
      left.append(el("div", "kind", KIND_LABEL[w.kind] || w.kind), el("div", null, w.message));
      if (w.sub) left.append(el("div", "sku", w.sub));
      const acts = el("div", "row-actions");
      const go = el("button", "primary small", w.label || "Open");
      go.type = "button";
      go.addEventListener("click", () => w.run());
      acts.append(go);
      li.append(left, acts);
      list.append(li);
    }

    for (const w of layout) {
      const li = el("li");
      const left = el("div");
      left.append(el("div", "kind", KIND_LABEL[w.kind] || w.kind), el("div", null, w.message));
      const acts = el("div", "row-actions");
      const show = el("button", "link", "Show");
      show.type = "button";
      show.addEventListener("click", () => h.show(w));
      if (w.kind === "page_overflow" || w.kind === "page_sparse") {
        const sg = el("button", "primary small", "Suggest new break");
        sg.type = "button";
        sg.addEventListener("click", () => h.suggest(w));
        acts.append(sg);
      }
      acts.append(show);
      li.append(left, acts);
      list.append(li);
    }

    for (const w of rows) {
      const li = el("li");
      const left = el("div");
      left.append(el("div", "kind", KIND_LABEL[w.kind] || w.kind));
      left.append(el("div", null, w.message));
      if (w.wines) left.append(el("div", "sku", "SKU " + w.wines.sku + " | " + w.wines.menu_name));
      const acts = el("div", "row-actions");
      if (w.wine_id) {
        const fix = el("button", "primary small", w.kind === "no_product" ? "Link or create" : "Fix");
        fix.type = "button";
        fix.addEventListener("click", () => h.fix(w));
        acts.append(fix);
      }
      const btn = el("button", "link", "Dismiss");
      btn.type = "button";
      btn.addEventListener("click", () => h.dismiss(w.id));
      acts.append(btn);
      li.append(left, acts);
      list.append(li);
    }
    document.getElementById("warnCount").textContent = String(total);
    document.getElementById("warnBtn").classList.toggle("zero", total === 0);
  }

  window.Warnings = { loadOpen, dismiss, render };
})();

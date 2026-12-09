(function () {
  // Places a wine in its section: by price (ties by SKU) when it has a price, by SKU when it only has a SKU, at the bottom otherwise.
  async function bySku(sid, wineId) {
    if (!sid || !wineId) return;
    await Store.load();
    const me = Store.wines.find((w) => w.id === wineId);
    if (!me) return;
    const m = Layout.build({ sections: Store.sections, wines: Store.wines, notes: Store.notes });
    const lines = (m.lines.get(sid) || []).filter((l) => !(l.t === "w" && l.id === wineId));
    let at = lines.length; // no price and no SKU: bottom of the category
    const price = me.price == null || me.price === "" ? null : Number(me.price);
    const sku = String(me.sku == null ? "" : me.sku).trim();
    for (let i = 0; i < lines.length && (price != null || sku); i++) {
      if (lines[i].t !== "w") continue;
      const w = m.wines.get(lines[i].id);
      if (!w) continue;
      const wp = w.price == null || w.price === "" ? null : Number(w.price);
      const before = price != null
        ? (wp == null || wp < price || (wp === price && Order.skuCmp(w.sku, sku) > 0))
        : Order.skuCmp(w.sku, sku) > 0;
      if (before) { at = i; break; }
    }
    lines.splice(at, 0, { t: "w", id: wineId });
    const wines = [], notes = [];
    lines.forEach((l, i) => {
      const o = { id: l.id, section_id: sid, sort_order: (i + 1) * 10 };
      (l.t === "w" ? wines : notes).push(o);
    });
    const res = await sb.rpc("apply_layout", { p_secs: [], p_wines: wines, p_notes: notes });
    if (res.error) throw res.error;
  }
  window.Place = { bySku };
})();

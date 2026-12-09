(function (root) {
  // Shared line ordering: lines with a manual sort_order come first by that number;
  // wines with none follow in price (high to low) then SKU order. Used by the editor, outline and share page.
  const skuCmp = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true });
  function wineCmp(a, b) {
    const pa = a.price == null ? -1 : Number(a.price);
    const pb = b.price == null ? -1 : Number(b.price);
    return pa !== pb ? pb - pa : skuCmp(a.sku, b.sku);
  }
  const so = (it) => (it.t === "w" ? it.w.sort_order : it.n.sort_order);
  function cmpItems(a, b) {
    const x = so(a), y = so(b);
    if (x == null && y == null) return a.t === "w" && b.t === "w" ? wineCmp(a.w, b.w) : 0;
    if (x == null) return 1;
    if (y == null) return -1;
    if (x !== y) return x - y;
    if (a.t === "w" && b.t === "w") return wineCmp(a.w, b.w);
    if (a.t !== b.t) return a.t === "w" ? -1 : 1;
    return a.t === "n" ? String(a.n.id).localeCompare(String(b.n.id)) : 0;
  }
  const Order = {
    wineCmp, skuCmp, cmpItems,
    items(list) { return list.slice().sort(cmpItems); },
    wines(list) { return list.map((w) => ({ t: "w", w })).sort(cmpItems).map((i) => i.w); }
  };
  root.Order = Order;
  if (typeof module !== "undefined") module.exports = Order;
})(typeof window !== "undefined" ? window : globalThis);

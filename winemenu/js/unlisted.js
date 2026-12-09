(function () {
  const $ = (id) => document.getElementById(id);
  const S = { rows: [], tab: "need", sub: "all", q: "", loaded: false, onChange: null, onAssign: null };

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  const norm = (s) => String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

  async function load() {
    const { data, error } = await sb.rpc("unlisted_inventory");
    if (error) { S.rows = []; S.loaded = false; return false; }
    S.rows = data || [];
    S.loaded = true;
    return true;
  }

  const need = () => S.rows.filter((r) => !r.exempt);
  const exempt = () => S.rows.filter((r) => r.exempt);

  // reason: 'house' for House Wine, 'other' for any other exemption
  async function setExempt(r, on, reason) {
    const q = on
      ? sb.from("exemptions").upsert({ product_pid: r.pid, reason: reason || "other" })
      : sb.from("exemptions").delete().eq("product_pid", r.pid);
    const { error } = await q;
    if (error) { toast(error.message); return; }
    r.exempt = on;
    r.reason = on ? (reason || "other") : null;
    render();
    if (S.onChange) S.onChange();
  }

  function row(r) {
    const li = el("li");
    const left = el("div", "ul-main");
    left.append(el("div", "ul-name", r.name + (r.vintage ? " " + r.vintage : "")));
    const bits = [r.sku ? "SKU " + r.sku : "No SKU"];
    if (r.vendor) bits.push(r.vendor);
    bits.push(Number(r.stock) + " in stock");
    if (r.exempt && r.reason === "house") bits.push("House wine");
    left.append(el("div", "sku", bits.join(" | ")));
    const acts = el("div", "row-actions");
    if (r.menu_price) acts.append(el("span", "ul-price", /^\$/.test(r.menu_price) ? r.menu_price : "$" + r.menu_price));
    const a = el("button", r.exempt ? "link" : "primary small", "Assign");
    a.type = "button";
    a.addEventListener("click", () => { if (S.onAssign) S.onAssign(r); });
    const lk = el("button", "link", "Link");
    lk.type = "button";
    lk.addEventListener("click", () => { if (window.Linker) Linker.open({ product: { pid: r.pid, sku: r.sku, desc: r.name, vintage: r.vintage, vendor: r.vendor, menu_price: r.menu_price } }); });
    const btn = (label, fn) => { const b = el("button", "link", label); b.type = "button"; b.addEventListener("click", fn); return b; };
    if (r.exempt) {
      const isHouse = r.reason === "house";
      acts.append(a, lk, btn(isHouse ? "Not house" : "House wine", () => setExempt(r, true, isHouse ? "other" : "house")), btn("Restore", () => setExempt(r, false)));
    } else {
      acts.append(a, lk, btn("House wine", () => setExempt(r, true, "house")), btn("Exempt", () => setExempt(r, true, "other")));
    }
    li.append(left, acts);
    return li;
  }

  function render() {
    const n = need(), x = exempt();
    $("ulTabNeed").textContent = "Needs attention " + n.length;
    $("ulTabEx").textContent = "Exempt " + x.length;
    $("ulTabNeed").classList.toggle("on", S.tab === "need");
    $("ulTabEx").classList.toggle("on", S.tab === "ex");
    const q = norm(S.q).trim();
    let list = S.tab === "need" ? n : x;
    $("ulSub").classList.toggle("hidden", S.tab !== "ex");
    for (const b of document.querySelectorAll("#ulSub [data-sub]")) b.classList.toggle("on", b.dataset.sub === S.sub);
    if (S.tab === "ex" && S.sub !== "all") list = list.filter((r) => (r.reason === "house") === (S.sub === "house"));
    if (q) {
      const t = q.split(/\s+/);
      list = list.filter((r) => { const h = norm([r.name, r.sku, r.vendor, r.vintage].join(" ")); return t.every((k) => h.includes(k)); });
    }
    const ul = $("ulList");
    ul.replaceChildren();
    for (const r of list) ul.append(row(r));
    $("ulEmpty").classList.toggle("hidden", list.length > 0);
    $("ulEmpty").textContent = q ? "No matches." : (S.tab === "need" ? "Every stocked wine is on the list." : "Nothing exempt.");
  }

  function init(h) {
    S.onChange = h.onChange;
    S.onAssign = h.onAssign;
    $("ulTabNeed").addEventListener("click", () => { S.tab = "need"; render(); });
    $("ulTabEx").addEventListener("click", () => { S.tab = "ex"; render(); });
    for (const b of document.querySelectorAll("#ulSub [data-sub]")) b.addEventListener("click", () => { S.sub = b.dataset.sub; render(); });
    $("ulFilter").addEventListener("input", (ev) => { S.q = ev.target.value; render(); });
  }

  window.Unlisted = {
    init, load, render,
    count: () => need().length,
    sample: () => need().slice(0, 3).map((r) => r.name),
    loaded: () => S.loaded,
    rows: () => S.rows
  };
})();

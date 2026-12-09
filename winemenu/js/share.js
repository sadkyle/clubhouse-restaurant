(function () {
  const $ = (id) => document.getElementById(id);
  const c = window.WINEMENU_CONFIG;
  const client = window.supabase.createClient(c.supabaseUrl, c.publishableKey, {
    db: { schema: c.schema },
    auth: { persistSession: false, autoRefreshToken: false }
  });

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  const norm = (s) => String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const skuCmp = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true });
  function money(p) {
    if (p == null) return "";
    const n = Number(p);
    return (snap && snap.styles && snap.styles.dollar === false ? "" : "$") + n.toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
  }
  const wineCmp = Order.wineCmp;

  let snap = null;
  let ix = null;

  function build() {
    const byId = new Map(), kids = new Map(), winesBy = new Map(), linesBy = new Map();
    for (const s of snap.sections) { byId.set(s.id, s); const k = s.parent_id || "root"; if (!kids.has(k)) kids.set(k, []); kids.get(k).push(s); }
    for (const l of kids.values()) l.sort((a, b) => a.sort_order - b.sort_order);
    for (const w of snap.wines) { if (!winesBy.has(w.section_id)) winesBy.set(w.section_id, []); winesBy.get(w.section_id).push(w); }
    for (const l of winesBy.values()) l.sort(wineCmp);
    for (const n of snap.notes || []) { if (!linesBy.has(n.section_id)) linesBy.set(n.section_id, []); linesBy.get(n.section_id).push({ t: "n", n }); }
    for (const [id, ws] of winesBy) { if (!linesBy.has(id)) linesBy.set(id, []); for (const w of ws) linesBy.get(id).push({ t: "w", w }); }
    for (const l of linesBy.values()) l.sort(Order.cmpItems);
    const counts = new Map();
    const count = (id) => {
      if (counts.has(id)) return counts.get(id);
      let n = (winesBy.get(id) || []).length;
      for (const k of kids.get(id) || []) n += count(k.id);
      counts.set(id, n);
      return n;
    };
    const path = (id) => {
      const parts = [];
      let cur = byId.get(id);
      while (cur) { parts.unshift(cur.name); cur = cur.parent_id ? byId.get(cur.parent_id) : null; }
      return parts.join(" / ");
    };
    ix = { byId, kids, winesBy, linesBy, count, path };
  }

  function line(w, showPath) {
    const row = el("div", "sline" + (w.hl ? " hl" : ""));
    if (w.hl) row.style.backgroundColor = w.hl;
    const left = el("div");
    left.append(el("div", null, w.name));
    left.append(el("div", "sku", "SKU " + w.sku + (w.vintage ? " | " + w.vintage : "")));
    if (showPath) left.append(el("div", "sku", ix.path(w.section_id)));
    row.append(left, el("div", "price", money(w.price)));
    return row;
  }

  const FONT = { georgia: 'Georgia,serif', times: '"Times New Roman",serif', palatino: '"Palatino Linotype",Palatino,serif', garamond: 'Garamond,serif', baskerville: 'Baskerville,Georgia,serif', helvetica: 'Helvetica,Arial,sans-serif', verdana: 'Verdana,sans-serif', trebuchet: '"Trebuchet MS",sans-serif', courier: '"Courier New",monospace', cormorant: '"Cormorant Garamond",Garamond,serif', ebgaramond: '"EB Garamond",Garamond,serif', playfair: '"Playfair Display",Georgia,serif', bodoni: '"Bodoni Moda",Didot,Georgia,serif', caslon: '"Libre Caslon Text",Georgia,serif', cinzel: 'Cinzel,Georgia,serif', marcellus: 'Marcellus,Georgia,serif', italiana: 'Italiana,Didot,Georgia,serif', jost: 'Jost,"Century Gothic",Arial,sans-serif', josefin: '"Josefin Sans","Century Gothic",Arial,sans-serif', cinzeld: '"Cinzel Decorative",Cinzel,Georgia,serif', forum: 'Forum,Georgia,serif', gilda: '"Gilda Display",Georgia,serif', bellefair: 'Bellefair,Georgia,serif', poiret: '"Poiret One",Arial,sans-serif', limelight: 'Limelight,Georgia,serif', petit: '"Petit Formal Script",cursive', cormup: '"Cormorant Upright",Georgia,serif', waters: '"Waters Titling Pro",Cinzel,Georgia,serif' };
  function noteEl(n) {
    const st = n.style || {};
    if (n.kind === "space") { const d = el("div"); d.style.height = (st.height != null ? st.height : 18) + "px"; return d; }
    const d = el("div", "snote", n.body || "");
    if (st.font && FONT[st.font]) d.style.fontFamily = FONT[st.font];
    if (st.size) d.style.fontSize = st.size + "px";
    if (st.bold) d.style.fontWeight = "bold";
    if (st.italic) d.style.fontStyle = "italic";
    d.style.textAlign = st.align || "left";
    d.style.marginLeft = (st.indent || 0) + "px";
    d.style.marginTop = (st.above || 0) + "px";
    d.style.marginBottom = (st.below || 0) + "px";
    return d;
  }

  function section(sec) {
    const d = el("details", "sec lvl" + sec.level);
    const sum = el("summary");
    sum.append(el("span", "sec-name", sec.name), el("span", "count", String(ix.count(sec.id))));
    d.append(sum);
    const body = el("div", "sec-body");
    for (const it of ix.linesBy.get(sec.id) || []) body.append(it.t === "w" ? line(it.w, false) : noteEl(it.n));
    for (const k of ix.kids.get(sec.id) || []) body.append(section(k));
    d.append(body);
    return d;
  }

  function render() {
    const root = $("tree");
    root.replaceChildren();
    const q = norm($("search").value).replace(/\$/g, "").trim();
    if (q) {
      const tokens = q.split(/\s+/);
      const hits = snap.wines.filter((w) => {
        const hay = norm([w.sku, w.name, w.vintage, (w.years || []).join(" "), w.price == null ? "" : String(Number(w.price))].join(" "));
        return tokens.every((t) => hay.includes(t));
      }).sort(wineCmp);
      $("searchNote").textContent = hits.length + (hits.length === 1 ? " match" : " matches") + (hits.length > 100 ? " (showing 100)" : "");
      for (const w of hits.slice(0, 100)) root.append(line(w, true));
      return;
    }
    $("searchNote").textContent = "";
    for (const s of ix.kids.get("root") || []) root.append(section(s));
  }

  (async function init() {
    const token = new URLSearchParams(location.search).get("t");
    if (!token) { $("status").textContent = "This link is missing its code."; return; }
    const { data, error } = await client.rpc("get_publication", { p_token: token });
    if (error || !data) { $("status").textContent = "This wine list link is not valid."; return; }
    snap = data.snapshot;
    build();
    $("status").textContent = "";
    $("updated").textContent = "Last updated " + new Date(data.published_at).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
    if (data.latest_token && data.latest_token !== token) {
      const b = $("banner");
      b.classList.remove("hidden");
      b.append("This list is out of date. ");
      const a = el("a", null, "View the current list");
      a.href = "share.html?t=" + data.latest_token;
      b.append(a, ".");
    }
    $("list").classList.remove("hidden");
    $("search").addEventListener("input", render);
    render();
  })();
})();

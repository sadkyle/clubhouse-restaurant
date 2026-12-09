(function () {
  const $ = (id) => document.getElementById(id);
  const SHEET_W = 816, SHEET_H = 1056; // 8.5x11 in at 96 dpi
  let PAD_T = 67.2, PAD_B = 67.2, PAD_L = 76.8, PAD_R = 76.8, FLOW_H = 921.6; // margins in px, set from Store.settings.margins
  function applyMargins() {
    const m = (window.Store && Store.settings && Store.settings.margins) || {};
    const px = (v, d) => { const n = Number(v); return isFinite(n) && n >= 0 && n <= 3 ? n * 96 : d; };
    PAD_T = px(m.top, 67.2); PAD_B = px(m.bottom, 67.2); PAD_L = px(m.left, 76.8); PAD_R = px(m.right, 76.8);
    FLOW_H = SHEET_H - PAD_T - PAD_B;
    const g = (window.Store && Store.settings && Store.settings.page) || {};
    const gn = Number(g.gutter);
    GUT = isFinite(gn) && gn > 0 && gn <= 2 ? gn * 96 : 0;
    ALT = !!g.alt;
    SIDE = g.side === "right" ? "right" : "left";
    PG = Object.assign({ cover: false, contents: false, footer: true, title: "Applebrook Golf Club", subtitle: "Wine List" }, g);
    PG.num = g.num != null ? !!g.num : g.footer !== false;
    PG.date = g.date != null ? !!g.date : g.footer !== false;
  }
  // side paddings for sheet number n (1 based); the gutter sits on the chosen side of odd sheets and flips on even sheets when alternating
  function sidePads(n) {
    let l = PAD_L, r = PAD_R;
    if (GUT) { const onRight = (SIDE === "right") !== (ALT && n % 2 === 0); if (onRight) r += GUT; else l += GUT; }
    return [l, r];
  }
  const listDate = () => new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  const CAP_H = 24;

  const P = { q: "", tokens: [], smart: false, thr: 1 / 3, hits: [], cur: -1, spans: [], pre: [], cont: false, warn: [], toc: [], onLayout: null, onChange: null };
  let GUT = 0, ALT = false, SIDE = "left", PG = { cover: false, contents: false, footer: true, title: "Applebrook Golf Club", subtitle: "Wine List" };

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  const money = (p) => {
    if (p == null) return "";
    const n = Number(p);
    return (window.Styles && !Styles.showDollar() ? "" : "$") + n.toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
  };
  const pct = (x) => Math.round(x * 100) + "%";

  // ---------- search helpers ----------
  function normMap(s) {
    let out = "";
    const map = [];
    for (let i = 0; i < s.length; i++) {
      const n = s[i].normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
      for (const ch of n) { out += ch; map.push(i); }
    }
    return { out, map };
  }
  function lev(a, b) {
    const m = a.length, n = b.length;
    let prev = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      for (let j = 1; j <= n; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      prev = cur;
    }
    return prev[n];
  }
  // For one text field: for each token, the [start,end) ranges in the original text.
  function rangesFor(text, tokens, smart) {
    const { out, map } = normMap(text);
    return tokens.map((t) => {
      const res = [];
      let from = 0;
      for (;;) {
        const i = out.indexOf(t, from);
        if (i < 0) break;
        res.push([map[i], map[i + t.length - 1] + 1]);
        from = i + 1;
      }
      if (smart && t.length >= 4) {
        const d = t.length <= 6 ? 1 : 2;
        const re = /[a-z0-9]+/g;
        let m;
        while ((m = re.exec(out))) {
          const w = m[0];
          const s = map[m.index], e = map[m.index + w.length - 1] + 1;
          if (res.some((r) => r[0] <= s && r[1] >= e)) continue;
          if (lev(w, t) <= d || (w.length > t.length && lev(w.slice(0, t.length), t) <= d)) res.push([s, e]);
        }
      }
      return res;
    });
  }
  function merge(ranges) {
    const r = ranges.slice().sort((a, b) => a[0] - b[0]);
    const out = [];
    for (const x of r) {
      if (out.length && x[0] <= out[out.length - 1][1]) out[out.length - 1][1] = Math.max(out[out.length - 1][1], x[1]);
      else out.push([x[0], x[1]]);
    }
    return out;
  }
  function fill(node, text, ranges) {
    node.textContent = "";
    let pos = 0;
    for (const [s, e] of ranges) {
      if (s > pos) node.append(text.slice(pos, s));
      node.append(el("mark", null, text.slice(s, e)));
      pos = e;
    }
    if (pos < text.length) node.append(text.slice(pos));
  }
  // fields: [{node, text}]. Returns true when the line matches every token.
  function applySearch(lineEl, fields) {
    if (!P.tokens.length) { for (const f of fields) f.node.textContent = f.text; return; }
    const per = fields.map((f) => rangesFor(f.text, P.tokens, P.smart));
    const ok = P.tokens.every((_, ti) => per.some((r) => r[ti].length));
    fields.forEach((f, i) => {
      if (ok) fill(f.node, f.text, merge(per[i].flat()));
      else f.node.textContent = f.text;
    });
    if (ok) { lineEl.classList.add("hit"); P.hits.push(lineEl); }
  }

  // ---------- document ----------
  // The nearest category header at or above the first thing on the sheet.
  function categoryFor(span) {
    const f = span.items[0];
    let cur = f.t === "h" ? f.sec : P.ix.byId.get(f.w.section_id);
    while (cur) {
      const t = cur.category_header && cur.category_header.trim();
      if (t) {
        const d = el("div", "h lvl1 cat");
        d.dataset.sec = cur.id;
        d.append(el("span", "rule l"), el("span", "t", t), el("span", "rule r"));
        return d;
      }
      cur = cur.parent_id ? P.ix.byId.get(cur.parent_id) : null;
    }
    return null;
  }

  function buildItems() {
    const ix = Store.index();
    P.ix = ix;
    const items = [];
    let carry = false;
    const walk = (sec) => {
      if (P.hideSub && sec.level > 1) {
        // a hidden heading still starts a new page when it was set to
        if (sec.page_break_before) carry = true;
      } else items.push({ t: "h", sec });
      for (const l of ix.linesBy.get(sec.id) || []) { if (carry) { l.brkBefore = true; carry = false; } else l.brkBefore = false; items.push(l); }
      for (const c of ix.kids.get(sec.id) || []) walk(c);
    };
    for (const s of ix.kids.get("root") || []) walk(s);
    return items;
  }
  function makeSpans(items) {
    const spans = [];
    let cur = null;
    for (const it of items) {
      let brk = (it.t === "h" && it.sec.page_break_before) || (it.brkBefore && cur && cur.items.length);
      // a wine break right under a heading would strand the heading, so the heading stays with its first wine
      if (it.t === "w" && it.w.page_break_before && cur && cur.items.length && cur.items[cur.items.length - 1].t !== "h") brk = true;
      if (!cur || brk) { cur = { items: [] }; spans.push(cur); }
      cur.items.push(it);
    }
    return spans;
  }

  function headingEl(it) {
    const sec = it.sec;
    const d = el("div", "h lvl" + sec.level);
    d.dataset.sec = sec.id;
    if (sec.space_above > 0) d.style.paddingTop = sec.space_above + "px";
    const t = el("span", "t");
    if (sec.level === 1) d.append(el("span", "rule l"), t, el("span", "rule r"));
    else d.append(t);
    applySearch(d, [{ node: t, text: sec.name }]);
    return d;
  }
  function lineEl(it) {
    const w = it.w;
    const d = el("div", "line" + (w.status === "out_of_stock" ? " oos" : "") + (w.hl ? " hl" : ""));
    d.dataset.wine = w.id;
    if (w.hl) d.style.backgroundColor = w.hl;
    const sku = el("span", "sku"), name = el("span", "name"), vin = el("span", "vin"), vt = el("span", "vt"), price = el("span", "price");
    vin.append(el("span", "lead in"), vt);
    d.append(sku, name, el("span", "lead"), vin, price);
    applySearch(d, [
      { node: sku, text: String(w.sku) },
      { node: name, text: w.menu_name || "" },
      { node: vt, text: w.vintage || "" },
      { node: price, text: money(w.price) }
    ]);
    return d;
  }
  function noteEl(it) {
    const n = it.n, st = n.style || {};
    const d = el("div", "note " + n.kind + (n.no_print ? " noprint" : ""));
    d.dataset.note = n.id;
    if (n.kind === "space") {
      d.style.height = (st.height != null ? st.height : Layout.SPACE_H) + "px";
      return d;
    }
    const t = el("span", "nt");
    d.append(t);
    if (st.font && Styles.FONTS[st.font]) d.style.fontFamily = Styles.FONTS[st.font].css;
    if (st.size != null) d.style.fontSize = st.size + "px";
    if (st.bold) d.style.fontWeight = "bold";
    if (st.italic) d.style.fontStyle = "italic";
    d.style.textAlign = st.align || "left";
    d.style.marginLeft = (st.indent || 0) + "px";
    d.style.marginTop = (st.above || 0) + "px";
    d.style.marginBottom = (st.below || 0) + "px";
    if (n.no_search) t.textContent = n.body || "";
    else applySearch(d, [{ node: t, text: n.body || "" }]);
    return d;
  }

  function makeSheet(cls) {
    const wrap = el("div", "sheet-wrap" + (cls ? " " + cls : ""));
    const cap = el("div", "sheet-cap");
    const box = el("div", "sheet-box");
    const sheet = el("div", "sheet");
    box.append(sheet);
    wrap.append(cap, box);
    return { wrap, cap, box, sheet };
  }

  function render() {
    const root = $("sheets");
    const y = window.scrollY;
    root.replaceChildren();
    root.classList.toggle("cont", P.cont);
    P.hits = [];
    P.pre = [];
    applyMargins();
    if (PG.cover) {
      const c = makeSheet("pre");
      c.label = "Cover";
      c.kind = "cover";
      const body = el("div", "cover");
      body.append(el("div", "cv-title", PG.title || ""), el("div", "cv-rule"), el("div", "cv-sub", PG.subtitle || ""), el("div", "cv-date", listDate()));
      c.sheet.append(body);
      root.append(c.wrap);
      P.pre.push(c);
    }
    if (PG.contents) {
      const c = makeSheet("pre");
      c.label = "Contents";
      c.kind = "contents";
      const body = el("div", "contents");
      body.append(el("div", "ct-title", "Contents"));
      c.list = el("div", "ct-list");
      body.append(c.list);
      c.sheet.append(body);
      root.append(c.wrap);
      P.pre.push(c);
    }
    const items = buildItems();
    P.spans = makeSpans(items);
    P.spans.forEach((span, si) => {
      const { wrap, cap, box, sheet } = makeSheet("");
      wrap.dataset.sheet = String(si);
      const flow = el("div", "flow");
      sheet.append(flow);
      const foot = el("div", "foot");
      const fnum = el("div", "fn");
      fnum.append(el("i", "fr l"), el("span", "no", String(si + 1)), el("i", "fr r"));
      foot.append(el("span", "fd", listDate()), fnum);
      sheet.append(foot);
      const cat = categoryFor(span);
      if (cat) flow.append(cat);
      for (const it of span.items) {
        it.el = it.t === "h" ? headingEl(it) : it.t === "n" ? noteEl(it) : lineEl(it);
        it.el.prepend(el("span", "grip", "\u22ee\u22ee"));
        flow.append(it.el);
      }
      root.append(wrap);
      Object.assign(span, { wrap, cap, box, sheet, flow, foot });
      if (si > 0) cap.addEventListener("pointerdown", (ev) => startBreakDrag(ev, si));
    });
    layout();
    if (P.cur >= P.hits.length) P.cur = P.hits.length - 1;
    markCurrent(false);
    window.scrollTo(0, y);
    updateCount();
    if (window.Arrange) Arrange.applySel();
    if (window.Highlight) Highlight.apply();
  }

  function layout() {
    const stage = $("stage");
    const infoW = P.cont && stage.clientWidth > 900 ? 230 : 0;
    $("sheets").style.setProperty("--infoW", infoW + "px");
    const avail = Math.max(260, stage.clientWidth - 32 - infoW);
    const s = Math.min(1, avail / SHEET_W);
    const warns = [];
    const toc = [];
    const last = P.spans.length - 1;
    const GAP = 32; // white margin above and below a break line in the continuous view
    P.spans.forEach((span, si) => {
      span.sheet.style.padding = "0";
      const [pl, pr] = sidePads(si + 1);
      const padT = !P.cont || si === 0 ? PAD_T : GAP;
      const padB = !P.cont || si === last ? PAD_B : GAP;
      span.sheet.style.padding = padT + "px " + pr + "px " + padB + "px " + pl + "px";
      const full = span.flow.offsetHeight;
      let oosH = 0;
      span.flow.querySelectorAll(".line.oos").forEach((n) => { oosH += n.offsetHeight; });
      const h = full - oosH;
      const f = h / FLOW_H;
      span.fill = f;
      const sheetH = P.cont ? full + padT + padB : Math.max(SHEET_H, full + PAD_T + PAD_B);
      span.sheet.style.height = sheetH + "px";
      span.sheet.style.transform = "scale(" + s + ")";
      span.box.style.width = SHEET_W * s + "px";
      span.box.style.height = sheetH * s + "px";
      span.wrap.style.width = SHEET_W * s + "px";
      span.foot.classList.toggle("hidden", !PG.num && !PG.date);
      span.foot.querySelector(".fd").classList.toggle("hidden", !PG.date);
      span.foot.querySelector(".fn").classList.toggle("hidden", !PG.num);
      span.foot.style.left = pl + "px";
      span.foot.style.right = pr + "px";
      span.foot.style.bottom = Math.max(4, PAD_B / 2 - 8) + "px";
      span.foot.querySelector(".fd").textContent = listDate();
      span.foot.querySelector(".no").textContent = String(si + 1);
      span.sheet.querySelectorAll(".edge").forEach((e) => e.remove());
      const first = span.items[0];
      const startName = first.t === "h" ? first.sec.name : first.t === "w" ? first.w.menu_name : "";
      const label = "Sheet " + (si + 1) + (startName ? " | " + startName : "") + " | " + pct(f) + " full";
      span.cap.replaceChildren();
      span.cap.classList.toggle("brk", P.cont && si > 0);
      if (P.cont) {
        if (si > 0) span.cap.append(el("div", "brk-line"));
        const info = el("div", "brk-info");
        if (si > 0) info.append(el("span", "brk-grip", "\u22ee\u22ee"));
        const tt = el("span", "brk-t");
        tt.append(el("span", "brk-n", "Sheet " + (si + 1) + " | " + pct(f) + " full"));
        if (startName) tt.append(el("span", "brk-s", startName));
        info.append(tt);
        if (si > 0) {
          const x = el("button", "brk-x", "Remove");
          x.type = "button";
          x.title = "Remove break";
          x.setAttribute("aria-label", "Remove break");
          x.addEventListener("click", (ev) => { ev.stopPropagation(); clearBreak(si); });
          info.append(x);
        }
        span.cap.append(info);
      } else {
        span.cap.textContent = label;
      }
      span.cap.classList.remove("bad");
      span.sheet.classList.remove("over", "sparse");
      if (f > 1.0001) {
        span.sheet.classList.add("over");
        span.cap.classList.add("bad");
        const edge = el("div", "edge");
        edge.style.top = padT + FLOW_H + oosH + "px";
        span.sheet.append(edge);
        warns.push({ kind: "page_overflow", span: si, message: "Sheet " + (si + 1) + " (" + startName + ") runs " + pct(f) + " of a page." });
      } else if (f < P.thr) {
        span.sheet.classList.add("sparse");
        span.cap.classList.add("bad");
        warns.push({ kind: "page_sparse", span: si, message: "Sheet " + (si + 1) + " (" + startName + ") is only " + pct(f) + " full." });
      }
      const lastItem = span.items.slice().reverse().find((i) => !(i.t === "n" && i.n.kind === "space"));
      if (lastItem && lastItem.t === "h") {
        warns.push({ kind: "orphan_heading", span: si, message: "Sheet " + (si + 1) + " ends on the heading \"" + lastItem.sec.name + "\" with nothing under it." });
      }
      for (const it of span.items) if (it.t === "h") toc.push({ id: it.sec.id, name: it.sec.name, level: it.sec.level, sheet: si + 1 });
    });
    // cover and contents pages
    for (const c of P.pre) {
      const [pl, pr] = sidePads(1);
      c.sheet.style.padding = PAD_T + "px " + pr + "px " + PAD_B + "px " + pl + "px";
      if (c.kind === "contents") {
        c.list.replaceChildren();
        for (const t of toc) {
          if (t.level > 2) continue;
          const row = el("div", "ct-row lvl" + t.level);
          row.append(el("span", "ct-n", t.name), el("span", "lead"), el("span", "ct-p", String(t.sheet)));
          c.list.append(row);
        }
      }
      const full = c.sheet.firstChild.offsetHeight;
      const sheetH = Math.max(SHEET_H, full + PAD_T + PAD_B);
      c.sheet.style.height = sheetH + "px";
      c.sheet.style.transform = "scale(" + s + ")";
      c.box.style.width = SHEET_W * s + "px";
      c.box.style.height = sheetH * s + "px";
      c.wrap.style.width = SHEET_W * s + "px";
      c.cap.textContent = c.label;
    }
    P.warn = warns;
    P.toc = toc;
    if (P.onLayout) P.onLayout(warns, toc);
  }

  // ---------- page breaks in continuous view ----------
  const breakTable = (it) => (it.t === "h" ? "sections" : "wines");
  const breakId = (it) => (it.t === "h" ? it.sec.id : it.w.id);
  async function setBreak(it, on) {
    return sb.from(breakTable(it)).update({ page_break_before: on }).eq("id", breakId(it));
  }
  async function clearBreak(si) {
    const it = P.spans[si] && P.spans[si].items[0];
    if (!it || (it.t !== "h" && it.t !== "w")) return;
    const r = await setBreak(it, false);
    if (r.error) { toast(r.error.message); return; }
    if (P.onChange) await P.onChange();
  }
  // Where a break dropped at pointer y lands: before the first heading or wine line below it.
  function breakTarget(y) {
    const flat = P.spans.flatMap((sp) => sp.items);
    let i = flat.findIndex((it) => it.el && it.el.isConnected && (() => { const r = it.el.getBoundingClientRect(); return r.top + r.height / 2 > y; })());
    if (i < 0) return null;
    while (i < flat.length && flat[i].t === "n") i++;
    if (i >= flat.length) return null;
    // a wine right under its heading stays with it
    if (flat[i].t === "w" && i > 0 && flat[i - 1].t === "h") i = i - 1;
    if (i === 0) return null;
    return flat[i];
  }
  let dragSi = -1;
  function startBreakDrag(ev, si) {
    if (!P.cont || ev.button > 0 || ev.target.closest(".brk-x")) return;
    ev.preventDefault();
    dragSi = si;
    document.body.classList.add("brk-drag");
    let ind = $("brkInd");
    if (!ind) { ind = el("div"); ind.id = "brkInd"; document.body.append(ind); }
    let target = null;
    const move = (e) => {
      target = breakTarget(e.clientY);
      if (target && target.el) {
        const r = target.el.getBoundingClientRect();
        ind.style.cssText = "display:block;top:" + r.top + "px;left:" + r.left + "px;width:" + r.width + "px";
      } else ind.style.display = "none";
    };
    const up = async () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.body.classList.remove("brk-drag");
      ind.style.display = "none";
      const old = P.spans[si] && P.spans[si].items[0];
      dragSi = -1;
      if (!target || !old || target === old || (target.t === old.t && breakId(target) === breakId(old))) return;
      const r1 = await setBreak(old, false);
      if (r1.error) { toast(r1.error.message); return; }
      const r2 = await setBreak(target, true);
      if (r2.error) { toast(r2.error.message); return; }
      if (P.onChange) await P.onChange();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    move(ev);
  }

  // ---------- search ----------
  function updateCount() {
    const n = P.hits.length;
    const c = $("sCount");
    if (!P.tokens.length) c.textContent = "Type to search";
    else if (!n) c.textContent = "No matches";
    else c.textContent = (P.cur + 1) + " of " + n;
    $("sPrev").disabled = $("sNext").disabled = n < 2;
  }
  function markCurrent(scroll) {
    document.querySelectorAll("mark.cur").forEach((m) => m.classList.remove("cur"));
    if (P.cur < 0 || !P.hits[P.cur]) return;
    const m = P.hits[P.cur].querySelector("mark");
    if (m) m.classList.add("cur");
    if (scroll) P.hits[P.cur].scrollIntoView({ block: "center", behavior: "smooth" });
  }
  function setQuery(q) {
    P.q = q || "";
    P.tokens = normMap(P.q.replace(/\$/g, "")).out.split(/\s+/).filter(Boolean);
    P.cur = -1;
    render();
    if (P.hits.length) { P.cur = 0; markCurrent(true); }
    updateCount();
  }
  function step(dir) {
    const n = P.hits.length;
    if (!n) return;
    P.cur = (P.cur + dir + n) % n;
    markCurrent(true);
    updateCount();
  }
  function setSmart(on) { P.smart = !!on; if (P.tokens.length) setQuery(P.q); }

  // ---------- page break suggestions ----------
  function suggest(w) {
    const span = P.spans[w.span];
    const dlg = $("brkDlg");
    const ok = $("brkOk");
    let apply = null;
    $("brkText").textContent = "";
    if (!span) return;
    if (w.kind === "page_overflow") {
      const els = Array.from(span.flow.children).filter((e) => !e.classList.contains("cat"));
      let best = -1, top = 0;
      for (let j = 1; j < span.items.length; j++) {
        if (span.items[j].t !== "h" || span.items[j - 1].t === "h") continue;
        const t = els[j].offsetTop - parseFloat(getComputedStyle(els[j]).marginTop);
        if (t <= FLOW_H) { best = j; top = t; }
      }
      $("brkTitle").textContent = "Suggested break";
      if (best < 0) {
        $("brkText").textContent = "No heading on this sheet can start a new page that fits.";
      } else {
        const sec = span.items[best].sec;
        const rest = (span.flow.offsetHeight - top) / FLOW_H;
        $("brkText").textContent = "Start a new page at \"" + sec.name + "\". Sheet " + (w.span + 1) + " keeps " + pct(top / FLOW_H) + " and the new sheet holds " + pct(rest) + (rest > 1 ? " (still too long)" : "") + ". No other breaks change.";
        apply = () => sb.from("sections").update({ page_break_before: true }).eq("id", sec.id);
      }
    } else if (w.kind === "page_sparse") {
      const idx = w.span > 0 ? w.span : 1;
      const a = P.spans[idx - 1], b = P.spans[idx];
      $("brkTitle").textContent = "Suggested break";
      if (!a || !b) {
        $("brkText").textContent = "This is the only sheet, so there is nothing to merge it with.";
      } else {
        const bcat = b.flow.querySelector(".cat");
        const combined = (a.flow.offsetHeight + b.flow.offsetHeight - (bcat ? bcat.offsetHeight + 14 : 0)) / FLOW_H;
        const head = b.items[0];
        if (combined <= 1 && head.t === "h") {
          $("brkText").textContent = "Remove the break before \"" + head.sec.name + "\". Sheets " + idx + " and " + (idx + 1) + " merge into one at " + pct(combined) + " full. No other breaks change.";
          apply = () => sb.from("sections").update({ page_break_before: false }).eq("id", head.sec.id);
        } else {
          $("brkText").textContent = "Merging with the neighboring sheet would run to " + pct(combined) + ", so no merge fits.";
        }
      }
    } else return;
    ok.classList.toggle("hidden", !apply);
    ok.onclick = async () => {
      ok.disabled = true;
      const r = await apply();
      ok.disabled = false;
      if (r.error) { $("brkText").textContent = r.error.message; return; }
      dlg.close();
      if (P.onChange) await P.onChange();
    };
    dlg.showModal();
  }

  // ---------- public ----------
  function spanInfo(secId) {
    for (let i = 0; i < P.spans.length; i++) {
      const idx = P.spans[i].items.findIndex((it) => it.t === "h" && it.sec.id === secId);
      if (idx >= 0) return { sheet: i + 1, isStart: idx === 0 };
    }
    return null;
  }
  function jump(secId) {
    const n = document.querySelector('.h:not(.cat)[data-sec="' + secId + '"]');
    if (n) n.scrollIntoView({ block: "start", behavior: "smooth" });
  }
  function jumpSheet(i) {
    const s = P.spans[i];
    if (s) s.wrap.scrollIntoView({ block: "start", behavior: "smooth" });
  }

  function init(opts) {
    P.onLayout = opts.onLayout;
    P.onChange = opts.onChange;
    $("sheets").addEventListener("click", (ev) => {
      if (document.body.classList.contains("rearrange")) return;
      const note = ev.target.closest(".note");
      if (note) { Notes.edit(note.dataset.note); return; }
      const line = ev.target.closest(".line");
      if (line) {
        const w = Store.wines.find((x) => x.id === line.dataset.wine);
        if (w) Tree.editWine(w);
        return;
      }
      const h = ev.target.closest(".h, .cat");
      if (h) Headings.open(h.dataset.sec);
    });
    $("brkCancel").addEventListener("click", () => $("brkDlg").close());
    let rt = null;
    window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { if (P.spans.length) layout(); }, 150); });
  }

  window.Preview = {
    items() { return P.spans.flatMap((s) => s.items); },
    init, render, setQuery, step, setSmart, suggest, spanInfo, jump, jumpSheet,
    setPlain(on) { $("sheets").classList.toggle("plain", !!on); },
    setThreshold(v) { P.thr = Number(v); if (P.spans.length) { layout(); } },
    relayout() { if (P.spans.length) layout(); },
    setCont(on) { P.cont = !!on; if (P.spans.length) render(); },
    setHideSub(on) { P.hideSub = !!on; if (P.spans.length) render(); },
    get hideSub() { return !!P.hideSub; },
    get cont() { return P.cont; },
    get sheetCount() { return P.spans.length + P.pre.length; },
    get warnings() { return P.warn; },
    get hitCount() { return P.hits.length; }
  };
})();

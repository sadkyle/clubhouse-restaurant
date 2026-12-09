(function (root) {
  const O = typeof require !== "undefined" && typeof module !== "undefined" ? require("./order.js") : root.Order;
  const MAX_DEPTH = 5;
  const SPACE_H = 18;

  // Items are identified as {t:'h'|'w'|'n', id}. A move is planned on a copy of the layout and returned as
  // the exact rows to change; nothing is touched here.
  function build(st) {
    const sec = new Map(), kids = new Map(), lines = new Map();
    for (const s of st.sections) sec.set(s.id, Object.assign({}, s));
    for (const s of st.sections.slice().sort((a, b) => a.sort_order - b.sort_order)) {
      const k = s.parent_id || "root";
      if (!kids.has(k)) kids.set(k, []);
      kids.get(k).push(s.id);
    }
    const wines = new Map(st.wines.map((w) => [w.id, w]));
    const notes = new Map((st.notes || []).map((n) => [n.id, n]));
    const by = new Map();
    for (const w of st.wines) {
      if (w.status !== "live" && w.status !== "out_of_stock") continue;
      if (!w.section_id || !sec.has(w.section_id)) continue;
      if (!by.has(w.section_id)) by.set(w.section_id, []);
      by.get(w.section_id).push({ t: "w", w });
    }
    for (const n of st.notes || []) {
      if (!sec.has(n.section_id)) continue;
      if (!by.has(n.section_id)) by.set(n.section_id, []);
      by.get(n.section_id).push({ t: "n", n });
    }
    for (const [id, l] of by) lines.set(id, O.items(l).map((i) => ({ t: i.t, id: i.t === "w" ? i.w.id : i.n.id })));
    return { sec, kids, lines, wines, notes };
  }

  function flat(m) {
    const out = [];
    const walk = (id) => {
      out.push({ t: "h", id });
      for (const l of m.lines.get(id) || []) out.push({ t: l.t, id: l.id, sec: id });
      for (const k of m.kids.get(id) || []) walk(k);
    };
    for (const k of m.kids.get("root") || []) walk(k);
    return out;
  }
  const same = (a, b) => a.t === b.t && a.id === b.id;
  const indexIn = (f, x) => (x ? f.findIndex((e) => same(e, x)) : f.length);
  const depthOf = (m, id) => { let d = 0, c = m.sec.get(id); while (c) { d++; c = c.parent_id ? m.sec.get(c.parent_id) : null; } return d; };
  function subtree(m, id) {
    const out = new Set();
    const walk = (x) => { out.add(x); for (const k of m.kids.get(x) || []) walk(k); };
    walk(id);
    return out;
  }
  function height(m, id) {
    let h = 0;
    for (const k of m.kids.get(id) || []) h = Math.max(h, 1 + height(m, k));
    return h;
  }
  const L = (m, id) => { if (!m.lines.has(id)) m.lines.set(id, []); return m.lines.get(id); };
  const K = (m, key) => { if (!m.kids.has(key)) m.kids.set(key, []); return m.kids.get(key); };
  const name = (m, id) => (m.sec.get(id) ? m.sec.get(id).name : "");

  // Where a line dropped just before item X (or at the end) lands: under the heading it follows.
  function lineSpot(m, f, xi) {
    const X = f[xi], P = f[xi - 1];
    if (X && X.t !== "h") return { sec: X.sec, idx: L(m, X.sec).findIndex((l) => same(l, X)) };
    if (P) return P.t === "h" ? { sec: P.id, idx: 0 } : { sec: P.sec, idx: L(m, P.sec).findIndex((l) => same(l, P)) + 1 };
    if (X) return { sec: X.id, idx: 0 };
    return null;
  }

  function finish(st, m, dirtyKids, dirtyLines, before, newNote) {
    const orig = build(st);
    let changed = false;
    const ids = (l) => l.map((x) => x.t + x.id).join(",");
    const secs = [], wines = [], notes = [];
    for (const key of dirtyKids) {
      const a = K(orig, key), b = K(m, key);
      if (a.join(",") !== b.join(",")) changed = true;
      b.forEach((id, i) => {
        const o = st.sections.find((s) => s.id === id);
        const parent = key === "root" ? null : key;
        if ((o.parent_id || null) !== parent || o.sort_order !== i) secs.push({ id, parent_id: parent, sort_order: i });
      });
    }
    for (const id of dirtyLines) {
      const a = L(orig, id), b = L(m, id);
      if (ids(a) !== ids(b)) changed = true;
      b.forEach((l, i) => {
        const so = (i + 1) * 10;
        if (l.t === "w") {
          const w = m.wines.get(l.id);
          if (w.section_id !== id || w.sort_order !== so) wines.push({ id: l.id, section_id: id, sort_order: so });
        } else if (l.id === "NEW") {
          notes.push(Object.assign({ id: null, section_id: id, sort_order: so }, newNote));
        } else {
          const n = m.notes.get(l.id);
          if (n.section_id !== id || n.sort_order !== so) notes.push({ id: l.id, section_id: id, sort_order: so });
        }
      });
    }
    // anything moved between lists must also leave its old list consistent, so every touched list is renumbered above
    return { secs, wines, notes, noop: !changed && !newNote };
  }

  function planLine(st, item, before) {
    const m = build(st);
    const f = flat(m);
    const fi = f.findIndex((e) => same(e, item));
    if (fi < 0) return { error: "That line is not on the menu." };
    if (before && same(before, item)) return { noop: true };
    const xi = indexIn(f, before);
    if (xi < 0) return { error: "Drop spot not found." };
    const spot = lineSpot(m, f, xi);
    if (!spot) return { error: "Drop it under a heading." };
    const src = f[fi].sec;
    const sl = L(m, src);
    const si = sl.findIndex((l) => same(l, item));
    sl.splice(si, 1);
    let idx = spot.idx;
    if (spot.sec === src && idx > si) idx--;
    L(m, spot.sec).splice(idx, 0, { t: item.t, id: item.id });
    return finish(st, m, [], new Set([src, spot.sec]), before);
  }

  // A heading moves on its own: its wines and subheadings stay where they are, under the heading above.
  function planHeading(st, id, before) {
    const m = build(st);
    const f = flat(m);
    const hi = f.findIndex((e) => e.t === "h" && e.id === id);
    if (hi < 0) return { error: "Heading not found." };
    if (before && before.t === "h" && before.id === id) return { noop: true };
    let owner = null, prepend = false;
    for (let j = hi - 1; j >= 0; j--) if (f[j].t === "h") { owner = f[j].id; break; }
    if (!owner) {
      for (let j = hi + 1; j < f.length; j++) if (f[j].t === "h") { owner = f[j].id; prepend = true; break; }
    }
    if (!owner) return { error: "This is the only heading, so its lines would have nowhere to stay." };
    const h = m.sec.get(id), op = h.parent_id || "root";
    const dirtyKids = new Set([op, id]), dirtyLines = new Set([owner, id]);
    const hl = L(m, id).splice(0);
    const own = L(m, owner);
    m.lines.set(owner, prepend ? hl.concat(own) : own.concat(hl));
    const opk = K(m, op);
    const oi = opk.indexOf(id);
    const mine = K(m, id).splice(0);
    opk.splice(oi, 1, ...mine);
    for (const k of mine) m.sec.get(k).parent_id = h.parent_id || null;
    const nLines = hl.length, nKids = mine.length;

    const f2 = flat(m);
    const xi = indexIn(f2, before);
    if (xi < 0) return { error: "Drop spot not found." };
    const X = f2[xi];
    let parent = null, took = 0;
    if (X && X.t === "h") {
      parent = m.sec.get(X.id).parent_id || null;
      const list = K(m, parent || "root");
      list.splice(list.indexOf(X.id), 0, id);
    } else if (X) {
      const S = X.sec;
      const sl = L(m, S);
      const j = sl.findIndex((l) => same(l, X));
      const moved = sl.splice(j);
      took = moved.length;
      m.lines.set(id, moved);
      parent = S;
      K(m, S).unshift(id);
      dirtyLines.add(S);
    } else {
      K(m, "root").push(id);
    }
    h.parent_id = parent;
    dirtyKids.add(parent || "root");
    if (parent && depthOf(m, parent) + 1 > MAX_DEPTH) return { error: "That spot nests past five levels." };
    const r = finish(st, m, dirtyKids, dirtyLines, before);
    if (!r.noop) {
      const bits = [];
      if (nLines) bits.push(nLines + (nLines === 1 ? " line" : " lines"));
      if (nKids) bits.push(nKids + (nKids === 1 ? " subheading" : " subheadings"));
      r.message = "Moved \"" + h.name + "\" alone." + (bits.length ? " Its " + bits.join(" and ") + " stayed under \"" + name(m, owner) + "\"." : "") + (took ? " It now holds the " + took + (took === 1 ? " line" : " lines") + " below it." : "");
    }
    return r;
  }

  // A whole section moves with everything in it.
  function planSection(st, id, before) {
    const m = build(st);
    const f = flat(m);
    const sub = subtree(m, id);
    const inSub = (e) => e && (e.t === "h" ? sub.has(e.id) : sub.has(e.sec));
    const xi0 = indexIn(f, before);
    if (xi0 < 0) return { error: "Drop spot not found." };
    if (inSub(f[xi0]) ) return { noop: true, inside: true };
    const h = m.sec.get(id), op = h.parent_id || "root";
    const X = f[xi0];
    let parent = null, idx = 0;
    const opk = K(m, op);
    opk.splice(opk.indexOf(id), 1);
    if (X && X.t === "h") {
      parent = m.sec.get(X.id).parent_id || null;
      idx = K(m, parent || "root").indexOf(X.id);
    } else if (X) {
      parent = X.sec;
      idx = 0;
    } else {
      idx = K(m, "root").length;
    }
    if ((parent ? depthOf(m, parent) : 0) + 1 + height(m, id) > MAX_DEPTH) return { error: "That spot nests past five levels." };
    K(m, parent || "root").splice(idx, 0, id);
    h.parent_id = parent;
    const r = finish(st, m, new Set([op, parent || "root"]), new Set(), before);
    if (!r.noop) {
      let nl = 0, nh = sub.size - 1;
      for (const s of sub) nl += (m.lines.get(s) || []).length;
      r.message = "Moved \"" + h.name + "\" with " + nl + (nl === 1 ? " line" : " lines") + (nh ? " and " + nh + (nh === 1 ? " subheading" : " subheadings") : "") + ".";
    }
    return r;
  }

  function planNewNote(st, note, before) {
    const m = build(st);
    const f = flat(m);
    const xi = indexIn(f, before);
    if (xi < 0) return { error: "Spot not found." };
    const spot = lineSpot(m, f, xi);
    if (!spot) return { error: "Add it under a heading." };
    L(m, spot.sec).splice(spot.idx, 0, { t: "n", id: "NEW" });
    return finish(st, m, [], new Set([spot.sec]), before, note);
  }

  // The item that follows `item` on the menu, or null at the end: "add below" is "add before this".
  function nextAfter(st, item) {
    const f = flat(build(st));
    const i = f.findIndex((e) => same(e, item));
    return i < 0 ? undefined : (f[i + 1] || null);
  }

  const Layout = {
    SPACE_H, MAX_DEPTH, build, flat, nextAfter,
    plan(st, op) {
      if (op.type === "line") return planLine(st, op.item, op.before || null);
      if (op.type === "heading") return planHeading(st, op.id, op.before || null);
      if (op.type === "section") return planSection(st, op.id, op.before || null);
      if (op.type === "note") return planNewNote(st, op.note, op.before || null);
      return { error: "Unknown move." };
    },
    subtreeIds(st, id) { return subtree(build(st), id); }
  };
  root.Layout = Layout;
  if (typeof module !== "undefined") module.exports = Layout;
})(typeof window !== "undefined" ? window : globalThis);

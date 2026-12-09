(function () {
  // Offline mode: the last loaded copy is saved on the device, edits made without signal are queued, and the queue
  // replays when the connection returns. Only fields that changed are sent. If another device changed the same
  // field in the meantime, the later timestamp wins.
  const KC = "wm.cache", KQ = "wm.queue";
  const O = { flag: false, queue: [], cacheAt: null, fromCache: false, replaying: false, onSynced: null, seq: 0 };
  const WRITES = new Set(["insert", "update", "upsert", "delete"]);
  const ARR = { wines: () => Store.wines, sections: () => Store.sections, notes: () => Store.notes };
  const ls = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  };
  try { O.queue = JSON.parse(ls.get(KQ) || "[]"); } catch (e) { O.queue = []; }
  try { O.cacheAt = Number(JSON.parse(ls.get(KC) || "{}").at) || null; } catch (e) { O.cacheAt = null; }

  const realFrom = sb.from.bind(sb);
  const realRpc = sb.rpc.bind(sb);
  const isNet = (e) => !!e && (e instanceof TypeError || /failed to fetch|networkerror|load failed|network request failed|fetch failed/i.test(String(e.message || e)));
  const online = () => navigator.onLine !== false && !O.flag;
  const same = (a, b) => {
    const x = a == null || a === "" ? null : a, y = b == null || b === "" ? null : b;
    if (x === null || y === null) return x === y;
    if (typeof x === "object" || typeof y === "object") return JSON.stringify(x) === JSON.stringify(y);
    if (typeof x !== typeof y && isFinite(Number(x)) && isFinite(Number(y))) return Number(x) === Number(y);
    return x === y;
  };
  const tmpId = () => "tmp-" + Date.now().toString(36) + "-" + (++O.seq);
  const saveQ = () => ls.set(KQ, JSON.stringify(O.queue));
  const saveCache = () => {
    O.cacheAt = Date.now();
    ls.set(KC, JSON.stringify({ at: O.cacheAt, sections: Store.sections, wines: Store.wines, notes: Store.notes, styles: Store.styles, settings: Store.settings, vendors: Store.vendors }));
  };
  const keepCache = () => { // write the current in-memory copy back without moving its timestamp
    const at = O.cacheAt;
    ls.set(KC, JSON.stringify({ at, sections: Store.sections, wines: Store.wines, notes: Store.notes, styles: Store.styles, settings: Store.settings, vendors: Store.vendors }));
  };
  function loadCache() {
    const raw = ls.get(KC);
    if (!raw) return false;
    try {
      const c = JSON.parse(raw);
      Store.sections = c.sections || []; Store.wines = c.wines || []; Store.notes = c.notes || [];
      Store.styles = c.styles || {}; Store.settings = Object.assign({}, Store.DEFAULTS, c.settings || {}); Store.vendors = c.vendors || [];
      O.cacheAt = Number(c.at) || O.cacheAt;
      return true;
    } catch (e) { return false; }
  }

  // ---------- banner ----------
  const when = (t) => new Date(t).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  function banner() {
    const b = document.getElementById("offBar");
    if (!b) return;
    const n = O.queue.length;
    let t = "";
    if (O.fromCache || !online()) t = "No signal detected, working from last available data" + (O.cacheAt ? " (" + when(O.cacheAt) + ")" : "") + (n ? ". " + n + (n === 1 ? " change" : " changes") + " waiting to sync." : ".");
    else if (O.replaying) t = "Syncing " + n + (n === 1 ? " change" : " changes") + "...";
    else if (n) t = n + (n === 1 ? " change" : " changes") + " waiting to sync.";
    b.textContent = t;
    b.classList.toggle("hidden", !t);
  }
  function goOffline() { O.flag = true; O.fromCache = true; banner(); startProbe(); }

  let probe = null;
  function startProbe() {
    if (probe) return;
    probe = setInterval(async () => {
      if (navigator.onLine === false) return;
      try {
        const c = window.WINEMENU_CONFIG;
        const r = await fetch(c.supabaseUrl + "/auth/v1/health", { headers: { apikey: c.publishableKey } });
        if (r.status < 500) comeBack();
      } catch (e) { /* still offline */ }
    }, 15000);
  }
  function comeBack() {
    if (probe) { clearInterval(probe); probe = null; }
    O.flag = false;
    sync();
  }

  // ---------- optimistic changes while offline ----------
  function applyLocal(op) {
    const arr = ARR[op.table] && ARR[op.table]();
    const e = op.calls.find((c) => c[0] === "eq" && c[1][0] === "id"), i = op.calls.find((c) => c[0] === "in" && c[1][0] === "id");
    const ids = e ? [e[1][1]] : i ? i[1][1] : [];
    if (op.table === "menu_settings") {
      const p = Array.isArray(op.payload) ? op.payload[0] : op.payload;
      if (p && p.settings) Store.settings = Object.assign({}, Store.DEFAULTS, p.settings);
      if (p && p.styles) Store.styles = p.styles;
      return null;
    }
    if (!arr) return null;
    if (op.op === "update") { for (const r of arr) if (ids.includes(r.id)) Object.assign(r, op.payload); return null; }
    if (op.op === "delete") { for (let k = arr.length - 1; k >= 0; k--) if (ids.includes(arr[k].id)) arr.splice(k, 1); return null; }
    if (op.op === "insert" || op.op === "upsert") {
      const out = [];
      for (const p of Array.isArray(op.payload) ? op.payload : [op.payload]) {
        const ex = p.id && arr.find((r) => r.id === p.id);
        if (ex) { Object.assign(ex, p); out.push(ex); continue; }
        const row = Object.assign({ id: tmpId() }, op.table === "wines" ? { product_pid: null, hl: null, sort_order: null, page_break_before: false, updated_at: new Date().toISOString() } : {}, p);
        arr.push(row);
        out.push(row);
      }
      return out;
    }
    return null;
  }

  function enqueue(op) {
    const out = applyLocal(op);
    if (out) op.tmpIds = out.map((r) => r.id).filter((id) => String(id).startsWith("tmp-"));
    O.queue.push(op);
    saveQ();
    keepCache();
    banner();
    const single = op.calls.some((c) => c[0] === "single" || c[0] === "maybeSingle");
    const rows = out ? out.map((r) => ({ id: r.id })) : [];
    return { data: single ? (rows[0] || null) : rows, error: null };
  }

  // ---------- the wrapped write path ----------
  function chain(ctx) {
    const calls = [];
    const p = new Proxy({}, {
      get(_, prop) {
        if (prop === "then") return (res, rej) => execute(ctx, calls).then(res, rej);
        if (prop === "catch") return (rej) => execute(ctx, calls).catch(rej);
        return (...args) => { calls.push([prop, args]); return p; };
      }
    });
    return p;
  }

  function realSend(table, opName, payload, extra, calls) {
    let q = realFrom(table)[opName](payload, ...(extra || []));
    for (const [m, a] of calls) q = q[m](...a);
    return q;
  }

  async function execute(ctx, calls) {
    const { table, op, args } = ctx;
    let payload = args[0];
    const eqId = calls.find((c) => c[0] === "eq" && c[1][0] === "id");
    const rec = { uid: tmpId(), table, op, payload, extra: args.slice(1), calls: JSON.parse(JSON.stringify(calls)), base: null, ts: Date.now() };
    if (op === "update" && eqId && ARR[table]) {
      const row = ARR[table]().find((r) => r.id === eqId[1][1]);
      if (row && payload && typeof payload === "object") {
        const ch = {}, base = {};
        for (const k of Object.keys(payload)) if (!same(row[k], payload[k])) { ch[k] = payload[k]; base[k] = row[k] === undefined ? null : row[k]; }
        if (!Object.keys(ch).length) return { data: calls.some((c) => c[0] === "single") ? { id: row.id } : [{ id: row.id }], error: null };
        payload = ch; rec.payload = ch; rec.base = base;
      }
    }
    if (online() && !O.queue.length && !O.replaying) {
      try {
        const r = await realSend(table, op, payload, args.slice(1), calls);
        if (!(r && r.error && isNet(r.error))) return r;
      } catch (e) { if (!isNet(e)) throw e; }
      goOffline();
    } else if (online() && O.queue.length && !O.replaying) {
      setTimeout(sync, 0); // earlier changes are still waiting: queue behind them and flush
    }
    return enqueue(rec);
  }

  sb.from = function (table) {
    const real = realFrom(table);
    return new Proxy(real, {
      get(t, prop) {
        if (WRITES.has(prop)) return (...args) => chain({ table, op: prop, args });
        const v = t[prop];
        return typeof v === "function" ? v.bind(t) : v;
      }
    });
  };

  const SOFT = new Set(["refresh_warnings"]);
  sb.rpc = function (name, args, opts) {
    const fail = () => ({ data: null, error: { message: "No signal. This needs a connection." } });
    if (name === "apply_layout") {
      return (async () => {
        if (online() && !O.queue.length && !O.replaying) {
          try { const r = await realRpc(name, args, opts); if (!(r && r.error && isNet(r.error))) return r; } catch (e) { if (!isNet(e)) throw e; }
          goOffline();
        }
        const rec = { uid: tmpId(), rpc: name, args: JSON.parse(JSON.stringify(args)), ts: Date.now(), tmpNotes: [] };
        const made = [];
        for (const x of (args.p_secs || [])) { const s = Store.sections.find((q) => q.id === x.id); if (s) { s.parent_id = x.parent_id; s.sort_order = x.sort_order; } }
        for (const x of (args.p_wines || [])) { const w = Store.wines.find((q) => q.id === x.id); if (w) { w.section_id = x.section_id; w.sort_order = x.sort_order; } }
        for (const x of (args.p_notes || [])) {
          if (x.id) { const n = Store.notes.find((q) => q.id === x.id); if (n) { n.section_id = x.section_id; n.sort_order = x.sort_order; } }
          else { const id = tmpId(); made.push(id); Store.notes.push({ id, section_id: x.section_id, sort_order: x.sort_order, kind: x.kind, body: x.body, style: x.style, no_print: !!x.no_print, no_search: !!x.no_search }); }
        }
        rec.tmpNotes = made;
        O.queue.push(rec); saveQ(); keepCache(); banner();
        return { data: { new_notes: made }, error: null };
      })();
    }
    return (async () => {
      if (!online()) return SOFT.has(name) ? { data: null, error: null } : fail();
      try { return await realRpc(name, args, opts); }
      catch (e) { if (!isNet(e)) throw e; goOffline(); return SOFT.has(name) ? { data: null, error: null } : fail(); }
    })();
  };

  // ---------- replay ----------
  const remap = (op, map) => {
    let s = JSON.stringify(op);
    for (const [a, b] of Object.entries(map)) s = s.split(JSON.stringify(a)).join(JSON.stringify(b));
    return JSON.parse(s);
  };

  async function runOp(op, map) {
    if (op.rpc) {
      const r = await realRpc(op.rpc, op.args);
      if (r.error) throw r.error;
      const made = (r.data && r.data.new_notes) || [];
      (op.tmpNotes || []).forEach((t, i) => { if (made[i]) map[t] = made[i]; });
      return;
    }
    const { table, payload, calls } = op;
    if (op.op === "update") {
      const e = calls.find((c) => c[0] === "eq" && c[1][0] === "id");
      let send = payload;
      if (e && op.base) {
        const cols = ["id"].concat(Object.keys(op.base), table === "wines" ? ["updated_at"] : []);
        const cur = await realFrom(table).select(cols.join(",")).eq("id", e[1][1]).maybeSingle();
        if (cur.error) throw cur.error;
        if (!cur.data) return; // deleted elsewhere
        send = {};
        for (const k of Object.keys(payload)) {
          const changedElsewhere = !same(cur.data[k], op.base[k]) && !same(cur.data[k], payload[k]);
          const serverNewer = table === "wines" && cur.data.updated_at && Date.parse(cur.data.updated_at) > op.ts;
          if (!(changedElsewhere && serverNewer)) send[k] = payload[k];
        }
        if (!Object.keys(send).length) return;
      }
      const r = await realSend(table, "update", send, op.extra, calls.filter((c) => c[0] === "eq" || c[0] === "in"));
      if (r.error) throw r.error;
      return;
    }
    if (op.op === "insert") {
      const rows = Array.isArray(payload) ? payload : [payload];
      const r = await realFrom(table).insert(payload).select("id");
      if (r.error) throw r.error;
      const ids = (r.data || []).map((x) => x.id);
      const tmps = (op.tmpIds || []);
      tmps.forEach((t, i) => { if (ids[i]) map[t] = ids[i]; });
      return rows.length;
    }
    const r = await realSend(table, op.op, payload, op.extra, calls.filter((c) => c[0] === "eq" || c[0] === "in" || c[0] === "onConflict"));
    if (r.error) throw r.error;
  }

  async function replay() {
    if (O.replaying || !O.queue.length) return { n: 0, failed: 0 };
    O.replaying = true; banner();
    const map = {};
    let n = 0, failed = 0;
    try {
      while (O.queue.length) {
        const op = remap(O.queue[0], map);
        try { await runOp(op, map); n++; }
        catch (e) {
          if (isNet(e)) { goOffline(); break; }
          failed++; console.error("Queued change dropped", op, e);
        }
        O.queue.shift(); saveQ();
      }
    } finally { O.replaying = false; }
    banner();
    return { n, failed };
  }

  async function sync() {
    if (!online() || O.replaying) return;
    const had = O.queue.length;
    const r = await replay();
    if (!O.queue.length) {
      try { await realRpc("refresh_warnings"); } catch (e) { /* warnings refresh is best effort */ }
      O.fromCache = false;
      if (had && window.toast) toast(r.failed ? (r.n + " changes synced, " + r.failed + " could not be applied.") : (r.n + (r.n === 1 ? " change" : " changes") + " synced from this device."), 6000);
    }
    banner();
    if (O.onSynced) await O.onSynced();
  }

  // ---------- load: online, or from the saved copy ----------
  const realLoad = Store.load;
  Store.load = async function () {
    if (online()) {
      if (O.queue.length) await replay();
      if (online() && !O.queue.length) {
        try {
          await realLoad();
          O.fromCache = false;
          saveCache();
          banner();
          return;
        } catch (e) { if (!isNet(e)) throw e; goOffline(); }
      }
    }
    if (!loadCache()) throw new Error("No signal, and this device has no saved copy yet. Open the app once with a connection.");
    O.fromCache = true;
    banner();
  };

  window.addEventListener("online", () => { if (O.flag) comeBack(); else sync(); });
  window.addEventListener("offline", () => { O.fromCache = true; banner(); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && O.queue.length && online()) sync(); });

  const hasAuth = () => { try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (/^sb-.*-auth-token$/.test(k) && localStorage.getItem(k)) return true; } } catch (e) { /* none */ } return false; };

  window.Offline = {
    online, hasAuth, banner, sync,
    pending: () => O.queue.length,
    setOnSynced(fn) { O.onSynced = fn; },
    get fromCache() { return O.fromCache; }
  };
  banner();
})();

(function () {
  const DEFAULTS = { tax: 1.06, freight: 3, mult: 2.25, autoOrder: false, margins: { top: 0.7, bottom: 0.7, left: 0.8, right: 0.8 }, page: { gutter: 0, side: "left", alt: false, cover: false, contents: false, num: true, date: true, title: "Applebrook Golf Club", subtitle: "Wine List" }, freights: {} };
  const Store = { sections: [], wines: [], notes: [], styles: {}, settings: Object.assign({}, DEFAULTS), vendors: [], DEFAULTS };

  Store.load = async function () {
    const [s, w, n, st, vd] = await Promise.all([
      sb.from("sections").select("id,parent_id,level,name,sort_order,is_large_format,page_break_before,category_header,space_above").order("level").order("sort_order"),
      sb.from("wines").select("id,sku,menu_name,vintage,vintage_years,price,section_id,status,product_pid,sort_order,page_break_before,hl,updated_at").order("sku"),
      sb.from("notes").select("id,section_id,kind,body,style,no_print,no_search,sort_order"),
      sb.from("menu_settings").select("styles,settings").eq("id", 1),
      // Vendors are Inventory contacts (entities of type Vendor): one list for both apps.
      sb.schema("inventory").from("contact_records").select("name").eq("kind", "entity").eq("etype", "Vendor").order("name")
    ]);
    if (s.error) throw s.error;
    if (w.error) throw w.error;
    if (n.error) throw n.error;
    if (st.error) throw st.error;
    Store.sections = s.data || [];
    Store.wines = w.data || [];
    Store.notes = n.data || [];
    Store.styles = (st.data && st.data[0] && st.data[0].styles) || {};
    Store.settings = Object.assign({}, DEFAULTS, (st.data && st.data[0] && st.data[0].settings) || {});
    Store.vendors = vd.error ? [] : (vd.data || []).map((v) => v.name);
  };

  Store.saveSettings = async function (patch) {
    const next = Object.assign({}, Store.settings, patch);
    const { error } = await sb.from("menu_settings").upsert({ id: 1, settings: next });
    if (error) throw error;
    Store.settings = next;
  };

  Store.index = function () {
    const byId = new Map(), kids = new Map(), winesBy = new Map(), notesBy = new Map(), linesBy = new Map();
    for (const s of Store.sections) {
      byId.set(s.id, s);
      const k = s.parent_id || "root";
      if (!kids.has(k)) kids.set(k, []);
      kids.get(k).push(s);
    }
    for (const l of kids.values()) l.sort((a, b) => a.sort_order - b.sort_order);
    for (const w of Store.wines) {
      const k = w.section_id || "none";
      if (!winesBy.has(k)) winesBy.set(k, []);
      winesBy.get(k).push(w);
    }
    for (const l of winesBy.values()) l.sort((a, b) => Order.cmpItems({ t: "w", w: a }, { t: "w", w: b }));
    for (const n of Store.notes) {
      if (!notesBy.has(n.section_id)) notesBy.set(n.section_id, []);
      notesBy.get(n.section_id).push(n);
    }
    // what a sheet shows under a heading: live and out of stock wines plus space and free text lines, in order
    const secIds = new Set([...winesBy.keys(), ...notesBy.keys()]);
    for (const id of secIds) {
      const items = [];
      for (const w of winesBy.get(id) || []) if (w.status === "live" || w.status === "out_of_stock") items.push({ t: "w", w });
      for (const n of notesBy.get(id) || []) items.push({ t: "n", n });
      linesBy.set(id, items.sort(Order.cmpItems));
    }
    const path = (id) => {
      const parts = [];
      let cur = byId.get(id);
      while (cur) { parts.unshift(cur.name); cur = cur.parent_id ? byId.get(cur.parent_id) : null; }
      return parts.join(" / ");
    };
    // ids of a section and everything under it
    const subtree = (id) => {
      const out = [];
      const walk = (x) => { out.push(x); for (const c of kids.get(x) || []) walk(c.id); };
      walk(id);
      return out;
    };
    return { byId, kids, winesBy, notesBy, linesBy, path, subtree };
  };

  window.Store = Store;
})();

(function () {
  const $ = (id) => document.getElementById(id);
  const COLORS = [
    ["Yellow", "#fff3a3"], ["Gold", "#f7dc8a"], ["Orange", "#fcd7a8"], ["Coral", "#f9c0b8"], ["Pink", "#f8c8dc"], ["Lilac", "#e0cdf3"],
    ["Blue", "#c5dcf5"], ["Teal", "#bfe8e3"], ["Green", "#cdebc3"], ["Lime", "#e4f0a8"], ["Tan", "#e6d5bd"], ["Gray", "#dcdcdc"]
  ];
  const H = { on: false, sel: new Set(), onChange: null, busy: false };

  function apply() {
    for (const it of Preview.items()) {
      if (it.t === "w" && it.el) it.el.classList.toggle("hlsel", H.on && H.sel.has(it.w.id));
    }
    const n = H.sel.size;
    $("hlBar").classList.toggle("hidden", !H.on);
    $("hlCount").textContent = n ? n + (n === 1 ? " selected" : " selected") : "Tap wines";
    $("hlBar").querySelectorAll(".sw, #hlClear").forEach((b) => { b.disabled = !n; });
  }

  function setMode(on) {
    H.on = !!on;
    if (!H.on) H.sel.clear();
    document.body.classList.toggle("hlmode", H.on);
    $("pvHl").classList.toggle("on", H.on);
    apply();
  }

  async function color(c) {
    if (H.busy || !H.sel.size) return;
    H.busy = true;
    try {
      const { error } = await sb.from("wines").update({ hl: c }).in("id", [...H.sel]);
      if (error) throw error;
      H.sel.clear();
      if (H.onChange) await H.onChange();
    } catch (e) { toast((e && e.message) || String(e)); }
    H.busy = false;
    apply();
  }

  function init(opts) {
    H.onChange = opts.onChange;
    const bar = $("hlBar");
    const box = $("hlSwatches");
    for (const [name, hex] of COLORS) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "sw"; b.style.backgroundColor = hex; b.title = name; b.setAttribute("aria-label", name);
      b.addEventListener("click", () => color(hex));
      box.append(b);
    }
    $("hlClear").addEventListener("click", () => color(null));
    $("hlDone").addEventListener("click", () => setMode(false));
    $("pvHl").addEventListener("click", () => {
      if (!H.on && window.Arrange && Arrange.on) Arrange.setMode(false);
      setMode(!H.on);
    });
    // in highlight mode a tap selects a wine instead of opening the editor
    $("sheets").addEventListener("click", (ev) => {
      if (!H.on) return;
      const line = ev.target.closest(".line");
      ev.stopPropagation();
      if (!line) return;
      const id = line.dataset.wine;
      if (H.sel.has(id)) H.sel.delete(id); else H.sel.add(id);
      apply();
    }, true);
  }
  window.Highlight = { init, apply, setMode, get on() { return H.on; } };
})();

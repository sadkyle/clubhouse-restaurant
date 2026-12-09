(function () {
  // Every dialog can be moved by dragging its title area.
  const INTERACTIVE = "button,input,select,textarea,a,label,summary,option,[contenteditable]";
  let drag = null;

  function titleHit(dlg, ev) {
    if (ev.target.closest(INTERACTIVE)) return false;
    const h = ev.target.closest("h2,.sp-head");
    if (h && dlg.contains(h)) return true;
    const r = dlg.getBoundingClientRect();
    return ev.clientY - r.top < 44 && ev.target === dlg;
  }

  document.addEventListener("pointerdown", (ev) => {
    if (ev.button > 0) return;
    const dlg = ev.target.closest && ev.target.closest("dialog[open]");
    if (!dlg || !titleHit(dlg, ev)) return;
    const m = /translate\(([-\d.]+)px,\s*([-\d.]+)px\)/.exec(dlg.style.transform || "");
    drag = { dlg, x: ev.clientX, y: ev.clientY, ox: m ? Number(m[1]) : 0, oy: m ? Number(m[2]) : 0, id: ev.pointerId };
    dlg.classList.add("dragging");
    try { dlg.setPointerCapture(ev.pointerId); } catch (e) { /* capture is optional */ }
    ev.preventDefault();
  }, true);

  document.addEventListener("pointermove", (ev) => {
    if (!drag || ev.pointerId !== drag.id) return;
    const d = drag.dlg;
    let dx = drag.ox + ev.clientX - drag.x, dy = drag.oy + ev.clientY - drag.y;
    // keep at least 60px of the dialog on screen
    const r = d.getBoundingClientRect();
    const curX = r.left - (drag.ox), curY = r.top - (drag.oy);
    const minX = 60 - r.width - curX, maxX = window.innerWidth - 60 - curX;
    const minY = 0 - curY, maxY = window.innerHeight - 60 - curY;
    dx = Math.min(maxX, Math.max(minX, dx));
    dy = Math.min(maxY, Math.max(minY, dy));
    d.style.transform = "translate(" + dx + "px," + dy + "px)";
  });

  function end(ev) {
    if (!drag || (ev && ev.pointerId !== drag.id)) return;
    drag.dlg.classList.remove("dragging");
    drag = null;
  }
  document.addEventListener("pointerup", end);
  document.addEventListener("pointercancel", end);

  // a dialog opens where it started, every time
  document.addEventListener("close", (ev) => { if (ev.target && ev.target.tagName === "DIALOG") ev.target.style.transform = ""; }, true);
})();

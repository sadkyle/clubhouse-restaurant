(function () {
  // Desktop only: drag a dialog by its title.
  function make(dlg) {
    const handle = dlg.querySelector("h2");
    if (!handle) return;
    handle.classList.add("drag");
    let sx = 0, sy = 0, ox = 0, oy = 0, on = false;
    handle.addEventListener("pointerdown", (e) => {
      if (window.innerWidth < 900 || e.button !== 0) return;
      const r = dlg.getBoundingClientRect();
      Object.assign(dlg.style, { margin: "0", position: "fixed", left: r.left + "px", top: r.top + "px", right: "auto", bottom: "auto" });
      sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top; on = true;
      handle.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    handle.addEventListener("pointermove", (e) => {
      if (!on) return;
      dlg.style.left = Math.min(Math.max(0, ox + e.clientX - sx), window.innerWidth - 80) + "px";
      dlg.style.top = Math.min(Math.max(0, oy + e.clientY - sy), window.innerHeight - 40) + "px";
    });
    const end = () => { on = false; };
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
    dlg.addEventListener("close", () => { dlg.style.cssText = ""; });
  }
  window.Drag = { init(ids) { ids.forEach((id) => { const d = document.getElementById(id); if (d) make(d); }); } };
})();

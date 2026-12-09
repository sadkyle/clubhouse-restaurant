(function () {
  let t = null;
  window.toast = function (text, ms) {
    const n = document.getElementById("toast");
    if (!n) return;
    n.textContent = text;
    n.classList.remove("hidden");
    clearTimeout(t);
    t = setTimeout(() => n.classList.add("hidden"), ms || 4000);
  };
})();

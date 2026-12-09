(function () {
  const $ = (id) => document.getElementById(id);
  const fmt = (iso) => new Date(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
  const linkFor = (token) => new URL("share.html?t=" + token, location.href).href;

  async function lastPublication() {
    const { data, error } = await sb.from("publications").select("token,published_at")
      .order("published_at", { ascending: false }).limit(1);
    if (error) throw error;
    return data && data[0] ? data[0] : null;
  }

  function showLink(token) {
    const url = linkFor(token);
    $("pubLink").value = url;
    $("pubOpen").href = url;
    $("pubResult").classList.remove("hidden");
  }

  async function open(warnings) {
    $("pubMsg").textContent = "";
    $("pubResult").classList.add("hidden");
    $("pubGo").classList.remove("hidden");
    $("pubGo").disabled = false;
    const n = warnings.length;
    $("pubWarn").textContent = n
      ? n + (n === 1 ? " open warning." : " open warnings.")
      : "No open warnings.";
    const list = $("pubWarnList");
    list.replaceChildren();
    for (const w of warnings.slice(0, 5)) {
      const li = document.createElement("li");
      const d = document.createElement("div");
      d.textContent = w.message + (w.wines ? " (SKU " + w.wines.sku + ")" : "");
      li.append(d);
      list.append(li);
    }
    if (n > 5) {
      const li = document.createElement("li");
      li.textContent = "and " + (n - 5) + " more";
      li.className = "muted";
      list.append(li);
    }
    $("pubGo").textContent = n ? "Publish anyway" : "Publish";
    $("pubLast").textContent = "";
    $("pubDlg").showModal();
    try {
      const last = await lastPublication();
      $("pubLast").textContent = last
        ? "Last published " + fmt(last.published_at) + "."
        : "Nothing published yet.";
      if (last) showLink(last.token);
    } catch (e) {
      $("pubLast").textContent = "";
    }
  }

  async function go() {
    $("pubGo").disabled = true;
    $("pubMsg").textContent = "Publishing...";
    const { data, error } = await sb.rpc("publish_menu");
    if (error) {
      $("pubMsg").textContent = error.message;
      $("pubGo").disabled = false;
      return;
    }
    $("pubMsg").textContent = "";
    $("pubGo").classList.add("hidden");
    $("pubLast").textContent = "";
    showLink(data);
  }

  async function copy() {
    const v = $("pubLink").value;
    try { await navigator.clipboard.writeText(v); $("pubMsg").textContent = ""; $("pubCopy").textContent = "Copied"; setTimeout(() => { $("pubCopy").textContent = "Copy link"; }, 1800); }
    catch (e) { $("pubLink").select(); $("pubMsg").textContent = "Press copy on the selected link."; }
  }

  function init() {
    $("pubGo").addEventListener("click", go);
    $("pubCopy").addEventListener("click", copy);
    $("pubClose").addEventListener("click", () => $("pubDlg").close());
  }

  window.Publish = { init, open };
})();

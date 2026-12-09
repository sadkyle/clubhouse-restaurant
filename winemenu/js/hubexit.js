// Exit this app: back to the Clubhouse hub after a confirm.
(function () {
  const HUB = "/";
  const dlg = document.getElementById("hubExitDlg");
  document.getElementById("hubExit").addEventListener("click", () => { dlg.style.transform = ""; dlg.showModal(); });
  document.getElementById("hubExitNo").addEventListener("click", () => dlg.close());
  document.getElementById("hubExitYes").addEventListener("click", () => location.assign(HUB));
})();

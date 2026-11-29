// Transmissions corrompues (mode Chaos, 2026-11-29, modex.js) : la page
// d'erreur cache parfois (1 fois sur 3) un booster egare, a ramasser une
// fois par jour.
(function () {
  document.addEventListener("DOMContentLoaded", async () => {
    if (typeof Session === "undefined" || !Session.isLoggedIn() || !API.modeX) return;
    let rules;
    try { rules = await API.modeRules(); } catch (e) { return; }
    if (!(rules.on || []).includes("chaos.trap404") || Math.random() > 1 / 3) return;
    const host = document.querySelector("#main-content .panel");
    if (!host) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "trap404";
    btn.innerHTML = "📦 <span>Un booster égaré traîne ici… ░▒▓</span>";
    host.appendChild(btn);
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      try {
        const r = await API.modeX(Session.userId, "trap-claim");
        Toast.success(`📦 Booster égaré : +${r.dust} ✨${r.booster ? " et un jeton booster !" : ""}`);
        btn.remove();
        if (typeof loadHeaderBoosterBadge === "function") loadHeaderBoosterBadge();
      } catch (e) {
        btn.remove();
        Toast.info(e.code === "already_claimed" ? "Tu as déjà ramassé le booster égaré du jour." : friendlyError(e));
      }
    });
  });
})();

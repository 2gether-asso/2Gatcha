// Calendrier de l'Avent (2026-11-29, api/src/native/advent.js) : bloc de
// l'accueil connecte, seulement en decembre (aucune requete le reste de
// l'annee). 24 portes melangees (meme ordre pour tous, change chaque annee) ;
// la porte du jour s'ouvre d'un clic, une porte manquee se rattrape contre
// des poussieres, les suivantes restent fermees.
(function () {
  if (typeof Session === "undefined" || !Session.isLoggedIn()) return;
  if (new Date().getMonth() !== 11) return;
  const esc = escHtml;
  let st = null, busy = false;

  // Ordre des portes : melange stable par annee.
  function order(year) {
    const a = Array.from({ length: 24 }, (_, i) => i + 1);
    let h = 2166136261 ^ year;
    for (let i = a.length - 1; i > 0; i--) { h = Math.imul(h ^ (h >>> 13), 16777619) >>> 0; const j = h % (i + 1); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  const itemsTxt = (items) => (items || []).map((x) => `${x.icon} ${esc(x.label)}`).join(" · ");

  function render() {
    const box = document.getElementById("advent-home");
    if (!box || !st) return;
    if (!st.enabled) { box.hidden = true; return; }
    box.hidden = false;
    const byDay = new Map(st.boxes.map((b) => [b.day, b]));
    const doors = order(st.year).map((d) => {
      const b = byDay.get(d);
      const tip = b.opened ? `${d} décembre : ${(b.items || []).map((x) => x.label).join(", ")}` : b.state === "today" ? "La case du jour : ouvre-la !" : b.state === "missed" ? `Case manquée : la rattraper pour ${st.catchupDust} ✨` : `S'ouvre le ${d} décembre`;
      return `<button type="button" class="adv-door adv-${b.state} ${d === 24 ? "adv-big" : ""}" data-adv="${d}" ${b.state === "locked" ? "disabled" : ""} title="${esc(tip)}" aria-label="${esc(tip)}">
        <span class="adv-num">${d}</span>${b.opened ? `<span class="adv-in">${(b.items || []).map((x) => x.icon).join("")}</span>` : b.state === "today" ? `<span class="adv-in">🎁</span>` : b.state === "missed" ? `<span class="adv-in">⏳</span>` : ""}</button>`;
    }).join("");
    box.innerHTML = `<div class="adv-head"><h2>🎄 Calendrier de l'Avent <small>${st.count} / 24</small></h2>
        <p>${st.canToday ? "<strong>La case du jour t'attend !</strong>" : st.today > 24 ? `Le calendrier est fini${st.today <= st.catchupUntil ? `, mais les cases manquées se rattrapent jusqu'au ${st.catchupUntil} décembre` : ""}.` : "Reviens demain pour la suivante."}${st.complete ? " 🌟 Calendrier complet !" : ` Les 24 cases : ${itemsTxt(st.completeReward)}.`}</p></div>
      <div class="adv-grid">${doors}</div>
      <div class="adv-snow" aria-hidden="true">${"<i></i>".repeat(14)}</div>`;
  }

  async function load() {
    try { st = await API.advent(Session.userId); render(); } catch (e) { /* bloc masque */ }
  }

  async function open(day, btn) {
    if (busy) return;
    const b = st.boxes.find((x) => x.day === day);
    if (!b || b.opened || b.state === "locked") return;
    if (b.state === "missed" && !(await Confirm.show(`Rattraper la case du <strong>${day} décembre</strong> pour <strong>${st.catchupDust} ✨</strong> ?`, { title: "Calendrier de l'Avent", confirmText: "Rattraper" }))) return;
    busy = true;
    btn.classList.add("adv-opening");
    try {
      const r = await API.advent(Session.userId, "open", { day });
      await new Promise((ok) => setTimeout(ok, window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 650));
      st = r;
      render();
      const o = r.opened;
      Toast.success(`🎄 <strong>${o.day} décembre</strong> : ${itemsTxt(o.items) || "une surprise"}${o.card ? ` (<strong>${esc(o.card.name)}</strong>)` : ""}<br><small>${esc(o.line)}</small>`);
      if (r.completeBonus) {
        setTimeout(() => Toast.success(`🌟 Les 24 cases ! ${itemsTxt(r.completeBonus.items)}`), 1200);
        if (typeof confetti === "function") confetti({ particleCount: 160, spread: 100, origin: { y: 0.5 } });
      } else if (typeof confetti === "function" && (o.day === 24 || o.card)) confetti({ particleCount: 90, spread: 80, origin: { y: 0.5 } });
      if (typeof loadHeaderBoosterBadge === "function") loadHeaderBoosterBadge();
      window.dispatchEvent(new CustomEvent("api:claimed", { detail: { name: "advent" } }));
    } catch (e) {
      btn.classList.remove("adv-opening");
      if (e.data && e.data.boxes) { st = e.data; render(); }
      Toast.error({ not_enough_dust: "Pas assez de poussières pour la rattraper.", not_yet: "Patience, elle n'est pas encore ouverte !", advent_closed: "Le calendrier est fermé." }[e.code] || friendlyError(e));
    }
    busy = false;
  }

  document.addEventListener("DOMContentLoaded", () => {
    const box = document.getElementById("advent-home");
    if (!box) return;
    load();
    box.addEventListener("click", (e) => { const b = e.target.closest("[data-adv]"); if (b && !b.disabled) open(Number(b.dataset.adv), b); });
    // Case ouverte depuis « Tout recuperer » (centre de recompenses) : on se recale.
    window.addEventListener("api:claimed", (e) => { if (!e.detail || e.detail.name !== "advent") setTimeout(load, 800); });
  });
})();

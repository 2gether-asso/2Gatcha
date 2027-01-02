// Accueil V2 « Ma journee » (2026-11-15) : en tete de l'accueil connecte, la
// date et trois tuiles d'action, dans l'ordre ou on s'en sert :
//  - Recompenses : le compte du centre de recompenses ; la tuile lance
//    « Tout recuperer » (meme bouton, shell.js RewardsCenter) ;
//  - Village : ce qui est pret au village (memes regles que la tournee de
//    js/village.js) ; la tuile mene a la tournee ;
//  - Boosters : le solde de jetons ; la tuile mene a l'ouverture.
// 2026-12-09 : sous les tuiles, la liste de TOUTES les taches du jour, tous
// jeux confondus (recompenses, tournee du village, salle des machines, missions
// du jour, promenade, boosters), chacune faite ou a faire, et un bouton « Tout
// faire » qui enchaine ce qui se fait d'un clic (recompenses, tournee, gestes
// d'entretien et prime du moteur de la salle) ; le reste mene a sa page.
// Les lectures passent par le lot du gabarit (shell.js, PAGE_READS.index).
(function () {
  if (typeof Session === "undefined" || !Session.isLoggedIn()) return;
  const $ = (id) => document.getElementById(id);
  const uid = () => Session.userId;
  const settled = (p) => (p && p.then ? p.then((v) => v, () => null) : Promise.resolve(null));
  const adopted = (pet) => !(typeof StarterLocks !== "undefined" && StarterLocks.pets && StarterLocks.pets[pet] === false);
  const closed = (key) => typeof featureClosed === "function" && featureClosed(key);
  const plural = (n, one, many) => `${fmtNum(n)} ${n > 1 ? many : one}`;
  const st = { rewards: null, village: null, boosters: null, villageTasks: [], machine: null, quests: null, walk: null };
  let busy = false;

  // Pret au village : meme liste que tourTasks() de js/village.js (a garder alignee).
  async function loadVillage() {
    const u = uid();
    const [garden, dino, expe, dogGift] = await Promise.all([settled(API.garden(u)), settled(API.dino(u)), settled(API.expedition(u, "status")), settled(API.dogGift(u))]);
    const t = [];
    if (garden && !garden.featureClosed && garden.readyCount > 0) t.push({ label: `Récolter ${plural(garden.readyCount, "parcelle", "parcelles")}`, run: () => API.garden(u, "harvest") });
    const living = dino && dino.unlocked ? (dino.dinos || []).filter((x) => !x.dead) : [];
    if (living.some((x) => x.finds > 0)) t.push({ label: "Trouvailles des dinos", run: () => API.dino(u, "collect") });
    if (living.some((x) => (x.poops || 0) + (x.goldPoops || 0) > 0)) t.push({ label: "Ramasser les cacas de dino", run: () => API.dino(u, "clean") });
    living.filter((x) => x.walkUntil && x.walkUntil <= Date.now() / 1000).forEach((x) => t.push({ label: `${escHtml(x.name)} rentre de balade`, run: () => API.dino(u, "walk-back", { dino: x.id }) }));
    const ex = expe && expe.expedition;
    if (ex && ex.active && ex.ready) t.push({ label: "L'explorateur est rentré", run: () => API.expedition(u, "claim") });
    // La trouvaille de Milo compte aussi dans les recompenses : la tournee la laisse au centre.
    let n = t.length;
    if (dogGift && dogGift.available && adopted("milo")) n++;
    if (garden && !garden.featureClosed && garden.bunny && garden.bunny.pending && adopted("noisette")) { n++; t.push({ label: "Rapport de Noisette", run: () => API.garden(u, "status", { takeReport: true }) }); }
    st.village = n;
    st.villageTasks = t;
  }
  async function loadBoosters() {
    const s = await settled(API.getBoosterStatus(uid()));
    st.boosters = s ? Number(s.count) || 0 : null;
  }
  // Salle des machines (V2), missions du jour, promenade.
  async function loadOthers() {
    const u = uid();
    const [machine, quests, walk] = await Promise.all([
      API.machineRoom && !closed("machine") ? settled(API.machineRoom(u)) : null,
      settled(API.post("seasonQuests", { userId: u, action: "status" })),
      API.walk && !closed("walk") ? settled(API.walk(u)) : null
    ]);
    st.machine = machine && machine.daily && machine.daily.enabled ? machine.daily : null;
    st.quests = quests;
    st.walk = walk;
  }
  // Compte du centre de recompenses : lu sur son bouton « Tout recuperer (7) ».
  function readRewards() {
    const b = $("rc-claim-all");
    if (!b || b.hidden || b.disabled) { st.rewards = 0; return; }
    const m = /\((\d+)\)/.exec(b.textContent);
    st.rewards = m ? Number(m[1]) : 1;
  }

  // ------------------------------------------------------------ liste du jour
  // { icon, label, done, quick?, href?, cost? } : quick = fait par « Tout faire ».
  function tasks() {
    const out = [];
    if (st.rewards != null) out.push({ key: "rewards", icon: "&#127873;", label: st.rewards ? `Récupérer ${plural(st.rewards, "récompense", "récompenses")}` : "Récompenses récupérées", done: !st.rewards, quick: !!st.rewards });
    if (st.village != null) out.push({ key: "village", icon: "&#127969;", label: st.villageTasks.length ? `Tournée du village (${st.villageTasks.length})` : "Tournée du village faite", done: !st.villageTasks.length, quick: !!st.villageTasks.length, href: "jeux.html#village" });
    const m = st.machine;
    if (m) {
      const left = m.machines.filter((x) => !x.tended);
      const can = left.filter((x) => x.cost.every((c) => c.have >= c.need));
      const cost = {};
      can.forEach((x) => x.cost.forEach((c) => { cost[c.icon] = (cost[c.icon] || 0) + c.need; }));
      out.push({ key: "tend", icon: "&#128295;", label: left.length ? `Entretenir ${plural(left.length, "machine", "machines")}${can.length < left.length ? ` (${can.length} possible${can.length > 1 ? "s" : ""})` : ""}` : "Machines entretenues", done: !left.length, quick: can.length > 0, cost: Object.entries(cost).map(([i, n]) => `${i} ${fmtNum(n)}`).join(" + "), href: "communaute.html#machines" });
      const bd = m.breakdowns.filter((b) => b.state === "open").length;
      out.push({ key: "breakdowns", icon: "&#128680;", label: bd ? `Réparer ${plural(bd, "panne", "pannes")} de la salle` : "Pannes réparées", done: !bd, href: "communaute.html#machines" });
      if (m.engine.yesterday.claimable) out.push({ key: "engine", icon: "&#127981;", label: `Prime du moteur commun : ${escHtml(m.engine.yesterday.reward)}`, done: false, quick: true, href: "communaute.html#machines" });
    }
    const q = st.quests && Array.isArray(st.quests.quests) ? st.quests.quests : null;
    if (q && q.length) {
      const todo = q.filter((x) => !x.complete).length;
      out.push({ key: "quests", icon: "&#127942;", label: todo ? `${plural(todo, "mission du jour", "missions du jour")} à finir` : "Missions du jour finies", done: !todo, href: "index.html#saison" });
    }
    const w = st.walk;
    if (w && w.enabled && (w.pets || []).length) out.push({ key: "walk", icon: "&#128062;", label: w.left ? `${plural(w.left, "balade", "balades")} à faire` : "Balades faites", done: !w.left, href: "jeux.html#promenade" });
    if (st.boosters != null) out.push({ key: "boosters", icon: "&#127183;", label: st.boosters ? `Ouvrir ${plural(st.boosters, "booster", "boosters")}` : "Boosters ouverts", done: !st.boosters, href: "ouverture.html" });
    return out;
  }

  const DATE = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  function render() {
    const band = $("day-band");
    if (!band) return;
    const r = st.rewards, v = st.village, b = st.boosters;
    const tile = (key, icon, n, unit, cta, hot, href) => {
      const inner = `<span class="day-tile-ico" aria-hidden="true">${icon}</span>
        <span class="day-tile-txt"><b>${n == null ? "…" : fmtNum(n)}</b> <span>${unit}</span></span>
        <em class="day-tile-cta">${cta}</em>`;
      return href ? `<a class="day-tile ${hot ? "hot" : ""}" href="${href}" data-day="${key}">${inner}</a>` : `<button type="button" class="day-tile ${hot ? "hot" : ""}" data-day="${key}" ${hot ? "" : "disabled"}>${inner}</button>`;
    };
    const list = tasks();
    const left = list.filter((t) => !t.done).length;
    const quick = list.filter((t) => t.quick && !t.done);
    const open = band.querySelector(".day-list") ? band.querySelector(".day-list").open : false;
    band.hidden = false;
    band.innerHTML = `
      <div class="day-head"><span class="day-eyebrow">Ma journée</span><span class="day-date">${DATE.format(new Date())}</span></div>
      <div class="day-tiles">
        ${tile("rewards", "&#127873;", r, r === 1 ? "récompense" : "récompenses", r ? "Tout récupérer" : "Rien à récupérer", !!r)}
        ${tile("village", "&#127969;", v, v === 1 ? "chose prête au village" : "choses prêtes au village", v ? "Faire ma tournée" : "Aller au village", !!v, "jeux.html#village")}
        ${tile("boosters", "&#127183;", b, b === 1 ? "booster à ouvrir" : "boosters à ouvrir", b ? "Ouvrir" : "En gagner", !!b, b ? "ouverture.html" : "jeux.html#village")}
      </div>
      ${list.length ? `<details class="day-list" ${open ? "open" : ""}>
        <summary><span>&#128203; ${left ? `${plural(left, "chose à faire", "choses à faire")} aujourd'hui` : "Tout est fait pour aujourd'hui !"}</span>
          <span class="day-progress"><i style="width:${Math.round(((list.length - left) / list.length) * 100)}%"></i></span>
          ${quick.length ? `<button type="button" class="btn day-all" data-day-all ${busy ? "disabled" : ""}>&#9889; Tout faire (${quick.length})</button>` : ""}</summary>
        <ul>${list.map((t) => `<li class="${t.done ? "done" : ""}"><span class="day-check" aria-hidden="true">${t.done ? "&#9989;" : t.icon}</span>
          ${t.href && !t.done ? `<a href="${t.href}">${t.label}</a>` : `<span>${t.label}</span>`}
          ${t.quick && !t.done ? `<em class="day-quick" title="Fait par « Tout faire »">rapide${t.cost ? ` · ${t.cost}` : ""}</em>` : ""}</li>`).join("")}</ul>
      </details>` : ""}`;
    document.querySelector(".hero-panel")?.classList.add("has-day-band");
  }

  async function refresh() {
    readRewards();
    render();
    await Promise.all([loadVillage(), loadBoosters(), loadOthers()]);
    readRewards();
    render();
  }

  // « Tout faire » : recompenses, tournee, gestes d'entretien, prime du moteur.
  async function doAll() {
    const quick = tasks().filter((t) => t.quick && !t.done);
    if (!quick.length || busy) return;
    const tend = quick.find((t) => t.key === "tend");
    const msg = `<ul style="margin:0;padding-left:18px;text-align:left">${quick.map((t) => `<li>${t.label}${t.cost ? ` <small>(${t.cost})</small>` : ""}</li>`).join("")}</ul>`;
    if (tend && !(await Confirm.show(msg, { title: "Tout faire", confirmText: "C'est parti" }))) return;
    busy = true;
    render();
    const done = [];
    let failed = 0;
    const step = async (label, fn) => { try { await fn(); done.push(label); } catch (e) { failed++; } };
    for (const t of quick) {
      if (t.key === "rewards") {
        await step("Récompenses", async () => {
          const c = await RewardsCenter.collect();
          const r = await RewardsCenter.claimAll(c.items);
          if (!r.done.length && r.failed.length) throw new Error("rewards");
        });
      } else if (t.key === "village") {
        for (const v of st.villageTasks) await step(v.label, v.run);
      } else if (t.key === "tend") await step("Entretien de la salle", () => API.machineDaily(uid(), "tendAll"));
      else if (t.key === "engine") await step("Prime du moteur", () => API.machineDaily(uid(), "claimEngine"));
    }
    busy = false;
    if (done.length) Toast.success(`&#9889; Fait : ${done.join(", ")}.`);
    if (failed) Toast.info(`${plural(failed, "action n'a pas pu être faite", "actions n'ont pas pu être faites")} (déjà faite ou plus possible).`);
    if (typeof loadHeaderBoosterBadge === "function") loadHeaderBoosterBadge();
    document.dispatchEvent(new CustomEvent("rewards:claimed", { detail: { keys: ["day-all"] } }));
    await refresh();
  }

  document.addEventListener("click", (e) => {
    if (e.target.closest("#day-band [data-day-all]")) { e.preventDefault(); doAll(); return; }
    const t = e.target.closest("#day-band [data-day='rewards']");
    if (!t || t.disabled) return;
    const b = $("rc-claim-all");
    if (b && !b.hidden && !b.disabled) b.click();
  });
  document.addEventListener("DOMContentLoaded", () => {
    if (!$("day-band")) return;
    refresh();
    // Le centre de recompenses se met a jour seul : la tuile suit son bouton.
    const rc = $("rc-claim-all");
    if (rc) new MutationObserver(() => { readRewards(); render(); }).observe(rc, { attributes: true, childList: true, characterData: true, subtree: true });
    let t = null;
    window.addEventListener("api:claimed", () => { if (busy) return; clearTimeout(t); t = setTimeout(refresh, 800); });
  });
})();

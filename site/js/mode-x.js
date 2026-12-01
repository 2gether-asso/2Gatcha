// Exclusivites du mode Chaos (2026-11-29, api/src/native/modex.js) : un bloc par
// regle active, sous ceux de mode.js (page Mode du moment). Celles du Hard sont
// montees dans les pages du jeu (hard-ui.js, 2026-12-01).
// Chaque bloc a l'ancre #mx-<nom> (liens « Y aller » des regles).

(function () {
  const esc = escHtml;
  const FIN = { normal: "Normal", holo: "Holo", gold: "Doré", ghost: "Ghost", diamond: "Diamant", rainbow: "Arc-en-ciel" };
  const nowS = () => Math.floor(Date.now() / 1000);
  const fmtH = (s) => { s = Math.max(0, Math.round(s)); const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60); return d ? `${d} j ${h} h` : h ? `${h} h ${String(m).padStart(2, "0")}` : `${m} min`; };
  const ING = { veg: "🥬 légumes", herb: "🌿 herbes", mush: "🍄 champignon" };
  let st = null, spares = null, busy = false;

  function mini(card, sub = "", attrs = "") {
    if (!card) return "";
    const img = card.imageId ? API.imageUrl(card.imageId) : "";
    return `<div class="md-card" data-rarity="${card.rarity?.key || "commune"}" ${attrs}>
      <div class="md-card-art">${img ? `<img src="${img}" alt="" loading="lazy" decoding="async" />` : "🃏"}</div>
      <div class="md-card-name">${esc(card.name || "?")}</div>
      <div class="md-card-sub">${card.rarity ? `<span style="color:${card.rarity.colorHex || "inherit"}">${esc(card.rarity.name || "")}</span>` : ""}${sub ? " · " + sub : ""}</div>
    </div>`;
  }
  const block = (id, icon, title, body, cls = "") => `<section class="md-block mx-block ${cls}" id="mx-${id}"><h2>${icon} ${title}</h2>${body}</section>`;
  const bar = (pct) => `<div class="md-progress"><span style="width:${Math.max(0, Math.min(100, pct))}%"></span></div>`;
  const rewardTxt = (r) => [r.dust && `${r.dust} ✨`, r.boosters && `${r.boosters} booster${r.boosters > 1 ? "s" : ""}`, r.ember && `${r.ember} 🔥`, r.title && "titre et cadre de braise"].filter(Boolean).join(" + ");

  // Doublons libres (roulette, chimere) : au moins 2 exemplaires, sans edition.
  async function ensureSpares() {
    if (spares) return spares;
    const c = await API.getCollection(Session.userId);
    const byId = new Map((c.cards || []).map((x) => [x.cardId, x]));
    const ed = c.editionPulls || {};
    spares = (c.owned || []).filter((o) => (o.copies || []).length >= 2).flatMap((o) => (o.copies || []).filter((cp) => !ed[cp.pullId]).slice(1).map((cp) => ({ ...cp, card: byId.get(o.cardId) }))).filter((x) => x.card);
    return spares;
  }
  const spareOptions = () => (spares || []).map((s) => `<option value="${s.pullId}">${esc(s.card.name)} · ${esc(FIN[s.finish] || "")} #${String(s.serialNumber || "?").padStart(3, "0")}</option>`).join("");

  // HARD : les exclusivites du 29/11 sont dans les pages du jeu depuis le 1er decembre 2026 (hard-ui.js).

  // ---------------------------------------------------------------- CHAOS
  function chaosBlocks(x, out) {
    if (x.swap) {
      const s = x.swap;
      out.push(block("swap", "🎰", "Roulette d'échange", s.mine ? `<div class="md-row">${mini(s.mine, "en jeu")}<p>Ton doublon attend un partenaire (${s.waiting} en jeu). L'échange se fera dès qu'un autre joueur misera.</p></div><button type="button" class="btn-ghost" data-mx="swap-cancel">Retirer ma mise</button>`
        : s.usedToday ? `<p class="muted">Tu as déjà joué à la roulette aujourd'hui.</p>` : `<p>Mets un doublon en jeu : il part chez un autre joueur au hasard, et tu reçois le sien. Une fois par jour. ${s.waiting ? `<strong>${s.waiting}</strong> doublon${s.waiting > 1 ? "s" : ""} déjà en jeu : échange immédiat !` : "Personne en jeu pour l'instant : le tien attendra."}</p><div class="md-form"><select id="mx-swap-pull"><option value="">Chargement…</option></select><button type="button" class="btn" data-mx="swap-put">Lancer la roulette</button></div>`));
    }
    if (x.upsideDown) out.push(block("upside", "🙃", "Monde à l'envers", `<p>Environ ${Math.round(x.upsideDown.chance * 1000) / 10} % des boosters se retournent : leurs raretés s'inversent (les communes deviennent légendaires, plafond Légendaire). Ouvre et croise les doigts !</p><a class="md-go" href="ouverture.html">Ouvrir des boosters &rarr;</a>`));
    if (x.job) {
      const j = x.job;
      out.push(block("job", "🔄", "Métiers échangés", j.pair ? `<p>Aujourd'hui, <strong>${j.pair[0].icon} ${esc(j.pair[0].label)}</strong> travaille au lieu préféré de ${esc(j.pair[1].label)} (${esc(j.places[0] || "?")}) et <strong>${j.pair[1].icon} ${esc(j.pair[1].label)}</strong> à celui de ${esc(j.pair[0].label)} (${esc(j.places[1] || "?")}).</p><button type="button" class="btn" data-mx="job-claim" ${j.claimed || j.pair.some((p) => p.away) ? "disabled" : ""}>${j.claimed ? "Trouvailles du jour récupérées" : j.pair.some((p) => p.away) ? "L'un d'eux est en mission" : "Récupérer leurs trouvailles"}</button>` : `<p class="muted">Il te faut au moins deux compagnons qui travaillent (Milo, Moka, Noisette, Pistache, Poivre).</p>`));
    }
    if (x.chimeras) {
      const c = x.chimeras;
      out.push(block("chimera", "🧪", "Fusion chimère", `<p>Deux doublons différents (tu gardes les autres exemplaires) fusionnent en une chimère pour ta galerie : ${c.cost} ✨, ${c.max} places.</p>
        <div class="md-form"><select id="mx-chim-a"><option value="">Chargement…</option></select><span aria-hidden="true">＋</span><select id="mx-chim-b"><option value="">Chargement…</option></select><button type="button" class="btn" data-mx="chimera-fuse" ${c.list.length >= c.max ? "disabled" : ""}>Fusionner</button></div>
        ${c.list.length ? `<div class="mx-chimeras">${c.list.map((h) => `<figure class="mx-chimera" data-finish="${esc(h.finish)}"><div class="mx-chim-art">${h.a && h.a.imageId ? `<img class="l" src="${API.imageUrl(h.a.imageId)}" alt="" loading="lazy" />` : ""}${h.b && h.b.imageId ? `<img class="r" src="${API.imageUrl(h.b.imageId)}" alt="" loading="lazy" />` : ""}</div><figcaption>${esc(h.name)}<small>${esc(FIN[h.finish] || "")}</small></figcaption></figure>`).join("")}</div>` : ""}`));
    }
    if (x.mutantEggs || x.absurdCooking) {
      out.push(block("glitchlife", "👾", "Le Chaos déteint", `<ul class="md-list">${x.mutantEggs ? `<li>🥚 <strong>Œufs mutants</strong> : les œufs pondus pendant le Chaos donnent des dinos glitchés. <a href="jeux.html#dinos">Enclos</a></li>` : ""}${x.absurdCooking ? `<li>👾 <strong>Cuisine absurde</strong> : une marmite inconnue donne une fois sur deux un Plat glitché, bonus fort au hasard. <a href="jeux.html#cuisine">Cuisine</a></li>` : ""}</ul>`));
    }
    if (x.clock) {
      const c = x.clock;
      const lab = (f) => (f < 1 ? "⏩ deux fois plus vite" : f > 1 ? "🐌 1,5 fois plus lent" : "normal");
      out.push(block("clock", "🕰️", "Horloge détraquée", `<p class="mx-clock mx-clock-${c.factor < 1 ? "fast" : c.factor > 1 ? "slow" : "norm"}">Cette heure-ci : <strong>${lab(c.factor)}</strong></p><p>Le jardin (au moment de planter) et les œufs de dinos (à la ponte) suivent l'heure. Prochaine heure (dans ${fmtH(c.nextAt - nowS())}) : ${lab(c.nextFactor)}.</p>`));
    }
    if (x.ghost) {
      const g = x.ghost;
      const blur = Math.round((1 - g.pct / 100) * 14);
      out.push(block("ghost", "👻", "Carte fantôme", `<div class="md-row"><div class="mx-ghost-art" style="--blur:${blur}px">${g.card && g.card.imageId ? `<img src="${API.imageUrl(g.card.imageId)}" alt="" loading="lazy" />` : "👻"}</div><div>
        <p>${g.reached ? `Dévoilée : <strong>${esc(g.card.name)}</strong> !` : "Chaque booster ouvert sur le serveur la dévoile un peu."} Tous ceux qui ont participé la reçoivent en édition Glitch.</p>
        ${bar(g.pct)}<p class="md-meta">${g.count} / ${g.target} boosters · ${g.contributors} participant${g.contributors > 1 ? "s" : ""} · toi : ${g.mine}</p>
        ${g.reached ? `<button type="button" class="btn" data-mx="ghost-claim" ${g.claimed || !g.mine ? "disabled" : ""}>${g.claimed ? "Reçue ✅" : g.mine ? "Récupérer ma carte" : "Il fallait ouvrir un booster cette semaine"}</button>` : ""}</div></div>`));
    }
    if (x.trap) {
      const t = x.trap;
      out.push(block("trap", "📡", "Transmissions corrompues", `<p>Un code corrompu se glisse chaque jour dans le <a href="communaute.html">fil d'actu</a> : ${t.codeDust} ✨. ${t.codeUsed ? "✅ Déjà saisi aujourd'hui." : ""}</p>
        ${t.codeUsed ? "" : `<div class="md-form"><input type="text" id="mx-code" placeholder="C0RR-…" autocomplete="off" maxlength="12" /><button type="button" class="btn" data-mx="code-redeem">Décoder</button></div>`}
        <p class="md-meta">Et la page d'erreur cache parfois un booster égaré… ${t.found404 ? "✅ trouvé aujourd'hui" : "🔍 pas encore trouvé aujourd'hui"}</p>`));
    }
    if (x.mutation) {
      const m = x.mutation;
      out.push(block("mutation", "🧬", "Mutation votée", `${m.current ? `<div class="md-row">${mini(m.current, "mutée aujourd'hui", 'data-edition="glitch"')}<p>Aujourd'hui, chaque exemplaire tiré de cette carte sort en <strong>édition Glitch</strong>.</p></div>` : ""}
        <p>Vote pour la carte qui mute demain :</p><div class="md-vote">${m.candidates.map((c) => `<button type="button" class="md-vote-opt ${m.mine === c.cardId ? "is-mine" : ""}" data-mx="mutation-vote" data-card="${c.cardId}"><span>🧬</span><span>${esc(c.name || "?")}</span><strong>${c.votes}</strong></button>`).join("")}</div>`));
    }
  }

  async function fill() {
    const need = document.getElementById("mx-swap-pull") || document.getElementById("mx-chim-a");
    if (!need) return;
    await ensureSpares().catch(() => []);
    const opts = spareOptions() || '<option value="">Aucun doublon libre</option>';
    ["mx-swap-pull", "mx-chim-a", "mx-chim-b"].forEach((id) => { const el = document.getElementById(id); if (el) el.innerHTML = opts; });
    const b = document.getElementById("mx-chim-b");
    if (b && b.options.length > 1) b.selectedIndex = 1;
  }

  function render() {
    const box = document.getElementById("mx-widgets");
    if (!box || !st) return;
    const out = [];
    chaosBlocks(st, out);
    box.innerHTML = out.join("");
    box.hidden = !out.length;
    fill();
  }
  async function load() {
    try { st = await API.modeX(Session.userId); render(); } catch (e) { /* page Mode sans les exclusivites du 29/11 */ }
  }

  const DONE = {
    "descent-start": () => "⛏️ C'est parti : creuse… ou remonte à temps !",
    "descent-dig": (r) => (r.collapsed ? "💥 Éboulement ! Le butin est perdu." : `⛏️ Palier ${r.dug} atteint !`),
    "descent-up": (r) => `⛏️ Remonté avec ${[r.cashed.dust && `${r.cashed.dust} ✨`, r.cashed.boosters && `${r.cashed.boosters} booster(s)`, r.cashed.ember && `${r.cashed.ember} 🔥`].filter(Boolean).join(", ") || "ton butin"} !`,
    "wager-pledge": () => "🎲 Pari pris : un booster par jour, pas un de moins !",
    "auction-bid": () => "🔨 Mise enregistrée (en secret).",
    "ration-cook": () => "🥫 Ration avalée : 24 h à l'abri.",
    "amulet-set": () => "🔥 Pierre sertie dans l'amulette !",
    "track-claim": (r) => `🏁 Récompense : ${rewardTxt(r.claimed)} !`,
    "swap-put": (r) => (r.swapped ? `🎰 Échange : tu reçois <strong>${esc(r.got ? r.got.name : "une carte")}</strong> !` : "🎰 Doublon en jeu : l'échange se fera avec le prochain joueur."),
    "swap-cancel": () => "Mise retirée.",
    "job-claim": (r) => `🔄 Trouvailles : ${r.items.map((i) => `${i.icon} +${i.n} ${esc(i.label)}`).join(", ") || "rien cette fois"}`,
    "chimera-fuse": (r) => `🧪 Chimère créée : <strong>${esc(r.chimera.name)}</strong> !`,
    "ghost-claim": (r) => `👻 ${esc(r.card ? r.card.name : "La carte fantôme")} rejoint ta collection en Glitch !`,
    "code-redeem": (r) => `📡 Code décodé : +${r.dust} ✨`,
    "mutation-vote": () => "🧬 Vote enregistré."
  };
  const ERR = { invalid_code: "Ce code ne veut rien dire… (il change chaque jour).", bid_too_low: "Mise trop basse.", not_a_spare: "Il faut un doublon libre (sans édition, ni coffre, ni assurance, ni étoile).", same_card: "Deux cartes différentes, sinon ce n'est pas une chimère !", no_stone: "Pas de pierre de braise.", missing_ingredients: "Il manque des ingrédients.", cannot_pledge: "Le pari se prend dans les 3 premiers jours du Hard.", not_enough_boosters: "Pas assez de jetons booster.", max_chimeras: "Ta galerie est pleine." };

  async function act(action, params = {}) {
    if (busy) return;
    busy = true;
    try {
      const r = await API.modeX(Session.userId, action, params);
      const msg = DONE[action] && DONE[action](r);
      if (msg) (action === "descent-dig" && r.collapsed ? Toast.miss : Toast.success).call(Toast, msg);
      if (/swap|chimera|ghost/.test(action)) spares = null;
      if (typeof loadHeaderBoosterBadge === "function") loadHeaderBoosterBadge();
    } catch (e) { Toast.error(ERR[e.code] || friendlyError(e)); }
    busy = false;
    await load();
  }

  document.addEventListener("DOMContentLoaded", () => {
    if (!Session.isLoggedIn()) return;
    let box = document.getElementById("mx-widgets");
    if (!box) {
      box = document.createElement("div");
      box.id = "mx-widgets";
      box.className = "md-widgets mx-widgets";
      box.hidden = true;
      const after = document.getElementById("md-widgets");
      if (after) after.insertAdjacentElement("afterend", box); else return;
    }
    load().then(() => { if (location.hash.startsWith("#mx-")) { const el = document.querySelector(location.hash); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); } });
    box.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-mx]");
      if (!b || b.disabled) return;
      const a = b.dataset.mx;
      if (a === "wager-pledge") {
        const stake = Number(document.getElementById("mx-wager-stake").value);
        if (await Confirm.show(`Parier <strong>${stake} jeton${stake > 1 ? "s" : ""} booster</strong> ? Ouvre un booster chaque jour jusqu'à la fin du Hard pour en récupérer ${stake * 2}. Un jour manqué : mise perdue.`, { title: "Pari du survivant", confirmText: "Parier" })) act(a, { stake });
      } else if (a === "auction-bid") {
        const amount = Number(document.getElementById("mx-bid").value);
        if (amount && await Confirm.show(`Miser <strong>${amount} ✨</strong> ? Les poussières sont retenues et rendues si tu perds.`, { title: "Enchère à l'aveugle", confirmText: "Miser" })) act(a, { amount });
      } else if (a === "descent-dig" || a === "descent-up" || a === "descent-start" || a === "ration-cook" || a === "amulet-set" || a === "swap-cancel" || a === "job-claim" || a === "ghost-claim") {
        act(a);
      } else if (a === "track-claim") act(a, { i: Number(b.dataset.i) });
      else if (a === "swap-put") {
        const id = Number(document.getElementById("mx-swap-pull").value);
        if (id && await Confirm.show("Mettre ce doublon en jeu ? Il partira chez un autre joueur au hasard, contre le sien.", { title: "Roulette d'échange", confirmText: "Lancer" })) act(a, { pullId: id });
      } else if (a === "chimera-fuse") {
        const x = Number(document.getElementById("mx-chim-a").value), y = Number(document.getElementById("mx-chim-b").value);
        if (x && y && await Confirm.show("Fusionner ces deux doublons ? Ils disparaissent de ta collection pour devenir une chimère de ta galerie.", { title: "Fusion chimère", confirmText: "Fusionner", dangerous: true })) act(a, { a: x, b: y });
      } else if (a === "code-redeem") act(a, { code: document.getElementById("mx-code").value });
      else if (a === "mutation-vote") act(a, { cardId: Number(b.dataset.card) });
    });
  });
})();

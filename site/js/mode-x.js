// Exclusivites des modes Hard et Chaos (2026-11-29, api/src/native/modex.js) :
// un bloc par regle active, sous ceux de mode.js (page Mode du moment).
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

  // ---------------------------------------------------------------- HARD
  function hardBlocks(x, out) {
    if (x.descent) {
      const d = x.descent;
      const pot = d.pot || {};
      const potTxt = [pot.dust && `${pot.dust} ✨`, ...(pot.minerals || []).map((m) => `${m.n} ${esc(m.name)}`), pot.boosters && `${pot.boosters} booster${pot.boosters > 1 ? "s" : ""}`, pot.ember && `${pot.ember} 🔥`].filter(Boolean).join(", ") || "rien encore";
      const shaft = `<div class="mx-shaft" aria-hidden="true">${Array.from({ length: Math.max(6, d.depth + 2) }, (_, i) => `<span class="${i < d.depth ? "dug" : i === d.depth ? "here" : ""}">${i === d.depth && d.state === "run" ? "⛏️" : i + 1}</span>`).join("")}</div>`;
      const body = d.state === "idle" ? `<p>Une descente par jour. Chaque palier grossit le butin (poussières, minéraux dès le palier 4, pierre de braise au 6, boosters au 8 et au 12)… mais un éboulement fait <strong>tout perdre</strong>. Remonte à temps !</p><button type="button" class="btn" data-mx="descent-start">⛏️ Commencer la descente</button>`
        : d.state === "run" ? `${shaft}<p>Palier <strong>${d.depth}</strong> · dans ton sac : <strong>${potTxt}</strong></p><div class="md-form"><button type="button" class="btn-danger" data-mx="descent-dig">Creuser plus bas (${d.risk} % d'éboulement)</button><button type="button" class="btn" data-mx="descent-up" ${d.depth ? "" : "disabled"}>Remonter avec le butin</button></div>`
        : `<p>${d.last && d.last.collapsed ? `💥 Éboulement au palier ${d.last.depth + 1} : tout est perdu.` : d.last ? `Remonté vivant du palier ${d.last.depth}.` : "Descente du jour terminée."} Reviens demain !</p>`;
      out.push(block("descent", "⛏️", "Descente sans retour", `${body}<p class="md-meta">Ton record : palier ${d.best} · cette semaine : ${d.weekBest}</p>${d.board.length ? `<ol class="md-list mx-board">${d.board.map((b) => `<li>${esc(b.pseudo)} : palier ${b.depth}</li>`).join("")}</ol>` : ""}`));
    }
    if (x.mercenary) out.push(block("merc", "🗡️", "Contrats de mercenaire", `<p>Sur la page Compagnons, une durée de <strong>12 h</strong> apparaît (niveau 10, sans duo) : butin doublé et une pierre de braise, mais ${x.mercenary.injury} % de risque de rentrer blessé (24 h sans travailler).</p><a class="md-go" href="compagnons.html">Envoyer un mercenaire &rarr;</a>`));
    if (x.wager) {
      const w = x.wager;
      out.push(block("wager", "🎲", "Pari du survivant", w.wager
        ? (w.wager.busted ? `<p class="muted">Pari perdu : un jour sans booster ouvert. Mise de ${w.wager.stake} perdue.</p>` : w.wager.paid ? `<p>Pari tenu et payé ! 🎉</p>` : `<p>Mise : <strong>${w.wager.stake} booster${w.wager.stake > 1 ? "s" : ""}</strong> (rendue ×2 à la fin du Hard). Jours tenus : ${w.wager.days}.</p><p>${w.wager.openedToday ? "✅ Booster ouvert aujourd'hui." : "⚠️ <strong>Ouvre un booster aujourd'hui</strong> pour garder ton pari !"}</p>`)
        : w.canPledge ? `<p>Mise des jetons booster sur ton assiduité : ouvre au moins un booster <strong>chaque jour</strong> jusqu'à la fin du mode Hard et récupère le double. Un seul jour manqué et la mise est perdue. Possible jusqu'au ${new Date(w.deadline * 1000).toLocaleString("fr-FR", { weekday: "long", hour: "2-digit", minute: "2-digit" })}.</p><div class="md-form"><select id="mx-wager-stake">${Array.from({ length: w.max }, (_, i) => `<option value="${i + 1}">${i + 1} booster${i ? "s" : ""}</option>`).join("")}</select><button type="button" class="btn" data-mx="wager-pledge">Parier</button></div>`
          : `<p class="muted">Le pari se prend dans les 3 premiers jours du mode Hard.</p>`));
    }
    if (x.auction) {
      const a = x.auction;
      out.push(block("auction", "🔨", "Enchère à l'aveugle", `<div class="md-row">${mini(a.card, "🔥 Braise · Arc-en-ciel · Parfait")}<div>
        <p>Mises cachées : ${a.bidders} enchérisseur${a.bidders > 1 ? "s" : ""}. Le plus offrant l'emporte à la fin de la semaine (dans ${fmtH(a.endsAt - nowS())}) ; les autres sont remboursés.</p>
        <p>${a.mine ? `Ta mise : <strong>${a.mine} ✨</strong> (tu peux surenchérir).` : `Mise minimale : ${a.min} ✨.`}</p>
        <div class="md-form"><input type="number" id="mx-bid" min="${Math.max(a.min, a.mine + 1)}" step="10" value="${Math.max(a.min, a.mine + 50)}" aria-label="Mise en poussières" /><button type="button" class="btn" data-mx="auction-bid">${a.mine ? "Surenchérir" : "Miser"}</button></div></div></div>`));
    }
    if (x.raids) {
      const r = x.raids;
      out.push(block("raids", "🦖", "Raids sur l'enclos", `<p>${r.done ? (r.last ? esc(r.last.text) : "Le raid du jour est passé.") : `Un raptor rôde : il attaquera l'enclos vers <strong>${r.hour} h</strong>. Des dinos heureux et une mangeoire pleine le repoussent (pierre de braise), sinon il vole de la nourriture.`}</p><p class="md-meta">Raids repoussés : ${r.wins} / ${r.total}${r.wins < 3 ? ` · 3 pour le titre « Gardien de l'enclos »` : " · Gardien de l'enclos 🛡️"}</p><a class="md-go" href="jeux.html#dinos">Voir l'enclos &rarr;</a>`));
    }
    if (x.ration) {
      const r = x.ration;
      const can = r.needs.every((x2) => x2.have >= x2.n);
      out.push(block("ration", "🥫", "Ration de survie", `<p>Une ration par jour : <strong>24 h à l'abri</strong> de l'usure des doublons et des cartes maudites (jusqu'à 48 h d'avance).</p>
        <p class="md-meta">${r.needs.map((x2) => `<span class="${x2.have >= x2.n ? "" : "mx-short"}">${x2.n} ${ING[x2.key] || x2.key} (${x2.have})</span>`).join(" · ")}</p>
        ${r.until > nowS() ? `<p>🛡️ À l'abri encore ${fmtH(r.until - nowS())}.</p>` : ""}
        <button type="button" class="btn" data-mx="ration-cook" ${r.cooked || !can ? "disabled" : ""}>${r.cooked ? "Ration du jour préparée" : can ? "Préparer la ration" : "Ingrédients manquants (jardin, promenade)"}</button>`));
    }
    if (x.duel) {
      const d = x.duel;
      out.push(block("duel", "⚔️", "Duel de la semaine", d.opponent ? `<p>Ton adversaire : <strong>${esc(d.opponent)}</strong>. Le plus de points en cartes obtenues cette semaine gagne un booster et une pierre de braise (fin dans ${fmtH(d.endsAt - nowS())}).</p>
        <div class="mx-duel"><span><b>${d.me}</b>toi</span>${bar(d.me + d.them ? (d.me / (d.me + d.them)) * 100 : 50)}<span><b>${d.them}</b>${esc(d.opponent)}</span></div>
        <p class="md-meta">Points : ${d.points.map((p) => `${esc(p.name)} ${p.points}`).join(" · ")} · duels gagnés : ${d.wins}</p>` : `<p class="muted">Pas d'adversaire cette semaine (les paires se font avec les joueurs venus ces 7 derniers jours).</p>`));
    }
    if (x.amulet) {
      const a = x.amulet;
      out.push(block("amulet", "🔥", "Amulette de braise", `<div class="mx-amulet" aria-label="${a.level} pierres sur ${a.max}">${Array.from({ length: a.max }, (_, i) => `<span class="${i < a.level ? "on" : ""}">${i < a.level ? "🔥" : "◇"}</span>`).join("")}</div>
        <p>Chaque pierre sertie : +1 % qu'une carte normale sorte en <strong>Holo</strong>, <strong>pour toujours</strong> (aussi après le mode Hard). Bonus actuel : +${a.chance} %.</p>
        <p class="md-meta">Pierres de braise : ${a.stones} (descente au palier 6, raids repoussés, duels gagnés, contrats, piste Survivant)</p>
        <button type="button" class="btn" data-mx="amulet-set" ${a.stones && a.level < a.max ? "" : "disabled"}>${a.level >= a.max ? "Amulette complète" : "Sertir une pierre"}</button>`));
    }
    if (x.track) {
      out.push(block("track", "🏁", "Piste Survivant", `<ol class="mx-track">${x.track.map((t) => `<li class="${t.claimed ? "done" : t.progress >= t.goal ? "ready" : ""}"><span>${esc(t.label)}</span>${bar((t.progress / t.goal) * 100)}<small>${t.progress} / ${t.goal} · ${rewardTxt(t.reward)}</small>${t.claimed ? "<b>✅</b>" : t.progress >= t.goal ? `<button type="button" class="btn-secondary" data-mx="track-claim" data-i="${t.i}">Récupérer</button>` : ""}</li>`).join("")}</ol>`));
    }
    if (x.wanted) {
      const w = x.wanted;
      out.push(block("wanted", "🎯", "Avis de recherche", w.pseudo ? `<div class="mx-wanted"><span class="mx-poster">WANTED<b>${esc(w.pseudo)}</b></span><p>${w.robbed ? "Il a été volé cette semaine : plus de prime." : w.me ? "<strong>C'est toi !</strong> Les larcins contre toi réussissent 15 % plus souvent. Tiens la semaine sans être volé : titre « Intouchable ». Pense à assurer ou ranger tes doublons." : `Les larcins contre lui réussissent 15 % plus souvent cette semaine.`}</p></div>` : `<p class="muted">Personne n'est encore recherché : le premier du classement Hard le sera.</p>`));
    }
  }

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
    hardBlocks(st, out);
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

// Le mode Hard dans les pages du jeu (2026-12-01). Comme les vacances du Chill
// (vacation-ui.js), chaque exclusivite s'affiche la ou l'on joue deja ; la page
// « Mode du moment » ne garde que le sommaire des regles et leurs liens.
//   accueil (#survie)              bulletin de survie, trois vies, serment du jour, piste Survivant
//   ouverture                      heure de la ruee, booster de braise, pari du survivant, amulette
//   jeux : Fouille                 descente sans retour
//          Peche                   monstre des profondeurs
//          Jardin                  nuisibles
//          Cuisine                 ration de survie, banquet, denrees perissables
//          Dinos                   raids sur l'enclos, arene
//          Archeologie             sarcophage maudit
//          Promenade               col des cendres (le lieu lui-meme est dans la promenade)
//   collection : Decrafter         serment Ironman, fournaise
//                Qualite           cartes maudites, trempe
//                Classeur          nuit des voleurs (bandeau)
//   communaute : Ensemble          rempart commun
//                Classements       dernier debout, duel, avis de recherche, larcin, prime, nuit des voleurs
//                Encheres          enchere a l'aveugle
//   boutique                       contrebandier
//   coffre                         piege a voleur
//   compagnons                     garde de nuit (les contrats de mercenaire sont dans companions-v2.js)
//   profil (le sien)               carnet de survie
// Sources : POST hard-plus (hardplus.js), mode-x (modex.js, exclusivites du 29/11),
// mode-extra (modefun.js : ironman, prime, maledictions, larcin). Rien ne
// s'affiche (ni ne se charge) quand aucune regle Hard ne joue.

const HardUI = (function () {
  const esc = escHtml;
  const page = (location.pathname.split("/").pop() || "index.html").toLowerCase();
  const nowS = () => Math.floor(Date.now() / 1000);
  const fmtH = (s) => { s = Math.max(0, Math.round(s)); const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60); return d ? `${d} j ${h} h` : h ? `${h} h ${String(m).padStart(2, "0")}` : `${m} min`; };
  const FIN = { normal: "Normal", holo: "Holo", gold: "Doré", ghost: "Ghost", diamond: "Diamant", rainbow: "Arc-en-ciel" };
  const QUA = { damaged: "Usé", worn: "Abîmé", good: "Bon état", mint: "Parfait état" };
  const ING = { veg: "🥬 légumes", herb: "🌿 herbes", mush: "🍄 champignon" };
  const when = (s) => new Date(s * 1000).toLocaleString("fr-FR", { weekday: "long", hour: "2-digit", minute: "2-digit" });
  const plural = (k, w) => `${k} ${w}${k > 1 ? "s" : ""}`;
  let rules = null, hp = null, mx = null, me = null, spares = null, owned = null, users = null, busy = false;

  const block = (id, icon, title, body, cls = "") => `<section class="hard-card ${cls}" id="hard-${id}"><h3>${icon} ${title}</h3>${body}</section>`;
  const bar = (pct) => `<div class="md-progress"><span style="width:${Math.max(0, Math.min(100, pct))}%"></span></div>`;
  const img = (id) => (id ? (API.thumbUrl ? API.thumbUrl(id) : API.imageUrl(id)) : "");
  const mini = (c, sub = "", attrs = "") => (c ? `<span class="hard-mini" data-rarity="${esc(c.rarity?.key || "commune")}" ${attrs}>${c.imageId ? `<img src="${img(c.imageId)}" alt="" loading="lazy" decoding="async" />` : "🃏"}<span><strong>${esc(c.name || "?")}</strong>${c.rarity ? `<small style="color:${c.rarity.colorHex || "inherit"}">${esc(c.rarity.name || "")}</small>` : ""}${sub ? `<small>${sub}</small>` : ""}</span></span>` : "");
  const copyLabel = (c) => [fmtSerial(c.serialNumber), FIN[c.finish] || "", QUA[c.quality] || "", c.edition && typeof EDITIONS !== "undefined" && EDITIONS[c.edition] ? EDITIONS[c.edition].icon + " " + EDITIONS[c.edition].label : ""].filter(Boolean).join(" · ");
  const rewardTxt = (r) => [r.dust && `${r.dust} ✨`, r.boosters && plural(r.boosters, "booster"), r.ember && `${r.ember} 🔥`, r.title && "titre et cadre de braise"].filter(Boolean).join(" + ");
  const go = (href, label) => `<a class="md-go" href="${href}">${label} &rarr;</a>`;

  // ================================================================ blocs
  const R = {
    // ---------------------------------------------------------- accueil
    bulletin() {
      const items = [];
      const s = rules && rules.storm;
      if (s && !s.over) items.push(`<li class="${s.active ? "hot" : ""}">⛈️ ${s.active ? `<strong>Tempête</strong> : ${esc(s.label)} fermée jusqu'à ${s.to} h` : `Tempête sur ${esc(s.label)} de ${s.from} h à ${s.to} h${s.soon ? " (bientôt !)" : ""}`}</li>`);
      if (mx && mx.raids && !mx.raids.done) items.push(`<li>🦖 Raid sur l'enclos vers <strong>${mx.raids.hour} h</strong> — <a href="jeux.html#dinos">prépare tes dinos</a></li>`);
      if (hp && hp.pests && !hp.pests.squashed && !hp.pests.eaten) items.push(`<li class="${hp.pests.here ? "hot" : ""}">🐛 ${hp.pests.here ? `<strong>Un nuisible est au jardin</strong> jusqu'à ${esc(hp.pests.untilLabel || "")} — <a href="jeux.html#jardin">écrase-le</a>` : `Un nuisible rôdera au jardin à partir de ${hp.pests.hour} h (il n'arrive que si tu passes)`}</li>`);
      if (hp && hp.rush && !hp.rush.over) items.push(`<li class="${hp.rush.active ? "hot" : ""}">⏱️ ${hp.rush.active ? `<strong>Heure de la ruée</strong> : une carte de plus par booster — <a href="ouverture.html">ouvre !</a>` : `Heure de la ruée à ${hp.rush.hour} h`}</li>`);
      if (mx && mx.wager && mx.wager.wager && !mx.wager.wager.busted && !mx.wager.wager.paid && !mx.wager.wager.openedToday) items.push(`<li class="hot">🎲 Pari du survivant : <strong>ouvre un booster aujourd'hui</strong></li>`);
      if (hp && hp.thiefNight) items.push(`<li class="${hp.thiefNight.active ? "hot" : ""}">🌑 ${hp.thiefNight.active ? "<strong>Nuit des voleurs</strong> : les larcins réussissent plus souvent" : "Nuit des voleurs de 22 h à 6 h"} — <a href="coffre.html">protège tes doublons</a></li>`);
      if (hp && hp.trap && !hp.trap.until) items.push(`<li>🪤 Ton piège à voleur n'est pas armé — <a href="coffre.html">l'armer</a></li>`);
      return items.length ? block("bulletin", "📯", "Bulletin de survie", `<ul class="hard-bulletin">${items.join("")}</ul>`) : "";
    },
    lives() {
      const l = hp && hp.lives;
      if (!l) return "";
      const hearts = Array.from({ length: l.max }, (_, i) => `<span class="${i < l.lives ? "on" : ""}">${i < l.lives ? "❤️" : "🖤"}</span>`).join("");
      return block("vies", "🩸", "Trois vies", `<div class="hard-hearts" aria-label="${l.lives} vies sur ${l.max}">${hearts}</div>
        <p>${l.lives ? `Un éboulement, un raid perdu, une carte volée ou une malédiction échue coûtent une vie (une par jour au plus)${l.lostToday ? " — <strong>déjà une perdue aujourd'hui</strong>, tu es tranquille jusqu'à minuit" : ""}. Chaque vie gardée à la fin du Hard : ${plural(l.reward, "booster")}.` : "Tombé au combat : plus aucune vie pour ce mode Hard."}</p>
        ${l.lost.length ? `<p class="hard-meta">Blessures : ${l.lost.map((x) => `${x.day.split("-").reverse().slice(0, 2).join("/")} (${esc(x.why)})`).join(" · ")}</p>` : ""}
        ${l.canHeal ? `<button type="button" class="btn-secondary" data-hard="lives-heal" ${l.ember >= l.healCost ? "" : "disabled"}>❤️‍🩹 Se soigner (${l.healCost} 🔥, une fois)</button>` : ""}`);
    },
    oath() {
      const o = hp && hp.oath;
      if (!o) return "";
      const c = o.current;
      const body = c ? `<p>${c.icon} <strong>${esc(c.label)}</strong> — mise ${c.stake} ✨, gain ${Math.round(c.stake * o.mult)} ✨.</p>${bar((c.progress / c.goal) * 100)}<p class="hard-meta">${c.progress} / ${c.goal}${c.claimed ? " · ✅ tenu" : " · avant minuit"}</p>${!c.claimed && c.progress >= c.goal ? `<button type="button" class="btn" data-hard="oath-claim">Récupérer ${Math.round(c.stake * o.mult)} ✨</button>` : ""}`
        : `<p>Jure d'accomplir un de ces exploits avant minuit : mise ${o.stake} ✨, récupère-en ${Math.round(o.stake * o.mult)} si tu tiens parole.</p><div class="hard-row">${o.offers.map((x) => `<button type="button" class="btn-secondary" data-hard="oath-take" data-key="${esc(x.key)}">${x.icon} ${esc(x.label)}</button>`).join("")}</div>`;
      return block("serment", "📜", "Serment du jour", body);
    },
    track() {
      const tr = mx && mx.track;
      if (!tr) return "";
      const done = tr.filter((t) => t.claimed).length, ready = tr.filter((t) => !t.claimed && t.progress >= t.goal).length;
      return block("piste", "🏁", "Piste Survivant", `<details class="hard-details" ${ready ? "open" : ""}><summary>${done} / ${tr.length} défis récupérés${ready ? ` · <strong>${ready} à récupérer</strong>` : ""}</summary><ol class="mx-track">${tr.map((t) => `<li class="${t.claimed ? "done" : t.progress >= t.goal ? "ready" : ""}"><span>${esc(t.label)}</span>${bar((t.progress / t.goal) * 100)}<small>${t.progress} / ${t.goal} · ${rewardTxt(t.reward)}</small>${t.claimed ? "<b>✅</b>" : t.progress >= t.goal ? `<button type="button" class="btn-secondary" data-mx="track-claim" data-i="${t.i}">Récupérer</button>` : ""}</li>`).join("")}</ol></details>`);
    },
    // ---------------------------------------------------------- ouverture
    rush() {
      const r = hp && hp.rush;
      if (!r || r.over) return "";
      return block("ruee", "⏱️", "Heure de la ruée", r.active ? `<p class="hard-hot"><strong>C'est maintenant !</strong> Chaque booster ouvert avant ${r.hour + 1} h donne une carte de plus (${r.used} / ${r.max} aujourd'hui).</p>` : `<p>Aujourd'hui à <strong>${r.hour} h</strong> : une carte de plus par booster ouvert pendant une heure.${r.soon ? " C'est dans moins d'une heure !" : ""}</p>`, r.active ? "is-hot" : "");
    },
    emberPack() {
      const e = hp && hp.emberPack;
      if (!e) return "";
      const can = e.boosters >= 1 && e.ember >= e.stones;
      return block("braise", "🔥", "Booster de braise", `<p>1 jeton booster + ${plural(e.stones, "pierre")} de braise : <strong>3 cartes rares ou mieux</strong>, chacune avec ${Math.round(e.edition * 100)} % de chance de sortir en édition Braise.</p>
        <p class="hard-meta">Tu as ${plural(e.ember, "pierre")} de braise et ${plural(e.boosters, "jeton")}.</p>
        <button type="button" class="btn" data-hard="ember-pack" ${can ? "" : "disabled"}>🔥 Ouvrir un booster de braise</button><div class="hard-row hard-result" id="hard-ember-result"></div>`);
    },
    wager() {
      const w = mx && mx.wager;
      if (!w) return "";
      return block("pari", "🎲", "Pari du survivant", w.wager
        ? (w.wager.busted ? `<p class="muted">Pari perdu : un jour sans booster ouvert. Mise de ${w.wager.stake} perdue.</p>` : w.wager.paid ? `<p>Pari tenu et payé ! 🎉</p>` : `<p>Mise : <strong>${plural(w.wager.stake, "booster")}</strong> (rendue ×2 à la fin du Hard). Jours tenus : ${w.wager.days}.</p><p>${w.wager.openedToday ? "✅ Booster ouvert aujourd'hui." : "⚠️ <strong>Ouvre un booster aujourd'hui</strong> pour garder ton pari !"}</p>`)
        : w.canPledge ? `<p>Mise des jetons sur ton assiduité : ouvre au moins un booster <strong>chaque jour</strong> jusqu'à la fin du Hard et récupère le double. Un seul jour manqué et la mise est perdue. Possible jusqu'au ${when(w.deadline)}.</p><div class="hard-form"><select id="hard-wager-stake">${Array.from({ length: w.max }, (_, i) => `<option value="${i + 1}">${plural(i + 1, "booster")}</option>`).join("")}</select><button type="button" class="btn" data-mx="wager-pledge">Parier</button></div>`
          : `<p class="muted">Le pari se prend dans les 3 premiers jours du mode Hard.</p>`);
    },
    amulet() {
      const a = mx && mx.amulet;
      if (!a) return "";
      return block("amulette", "🔥", "Amulette de braise", `<div class="mx-amulet" aria-label="${a.level} pierres sur ${a.max}">${Array.from({ length: a.max }, (_, i) => `<span class="${i < a.level ? "on" : ""}">${i < a.level ? "🔥" : "◇"}</span>`).join("")}</div>
        <p>Chaque pierre sertie : +1 % qu'une carte normale sorte en <strong>Holo</strong> à l'ouverture, <strong>pour toujours</strong>. Bonus actuel : +${a.chance} %.</p>
        <p class="hard-meta">Pierres de braise : ${a.stones}</p>
        <button type="button" class="btn-secondary" data-mx="amulet-set" ${a.stones && a.level < a.max ? "" : "disabled"}>${a.level >= a.max ? "Amulette complète" : "Sertir une pierre"}</button>`);
    },
    // ---------------------------------------------------------- jeux
    descent() {
      const d = mx && mx.descent;
      if (!d) return "";
      const pot = d.pot || {};
      const potTxt = [pot.dust && `${pot.dust} ✨`, ...(pot.minerals || []).map((m) => `${m.n} ${esc(m.name)}`), pot.boosters && plural(pot.boosters, "booster"), pot.ember && `${pot.ember} 🔥`].filter(Boolean).join(", ") || "rien encore";
      const shaft = `<div class="mx-shaft" aria-hidden="true">${Array.from({ length: Math.max(6, d.depth + 2) }, (_, i) => `<span class="${i < d.depth ? "dug" : i === d.depth ? "here" : ""}">${i === d.depth && d.state === "run" ? "⛏️" : i + 1}</span>`).join("")}</div>`;
      const body = d.state === "idle" ? `<p>Une descente par jour : chaque palier grossit le butin (minéraux dès le palier 4, pierre de braise au 6, boosters au 8 et au 12)… mais un éboulement fait <strong>tout perdre</strong> (et coûte une vie). Remonte à temps !</p><button type="button" class="btn" data-mx="descent-start">⛏️ Commencer la descente</button>`
        : d.state === "run" ? `${shaft}<p>Palier <strong>${d.depth}</strong> · dans ton sac : <strong>${potTxt}</strong></p><div class="hard-form"><button type="button" class="btn-danger" data-mx="descent-dig">Creuser plus bas (${d.risk} % d'éboulement)</button><button type="button" class="btn" data-mx="descent-up" ${d.depth ? "" : "disabled"}>Remonter avec le butin</button></div>`
          : `<p>${d.last && d.last.collapsed ? `💥 Éboulement au palier ${d.last.depth + 1} : tout est perdu.` : d.last ? `Remonté vivant du palier ${d.last.depth}.` : "Descente du jour terminée."} Reviens demain !</p>`;
      return block("descente", "⛏️", "Descente sans retour", `${body}<p class="hard-meta">Ton record : palier ${d.best} · cette semaine : ${d.weekBest}</p>${d.board.length ? `<ol class="hard-list">${d.board.map((b) => `<li>${esc(b.pseudo)} : palier ${b.depth}</li>`).join("")}</ol>` : ""}`);
    },
    monster() {
      const m = hp && hp.monster;
      if (!m) return "";
      const lane = `<div class="hard-lane" aria-hidden="true">${Array.from({ length: m.escape + 1 }, (_, i) => `<span class="${i === m.dist ? "here" : ""}">${i === 0 ? "🎣" : i === m.dist ? "🐙" : "·"}</span>`).join("")}</div>`;
      const body = m.state === "idle" ? `<p>Quelque chose d'énorme rôde au fond. Mise ${m.worms} vers et tente de le remonter : <strong>tire</strong> pour le rapprocher (la tension monte), <strong>donne du mou</strong> pour soulager la ligne (il peut reprendre du fil). Ligne cassée à 100 % de tension, évasion au-delà de ${m.escape} m.</p><button type="button" class="btn" data-hard="monster-start" ${m.have >= m.worms ? "" : "disabled"}>🐙 Lancer la grosse ligne (${m.worms} 🪱)</button>`
        : m.state === "run" ? `${lane}<p>Distance : <strong>${m.dist} m</strong> · tension</p><div class="hard-tension" style="--t:${m.tension}%"><span></span></div><div class="hard-form"><button type="button" class="btn-danger" data-hard="monster-reel">💪 Tirer</button><button type="button" class="btn-secondary" data-hard="monster-slack">🪢 Donner du mou</button></div>`
          : m.state === "won" && m.last ? `<p>🏆 Remonté : <strong>${m.last.kg} kg</strong> ! +${m.last.dust} ✨, une pierre de braise${m.last.booster ? " et un booster" : ""}. Reviens demain.</p>` : `<p class="muted">${esc((m.last && m.last.text) || "Fini pour aujourd'hui.")} Reviens demain.</p>`;
      return block("monstre", "🐙", "Monstre des profondeurs", `${body}${m.best ? `<p class="hard-meta">Ton record : ${m.best} kg</p>` : ""}`);
    },
    pests() {
      const p = hp && hp.pests;
      if (!p) return "";
      return block("nuisibles", "🐛", "Nuisibles du jardin", p.squashed ? `<p>Écrasé ! Le jardin est tranquille jusqu'à demain.</p>`
        : p.eaten ? `<p class="muted">Trop tard : il a mangé ${Object.entries(p.eaten).map(([k, v]) => `${v} ${esc(k)}`).join(", ") || "rien (garde-manger vide)"}. Demain, guette-le !</p>`
          : p.here ? `<p class="hard-hot"><strong>${p.beast.icon} ${esc(p.beast.label[0].toUpperCase() + p.beast.label.slice(1))}</strong> grignote tes plants ! À écraser avant ${esc(p.untilLabel || "")}.</p><button type="button" class="hard-pest" data-hard="pest-squash" aria-label="Écraser le nuisible">${p.beast.icon}</button><p class="hard-meta">Récompense : +${p.dust} ✨, 2 légumes et une herbe.</p>`
            : `<p>À partir de <strong>${p.hour} h</strong>, un nuisible arrive au jardin à ta première visite : tu as alors 2 h pour l'écraser, sinon il dévore une partie du garde-manger. Si tu ne passes pas de la journée, il ne vient pas.</p>`, p.here ? "is-hot" : "");
    },
    kitchen() {
      const out = [];
      const r = mx && mx.ration;
      if (r) {
        const can = r.needs.every((x) => x.have >= x.n);
        out.push(block("ration", "🥫", "Ration de survie", `<p>Une ration par jour : <strong>24 h à l'abri</strong> de l'usure des doublons et des cartes maudites (jusqu'à 48 h d'avance).</p>
          <p class="hard-meta">${r.needs.map((x) => `<span class="${x.have >= x.n ? "" : "mx-short"}">${x.n} ${ING[x.key] || x.key} (${x.have})</span>`).join(" · ")}</p>
          ${r.until > nowS() ? `<p>🛡️ À l'abri encore ${fmtH(r.until - nowS())}.</p>` : ""}
          <button type="button" class="btn" data-mx="ration-cook" ${r.cooked || !can ? "disabled" : ""}>${r.cooked ? "Ration du jour préparée" : can ? "Préparer la ration" : "Ingrédients manquants"}</button>`));
      }
      const b = hp && hp.banquet;
      if (b) {
        const can = b.needs.every((x) => x.have >= x.n);
        out.push(block("banquet", "🍗", "Banquet du survivant", b.done ? `<p>Banquet servi cette semaine. Le prochain lundi !</p>` : `<p>Une grande tablée par semaine : ${rewardTxt(b.reward)}.</p>
          <p class="hard-meta">${b.needs.map((x) => `<span class="${x.have >= x.n ? "" : "mx-short"}">${x.icon} ${x.n} ${esc(x.label.toLowerCase())} (${x.have})</span>`).join(" · ")}</p>
          <button type="button" class="btn" data-hard="banquet-cook" ${can ? "" : "disabled"}>${can ? "Servir le banquet" : "Ingrédients manquants"}</button>`));
      }
      if (hp && hp.perish) out.push(block("denrees", "🧂", "Denrées périssables", `<p>Chaque jour, au-delà de <strong>${hp.perish.cap}</strong> par sorte, ${hp.perish.rate} % du surplus du garde-manger s'abîme. Cuisine tes réserves !</p>`, "is-small"));
      return out.join("");
    },
    dinos() {
      const out = [];
      const r = mx && mx.raids;
      if (r) out.push(block("raids", "🦖", "Raids sur l'enclos", `<p>${r.done ? (r.last ? esc(r.last.text) : "Le raid du jour est passé.") : `Un raptor rôde : il attaquera vers <strong>${r.hour} h</strong>. Des dinos heureux et une mangeoire pleine le repoussent (pierre de braise), sinon il vole de la nourriture et tu perds une vie.`}</p><p class="hard-meta">Raids repoussés : ${r.wins} / ${r.total}${r.wins < 3 ? " · 3 pour le titre « Gardien de l'enclos »" : " · Gardien de l'enclos 🛡️"}</p>`));
      const a = hp && hp.arena;
      if (a) out.push(block("arene", "🏟️", "Arène des dinos", a.done && a.last ? `<p>${a.last.win ? "🏆" : "🩹"} ${esc(a.last.text)}</p><p class="hard-meta">Victoires : ${a.wins} / ${a.total}. Prochain combat demain.</p>`
        : !a.alive ? `<p class="muted">Il te faut au moins un dino vivant pour entrer dans l'arène.</p>`
          : `<p>Un combat par jour contre l'enclos d'un autre joueur, au hasard. Bonheur moyen de tes dinos : <strong>${a.happy}</strong> (${plural(a.alive, "dino")}). Victoire : +${a.dust} ✨ et une pierre de braise ; défaite : -${a.loss} ✨ de soins.</p><button type="button" class="btn" data-hard="arena-fight">🏟️ Entrer dans l'arène</button><p class="hard-meta">Victoires : ${a.wins} / ${a.total}</p>`));
      return out.join("");
    },
    sarcophagus() {
      const s = hp && hp.sarcophagus;
      return s ? block("sarcophage", "⚱️", "Sarcophage maudit", s.done ? `<p class="muted">Le sarcophage du jour est ouvert. Un autre t'attend demain…</p>` : `<p>Une clé pour forcer le sarcophage : ${s.chance} % de trésor (poussières, minéral, peut-être une pierre de braise), sinon une malédiction tombe sur un de tes doublons (à purifier sous 48 h dans Collection &gt; Qualité).</p><button type="button" class="btn" data-hard="sarco-open" ${s.keys ? "" : "disabled"}>⚱️ Forcer le sarcophage (1 🔑, tu en as ${s.keys})</button>`) : "";
    },
    ash() {
      return hp && hp.ashTrail ? block("cendres", "🌋", "Col des cendres", `<p>Nouveau lieu de promenade pendant le Hard : minéraux, vers blancs, poussières et parfois une <strong>pierre de braise</strong>. Poivre y est comme chez lui.</p>`, "is-small") : "";
    },
    // ---------------------------------------------------------- collection
    ironman() {
      const i = me && me.ironman;
      if (!i) return "";
      return block("ironman", "🛡️", "Serment Ironman", i.pledged
        ? `<p><strong>Serment en cours</strong> : aucun décraft jusqu'à la fin du mode Hard. À la clé : 5 boosters, le titre « Ironman 🛡️ » et le Cadre d'acier.</p><button type="button" class="btn-ghost" data-me="ironman-abandon">Renoncer au serment</button>`
        : i.canPledge ? `<p>Jure de ne <strong>rien décrafter</strong> de toute la période Hard. Possible jusqu'au ${when(i.deadline)}.</p><button type="button" class="btn" data-me="ironman-pledge">Prêter serment</button>`
          : i.broken ? `<p class="muted">Serment rompu pour cette période.</p>` : `<p class="muted">Le serment se prête dans les 48 premières heures du mode Hard.</p>`);
    },
    furnace() {
      const f = hp && hp.furnace;
      if (!f) return "";
      const ironman = me && me.ironman && me.ironman.pledged;
      return block("fournaise", "⚒️", "Fournaise", `<p>Jette un doublon au feu : ${f.chance} % de chance qu'il en ressorte une carte de la <strong>rareté au-dessus</strong>, sinon il part en cendres. ${f.used} / ${f.max} aujourd'hui.${ironman ? " (Ça ne rompt pas ton serment Ironman : ce n'est pas un décraft.)" : ""}</p>
        ${f.used < f.max ? `<div class="hard-form"><select id="hard-furnace-select"><option value="">Chargement…</option></select><button type="button" class="btn-danger" id="hard-furnace-btn">⚒️ Au feu</button></div>` : ""}`);
    },
    cursed() {
      const list = me && me.cursed;
      if (!list) return "";
      return block("maudites", "🕯️", "Cartes maudites", list.length
        ? `<p>Purifie-les avant la fin du délai, sinon elles perdent un cran d'état (et tu perds une vie).</p>${list.length > 1 ? `<p><button type="button" class="btn" data-me="purify-all">🕯️ Tout purifier (${list.length} cartes, ${list.reduce((s, c) => s + c.cost, 0)} ✨)</button></p>` : ""}<ul class="hard-cursed">${list.map((c) => `<li>${mini(c.card, esc(copyLabel(c)))}<span class="hard-meta">${c.until > nowS() ? `encore ${fmtH(c.until - nowS())}` : "échue"}</span><button type="button" class="btn-secondary" data-me="purify" data-pull="${c.pullId}">Purifier (${c.cost} ✨)</button></li>`).join("")}</ul>`
        : `<p class="muted">Aucune carte maudite. 5 % des cartes tirées en mode Hard le sont.</p>`);
    },
    temper() {
      const t = hp && hp.temper;
      if (!t) return "";
      return block("trempe", "🗡️", "Trempe", t.done ? `<p class="muted">Une trempe par jour : la forge refroidit jusqu'à demain.</p>` : `<p>${t.cost} ✨ : ${t.chance} % de chance que la carte gagne un cran d'état et devienne <strong>trempée</strong> (elle ne s'use plus jamais), sinon elle se fend et en perd un.</p>
        <div class="hard-form"><select id="hard-temper-select"><option value="">Chargement…</option></select><button type="button" class="btn" id="hard-temper-btn" ${t.canAfford === false ? `disabled title="Il te faut ${t.cost} ✨"` : ""}>🗡️ Tremper${t.canAfford === false ? ` (il te faut ${t.cost} ✨)` : ""}</button></div>`);
    },
    night(short) {
      const n = hp && hp.thiefNight;
      if (!n) return "";
      if (short) return n.active ? `<div class="hard-banner">🌑 <strong>Nuit des voleurs</strong> jusqu'à 6 h : larcins +${n.bonus} % contre tout le monde. Assure, range au coffre ou étoile tes doublons précieux. <a href="coffre.html">Piège à voleur</a></div>` : "";
      return block("nuit", "🌑", "Nuit des voleurs", `<p>${n.active ? "<strong>C'est la nuit !</strong> " : ""}De 22 h à 6 h, les larcins réussissent ${n.bonus} % plus souvent et rapportent ${n.dust} ✨ de plus au voleur.</p>`, n.active ? "is-hot" : "is-small");
    },
    // ---------------------------------------------------------- communaute
    rampart() {
      const r = hp && hp.rampart;
      if (!r) return "";
      return block("rempart", "🏰", "Rempart commun", `<p>La horde attaque dans <strong>${fmtH(r.attackAt - nowS())}</strong>. Rempart tenu : ${plural(r.reward, "booster")} et une pierre de braise pour chaque défenseur. Percé : le village est pillé (les absents perdent des poussières, les défenseurs récupèrent un quart de leurs dons).</p>
        ${bar((r.total / r.goal) * 100)}<p class="hard-meta">${r.total} / ${r.goal} points · ${plural(r.defenders, "défenseur")} · toi : ${r.mine}${r.top.length ? ` · ${r.top.map((x) => `${esc(x.pseudo)} ${x.points}`).join(", ")}` : ""}</p>
        <div class="hard-form"><input type="number" id="hard-rampart-dust" min="0" step="10" value="${Math.min(100, r.dust)}" aria-label="Poussières à donner" /> ✨ <input type="number" id="hard-rampart-ember" min="0" max="${r.ember}" value="0" aria-label="Pierres de braise à donner" /> 🔥 <small>(${r.emberPoints} points chacune)</small><button type="button" class="btn" id="hard-rampart-btn">🏰 Renforcer</button></div>`);
    },
    last() {
      const l = hp && hp.last;
      if (!l) return "";
      const list = l.players.length ? `<ul class="hard-players">${l.players.map((p) => `<li class="${p.out ? "out" : ""} ${p.me ? "me" : ""}">${p.out ? "💀" : "🧍"} ${esc(p.pseudo)}</li>`).join("")}</ul>` : "";
      const body = l.joined ? (l.out ? `<p class="muted">Éliminé le ${l.out.split("-").reverse().slice(0, 2).join("/")}. Revanche la semaine prochaine !</p>` : `<p>${l.eliminating ? `Tu tiens encore debout ! Aujourd'hui, ton score : <strong>${l.todayScore}</strong> point${l.todayScore > 1 ? "s" : ""} (cartes obtenues : 1, 2, 4… selon la rareté). Le plus faible du jour sort à minuit.` : "Inscrit ! Les éliminations commencent mercredi."}</p>`)
        : l.open ? `<p>Inscription jusqu'au ${when(l.closesAt)} : ${l.entry} ✨. Du mercredi au dimanche, celui qui obtient le moins de points en cartes dans la journée est éliminé à minuit ; les survivants se partagent la cagnotte (${l.pot} ✨ pour l'instant) et une pierre de braise.</p><button type="button" class="btn" data-hard="last-join">👑 S'inscrire (${l.entry} ✨)</button>`
          : `<p class="muted">Inscriptions closes : le tournoi est en cours. La prochaine édition ouvre lundi.</p>`;
      return block("dernier", "👑", "Dernier debout", `${body}<p class="hard-meta">${l.alive} debout sur ${l.players.length} · cagnotte ${l.pot} ✨</p>${list}`);
    },
    duel() {
      const d = mx && mx.duel;
      if (!d) return "";
      return block("duel", "⚔️", "Duel de la semaine", d.opponent ? `<p>Ton adversaire : <strong>${esc(d.opponent)}</strong>. Le plus de points en cartes obtenues cette semaine gagne un booster et une pierre de braise (fin dans ${fmtH(d.endsAt - nowS())}).</p>
        <div class="mx-duel"><span><b>${d.me}</b>toi</span>${bar(d.me + d.them ? (d.me / (d.me + d.them)) * 100 : 50)}<span><b>${d.them}</b>${esc(d.opponent)}</span></div>
        <p class="hard-meta">Points : ${d.points.map((p) => `${esc(p.name)} ${p.points}`).join(" · ")} · duels gagnés : ${d.wins}</p>` : `<p class="muted">Pas d'adversaire cette semaine (les paires se font avec les joueurs venus ces 7 derniers jours).</p>`);
    },
    wanted() {
      const w = mx && mx.wanted;
      if (!w) return "";
      return block("recherche", "🎯", "Avis de recherche", w.pseudo ? `<div class="mx-wanted"><span class="mx-poster">WANTED<b>${esc(w.pseudo)}</b></span><p>${w.robbed ? "Volé cette semaine : plus de prime." : w.me ? "<strong>C'est toi !</strong> Les larcins contre toi réussissent 15 % plus souvent. Tiens la semaine sans être volé : titre « Intouchable »." : "Les larcins contre lui réussissent 15 % plus souvent cette semaine."}</p></div>` : `<p class="muted">Personne n'est encore recherché : le premier du classement Hard le sera.</p>`);
    },
    theft() {
      const t = me && me.theft;
      if (!t) return "";
      return block("larcin", "🦹", "Larcin", `<p>Une clé pour tenter de voler un doublon à un joueur (${Math.round(t.chance * 100)} % de réussite, plus la nuit, moins contre un joueur gardé). Les cartes assurées, au coffre, ★ ou en édition sont intouchables, et un piège peut te coûter une amende. Tentatives aujourd'hui : ${t.tries} / ${t.max} · clés : ${t.keys}.</p>
        <div class="hard-form"><input type="text" id="hard-theft-target" list="hard-theft-users" placeholder="Pseudo de la cible" autocomplete="off" /><datalist id="hard-theft-users"></datalist><button type="button" class="btn-danger" id="hard-theft-btn" ${t.tries >= t.max || t.keys < 1 ? "disabled" : ""}>🔑 Tenter</button></div>`);
    },
    bounty() {
      const b = me && me.bounty;
      if (!b) return "";
      return block("prime", "💰", "Prime de chasse", b.card ? `<div class="hard-row">${mini(b.card, b.winner ? `remportée par ${esc(b.winner)}` : "recherchée")}<div>
        <p>${b.winner ? `Remportée par <strong>${esc(b.winner)}</strong>. Une nouvelle arrive bientôt.` : `Le premier qui livre un exemplaire gagne <strong>${b.reward.boosters} boosters + ${b.reward.dust} ✨</strong>. Fin : ${when(b.until)}.`}</p>
        ${!b.winner && b.copies.length ? `<div class="hard-form"><select id="hard-bounty-select">${b.copies.map((c) => `<option value="${c.pullId}">${esc(copyLabel(c))}</option>`).join("")}</select><button type="button" class="btn" id="hard-bounty-btn">Livrer</button></div>` : !b.winner ? `<p class="muted">Tu n'en as aucun exemplaire livrable.</p>` : ""}</div></div>` : `<p class="muted">Aucune prime pour l'instant.</p>`);
    },
    auction() {
      const a = mx && mx.auction;
      if (!a) return "";
      return block("enchere", "🔨", "Enchère à l'aveugle", `<div class="hard-row">${mini(a.card, "🔥 Braise · Arc-en-ciel · Parfait")}<div>
        <p>Mises cachées : ${plural(a.bidders, "enchérisseur")}. Le plus offrant l'emporte à la fin de la semaine (dans ${fmtH(a.endsAt - nowS())}) ; les autres sont remboursés.</p>
        <p>${a.mine ? `Ta mise : <strong>${a.mine} ✨</strong> (tu peux surenchérir).` : `Mise minimale : ${a.min} ✨.`}</p>
        <div class="hard-form"><input type="number" id="hard-bid" min="${Math.max(a.min, a.mine + 1)}" step="10" value="${Math.max(a.min, a.mine + 50)}" aria-label="Mise en poussières" /><button type="button" class="btn" data-mx="auction-bid">${a.mine ? "Surenchérir" : "Miser"}</button></div></div></div>`);
    },
    // ---------------------------------------------------------- boutique, coffre, compagnons, profil
    smuggler() {
      const s = hp && hp.smuggler;
      if (!s) return "";
      return block("contrebande", "🕶️", "Le contrebandier", `<p>Psst… Trois affaires aujourd'hui, une fois chacune. Bon prix, mais ${s.risk} % de risque que la marchandise soit <strong>saisie</strong> (le paiement est perdu).</p>
        <div class="hard-offers">${s.offers.map((o) => `<div class="hard-offer"><strong>${esc(o.label)}</strong><span class="hard-meta">${o.price.map((p) => `${p.n} ${p.icon}`).join(" + ")}</span>${o.bought ? '<span class="hard-meta">déjà traité</span>' : `<button type="button" class="btn-secondary" data-hard="smuggler-buy" data-key="${esc(o.key)}" ${o.afford ? "" : "disabled"}>Marché conclu</button>`}</div>`).join("")}</div>`);
    },
    trap() {
      const t = hp && hp.trap;
      if (!t) return "";
      return block("piege", "🪤", "Piège à voleur", t.until ? `<p>🪤 <strong>Piège armé</strong> encore ${fmtH(t.until - nowS())} : le prochain larcin contre toi échouera et le voleur te paiera ${t.fine} ✨.</p>`
        : `<p>Une pierre de braise arme un piège pour ${t.days} jours : le prochain larcin contre toi échoue et le voleur te paie une amende (${t.fine} ✨ au plus).</p><button type="button" class="btn" data-hard="trap-arm" ${t.ember >= t.cost ? "" : "disabled"}>🪤 Armer le piège (${t.cost} 🔥, tu en as ${t.ember})</button>`);
    },
    guard() {
      const g = hp && hp.guard;
      if (!g) return "";
      return block("garde", "🐕", "Garde de nuit", g.guard ? `<p>${g.guard.icon} <strong>${esc(g.guard.label)}</strong> veille sur ta collection encore ${fmtH(g.guard.until - nowS())} : les larcins contre toi réussissent ${g.malus} % moins souvent.</p>`
        : g.usedToday ? `<p class="muted">La relève de la garde se fait demain.</p>`
          : g.pets.length ? `<p>Choisis un compagnon pour veiller 24 h sur ta collection : larcins contre toi -${g.malus} %.</p><div class="hard-row">${g.pets.map((p) => `<button type="button" class="btn-secondary" data-hard="guard-set" data-pet="${esc(p.pet)}" ${p.away ? "disabled" : ""}>${p.icon} ${esc(p.label)}${p.away ? " (en mission)" : ""}</button>`).join("")}</div>` : `<p class="muted">Il te faut un compagnon pour monter la garde.</p>`);
    },
    scars() {
      const s = hp && hp.scars;
      if (!s) return "";
      return block("carnet", "🪦", "Carnet de survie", `<p>Tes exploits du mode Hard : <strong>${s.total}</strong> point${s.total > 1 ? "s" : ""} d'exploit (le record de descente compte un point tous les 3 paliers).</p>
        <ul class="hard-feats">${s.list.map((x) => `<li class="${x.n ? "" : "muted"}"><span aria-hidden="true">${x.icon}</span> ${esc(x.label)} <b>${x.n}</b></li>`).join("")}</ul>
        <div class="hard-row">${s.tiers.map((t) => t.claimed ? `<span class="hard-tier done">✅ ${esc(t.label)}</span>` : t.ready ? `<button type="button" class="btn" data-hard="scars-claim" data-i="${t.i}">Titre « ${esc(t.label)} »</button>` : `<span class="hard-tier">🔒 ${esc(t.label)} <small>(${s.total} / ${t.need})</small></span>`).join("")}</div>`);
    }
  };
  Object.keys(R).forEach((k) => { const f = R[k]; R[k] = (...a) => f(...a) || ""; });

  // ================================================================ placement
  function zone(id, anchorSel, where, html) {
    document.getElementById(id)?.remove();
    const anchor = document.querySelector(anchorSel);
    if (!anchor || !html || !html.trim()) return;
    anchor.insertAdjacentHTML(where, `<div id="${id}" class="hard-zone">${html}</div>`);
  }
  const ownProfile = () => { const p = new URLSearchParams(location.search).get("pseudo"); return !p || (Session.pseudo && p.toLowerCase() === String(Session.pseudo).toLowerCase()); };
  function render() {
    if (page === "index.html" || page === "") zone("survie", "#today-panel", "afterend", R.bulletin() + R.lives() + R.oath() + R.track());
    if (page === "ouverture.html") zone("hard-open", "#rarity-pity-strip", "afterend", R.rush() + R.emberPack() + R.wager() + R.amulet());
    if (page === "jeux.html") {
      zone("hard-zone-dig", "#dig-pane", "beforeend", R.descent());
      zone("hard-zone-fish", "#fish-pane", "beforeend", R.monster());
      zone("hard-zone-garden", "#garden-pane", "beforeend", R.pests());
      zone("hard-zone-cook", "#cook-pane", "beforeend", R.kitchen());
      zone("hard-zone-dino", "#dino-pane", "beforeend", R.dinos());
      zone("hard-zone-archeo", "#archeo-pane", "beforeend", R.sarcophagus());
      zone("hard-zone-walk", "#walk-pane", "beforeend", R.ash());
    }
    if (page === "collection.html") {
      zone("hard-zone-decraft", "#pane-disenchant", "afterbegin", R.ironman() + R.furnace());
      zone("hard-zone-quality", "#pane-quality", "afterbegin", R.cursed() + R.temper());
      zone("hard-zone-binder", "#pane-binder", "afterbegin", R.night(true));
    }
    if (page === "communaute.html") {
      zone("hard-zone-together", "#together-pane", "beforeend", R.rampart());
      zone("hard-zone-skills", "#skills-pane", "beforeend", R.last() + R.duel() + R.wanted() + R.theft() + R.bounty() + R.night());
      zone("hard-zone-auctions", "#auctions-pane", "beforeend", R.auction());
    }
    if (page === "boutique.html") zone("hard-zone-shop", "#shop-zone", "afterbegin", R.smuggler());
    if (page === "coffre.html") zone("hard-zone-vault", "#vault-view", "afterbegin", R.night(true) + R.trap());
    if (page === "compagnons.html") zone("hard-zone-pets", "#cp-root", "beforebegin", R.guard());
    if (page === "profile.html" && ownProfile()) zone("survie", "#profile-zone", "beforeend", R.scars());
    fillForms();
    const h = location.hash.slice(1);
    if (h && !render.scrolled) { const el = document.getElementById(h); if (el && el.classList.contains("hard-zone")) { render.scrolled = true; el.scrollIntoView({ block: "start" }); } }
  }

  // Doublons libres (fournaise) et exemplaires (trempe) : au premier besoin.
  async function ensureOwned() {
    if (owned) return owned;
    const c = await API.getCollection(Session.userId);
    const byId = new Map((c.cards || []).map((x) => [x.cardId, x]));
    const ed = c.editionPulls || {};
    owned = (c.owned || []).flatMap((o) => (o.copies || []).map((cp, i) => ({ ...cp, edition: ed[cp.pullId] || "", card: byId.get(o.cardId), copies: (o.copies || []).length, rank: i }))).filter((x) => x.card);
    spares = owned.filter((x) => x.copies >= 2 && !x.edition && x.serialNumber !== 1 && !x.inVault && !x.insured && !x.starred).filter((x, i, a) => a.findIndex((y) => y.card.cardId === x.card.cardId) !== i || x.rank > 0);
    return owned;
  }
  async function fillForms() {
    const f = document.getElementById("hard-furnace-select"), t = document.getElementById("hard-temper-select");
    if (f || t) {
      await ensureOwned().catch(() => []);
      const sort = (a, b) => (a.card.rarity?.sortOrder || 0) - (b.card.rarity?.sortOrder || 0);
      if (f) f.innerHTML = spares && spares.length ? [...spares].sort(sort).map((x) => `<option value="${x.pullId}">${esc(x.card.name)} · ${esc(x.card.rarity?.name || "")} ${fmtSerial(x.serialNumber)}</option>`).join("") : '<option value="">Aucun doublon libre</option>';
      if (t) { const list = (owned || []).filter((x) => !x.tempered).sort((a, b) => -sort(a, b)); t.innerHTML = list.length ? list.map((x) => `<option value="${x.pullId}">${esc(x.card.name)} · ${QUA[x.quality] || ""} ${fmtSerial(x.serialNumber)}</option>`).join("") : '<option value="">Aucune carte à tremper</option>'; }
    }
    const dl = document.getElementById("hard-theft-users");
    if (dl) {
      if (!users) users = (await API.listUsers().catch(() => ({ users: [] }))).users || [];
      dl.innerHTML = users.filter((u) => String(u.userId) !== String(Session.userId)).map((u) => `<option value="${esc(u.pseudo)}"></option>`).join("");
    }
  }

  // ================================================================ donnees
  const NEEDS_MX = ["index.html", "", "ouverture.html", "jeux.html", "communaute.html"];
  const NEEDS_ME = ["collection.html", "communaute.html"];
  async function load() {
    if (!Session.isLoggedIn()) return;
    rules = await API.modeRules().catch(() => null);
    const on = (rules && rules.on) || [];
    const hard = on.some((k) => k.startsWith("hard."));
    // Hors Hard : seuls le carnet de survie (titres a recuperer) et l'amulette restent.
    if (!hard && page !== "profile.html" && page !== "ouverture.html") return;
    [hp, mx, me] = await Promise.all([
      API.hardPlus(Session.userId).catch(() => null),
      NEEDS_MX.includes(page) ? API.modeX(Session.userId).catch(() => null) : Promise.resolve(null),
      hard && NEEDS_ME.includes(page) ? API.modeExtra(Session.userId).catch(() => null) : Promise.resolve(null)
    ]);
    (hp && hp.notes || []).forEach((n) => Toast.info(`${n.icon} ${esc(n.text)}`));
    render();
  }

  const DONE = {
    "lives-heal": () => "❤️‍🩹 Une vie de retour !",
    "oath-take": () => "📜 Serment prêté. Tiens parole avant minuit !",
    "oath-claim": (r) => `📜 Parole tenue : +${r.gain} ✨ !`,
    "monster-start": () => "🐙 Ça mord… et c'est lourd !",
    "monster-reel": (r) => (r.snapped ? "💥 La ligne a cassé !" : r.caught ? `🏆 Monstre remonté : ${r.caught.kg} kg !` : ""),
    "monster-slack": (r) => (r.escaped ? "🌊 Il s'est échappé…" : ""),
    "pest-squash": () => "🐛 Écrasé ! +2 légumes, une herbe et des poussières.",
    "banquet-cook": (r) => `🍗 Banquet servi : ${rewardTxt(r.reward)} !`,
    "arena-fight": (r) => `${r.fight.win ? "🏆" : "🩹"} ${esc(r.fight.text)}`,
    "sarco-open": (r) => (r.treasure ? `⚱️ Trésor : +${r.treasure.dust} ✨${r.treasure.mineral ? `, ${esc(r.treasure.mineral)}` : ""}${r.treasure.ember ? ", une pierre de braise" : ""} !` : r.curse.card ? `🕯️ Malédiction ! ${esc(r.curse.card.name)} est maudite : purifie-la sous 48 h.` : `🕯️ Malédiction ! -${r.curse.dust} ✨.`),
    "furnace": (r) => (r.forged ? `⚒️ La fournaise rend <strong>${esc(r.forged.name)}</strong> (${esc(r.forged.rarity?.name || "")}) !` : `🔥 ${esc(r.lost ? r.lost.name : "La carte")} est partie en cendres.`),
    "temper": (r) => (r.tempered ? `🗡️ Trempée ! ${QUA[r.from]} → ${QUA[r.to]}, et elle ne s'usera plus.` : `💔 Fendue : ${QUA[r.from]} → ${QUA[r.to]}.`),
    "guard-set": (r) => `🐕 ${esc(r.guard.guard ? r.guard.guard.label : "Ton compagnon")} monte la garde.`,
    "smuggler-buy": (r) => (r.seized ? `🚨 Saisie ! Les « ${esc(r.label)} » ont été confisqués, ton paiement est perdu.` : `🕶️ Marché conclu : ${esc(r.label)}.`),
    "rampart-give": (r) => `🏰 +${r.points} points au rempart !`,
    "last-join": () => "👑 Inscrit au tournoi « Dernier debout » !",
    "scars-claim": (r) => `🪦 Titre « ${esc(r.title)} » débloqué !`,
    "trap-arm": () => "🪤 Piège armé pour 3 jours.",
    // modex.js
    "descent-start": () => "⛏️ C'est parti : creuse… ou remonte à temps !",
    "descent-dig": (r) => (r.collapsed ? "💥 Éboulement ! Le butin est perdu." : `⛏️ Palier ${r.dug} atteint !`),
    "descent-up": (r) => `⛏️ Remonté avec ${[r.cashed.dust && `${r.cashed.dust} ✨`, r.cashed.boosters && plural(r.cashed.boosters, "booster"), r.cashed.ember && `${r.cashed.ember} 🔥`].filter(Boolean).join(", ") || "ton butin"} !`,
    "wager-pledge": () => "🎲 Pari pris : un booster par jour, pas un de moins !",
    "auction-bid": () => "🔨 Mise enregistrée (en secret).",
    "ration-cook": () => "🥫 Ration avalée : 24 h à l'abri.",
    "amulet-set": () => "🔥 Pierre sertie dans l'amulette !",
    "track-claim": (r) => `🏁 Récompense : ${rewardTxt(r.claimed)} !`,
    // modefun.js
    "ironman-pledge": () => "🛡️ Serment prêté !",
    "purify": (r) => `🕯️ Carte purifiée (-${r.cost} ✨).`,
    "purify-all": (r) => `🕯️ ${r.purified} carte${r.purified > 1 ? "s" : ""} purifiée${r.purified > 1 ? "s" : ""} (-${r.cost} ✨)${r.left ? ` · ${r.left} restante${r.left > 1 ? "s" : ""} : pas assez de poussières` : ""}.`,
    "bounty-deliver": (r) => `💰 Prime remportée : +${r.reward.boosters} boosters, +${r.reward.dust} ✨ !`,
    "steal": (r) => (r.trapped ? `🪤 Un piège ! Le larcin échoue et tu paies ${r.trapped.fine} ✨ d'amende.` : r.success ? `🦹 Réussi : tu repars avec <strong>${esc(r.card?.name || "une carte")}</strong> ${fmtSerial(r.card?.serialNumber)}${r.nightBonus ? ` (+${r.nightBonus} ✨, la nuit paie)` : ""} !` : "🚨 Raté ! L'alarme a sonné.")
  };
  const ERR = {
    cannot_heal: "Tu ne peux plus te soigner pendant ce Hard.", no_stone: "Pas assez de pierres de braise.", unknown_oath: "Ce serment n'est plus proposé.", no_oath: "Pas de serment aujourd'hui.",
    not_enough_worms: "Pas assez de vers de terre.", no_run: "Rien en cours : la page est à jour.", no_pest: "Pas de nuisible en vue.", missing_ingredients: "Il manque des ingrédients.",
    no_dino: "Il te faut un dino vivant.", no_opponent: "Aucun autre enclos à défier pour l'instant.", no_key: "Il te faut une clé.", not_a_spare: "Il faut un doublon libre (sans édition, ni coffre, ni assurance, ni étoile, pas le #001).",
    max_rarity: "Cette carte est déjà de la plus haute rareté.", already_tempered: "Cette carte est déjà trempée.", pet_away: "Ce compagnon est en mission.", cannot_afford: "Tu n'as pas de quoi payer.",
    registration_closed: "Les inscriptions sont closes.", already_joined: "Tu es déjà inscrit.", already_armed: "Ton piège est déjà armé.", invalid_amount: "Indique un don.", goal_not_reached: "Pas encore !",
    already_done: "Déjà fait aujourd'hui.", already_claimed: "Déjà récupéré.", bid_too_low: "Mise trop basse.", cannot_pledge: "Le pari se prend dans les 3 premiers jours du Hard.", not_enough_boosters: "Pas assez de jetons booster.",
    not_enough_dust: "Pas assez de poussières.", wrong_mode: "Pas disponible dans le mode de jeu actuel."
  };
  async function act(src, action, params = {}) {
    if (busy) return;
    busy = true;
    try {
      const call = src === "mx" ? API.modeX.bind(API) : src === "me" ? API.modeExtra.bind(API) : API.hardPlus.bind(API);
      const r = await call(Session.userId, action, params);
      const msg = DONE[action] && DONE[action](r);
      const bad = (action === "descent-dig" && r.collapsed) || r.snapped || r.escaped || r.seized || r.burnt || r.cracked || (r.fight && !r.fight.win) || (r.curse) || r.trapped || (action === "steal" && !r.success);
      if (msg) (bad ? Toast.miss || Toast.info : Toast.success).call(Toast, msg);
      if (action === "ember-pack" && r.cards) {
        Toast.success(`🔥 Booster de braise : ${r.cards.map((c) => esc(c.name)).join(", ")} !`);
        try { await load(); } finally { busy = false; }
        const box = document.getElementById("hard-ember-result");
        if (box) box.innerHTML = r.cards.map((c) => mini(c, c.edition === "ember" ? "🔥 Braise" : "", c.edition ? 'data-edition="ember"' : "")).join("");
        if (typeof loadHeaderBoosterBadge === "function") loadHeaderBoosterBadge();
        return;
      }
      if (/furnace|temper|purify|bounty|steal|sarco/.test(action)) { owned = null; spares = null; }
      if (typeof loadHeaderBoosterBadge === "function") loadHeaderBoosterBadge();
    } catch (e) {
      // Vers ou poussieres depenses entre-temps ailleurs : l'ecran se remet a jour, rien a signaler (GlitchTip #223).
      const say = /^not_enough/.test(e.code || "") ? Toast.miss || Toast.info : Toast.error;
      say.call(Toast, ERR[e.code] || friendlyError(e));
    }
    // Boutons bloques jusqu'au nouvel affichage : un double clic rejouait l'ancien (GlitchTip #226).
    try { await load(); } finally { busy = false; }
  }

  async function onClick(e) {
    const t = e.target.closest("button");
    if (!t || t.disabled || !t.closest(".hard-zone")) return;
    const d = t.dataset;
    if (d.hard) {
      const a = d.hard;
      if (a === "oath-take") { if (await Confirm.show(`Prêter ce serment ? La mise de ${hp.oath.stake} ✨ est perdue si tu ne tiens pas parole avant minuit.`, { title: "Serment du jour", confirmText: "Je le jure" })) act("hp", a, { key: d.key }); }
      else if (a === "monster-start") { if (await Confirm.show(`Miser ${hp.monster.worms} vers de terre pour affronter le monstre ? Une seule tentative par jour.`, { title: "Monstre des profondeurs", confirmText: "Lancer" })) act("hp", a); }
      else if (a === "sarco-open") { if (await Confirm.show("Forcer le sarcophage avec une clé ? Trésor… ou malédiction sur un de tes doublons.", { title: "Sarcophage maudit", confirmText: "Forcer" })) act("hp", a); }
      else if (a === "arena-fight") act("hp", a);
      else if (a === "smuggler-buy") { if (await Confirm.show(`Conclure l'affaire ? ${hp.smuggler.risk} % de risque de saisie : le paiement serait perdu.`, { title: "Contrebandier", confirmText: "Marché conclu" })) act("hp", a, { key: d.key }); }
      else if (a === "last-join") { if (await Confirm.show(`S'inscrire pour ${hp.last.entry} ✨ ? Du mercredi au dimanche, le plus faible du jour est éliminé.`, { title: "Dernier debout", confirmText: "S'inscrire" })) act("hp", a); }
      else if (a === "trap-arm") act("hp", a);
      else if (a === "guard-set") act("hp", a, { pet: d.pet });
      else if (a === "scars-claim") act("hp", a, { i: Number(d.i) });
      else act("hp", a);
      return;
    }
    if (d.mx) {
      const a = d.mx;
      if (a === "wager-pledge") {
        const stake = Number(document.getElementById("hard-wager-stake").value);
        if (await Confirm.show(`Parier <strong>${plural(stake, "jeton")} booster</strong> ? Ouvre un booster chaque jour jusqu'à la fin du Hard pour en récupérer ${stake * 2}. Un jour manqué : mise perdue.`, { title: "Pari du survivant", confirmText: "Parier" })) act("mx", a, { stake });
      } else if (a === "auction-bid") {
        const amount = Number(document.getElementById("hard-bid").value);
        if (amount && await Confirm.show(`Miser <strong>${amount} ✨</strong> ? Les poussières sont retenues et rendues si tu perds.`, { title: "Enchère à l'aveugle", confirmText: "Miser" })) act("mx", a, { amount });
      } else if (a === "track-claim") act("mx", a, { i: Number(d.i) });
      else act("mx", a);
      return;
    }
    if (d.me) {
      if (d.me === "ironman-pledge") { if (await Confirm.show("Prêter serment ? Tu ne pourras plus rien décrafter jusqu'à la fin du mode Hard (renoncer reste possible, sans récompense).", { title: "Serment Ironman", confirmText: "Je le jure" })) act("me", d.me); }
      else if (d.me === "ironman-abandon") { if (await Confirm.show("Renoncer au serment ? Tu perds la récompense de cette période.", { title: "Renoncer", confirmText: "Renoncer", dangerous: true })) act("me", d.me); }
      else if (d.me === "purify") act("me", "purify", { pullId: Number(d.pull) });
      else if (d.me === "purify-all") act("me", "purify-all");
      return;
    }
    if (t.id === "hard-furnace-btn") {
      const id = Number(document.getElementById("hard-furnace-select").value);
      if (id && await Confirm.show(`Jeter ce doublon au feu ? ${hp.furnace.chance} % de chance d'une carte plus rare, sinon il est perdu.`, { title: "Fournaise", confirmText: "Au feu", dangerous: true })) act("hp", "furnace", { pullId: id });
    } else if (t.id === "hard-temper-btn") {
      const id = Number(document.getElementById("hard-temper-select").value);
      if (id && await Confirm.show(`Tremper cette carte pour ${hp.temper.cost} ✨ ? Réussite : +1 cran et plus jamais d'usure. Échec : -1 cran.`, { title: "Trempe", confirmText: "Tremper" })) act("hp", "temper", { pullId: id });
    } else if (t.id === "hard-rampart-btn") {
      const dust = Number(document.getElementById("hard-rampart-dust").value) || 0, ember = Number(document.getElementById("hard-rampart-ember").value) || 0;
      if (dust || ember) act("hp", "rampart-give", { dust, ember }); else Toast.info("Indique un don.");
    } else if (t.id === "hard-theft-btn") {
      const target = document.getElementById("hard-theft-target").value.trim();
      if (!target) { Toast.info("Indique le pseudo de ta cible."); return; }
      if (await Confirm.show(`Tenter un larcin chez <strong>${esc(target)}</strong> ? Ça coûte une clé, réussi ou non.`, { title: "Larcin", confirmText: "Tenter" })) act("me", "steal", { toPseudo: target });
    } else if (t.id === "hard-bounty-btn") {
      const id = Number(document.getElementById("hard-bounty-select").value);
      if (id && await Confirm.show("Livrer cet exemplaire ? Il est donné en échange de la prime.", { title: "Prime de chasse", confirmText: "Livrer" })) act("me", "bounty-deliver", { pullId: id });
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    if (!Session.isLoggedIn()) return;
    load();
    document.addEventListener("click", onClick);
    // Page Jeux : l'onglet affiche peut se redessiner ; on remonte les blocs au changement d'onglet.
    window.addEventListener("hashchange", () => { if (hp || mx) render(); });
    // Compagnon parti en mission, recompense prise ailleurs (GlitchTip #133) :
    // la Garde de nuit et les autres blocs se relisent.
    let again = null;
    window.addEventListener("api:claimed", () => { clearTimeout(again); again = setTimeout(load, 700); });
    document.addEventListener("companions:changed", () => { clearTimeout(again); again = setTimeout(load, 300); });
  });
  return { reload: load };
})();

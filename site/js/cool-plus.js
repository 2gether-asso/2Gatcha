// Deuxieme vague du mode Cool dans les pages du jeu (2027-01-01, coolplus.js).
// Meme principe que cool-ui.js : chaque exclusivite la ou l'on joue deja.
//   accueil (#fraicheur)   tout recuperer, aurore boreale, lien du coin du feu
//   ouverture              extension sous la neige, booster douillet, carte sous la glace
//   collection : Qualite   congelateur, cire de soin
//   jeux : Fouille         grotte de cristal, mammouth congele
//          Peche           peche sur glace
//          Jardin          serre d'hiver
//          Cuisine         chocolat chaud, cuisson sans echec
//          Dinos           patinoire, nurserie
//   compagnons             soiree pyjama, pulls tricotes
//   profil (#boule)        boule a neige (visible par tous)
//   feu.html               coin du feu (fireside.js)
// Source : POST cool-plus. Hors du Cool, seul ce qui etait en cours reste
// (congelateur, cire, pot de la serre, soiree, carte degelee).

const CoolPlus = (function () {
  const esc = escHtml;
  const page = (location.pathname.split("/").pop() || "index.html").toLowerCase();
  const home = page === "index.html" || page === "";
  const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const FIN = { normal: "Normal", holo: "Holo", gold: "Doré", ghost: "Ghost", diamond: "Diamant", rainbow: "Arc-en-ciel", emerald: "Émeraude" };
  const QUA = { damaged: "Usé", worn: "Abîmé", good: "Bon état", mint: "Parfait état" };
  const PATTERN = { flocon: "Flocon", rayures: "Rayures", sapin: "Sapin", coeur: "Cœur" };
  const COLOR = { "#ef4444": "rouge", "#3b82f6": "bleu", "#22c55e": "vert", "#f59e0b": "ambre", "#a855f7": "violet", "#f8fafc": "blanc" };
  let st = null, copies = null, busy = false, rewards = null, lastThrow = null, swimming = null;
  const picked = new Set();

  const plural = (k, w) => `${k} ${w}${k > 1 ? "s" : ""}`;
  const order = (c) => (c && c.rarity && c.rarity.sortOrder) || 0;
  const at = (s) => new Date(s * 1000).toLocaleString("fr-FR", { weekday: "long", hour: "2-digit", minute: "2-digit" });
  const bar = (pct) => `<div class="md-progress"><span style="width:${Math.max(0, Math.min(100, pct))}%"></span></div>`;
  const card = (id, icon, title, body) => `<section class="cool-card" id="coolp-${id}"><h3>${icon} ${title}</h3>${body}</section>`;
  // Bloc repliable : l'etat du jour se lit sans ouvrir, le jeu reste en haut de page.
  const fold = (id, icon, title, status, body) => `<details class="cool-card cool-fold" id="coolp-${id}"><summary><span>${icon} <strong>${title}</strong></span><small>${status}</small></summary>${body}</details>`;
  const btn = (action, label, data = "", cls = "btn", off = false) => `<button type="button" class="${cls}" data-coolp="${action}" ${data} ${off ? "disabled" : ""}>${label}</button>`;
  const copyLabel = (c) => [fmtSerial(c.serialNumber), FIN[c.finish] || "", QUA[c.quality] || ""].filter(Boolean).join(" · ");
  function mini(c, sub = "") {
    if (!c) return "";
    const src = c.imageId ? API.thumbUrl(c.imageId) : "";
    return `<div class="md-card" data-rarity="${esc(c.rarity?.key || "commune")}"${c.finish && c.finish !== "normal" ? ` data-finish="${esc(c.finish)}"` : ""}>
      <div class="md-card-art">${src ? `<img src="${src}" alt="" loading="lazy" decoding="async" />` : "🃏"}</div><div class="md-card-name">${esc(c.name || "?")}</div>${sub ? `<div class="md-card-sub">${esc(sub)}</div>` : ""}</div>`;
  }
  // Pull d'hiver dessine (couleur et motif choisis par le joueur).
  function sweater(s, size = 44) {
    const dark = s.c === "#f8fafc" ? "#64748b" : "#fff";
    const art = { flocon: '<path d="M32 30v18M24 34l16 10M40 34 24 44" stroke-width="3"/>', rayures: '<path d="M18 32h28M18 40h28M18 48h28" stroke-width="3"/>', sapin: '<path d="m32 27 8 11h-5l7 10H22l7-10h-5z" fill="currentColor" stroke="none"/>', coeur: '<path d="M32 49 22 38a6 6 0 0 1 10-6 6 6 0 0 1 10 6z" fill="currentColor" stroke="none"/>' }[s.p] || "";
    return `<svg class="cool-sweater" viewBox="0 0 64 64" width="${size}" height="${size}" role="img" aria-label="Pull ${esc(COLOR[s.c] || "")}, ${esc(PATTERN[s.p] || "")}"><path d="M22 10 6 20l5 16 7-4v24h28V32l7 4 5-16-16-10c-3 6-17 6-20 0z" fill="${esc(s.c)}" stroke="rgba(0,0,0,.35)" stroke-width="2"/><g fill="none" stroke="currentColor" stroke-linecap="round" style="color:${dark}">${art}</g></svg>`;
  }

  // ================================================================ blocs
  const B = {
    home() {
      const out = [];
      const a = st.aurora;
      if (a && a.active) out.push(`<p class="cool-banner cool-aurora">🌌 <strong>Aurore boréale</strong> : le ciel s'illumine jusqu'à ${a.to} h. ${a.claimed ? "Cadeau récupéré ✅" : btn("aurora-claim", `Récupérer ${a.dust} ✨`)}</p>`);
      else if (a && a.tonight && new Date().getHours() < a.from) out.push(`<p class="cool-banner">🌌 Une aurore boréale est annoncée ce soir à ${a.from} h.</p>`);
      if (st.oneButton) out.push(card("tout", "🛋️", "Journée sans pression", rewards === null ? `<p class="muted">On regarde ce qui est prêt…</p>`
        : rewards.length ? `<p>${plural(rewards.length, "récompense")} à récupérer, en un seul geste.</p>${btn("claim-all", `Tout récupérer (${rewards.length})`)}` : `<p class="muted">Tout est récupéré. Rien ne presse.</p>`));
      const todo = [[st.cave && st.cave.left, "💎", "Grotte de cristal", "jeux.html#fouille"], [st.iceFish && !st.iceFish.done, "🎣", "Pêche sur glace", "jeux.html#peche"], [st.choco && !st.choco.done, "☕", "Chocolat chaud", "jeux.html#cuisine"],
        [st.rink && !st.rink.done && st.rink.dinos.length, "⛸️", "Patinoire", "jeux.html#dinos"], [st.nursery && !st.nursery.done && st.nursery.eggs.length, "🥚", "Nurserie", "jeux.html#dinos"], [st.pajama && st.pajama.canStart, "🌙", "Soirée pyjama", "compagnons.html"]].filter((x) => x[0]);
      if (todo.length) out.push(card("jour", "❄️", "Encore à faire aujourd'hui", `<div class="cool-row">${todo.map((x) => `<a class="btn-ghost" href="${x[3]}">${x[1]} ${x[2]}</a>`).join("")}</div>`));
      if (st.fireside) out.push(`<p class="cool-banner">🔥 Envie d'une pause ? <a class="md-go" href="feu.html">Coin du feu &rarr;</a></p>`);
      return out.join("");
    },
    open() {
      const out = [];
      if (st.snow) out.push(`<p class="cool-banner">🌨️ <strong>${esc(st.snow.name)}</strong> est sous la neige aujourd'hui : ${st.snow.chance} % de chance de plus par carte de sortir en édition Givrée.</p>`);
      if (st.cozyPack) out.push(`<p class="cool-banner">🧸 ${st.cozyPack.used ? "Booster douillet du jour utilisé : le prochain demain." : "Booster douillet : tes prochains doublons deviennent des cartes manquantes de même rareté (un booster par jour)."}</p>`);
      const i = st.iceCard;
      if (i && i.card) {
        const pct = Math.round((i.progress / i.goal) * 100), src = i.card.imageId ? API.thumbUrl(i.card.imageId) : "";
        out.push(card("glace", "🧊", "Carte sous la glace", `<div class="md-row"><div class="cool-ice" style="--melt:${i.done ? 1 : pct / 100}">${src ? `<img src="${src}" alt="" />` : "🃏"}</div><div>${i.done ? `<p><strong>${esc(i.card.name)}</strong> t'appartient. Un nouveau bloc arrive lundi.</p>`
          : i.ready ? `<p>La glace a fondu : c'est <strong>${esc(i.card.name)}</strong> !</p>${btn("icecard-claim", "Prendre la carte")}`
            : `<p>Une carte qui te manque est prise dans la glace. Chaque booster ouvert la dégèle un peu.</p>${bar(pct)}<p class="muted">${i.progress} / ${i.goal} boosters</p>`}</div></div>`));
      }
      return out.join("");
    },
    quality() {
      const out = [], f = st.freezer, w = st.wax;
      if (f) {
        const body = f.cards ? `<div class="cool-row">${f.cards.map((c) => mini(c, copyLabel(c))).join("")}</div>${f.ready ? btn("freezer-claim", "Ouvrir le congélateur") : `<p class="muted">Prêt ${at(f.until)}.</p>`}`
          : f.open ? `<p>Mets ${f.slots} doublons au frais : dans ${f.days} jours, l'un d'eux sera en édition Givrée, et tu gardes les autres.</p><div id="coolp-spares" class="md-grid cool-scroll"><p class="muted">Chargement…</p></div>${btn("freezer-start", `Mettre au frais (0/${f.slots})`, 'id="coolp-freeze"', "btn", true)}` : "";
        if (body) out.push(fold("congelateur", "🥶", "Congélateur", f.cards ? (f.ready ? "prêt !" : "en cours") : "vide", body));
      }
      if (w) {
        const body = (w.card ? `<div class="md-row">${mini(w.card, copyLabel(w.card))}<p>Prochain cran ${at(w.nextAt)}.</p></div>` : "<p>Choisis un exemplaire : il gagne un cran d'état par semaine, jusqu'au Parfait état.</p>")
          + (w.open ? `<div class="md-form"><select id="coolp-wax" aria-label="Exemplaire à cirer"><option value="">Chargement…</option></select>${btn("wax-set", w.card ? "Changer de carte" : "Appliquer la cire")}</div>` : "");
        out.push(fold("cire", "🕯️", "Cire de soin", w.card ? esc(w.card.name) : "à appliquer", body));
      }
      return out.join("");
    },
    dig() {
      const out = [], c = st.cave, m = st.mammoth;
      if (c) out.push(fold("grotte", "💎", "Grotte de cristal", c.left ? plural(c.left, "coup") + (c.left > 1 ? " restants" : " restant") : "finie pour aujourd'hui", `<p>Sans énergie, et chaque case cache quelque chose. Une seule contient la géode du jour.</p>
        <div class="cool-cave">${Array.from({ length: c.tiles }, (_, i) => { const o = c.open[i]; return `<button type="button" class="${o ? "open" : ""}" data-coolp="cave-hit" data-tile="${i}" ${o || !c.left ? "disabled" : ""} aria-label="${o ? esc(o.label) : `Case ${i + 1}`}" title="${o ? esc(o.label) : ""}">${o ? o.icon : "💎"}</button>`; }).join("")}</div>`));
      if (m) out.push(fold("mammouth", "🦣", "Mammouth congelé", `${Math.round((m.total / m.goal) * 100)} % dégagé`, `<p>Tout le serveur dégage ce fossile jusqu'à dimanche : chaque case que tu creuses à la fouille compte. À chaque partie libérée, ${m.dust} ✨ pour tous ceux qui ont aidé.</p>
        ${bar((m.total / m.goal) * 100)}<p class="muted">${fmtNum(m.total)} / ${fmtNum(m.goal)} · ${plural(m.helpers, "participant")} · toi : ${fmtNum(m.mine)}</p>
        <ul class="cool-list">${m.parts.map((p) => `<li class="${p.done ? "done" : ""}">${p.done ? "✅" : "🧊"} ${esc(p.label)}</li>`).join("")}</ul>${btn("mammoth-torch", m.torch ? `🔥 Coup de chalumeau (+${m.torchPoints})` : "Chalumeau : reviens demain", "", "btn-secondary", !m.torch)}`));
      return out.join("");
    },
    fish() {
      const f = st.iceFish;
      if (!f) return "";
      const cells = f.w * f.h, can = f.path && !swimming;
      const grid = `<div class="cool-pond" id="coolp-pond" style="--w:${f.w}">${Array.from({ length: cells }, (_, i) => {
        const step = f.path ? f.path.lastIndexOf(i) : -1;
        const cls = lastThrow && !f.path ? (lastThrow.hole === i ? "hole" : lastThrow.cell === i ? "miss" : "") : "";
        return `<button type="button" class="${cls}" data-coolp="icefish-throw" data-cell="${i}" ${can ? "" : "disabled"} aria-label="Case ${i + 1}${step >= 0 ? `, ombre vue à l'étape ${step + 1}` : ""}">${cls === "hole" ? "🐟" : step >= 0 && !swimming ? `<small>${step + 1}</small>` : ""}</button>`;
      }).join("")}</div>`;
      const hint = f.path ? "L'ombre est passée par les cases numérotées. Où va-t-elle remonter ? Juste à côté, d'une case." : f.done ? "C'est tout pour aujourd'hui : reviens demain." : "Perce un trou : une ombre va nager sous la glace.";
      return fold("glacepeche", "🎣", "Pêche sur glace", `${f.played}/${f.rounds} aujourd'hui`, `<p id="coolp-pond-hint" aria-live="polite">${hint}</p>${f.path || lastThrow ? grid : ""}${!f.path && !f.done ? btn("icefish-start", "Percer un trou") : ""}
        <ul class="cool-dex">${f.book.map((p) => `<li class="${p.n ? "" : "off"}"><span>${p.icon}</span>${esc(p.label)}${p.n ? ` ×${p.n}` : ""}</li>`).join("")}</ul><p class="muted">${f.bookDone ? "Carnet polaire complet ✅" : `Carnet complet : ${f.bookDust} ✨ et un titre.`}</p>`);
    },
    garden() {
      const p = st.pot;
      if (!p) return "";
      return card("serre", "🪴", "Serre d'hiver", p.ready ? `<p>Les fleurs de givre sont écloses !</p>${btn("pot-harvest", "Cueillir")}` : p.planted ? `<p>💠 Ça pousse : prêt ${at(p.readyAt)}.</p>`
        : p.open ? `<p>Une parcelle de plus, au chaud : des fleurs de givre en ${p.hours} h, pour la cuisine et le chocolat chaud.</p>${btn("pot-plant", `Planter (${p.cost} ✨)`)}` : "") ;
    },
    cook() {
      const c = st.choco, out = [];
      if (c) out.push(card("chocolat", "☕", "Chocolat chaud", c.done ? `<p class="muted">Tasse du jour bue : reviens demain.</p>`
        : `<p>Une tasse par jour : choisis ton bonus pour ${c.hours} h.</p>${c.flowers ? `<label class="cool-check"><input type="checkbox" id="coolp-frost" /> Ajouter une fleur de givre 💠 (deux fois plus long, tu en as ${c.flowers})</label>` : ""}<div class="cool-row">${c.choices.map((x) => btn("choco", `${x.icon} ${esc(x.label)}<small>${esc(x.text.split(" : ").pop())}</small>`, `data-effect="${x.key}"`, "btn-secondary cool-choice")).join("")}</div>`));
      if (st.noFail) out.push(`<p class="cool-banner">🍲 Cuisson sans échec : un plat raté ou un mélange inconnu devient une <strong>soupe du jour</strong>, avec un vrai bonus.</p>`);
      return out.join("");
    },
    dino() {
      const out = [], r = st.rink, n = st.nursery;
      if (r) out.push(fold("patinoire", "⛸️", "Patinoire des dinos", r.done ? "course du jour courue" : "une course t'attend", `${r.last ? `<div class="cool-rink" id="coolp-rink">${r.last.map((x) => `<div class="lane ${x.mine ? "mine" : ""}"><small>${esc(x.name)} <span class="muted">(${esc(x.owner)})</span></small><div class="ice"><span style="left:calc((100% - 30px) * ${x.steps[x.steps.length - 1] / 100})">🦖</span></div><b>${x.place === 1 ? "🥇" : x.place === 2 ? "🥈" : x.place === 3 ? "🥉" : "4e"}</b></div>`).join("")}</div>` : ""}
        ${r.done ? `<p class="muted">Prochaine course demain. Victoires : ${r.wins}.</p>` : r.dinos.length ? `<p>Une course par jour, sans risque : ${r.prizes.join(", ")} ✨ selon la place, et ton dino en ressort plus heureux.</p><div class="cool-row">${r.dinos.map((d) => btn("rink-race", `🦖 ${esc(d.name)}<small>bonheur ${d.happy}</small>`, `data-dino="${d.id}"`, "btn-secondary cool-choice")).join("")}</div>` : `<p class="muted">Il te faut un dino vivant pour patiner.</p>`}`));
      if (n) out.push(fold("nurserie", "🥚", "Nurserie", n.done ? "fait aujourd'hui" : plural(n.eggs.length, "œuf") + " à couver", n.done ? `<p class="muted">Tu as déjà couvé un œuf aujourd'hui.</p>` : n.eggs.length ? `<p>Couve l'œuf d'un autre joueur : il éclot ${n.minutes >= 60 ? `${Math.round(n.minutes / 6) / 10} h` : `${n.minutes} min`} plus tôt, et vous gagnez ${n.dust} ✨ chacun.</p><div class="cool-row">${n.eggs.map((e) => btn("nursery-warm", `🥚 ${esc(e.pseudo)}<small>éclot ${at(e.hatchAt)}</small>`, `data-user="${e.userId}" data-egg="${e.egg}"`, "btn-secondary cool-choice")).join("")}</div>` : `<p class="muted">Aucun œuf à couver chez les autres joueurs pour l'instant.</p>`));
      return out.join("");
    },
    pets() {
      const out = [], p = st.pajama, k = st.knit;
      if (p) out.push(card("pyjama", "🌙", "Soirée pyjama", p.running ? `<div class="cool-pj" aria-hidden="true">${p.guests.map((g) => `<span>${g.icon}</span>`).join("")}</div>${p.ready ? `<p>Tout le monde est réveillé !</p>${btn("pajama-claim", "Ouvrir les volets")}` : `<p>Ils dorment… Réveil ${at(p.until)}. Leur travail continue normalement.</p>`}`
        : p.canStart ? `<p>${p.guests.length ? `${p.guests.map((g) => `${g.icon} ${esc(g.label)}`).join(", ")} : tout le monde dort ensemble ${p.hours} h. Au réveil, +${p.love} d'affection chacun et un souvenir.</p>${btn("pajama-start", "Éteindre la lumière")}` : "Aucun compagnon disponible ce soir.</p>"}` : `<p class="muted">Rendez-vous à partir de ${p.from} h pour réunir tes compagnons. Au réveil : affection et souvenir.</p>`));
      if (k) out.push(fold("pulls", "🧶", "Pulls tricotés", `${plural(k.wool, "pelote")}${k.canGather ? " · laine à ramasser" : ""}`, `<p>Un pull coûte ${k.cost} pelotes. Le premier de chaque compagnon lui donne +${k.love} d'affection ; ensuite, change le dessin quand tu veux.</p>
        ${btn("knit-gather", k.canGather ? `Ramasser ${k.gather} pelotes` : "Laine du jour ramassée", "", "btn-secondary", !k.canGather)}
        <div class="md-form cool-knit"><select id="coolp-pet" aria-label="Compagnon">${k.pets.map((x) => `<option value="${x.pet}">${x.icon} ${esc(x.label)}${x.sweater ? " (habillé)" : ""}</option>`).join("")}</select><select id="coolp-color" aria-label="Couleur">${k.colors.map((c) => `<option value="${c}">${esc(COLOR[c] || c)}</option>`).join("")}</select><select id="coolp-pattern" aria-label="Motif">${k.patterns.map((x) => `<option value="${x}">${esc(PATTERN[x] || x)}</option>`).join("")}</select><span id="coolp-preview"></span>${btn("knit-make", `Tricoter (${k.cost} 🧶)`, "", "btn", k.wool < k.cost)}</div>`));
      return out.join("");
    },
    globeForm() {
      const g = st.snowglobe;
      if (!g) return "";
      return card("boule", "🔮", "Ta boule à neige", `<p>Choisis la carte à exposer et son décor : tous ceux qui visitent ton profil la verront.</p><div class="md-form"><select id="coolp-globe" aria-label="Carte à exposer"><option value="">Chargement…</option></select><select id="coolp-decor" aria-label="Décor">${g.decors.map((d) => `<option value="${d.key}" ${g.current && g.current.decor === d.key ? "selected" : ""}>${d.icon} ${esc(d.label)}</option>`).join("")}</select>${btn("globe-set", "Exposer")}${g.current ? btn("globe-clear", "Ranger", "", "btn-secondary") : ""}</div>`);
    }
  };
  // Boule a neige d'un profil (le sien ou celui d'un autre joueur).
  function globe(g) {
    document.getElementById("cool-globe")?.remove();
    const host = document.getElementById("profile-zone");
    if (!g || !g.card || !host) return;
    const flakes = Array.from({ length: 14 }, (_, i) => `<i style="left:${(i * 37) % 92 + 4}%;animation-delay:-${(i * 0.7) % 6}s;animation-duration:${5 + (i % 4)}s"></i>`).join("");
    const src = g.card.imageId ? API.imageUrl(g.card.imageId) : "";
    host.insertAdjacentHTML("beforeend", `<figure id="cool-globe" class="cool-globe" data-decor="${esc(g.decor)}"><div class="glass"><span class="decor" aria-hidden="true">${g.decorIcon}</span>${src ? `<img src="${src}" alt="${esc(g.card.name)}" loading="lazy" />` : "🃏"}<span class="decor right" aria-hidden="true">${g.decorIcon}</span><div class="flakes" aria-hidden="true">${flakes}</div></div><div class="base"></div><figcaption>🔮 ${esc(g.card.name)}</figcaption></figure>`);
  }

  // ================================================================ placement
  const opened = new Set();
  function zone(id, anchorSel, where, html) {
    document.querySelectorAll(`#${id} details[id]`).forEach((d) => (d.open ? opened.add(d.id) : opened.delete(d.id)));
    document.getElementById(id)?.remove();
    const anchor = document.querySelector(anchorSel);
    if (!anchor || !html) return;
    anchor.insertAdjacentHTML(where, `<div id="${id}" class="cool-zone">${html}</div>`);
    document.querySelectorAll(`#${id} details[id]`).forEach((d) => { if (opened.has(d.id)) d.open = true; });
  }
  const ownProfile = () => { const p = new URLSearchParams(location.search).get("pseudo"); return !p || (Session.pseudo && p.toLowerCase() === String(Session.pseudo).toLowerCase()); };
  function render() {
    if (!st) return;
    if (home) zone("coolp-home", "#today-panel", "afterend", B.home());
    if (page === "ouverture.html") zone("coolp-open", "#rarity-pity-strip", "afterend", B.open());
    if (page === "collection.html") zone("coolp-quality", "#pane-quality", "afterbegin", B.quality());
    if (page === "jeux.html") {
      zone("coolp-dig", "#dig-pane", "afterbegin", B.dig());
      zone("coolp-fish", "#fish-pane", "afterbegin", B.fish());
      zone("coolp-garden", "#garden-pane", "afterbegin", B.garden());
      zone("coolp-cook", "#cook-pane", "afterbegin", B.cook());
      zone("coolp-dino", "#dino-pane", "afterbegin", B.dino());
    }
    if (page === "compagnons.html") { zone("coolp-pets", "#cp-root", "beforebegin", B.pets()); preview(); dress(); }
    if (page === "profile.html" && ownProfile()) zone("boule", "#profile-zone", "beforeend", B.globeForm());
    fillForms();
    const h = location.hash.slice(1), el = h && document.getElementById(h);
    if (el && el.classList.contains("cool-zone") && !render.scrolled) { render.scrolled = true; el.scrollIntoView({ block: "start" }); }
  }
  function preview() {
    const box = document.getElementById("coolp-preview");
    if (box) box.innerHTML = sweater({ c: document.getElementById("coolp-color").value, p: document.getElementById("coolp-pattern").value }, 48);
  }
  // Les fiches des compagnons portent leur pull (companions-v2.js les redessine : on repasse derriere).
  function dress() {
    (st && st.knit ? st.knit.pets : []).forEach((p) => {
      const ava = document.querySelector(`.cp-card[data-pet="${p.pet}"] .cp-ava`);
      if (!ava) return;
      const key = p.sweater ? p.sweater.c + p.sweater.p : "";
      if ((ava.dataset.sweater || "") === key) return;
      ava.querySelector(".cool-sweater")?.remove();
      ava.dataset.sweater = key;
      if (p.sweater) ava.insertAdjacentHTML("beforeend", sweater(p.sweater, 30));
    });
  }

  async function ensureCopies() {
    if (!copies) {
      const c = await API.getCollection(Session.userId);
      const byId = new Map((c.cards || []).map((x) => [x.cardId, x]));
      copies = (c.owned || []).flatMap((o) => (o.copies || []).map((cp) => ({ ...cp, card: byId.get(o.cardId), edition: (c.editionPulls || {})[cp.pullId] || "", count: (o.copies || []).length }))).filter((x) => x.card);
    }
    return copies;
  }
  async function fillForms() {
    if (!document.querySelector("#coolp-spares, #coolp-wax, #coolp-globe")) return;
    let list = null;
    try { list = await ensureCopies(); } catch (e) { /* collection indisponible */ }
    const opts = (rows, empty) => (!list ? '<option value="">Collection indisponible : recharge la page</option>' : rows.length ? rows.map((c) => `<option value="${c.pullId}">${esc(c.card.name)} ${esc(copyLabel(c))}</option>`).join("") : `<option value="">${empty}</option>`);
    const best = (a, b) => order(b.card) - order(a.card);
    // Relus apres l'attente : la zone a pu etre redessinee entre-temps.
    const wax = document.getElementById("coolp-wax"), gl = document.getElementById("coolp-globe"), sp = document.getElementById("coolp-spares");
    if (wax) wax.innerHTML = opts((list || []).filter((c) => c.quality !== "mint").sort(best), "Tout est déjà en parfait état");
    if (gl) gl.innerHTML = opts([...(list || [])].sort(best), "Aucune carte");
    if (sp) {
      const spare = (list || []).filter((c) => c.count > 1 && !c.edition && !c.inVault && !c.insured).sort(best).slice(0, 60);
      [...picked].forEach((id) => { if (!spare.some((c) => c.pullId === id)) picked.delete(id); });
      sp.innerHTML = !list ? '<p class="muted">Collection indisponible : recharge la page.</p>' : spare.length ? spare.map((c) => `<button type="button" class="md-pick ${picked.has(c.pullId) ? "is-mine" : ""}" aria-pressed="${picked.has(c.pullId)}" data-coolp="pick" data-pull="${c.pullId}">${mini({ ...c.card, finish: c.finish }, copyLabel(c))}</button>`).join("") : '<p class="muted">Aucun doublon libre pour l\'instant.</p>';
      syncPick();
    }
  }
  function syncPick() {
    const b = document.getElementById("coolp-freeze"), k = st.freezer.slots;
    if (b) { b.disabled = picked.size !== k; b.textContent = `Mettre au frais (${picked.size}/${k})`; }
  }

  // ================================================================ animations
  async function swim(path) {
    const pond = document.getElementById("coolp-pond");
    if (!pond || calm()) return;
    for (const c of path) {
      pond.querySelectorAll(".shadow").forEach((x) => x.classList.remove("shadow"));
      pond.children[c]?.classList.add("shadow");
      await new Promise((r) => setTimeout(r, 480));
    }
  }
  function race(last) {
    const box = document.getElementById("coolp-rink");
    if (!box || calm()) return;
    last.forEach((x, i) => box.querySelectorAll(".ice span")[i]?.animate([0, ...x.steps].map((s) => ({ left: `calc((100% - 30px) * ${s / 100})` })), { duration: 3600, easing: "linear" }));
  }

  // ================================================================ donnees
  async function loadRewards() {
    if (!home || !st || !st.oneButton || typeof RewardsCenter === "undefined") return;
    rewards = (await RewardsCenter.collect().catch(() => ({ items: [] }))).items;
    render();
  }
  async function load() {
    const r = await API.coolPlus(Session.userId).catch(() => null);
    if (!r) return;
    st = r;
    (r.notes || []).forEach((n) => Toast.info(`${n.icon} ${esc(n.text)}`));
    render();
  }
  async function claimAll() {
    const r = await RewardsCenter.claimAll(rewards || []);
    if (r.done.length) Toast.success(`🛋️ ${plural(r.done.length, "récompense")} ${r.done.length > 1 ? "récupérées" : "récupérée"}. Bonne journée !`);
    if (r.failed.length) Toast.info(`${plural(r.failed.length, "récompense")} ${r.failed.length > 1 ? "n'ont" : "n'a"} pas pu être ${r.failed.length > 1 ? "récupérées" : "récupérée"} (déjà prise ou plus disponible).`);
  }
  async function act(action, params = {}) {
    if (busy || swimming) return;
    busy = true;
    try {
      if (action === "claim-all") await claimAll();
      else {
        const r = await API.coolPlus(Session.userId, action, params);
        if (action === "icefish-start") {
          st.iceFish = r.iceFish; lastThrow = null; swimming = true;
          render();
          try { await swim(r.iceFish.path); } finally { swimming = null; }
          busy = false;
          render();
          return;
        }
        if (action === "icefish-throw") lastThrow = { cell: params.cell, hole: r.hole };
        if (action === "rink-race") { st.rink = r.rink; render(); race(r.rink.last); if (!calm()) await new Promise((x) => setTimeout(x, 3700)); }
        if (r.toast) (r.miss ? Toast.info : Toast.success).call(Toast, esc(r.toast));
        if (/freezer|wax|icecard/.test(action)) { copies = null; picked.clear(); if (typeof Coll !== "undefined" && Coll.refresh) await Coll.refresh(); }
        if (action === "globe-set") globe(r.globe);
      }
      if (typeof loadHeaderBoosterBadge === "function") loadHeaderBoosterBadge();
    } catch (e) { Toast.error(friendlyError(e)); }
    try { await load(); } finally { busy = false; }
    await loadRewards();
  }
  const val = (id) => document.getElementById(id)?.value;
  function onClick(e) {
    const t = e.target.closest("[data-coolp]");
    if (!t || t.disabled) return;
    const d = t.dataset, a = d.coolp;
    if (a === "pick") {
      const id = Number(d.pull);
      if (picked.has(id)) picked.delete(id); else if (picked.size < st.freezer.slots) picked.add(id); else { Toast.info(`Seulement ${st.freezer.slots} doublons : retires-en un d'abord.`); return; }
      t.classList.toggle("is-mine", picked.has(id));
      t.setAttribute("aria-pressed", String(picked.has(id)));
      syncPick();
      return;
    }
    if (a === "freezer-start") act(a, { pullIds: [...picked] });
    else if (a === "wax-set") { if (val("coolp-wax")) act(a, { pullId: Number(val("coolp-wax")) }); }
    else if (a === "globe-set") { if (val("coolp-globe")) act(a, { pullId: Number(val("coolp-globe")), decor: val("coolp-decor") }); }
    else if (a === "globe-clear") act("globe-set", { pullId: 0 });
    else if (a === "cave-hit") act(a, { tile: Number(d.tile) });
    else if (a === "icefish-throw") act(a, { cell: Number(d.cell) });
    else if (a === "choco") act(a, { effect: d.effect, frost: !!document.getElementById("coolp-frost")?.checked });
    else if (a === "rink-race") act(a, { dino: Number(d.dino) });
    else if (a === "nursery-warm") act(a, { toUserId: Number(d.user), egg: Number(d.egg) });
    else if (a === "knit-make") act(a, { pet: val("coolp-pet"), color: val("coolp-color"), pattern: val("coolp-pattern") });
    else act(a);
  }

  document.addEventListener("DOMContentLoaded", () => {
    if (!Session.isLoggedIn()) return;
    load().then(loadRewards);
    document.addEventListener("click", onClick);
    document.addEventListener("change", (e) => { if (e.target.matches("#coolp-color, #coolp-pattern")) preview(); });
    // Ouverture terminee : la glace fond, le booster douillet a pu servir.
    const pack = document.getElementById("pack-modal-overlay");
    if (pack) {
      let shown = false;
      new MutationObserver(() => { if (!pack.hidden) shown = true; else if (shown) { shown = false; if (st) load(); } }).observe(pack, { attributes: true, attributeFilter: ["hidden"] });
    }
    const pets = document.getElementById("cp-root");
    if (pets) new MutationObserver(dress).observe(pets, { childList: true, subtree: true });
  });
  return { reload: load, globe };
})();

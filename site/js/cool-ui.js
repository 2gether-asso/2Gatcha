// Le mode Cool dans les pages du jeu (2027-01-01). Comme les vacances du Chill
// (vacation-ui.js) et le Hard (hard-ui.js), chaque exclusivite s'affiche la ou
// l'on joue deja ; la page « Mode du moment » ne garde que le sommaire des
// regles et leurs liens.
//   accueil (#fraicheur)           carnet de fraicheur : ce qui t'attend aujourd'hui
//   ouverture                      seconde chance, rappel de la boite a souhaits
//   collection : Classeur          boite a souhaits
//                Qualite           atelier gratuit
//                Decrafter         decrafts annulables (collection-undo.js)
//   jeux : Fouille, Peche, Jardin  rappel du bonus qui y joue (Milo, prises, jardin magique)
//          Dinos                   vacances des dinos (jeux-dino.js)
//   echanges                       aucune taxe (trade.js)
// Source : POST mode-extra (modefun.js). Rien ne s'affiche (ni ne se charge)
// quand aucune regle Cool ne joue.

const CoolUI = (function () {
  const esc = escHtml;
  const page = (location.pathname.split("/").pop() || "index.html").toLowerCase();
  const home = page === "index.html" || page === "";
  const FIN = { normal: "Normal", holo: "Holo", gold: "Doré", ghost: "Ghost", diamond: "Diamant", rainbow: "Arc-en-ciel", emerald: "Émeraude" };
  const QUA = { damaged: "Usé", worn: "Abîmé", good: "Bon état", mint: "Parfait état" };
  let on = new Set(), me = null, copies = null, busy = false;

  const block = (id, icon, title, body) => `<section class="cool-card" id="cool-${id}"><h3>${icon} ${title}</h3>${body}</section>`;
  const note = (key, icon, text) => (on.has(key) ? `<p class="cool-banner">${icon} ${text}</p>` : "");
  const go = (href, label) => `<a class="md-go" href="${href}">${label} &rarr;</a>`;
  const plural = (k, w) => `${k} ${w}${k > 1 ? "s" : ""}`;
  const order = (c) => (c && c.rarity && c.rarity.sortOrder) || 0;
  const copyLabel = (c) => [fmtSerial(c.serialNumber), FIN[c.finish] || "", QUA[c.quality] || "", c.edition && typeof EDITIONS !== "undefined" && EDITIONS[c.edition] ? EDITIONS[c.edition].icon + " " + EDITIONS[c.edition].label : ""].filter(Boolean).join(" · ");
  function mini(card, sub = "") {
    if (!card) return "";
    const src = card.imageId ? API.thumbUrl(card.imageId) : "";
    return `<div class="md-card" data-rarity="${esc(card.rarity?.key || "commune")}"${card.finish && card.finish !== "normal" ? ` data-finish="${esc(card.finish)}"` : ""}>
      <div class="md-card-art">${src ? `<img src="${src}" alt="" loading="lazy" decoding="async" />` : "🃏"}</div>
      <div class="md-card-name">${esc(card.name || "?")}</div>
      <div class="md-card-sub">${card.rarity ? `<span style="color:${card.rarity.colorHex || "inherit"}">${esc(card.rarity.name || "")}</span>` : ""}${sub ? " · " + sub : ""}</div>
    </div>`;
  }

  // ================================================================ blocs
  const R = {
    // Accueil : ce que le mode offre aujourd'hui, avec le lien pour y aller.
    day() {
      if (!me) return "";
      const li = (done, icon, text, href) => `<li class="${done ? "done" : ""}"><span aria-hidden="true">${done ? "✅" : icon}</span> <span>${text}${!done && href ? ` ${go(href, "Y aller")}` : ""}</span></li>`;
      const out = [], w = me.wishbox, s = me.secondChance;
      if (w) out.push(w.done ? li(true, "", "Souhait de la semaine exaucé")
        : w.set ? li(false, "🎀", `<strong>${esc(w.card?.name || "Ta carte")}</strong> t'attend dans ${w.left > 1 ? `un de tes ${w.left} prochains boosters` : "ton prochain booster"}.`, "ouverture.html")
          : li(false, "🎀", "Choisis la carte de ta boîte à souhaits de la semaine.", "collection.html#classeur"));
      if (me.freeRepair) out.push(li(!me.freeRepair.available, "🧰", me.freeRepair.available ? "Une restauration gratuite t'attend à l'atelier." : "Restauration gratuite du jour utilisée", "collection.html#qualite"));
      if (s) out.push(li(!s.available, "🔁", s.available ? (s.cards.length ? "Tu peux relancer une carte de ton dernier booster." : "Ouvre un booster : tu pourras relancer une de ses cartes.") : "Seconde chance du jour utilisée", "ouverture.html"));
      if (on.has("cool.dinoHoliday")) out.push(li(false, "🏖️", "Tes dinos sont en vacances : ni faim ni tristesse, et des œufs deux fois plus vite.", "jeux.html#dinos"));
      return out.length ? block("jour", "😎", "Carnet de fraîcheur", `<ul class="cool-list">${out.join("")}</ul>`) : "";
    },
    wishbox() {
      const w = me && me.wishbox;
      if (!w) return "";
      const body = w.set
        ? `<div class="md-row">${mini(w.card, w.done ? "reçue ✅" : "")}<p>${w.done ? "Ton souhait de la semaine est exaucé ! Reviens lundi pour en faire un autre." : `Elle tombera forcément dans ${w.left > 1 ? `un des <strong>${w.left}</strong> prochains boosters que tu ouvres` : "ton <strong>prochain booster</strong>"}. ${go("ouverture.html", "Ouvrir")}`}</p></div>`
        : w.wishlist.length ? `<p>Choisis une carte de ta liste de souhaits : elle tombera dans un de tes 10 prochains boosters. Une fois par semaine.</p><div class="md-grid cool-scroll">${w.wishlist.map((c) => `<button type="button" class="md-pick" data-cool-wish="${c.cardId}">${mini(c)}</button>`).join("")}</div>`
          : `<p class="muted">Ta liste de souhaits est vide : touche le cœur ♡ d'une carte du classeur, puis reviens ici la choisir.</p>`;
      return block("souhaits", "🎀", "Boîte à souhaits", body);
    },
    // Page Ouvrir : seulement le rappel, le choix se fait dans le classeur.
    wishReminder() {
      const w = me && me.wishbox;
      if (!w || w.done) return "";
      return `<p class="cool-banner">🎀 ${w.set ? `Boîte à souhaits : <strong>${esc(w.card?.name || "ta carte")}</strong> tombe dans ${w.left > 1 ? `un de tes ${w.left} prochains boosters` : "ton prochain booster"}.` : `Ta boîte à souhaits est vide cette semaine. ${go("collection.html#classeur", "Choisir une carte")}`}</p>`;
    },
    second() {
      const s = me && me.secondChance;
      if (!s) return "";
      return block("seconde", "🔁", "Seconde chance", !s.available ? `<p class="muted">Déjà utilisée aujourd'hui : reviens demain.</p>` : s.cards.length
        ? `<p>Une fois par jour, relance une carte de ta dernière ouverture : même rareté, même finition, même état, mais une autre carte.</p><details class="cool-details"><summary>Choisir la carte à relancer (${s.cards.length})</summary><div class="md-grid cool-scroll">${[...s.cards].sort((a, b) => order(b) - order(a)).map((c) => `<button type="button" class="md-pick" data-cool-second="${c.pullId}">${mini(c, copyLabel(c))}</button>`).join("")}</div></details>`
        : `<p class="muted">Ouvre un booster : tu pourras relancer une de ses cartes pendant 24 h.</p>`);
    },
    repair() {
      const r = me && me.freeRepair;
      if (!r) return "";
      return block("atelier", "🧰", "Atelier gratuit", r.available
        ? `<p>Une restauration offerte aujourd'hui : un exemplaire gagne un cran d'état, sans poussières ni exemplaire sacrifié.</p><div class="md-form"><select id="cool-repair-select" aria-label="Exemplaire à restaurer"><option value="">Chargement…</option></select><button type="button" class="btn" id="cool-repair-btn">Restaurer</button></div>`
        : `<p class="muted">Déjà utilisé aujourd'hui : reviens demain.</p>`);
    }
  };

  // ================================================================ placement
  function zone(id, anchorSel, where, html) {
    const open = !!document.querySelector(`#${id} .cool-details[open]`);
    document.getElementById(id)?.remove();
    const anchor = document.querySelector(anchorSel);
    if (!anchor || !html) return;
    anchor.insertAdjacentHTML(where, `<div id="${id}" class="cool-zone">${html}</div>`);
    if (open) document.querySelector(`#${id} .cool-details`)?.setAttribute("open", "");
  }
  function render() {
    if (home) zone("fraicheur", "#today-panel", "afterend", R.day());
    if (page === "ouverture.html") zone("cool-open", "#rarity-pity-strip", "afterend", R.wishReminder() + R.second());
    if (page === "collection.html") {
      zone("cool-zone-binder", "#pane-binder", "afterbegin", R.wishbox());
      zone("cool-zone-quality", "#pane-quality", "afterbegin", R.repair());
    }
    if (page === "jeux.html") {
      zone("cool-zone-dig", "#dig-pane", "afterbegin", note("cool.dogTwice", "🐕", "Milo est généreux : <strong>2 trouvailles par jour</strong> au lieu d'une."));
      zone("cool-zone-fish", "#fish-pane", "afterbegin", note("cool.fishNoEmpty", "🎣", "Eaux calmes : <strong>aucune prise vide</strong> en ce moment."));
      zone("cool-zone-garden", "#garden-pane", "afterbegin", note("cool.magicGarden", "🌱", "Jardin magique : <strong>rien ne fane</strong>, et au moins une récolte sur cinq est rare."));
    }
    fillRepair();
    const h = location.hash.slice(1), el = h && document.getElementById(h);
    if (el && el.classList.contains("cool-zone") && !render.scrolled) { render.scrolled = true; el.scrollIntoView({ block: "start" }); }
  }
  async function fillRepair() {
    if (!document.getElementById("cool-repair-select")) return;
    let html;
    try {
      if (!copies) {
        const c = await API.getCollection(Session.userId);
        const byId = new Map((c.cards || []).map((x) => [x.cardId, x]));
        copies = (c.owned || []).flatMap((o) => (o.copies || []).map((cp) => ({ ...cp, card: byId.get(o.cardId), edition: (c.editionPulls || {})[cp.pullId] || "" }))).filter((x) => x.card);
      }
      const list = copies.filter((c) => c.quality !== "mint").sort((a, b) => order(b.card) - order(a.card));
      html = list.length ? list.map((c) => `<option value="${c.pullId}">${esc(c.card.name)} ${esc(copyLabel(c))}</option>`).join("") : '<option value="">Aucune carte à restaurer</option>';
    } catch (e) { html = '<option value="">Collection indisponible : recharge la page</option>'; }
    // Relu apres l'attente : la zone a pu etre redessinee entre-temps.
    const sel = document.getElementById("cool-repair-select");
    if (sel) sel.innerHTML = html;
  }

  // ================================================================ donnees
  async function load() {
    const rules = await API.modeRules().catch(() => null);
    on = new Set(((rules && rules.on) || []).filter((k) => k.startsWith("cool.")));
    if (!on.size) { if (me) { me = null; render(); } return; }
    if (home || page === "ouverture.html" || page === "collection.html") {
      const r = await API.modeExtra(Session.userId).catch(() => null);
      if (r) me = r;
      (r && r.notes || []).forEach((n) => Toast.info(`${n.icon} ${esc(n.text)}`));
    }
    render();
  }
  async function act(action, params, done) {
    if (busy) return;
    busy = true;
    try {
      const r = await API.modeExtra(Session.userId, action, params);
      Toast.success(done(r));
      copies = null;
      if (typeof Coll !== "undefined" && Coll.refresh) await Coll.refresh();
    } catch (e) { Toast.error(friendlyError(e)); }
    try { await load(); } finally { busy = false; }
  }
  async function onClick(e) {
    const t = e.target.closest("button");
    if (!t || t.disabled || !t.closest(".cool-zone")) return;
    if (t.dataset.coolWish) {
      if (await Confirm.show("Choisir cette carte pour ta boîte à souhaits de la semaine ? Tu ne pourras plus en changer.", { title: "Boîte à souhaits", confirmText: "Choisir" })) act("wishbox", { cardId: Number(t.dataset.coolWish) }, () => "🎀 Souhait enregistré !");
    } else if (t.dataset.coolSecond) {
      if (await Confirm.show("Relancer cette carte ? Elle sera remplacée par une autre carte de même rareté (finition et état conservés).", { title: "Seconde chance", confirmText: "Relancer" })) act("second-chance", { pullId: Number(t.dataset.coolSecond) }, (r) => `🔁 ${esc(r.from || "")} devient <strong>${esc(r.card.name)}</strong> !`);
    } else if (t.id === "cool-repair-btn") {
      const id = Number(document.getElementById("cool-repair-select").value);
      if (id) act("free-repair", { pullId: id }, (r) => `🧰 ${QUA[r.from]} → ${QUA[r.to]} !`);
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    if (!Session.isLoggedIn()) return;
    load();
    document.addEventListener("click", onClick);
    // Ouverture terminee : les cartes a relancer et le souhait ont change.
    const pack = document.getElementById("pack-modal-overlay");
    if (pack) {
      let shown = false;
      new MutationObserver(() => { if (!pack.hidden) shown = true; else if (shown) { shown = false; if (on.size) load(); } }).observe(pack, { attributes: true, attributeFilter: ["hidden"] });
    }
    // Carte ajoutee ou retiree de la liste de souhaits (classeur).
    if (page === "collection.html") {
      let again = null;
      const later = () => { if (!on.has("cool.wishbox")) return; clearTimeout(again); again = setTimeout(load, 900); };
      document.addEventListener("wishlist:change", later);
      document.addEventListener("click", (e) => { if (e.target.closest(".wishlist-btn, [data-sheet-wish]")) later(); });
    }
  });
  return { reload: load };
})();

// Bibliotheque d'Aventures (2026-12-18, api/src/native/adventures.js) :
//  - avant l'ouverture : teaser (etageres verrouillees, dossier en silhouette,
//    compte a rebours synchronise sur l'heure du serveur) ; a zero, la page
//    relit le statut et bascule toute seule sur la bibliotheque ;
//  - bibliotheque : etagere des livres (couverture, progression) ;
//  - livre : chapitres (boss, pouvoir, etat, combat), choix du deck, bonus
//    du livre, carte promo de fin de livre ;
//  - decks : constructeur (12 a 15 cartes de sa collection, 2 exemplaires
//    au plus, 1 pour les legendaires et promos), deck de pret pour les
//    nouveaux joueurs ;
//  - combat : js/adventure-battle.js (AdvBattle).
(function () {
  if (typeof API === "undefined") return;
  const $ = (id) => document.getElementById(id);
  const esc = escHtml;
  const root = $("adv-root");
  if (!root) return;
  const DECK_KEY = "2gatcha_adv_deck";
  const MESSAGES = {
    adventures_not_open: "La bibliothèque n'est pas encore ouverte.",
    adventures_closed: "La bibliothèque est fermée pour l'instant.",
    chapter_locked: "Termine d'abord le chapitre précédent.",
    book_locked: "Ce livre n'est pas encore disponible.",
    unknown_deck: "Ce deck n'existe plus : choisis-en un autre.",
    loan_unavailable: "Tu as assez de cartes pour ton propre deck : construis-le dans « Mes decks ».",
    deck_too_small: "Il manque des cartes à ce deck.",
    deck_too_big: "Ce deck a trop de cartes.",
    deck_too_many_copies: "Trop d'exemplaires d'une même carte (2 au plus, 1 pour les légendaires et promos).",
    not_enough_copies: "Tu n'as plus assez d'exemplaires d'une carte de ce deck.",
    card_not_owned: "Une carte de ce deck n'est plus dans ta collection.",
    too_many_decks: "Tu as déjà le nombre maximum de decks : supprimes-en un.",
    deck_invalid: "Deck invalide.",
    no_battle: "Ce combat est déjà terminé.",
    replay_invalid: "Le serveur n'a pas pu valider ce combat : il compte comme une défaite."
  };
  const errMsg = (e) => MESSAGES[e && e.code] || friendlyError(e);
  let data = null, cards = null, view = "library", bookId = null, offset = 0, tick = null, busy = false, editing = null, filter = { q: "", cost: "all" };

  async function call(action, extra = {}) { return API.post("adventures", { userId: Session.userId, action, ...extra }); }
  async function load({ quiet = false } = {}) {
    if (!Session.isLoggedIn()) { root.innerHTML = `<div class="error-box">Connecte-toi pour entrer dans la Bibliothèque d'Aventures.</div>`; return; }
    try {
      data = await call("status");
      offset = (Number(data.serverNow) || Date.now()) - Date.now();
      render();
      if (data.open && data.battle && !quiet) offerResume();
    } catch (e) { root.innerHTML = `<div class="error-box">${esc(errMsg(e))}</div>`; }
  }
  async function loadCards() {
    try { cards = await call("cards"); } catch (e) { Toast.error(errMsg(e)); cards = null; }
    return cards;
  }
  const book = () => data && data.books && data.books.find((b) => b.id === bookId);

  // ------------------------------------------------------------ teaser
  function teaser() {
    const t = data.teaser || {};
    const at = new Date(data.launchAt);
    const date = at.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" });
    const hour = at.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
    root.innerHTML = `
      <section class="adv-teaser">
        <div class="adv-shelves" aria-hidden="true">
          ${[0, 1, 2].map((r) => `<div class="adv-shelf">${Array.from({ length: 11 }, (_, i) => `<i style="--h:${62 + ((i * 37 + r * 11) % 30)}%;--c:${(i * 53 + r * 29) % 360}"></i>`).join("")}<span class="adv-chain"></span><span class="adv-lock">🔒</span></div>`).join("")}
        </div>
        <div class="adv-teaser-dossier" aria-hidden="true">
          <div class="adv-folder"><span class="adv-folder-tab">${esc(t.glyph || "📁")}</span><span class="adv-stamp">Confidentiel</span><span class="adv-folder-title">${esc(t.title || "")}</span></div>
        </div>
        <div class="adv-teaser-text">
          <p class="adv-kicker">${data.enabled ? "Bientôt dans 2Gatcha" : "Fermé pour l'instant"}</p>
          <h2>Bibliothèque d'Aventures</h2>
          <p>Un mode Histoire au tour par tour : construis un deck avec les cartes de ta collection et affronte les boss de chaque livre.</p>
          ${data.enabled ? `<p class="adv-date">Ouverture le <b>${esc(date)}</b> à <b>${esc(hour)}</b></p>
          <div class="adv-countdown" role="timer" aria-live="off">
            ${["j", "h", "m", "s"].map((k, i) => `<div><b id="adv-cd-${k}">--</b><span>${["Jours", "Heures", "Minutes", "Secondes"][i]}</span></div>`).join("")}
          </div>` : ""}
        </div>
      </section>`;
    if (data.enabled) startCountdown();
  }
  function startCountdown() {
    clearInterval(tick);
    let retries = 0;
    const step = () => {
      const left = Math.max(0, data.launchAt - (Date.now() + offset));
      const s = Math.floor(left / 1000);
      const set = (k, v) => { const el = $(`adv-cd-${k}`); if (el) el.textContent = String(v).padStart(2, "0"); };
      set("j", Math.floor(s / 86400)); set("h", Math.floor((s % 86400) / 3600)); set("m", Math.floor((s % 3600) / 60)); set("s", s % 60);
      if (left > 0) return;
      // Zero : la bibliotheque s'ouvre sans recharger la page (petite marge pour l'horloge du serveur).
      clearInterval(tick);
      const retry = async () => {
        await load({ quiet: true });
        if (data && data.open) { Toast.success("📚 La Bibliothèque d'Aventures est ouverte !"); return; }
        if (++retries < 10) setTimeout(retry, 1500);
      };
      setTimeout(retry, 600);
    };
    step();
    tick = setInterval(step, 1000);
  }

  // ------------------------------------------------------------ bibliotheque
  function cover(b, big = false) {
    const img = b.coverImage ? `<img src="${esc(AdvUI.imgSrc(b.coverImage))}" alt="" />` : "";
    return `<div class="adv-cover adv-theme-${esc(b.theme)} ${big ? "big" : ""} ${b.open ? "" : "locked"}"${b.accent ? ` style="--accent:${esc(b.accent)}"` : ""}>
      ${img}<span class="adv-cover-glyph" aria-hidden="true">${esc(b.glyph)}</span>
      ${b.stamp ? `<span class="adv-cover-stamp">${esc(b.stamp)}</span>` : ""}
      ${b.hidden ? `<span class="adv-cover-draft">Brouillon</span>` : ""}
      <strong class="adv-cover-title">${esc(b.title)}</strong>
      ${b.subtitle ? `<small>${esc(b.subtitle)}</small>` : ""}
    </div>`;
  }
  function library() {
    clearInterval(tick);
    const books = data.books || [];
    root.innerHTML = `
      ${data.preview ? `<p class="adv-preview">👁️ Avant-première : la bibliothèque n'ouvre aux joueurs que le ${esc(new Date(data.launchAt).toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "long", timeStyle: "short" }))}.</p>` : ""}
      <div class="adv-toolbar">
        <p class="adv-lead">Choisis un livre, puis affronte ses boss un à un avec un deck de ${data.rules.deckMin} à ${data.rules.deckMax} cartes de ta collection.</p>
        <button type="button" class="btn btn-secondary" data-act="decks">🃏 Mes decks</button>
      </div>
      <div class="adv-library">
        ${books.map((b) => `
          <button type="button" class="adv-book ${b.open ? "" : "is-locked"}" data-book="${esc(b.id)}" ${b.open ? "" : "disabled"} aria-label="${esc(b.title)}">
            ${cover(b)}
            <span class="adv-book-progress ${b.done === b.total ? "done" : ""}">${b.open ? `${b.done}/${b.total} chapitre${b.total > 1 ? "s" : ""}` : b.unlockAt ? `Le ${esc(new Date(b.unlockAt).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "long" }))}` : "Bientôt"}${b.reward && b.reward.claimed ? " · 🏆" : ""}</span>
          </button>`).join("")}
        ${Array.from({ length: Math.max(0, 4 - books.length) }, () => `<div class="adv-book ghost" aria-hidden="true"><div class="adv-cover locked"><span class="adv-cover-glyph">?</span><strong class="adv-cover-title">Bientôt…</strong></div></div>`).join("")}
      </div>`;
  }

  // ------------------------------------------------------------ livre
  function deckChoice() {
    const decks = data.decks || [];
    let saved = null;
    try { saved = localStorage.getItem(DECK_KEY); } catch (e) { /* rien */ }
    const loan = cards && cards.canLoan;
    const opts = [...decks.map((d) => ({ id: d.id, label: `${d.name} (${d.cards.length})` })), ...(loan ? [{ id: "loan", label: "Deck de prêt (débutant)" }] : [])];
    const cur = opts.some((o) => o.id === saved) ? saved : opts[0] ? opts[0].id : "";
    return { opts, cur };
  }
  function bookView() {
    const b = book();
    if (!b) { view = "library"; return library(); }
    const { opts, cur } = deckChoice();
    const bonus = b.bonus && b.bonus.value ? `Tes cartes <b>#${esc(b.bonus.tag)}</b> gagnent <b>+${b.bonus.value} ${b.bonus.stat === "atk" ? "ATQ" : "DEF"}</b> dans ce livre.` : "";
    root.innerHTML = `
      <button type="button" class="btn-ghost adv-back" data-act="library">← La bibliothèque</button>
      <section class="adv-bookhead adv-theme-${esc(b.theme)}"${b.accent ? ` style="--brass-2:${esc(b.accent)}"` : ""}>
        ${cover(b, true)}
        <div class="adv-bookhead-text">
          <h2>${esc(b.title)}</h2>
          ${b.desc ? `<p>${esc(b.desc)}</p>` : ""}
          <ul class="adv-facts">
            ${bonus ? `<li>📁 ${bonus}</li>` : ""}
            ${b.playerPower ? `<li>✏️ Ton pouvoir : <b>${esc(b.playerPower.name)}</b> (⚡${b.playerPower.cost}) — ${esc(b.playerPower.desc)}</li>` : ""}
            ${b.reward ? `<li>🎁 Livre terminé : la carte exclusive <b>${esc(b.reward.name)}</b> ${b.reward.claimed ? "<span class='adv-ok'>obtenue ✓</span>" : "(collection Aventures, jamais dans les boosters)"}</li>` : ""}
          </ul>
          <div class="adv-deckpick">
            <label for="adv-deck">Ton deck</label>
            ${opts.length ? `<select id="adv-deck">${opts.map((o) => `<option value="${esc(o.id)}" ${o.id === cur ? "selected" : ""}>${esc(o.label)}</option>`).join("")}</select>` : `<span class="muted">${cards ? "Aucun deck : construis-en un." : "Chargement…"}</span>`}
            <button type="button" class="btn btn-secondary" data-act="decks">🃏 Mes decks</button>
          </div>
        </div>
      </section>
      <ol class="adv-chapters">
        ${b.chapters.map((c, i) => `
          <li class="adv-chapter st-${c.state}">
            <div class="adv-boss-portrait">${c.bossPortrait ? `<img src="${esc(AdvUI.imgSrc(c.bossPortrait))}" alt="" />` : `<span aria-hidden="true">${esc(c.bossGlyph)}</span>`}</div>
            <div class="adv-chapter-text">
              <small>Chapitre ${i + 1}</small>
              <h3>${esc(c.title)}${c.bossName !== c.title ? ` <span>— ${esc(c.bossName)}</span>` : ""}</h3>
              <p>${esc(c.state === "locked" ? "Dossier scellé : termine le chapitre précédent pour l'ouvrir." : c.bossDesc)}</p>
              <div class="adv-chapter-meta">
                <span>❤️ ${c.bossHp} PV</span>
                ${c.power ? `<span title="${esc(c.power.desc)}">✨ ${esc(c.power.name)} (⚡${c.power.cost}) : ${esc(c.power.desc)}</span>` : ""}
                ${c.wins || c.losses ? `<span>🏅 ${c.wins} victoire${c.wins > 1 ? "s" : ""} · ${c.losses} défaite${c.losses > 1 ? "s" : ""}${c.best ? ` · record ${c.best} tours` : ""}</span>` : ""}
              </div>
            </div>
            <div class="adv-chapter-side">
              <span class="adv-state">${{ locked: "🔒 Verrouillé", available: "📂 Disponible", beaten: "✅ Vaincu" }[c.state]}</span>
              <button type="button" class="btn" data-fight="${esc(c.id)}" ${c.state === "locked" || !opts.length ? "disabled" : ""}>${c.state === "beaten" ? "Rejouer" : "⚔️ Combat"}</button>
            </div>
          </li>`).join("")}
      </ol>`;
    $("adv-deck")?.addEventListener("change", (e) => { try { localStorage.setItem(DECK_KEY, e.target.value); } catch (err) { /* rien */ } });
  }

  async function fight(chapterId) {
    if (busy) return;
    const b = book();
    const deckId = $("adv-deck") ? $("adv-deck").value : "";
    if (!deckId) { Toast.info("Choisis ou construis d'abord un deck."); return; }
    busy = true;
    try {
      const r = await call("start", { bookId: b.id, chapterId, deckId });
      try { localStorage.setItem(DECK_KEY, deckId); } catch (e) { /* rien */ }
      AdvBattle.clearLog();
      openBattle(r.battle);
    } catch (e) { Toast.error(errMsg(e)); if (API.STALE_ERRORS && API.STALE_ERRORS.has(e.code)) load({ quiet: true }); }
    finally { busy = false; }
  }
  function openBattle(battle) {
    const b = data.books.find((x) => x.id === battle.bookId);
    const c = b && b.chapters.find((x) => x.id === battle.chapterId);
    if (!b || !c) return;
    bookId = b.id;
    AdvBattle.open({
      battle, book: b, chapter: c,
      onFinish: async (actions) => {
        try { return await call("finish", { battleId: battle.id, actions }); }
        catch (e) { if (e.code === "replay_invalid" || e.code === "no_battle") { AdvBattle.clearLog(); return { result: "loss" }; } throw e; }
      },
      onAbandon: () => call("abandon", { battleId: battle.id }),
      onClose: (res) => {
        if (res && res.book) { const i = data.books.findIndex((x) => x.id === res.book.id); if (i >= 0) data.books[i] = res.book; }
        data.battle = null;
        view = "book";
        render();
        load({ quiet: true });
      }
    });
  }
  function offerResume() {
    const bt = data.battle;
    const b = data.books.find((x) => x.id === bt.bookId);
    const c = b && b.chapters.find((x) => x.id === bt.chapterId);
    if (!c) return;
    const bar = document.createElement("div");
    bar.className = "adv-resume";
    bar.innerHTML = `<span>⚔️ Un combat contre <b>${esc(c.bossName)}</b> est en cours.</span><button type="button" class="btn" data-act="resume">Reprendre</button><button type="button" class="btn-ghost" data-act="drop">Abandonner</button>`;
    root.prepend(bar);
  }

  // ------------------------------------------------------------ decks
  function defOf(c) { return AdvEngine.normCard(c); }
  function decksView() {
    if (!cards) { root.innerHTML = `<div class="skeleton-line">Chargement de ta collection…</div>`; loadCards().then(() => { if (view === "decks") render(); }); return; }
    const rules = cards.rules;
    const decks = cards.decks || [];
    if (!editing) editing = decks[0] ? { id: decks[0].id, name: decks[0].name, cards: decks[0].cards.slice() } : { id: null, name: "Mon deck", cards: [] };
    const byId = new Map(cards.cards.map((c) => [c.id, c]));
    const count = {};
    editing.cards.forEach((id) => { count[id] = (count[id] || 0) + 1; });
    const q = filter.q.trim().toLowerCase();
    const list = cards.cards.filter((c) => (!q || `${c.name} ${c.artist || ""} ${(c.tags || []).join(" ")}`.toLowerCase().includes(q)) && (filter.cost === "all" || (filter.cost === "6" ? c.combatStats.cost >= 6 : String(c.combatStats.cost) === filter.cost)));
    const n = editing.cards.length;
    const curve = Array.from({ length: 7 }, (_, i) => editing.cards.filter((id) => { const c = byId.get(id); const k = c ? Math.min(6, c.combatStats.cost) : -1; return k === i; }).length);
    const peak = Math.max(1, ...curve);
    const grouped = [...new Set(editing.cards)].map((id) => byId.get(id)).filter(Boolean).sort((a, b) => a.combatStats.cost - b.combatStats.cost || a.name.localeCompare(b.name));
    root.innerHTML = `
      <button type="button" class="btn-ghost adv-back" data-act="${bookId ? "book" : "library"}">← ${bookId ? "Retour au livre" : "La bibliothèque"}</button>
      <div class="adv-decktabs" role="tablist">
        ${decks.map((d) => `<button type="button" class="adv-decktab ${editing.id === d.id ? "on" : ""}" data-deck="${esc(d.id)}" role="tab" aria-selected="${editing.id === d.id}">${esc(d.name)} <small>${d.cards.length}</small></button>`).join("")}
        ${decks.length < rules.maxDecks ? `<button type="button" class="adv-decktab ${editing.id ? "" : "on"}" data-deck="" role="tab">＋ Nouveau deck</button>` : ""}
      </div>
      ${cards.canLoan ? `<p class="adv-note">🎒 Pas encore assez de cartes pour un deck complet ? Le <b>deck de prêt</b> est proposé au moment du combat, le temps d'agrandir ta collection.</p>` : ""}
      <div class="adv-builder">
        <section class="adv-pool">
          <div class="adv-filters">
            <input type="search" id="adv-q" placeholder="Chercher une carte, un artiste, un #tag…" value="${esc(filter.q)}" aria-label="Chercher une carte" />
            <div class="adv-costs" role="group" aria-label="Filtrer par coût">${["all", "0", "1", "2", "3", "4", "5", "6"].map((k) => `<button type="button" class="${filter.cost === k ? "on" : ""}" data-cost="${k}">${k === "all" ? "Tous" : k === "6" ? "6+" : k}</button>`).join("")}</div>
          </div>
          <div class="adv-grid">${list.map((c) => {
            const left = c.usable - (count[c.id] || 0);
            return AdvUI.card(defOf(c), { cls: `pick ${left <= 0 ? "maxed" : ""}`, attrs: `data-add="${c.id}" tabindex="0" role="button" aria-label="Ajouter ${esc(c.name)}"`, count: `${count[c.id] || 0}/${c.usable}` });
          }).join("") || `<p class="muted">${cards.cards.length ? "Aucune carte pour ce filtre." : "Ta collection est vide : ouvre des boosters, ou joue avec le deck de prêt."}</p>`}</div>
        </section>
        <aside class="adv-decklist">
          <label class="adv-deckname">Nom du deck <input id="adv-name" maxlength="40" value="${esc(editing.name)}" /></label>
          <div class="adv-deckcount ${n >= rules.deckMin && n <= rules.deckMax ? "ok" : ""}"><b>${n}</b> / ${rules.deckMin}–${rules.deckMax} cartes</div>
          <div class="adv-curve" aria-label="Courbe de coût">${curve.map((v, i) => `<span><i style="height:${(v / peak) * 100}%"></i><small>${i === 6 ? "6+" : i}</small></span>`).join("")}</div>
          <ul>${grouped.map((c) => `<li><button type="button" data-remove="${c.id}" title="Retirer"><span class="c">${c.combatStats.cost}</span><span class="nm">${esc(c.name)}</span><span class="x">×${count[c.id]}</span></button></li>`).join("") || `<li class="muted">Touche une carte pour l'ajouter.</li>`}</ul>
          <div class="adv-deckactions">
            <button type="button" class="btn" data-act="save" ${n >= rules.deckMin && n <= rules.deckMax ? "" : "disabled"}>💾 Enregistrer</button>
            <button type="button" class="btn btn-secondary" data-act="auto">✨ Compléter</button>
            <button type="button" class="btn-ghost" data-act="clear">Vider</button>
            ${editing.id ? `<button type="button" class="btn-ghost danger" data-act="delete">Supprimer</button>` : ""}
          </div>
          <p class="adv-rules-note">${rules.maxCopies} exemplaires au plus par carte, ${rules.maxCopiesRare} pour les légendaires, uniques et promos. Les stats de combat de chaque carte sont dans les coins : ⚡ coût, ⚔️ attaque, 🛡 défense.</p>
        </aside>
      </div>`;
    const qi = $("adv-q");
    qi?.addEventListener("input", (e) => { filter.q = e.target.value; const pos = e.target.selectionStart; decksView(); const again = $("adv-q"); if (again) { again.focus(); again.setSelectionRange(pos, pos); } });
    $("adv-name")?.addEventListener("input", (e) => { editing.name = e.target.value; });
  }
  // Complete le deck avec les meilleures cartes restantes (valeur / cout, courbe).
  function autoFill() {
    const rules = cards.rules;
    const count = {};
    editing.cards.forEach((id) => { count[id] = (count[id] || 0) + 1; });
    const score = (c) => {
      const s = c.combatStats;
      const fx = (s.passive ? 1.5 : 0) + (s.active ? 1.5 : 0) + (Array.isArray(s.passives) ? s.passives.length : 0) + (Array.isArray(s.actives) ? s.actives.length : 0);
      return (s.atk + s.def + fx) / (s.cost + 1) + (s.cost <= 3 ? 0.4 : 0);
    };
    const pool = cards.cards.slice().sort((a, b) => score(b) - score(a));
    const add = (c) => { editing.cards.push(c.id); count[c.id] = (count[c.id] || 0) + 1; };
    const free = (c) => (count[c.id] || 0) < c.usable;
    // Courbe visee (sur 15) : de quoi jouer des le premier tour jusqu'a la fin.
    const CURVE = { 1: 2, 2: 3, 3: 3, 4: 3, 5: 2, 6: 2 };
    const bucket = (c) => Math.max(1, Math.min(6, c.combatStats.cost));
    const have = {};
    editing.cards.forEach((id) => { const c = cards.cards.find((x) => x.id === id); if (c) have[bucket(c)] = (have[bucket(c)] || 0) + 1; });
    for (const [k, want] of Object.entries(CURVE)) {
      for (let i = have[k] || 0; i < want && editing.cards.length < rules.deckMax; i++) {
        const next = pool.find((c) => bucket(c) === Number(k) && free(c));
        if (!next) break;
        add(next);
      }
    }
    // Reste : les meilleures cartes, les moins cheres d'abord en cas d'egalite.
    let guard = 0;
    while (editing.cards.length < rules.deckMax && guard++ < 200) {
      const next = pool.find(free);
      if (!next) break;
      add(next);
    }
    if (editing.cards.length < rules.deckMin) Toast.info("Pas assez de cartes dans ta collection pour un deck complet.");
  }
  async function saveDeck() {
    if (busy) return;
    busy = true;
    try {
      const r = await call("saveDeck", { deck: { id: editing.id, name: editing.name, cards: editing.cards } });
      cards.decks = r.decks; data.decks = r.decks;
      editing.id = r.deckId;
      try { localStorage.setItem(DECK_KEY, r.deckId); } catch (e) { /* rien */ }
      Toast.success("Deck enregistré !");
      loadCards().then(() => { if (view === "decks") render(); });
    } catch (e) { Toast.error(errMsg(e)); }
    finally { busy = false; render(); }
  }
  async function deleteDeck() {
    if (busy || !editing.id) return;
    if (!(await Confirm.show(`Supprimer le deck « ${esc(editing.name)} » ?`, { title: "Supprimer le deck", confirmText: "Supprimer", dangerous: true }))) return;
    busy = true;
    try {
      const r = await call("deleteDeck", { deckId: editing.id });
      cards.decks = r.decks; data.decks = r.decks;
      editing = null;
      loadCards().then(() => { if (view === "decks") render(); });
    } catch (e) { Toast.error(errMsg(e)); }
    finally { busy = false; render(); }
  }

  // ------------------------------------------------------------ rendu + clics
  function render() {
    if (!data) return;
    if (!data.open) return teaser();
    clearInterval(tick);
    if (view === "book") return bookView();
    if (view === "decks") return decksView();
    return library();
  }
  root.addEventListener("click", async (e) => {
    const t = e.target;
    const bk = t.closest("[data-book]");
    if (bk && !bk.disabled) { bookId = bk.dataset.book; view = "book"; render(); if (!cards) loadCards().then(() => { if (view === "book") render(); }); window.scrollTo({ top: 0, behavior: "smooth" }); return; }
    const fightBtn = t.closest("[data-fight]");
    if (fightBtn) return fight(fightBtn.dataset.fight);
    const add = t.closest("[data-add]");
    if (add) {
      const id = Number(add.dataset.add);
      const c = cards.cards.find((x) => x.id === id);
      const have = editing.cards.filter((x) => x === id).length;
      if (editing.cards.length >= cards.rules.deckMax) { Toast.info(`${cards.rules.deckMax} cartes au plus.`); return; }
      if (!c || have >= c.usable) { Toast.info(c && c.usable < c.owned ? `${c.usable} exemplaire${c.usable > 1 ? "s" : ""} au plus pour cette carte.` : "Tu n'as pas d'autre exemplaire de cette carte."); return; }
      editing.cards.push(id); render(); return;
    }
    const rm = t.closest("[data-remove]");
    if (rm) { const id = Number(rm.dataset.remove); const i = editing.cards.lastIndexOf(id); if (i >= 0) editing.cards.splice(i, 1); render(); return; }
    const dk = t.closest("[data-deck]");
    if (dk) { const d = (cards.decks || []).find((x) => x.id === dk.dataset.deck); editing = d ? { id: d.id, name: d.name, cards: d.cards.slice() } : { id: null, name: "Mon deck", cards: [] }; render(); return; }
    const cost = t.closest("[data-cost]");
    if (cost) { filter.cost = cost.dataset.cost; render(); return; }
    const act = t.closest("[data-act]");
    if (!act) return;
    const a = act.dataset.act;
    if (a === "library") { view = "library"; bookId = null; render(); }
    else if (a === "book") { view = "book"; render(); }
    else if (a === "decks") { view = "decks"; editing = null; render(); window.scrollTo({ top: 0, behavior: "smooth" }); }
    else if (a === "save") saveDeck();
    else if (a === "delete") deleteDeck();
    else if (a === "clear") { editing.cards = []; render(); }
    else if (a === "auto") { autoFill(); render(); }
    else if (a === "resume") {
      try { const r = await call("resume"); act.closest(".adv-resume")?.remove(); openBattle(r.battle); }
      catch (e) { Toast.error(errMsg(e)); load({ quiet: true }); }
    } else if (a === "drop") {
      if (!(await Confirm.show("Abandonner le combat en cours ? Il comptera comme une défaite.", { title: "Abandonner", confirmText: "Abandonner", dangerous: true }))) return;
      try { await call("abandon", {}); AdvBattle.clearLog(); } catch (err) { Toast.error(errMsg(err)); }
      act.closest(".adv-resume")?.remove();
      load({ quiet: true });
    }
  });
  root.addEventListener("keydown", (e) => {
    if ((e.key === "Enter" || e.key === " ") && e.target.matches("[data-add]")) { e.preventDefault(); e.target.click(); }
  });
  // Retour sur l'onglet : le compte a rebours se recale sur le serveur.
  document.addEventListener("visibilitychange", () => { if (!document.hidden && data && !data.open) load({ quiet: true }); });

  load();
})();

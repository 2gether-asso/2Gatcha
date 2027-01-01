// Admin > Contenu > Bibliotheque d'Aventures (2026-12-18, editeur complet
// 2026-12-18 bis ; api/src/native/adventures.js, route admin-adventures).
// Onglets :
//   Vue d'ensemble     progression des joueurs par livre et chapitre, remise a zero
//   Livres             creer / modifier / ordonner / dupliquer / masquer les livres :
//                      couverture, theme, bonus, pouvoir du joueur, carte promo,
//                      chapitres (boss, PV, pouvoir a options, repliques, deck),
//                      simulation d'equilibrage, JSON brut
//   Cartes des boss    cartes exclusives aux decks des boss (jamais dans les boosters)
//   Regles & ouverture date d'ouverture, avant-premiere, regles du combat, deck de pret
//   Cartes des joueurs stats de combat des cartes de la communaute
// Les memes donnees restent visibles en JSON dans Reglages (groupe
// « Bibliothèque d'Aventures »).
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = escHtml;
  if (!$("adventures-admin") || typeof AdvEngine === "undefined") return;
  const E = AdvEngine;
  const RAR = { commune: "Commune", rare: "Rare", epique: "Épique", legendaire: "Légendaire", mythique: "Mythique", unique: "Unique" };
  const THEMES = [["default", "Bibliothèque (cuir rouge)"], ["iris", "Dossier d'archive (I.R.I.S)"], ["grimoire", "Grimoire"], ["foret", "Forêt"], ["neon", "Néon"], ["ocean", "Océan"], ["cendres", "Cendres"], ["couleur", "Couleur d'accent"]];
  const CONDS = [["", "Toujours"], ["hand_lt", "si sa main a moins de N cartes"], ["board_lt", "si son plateau a moins de N cartes"], ["enemy_units_gte", "si tu as au moins N cartes en jeu"], ["enemy_effects", "si tu as une carte à effet en jeu"], ["hurt", "s'il est blessé"]];
  const NEEDS_N = new Set(["hand_lt", "board_lt", "enemy_units_gte"]);
  const call = (action, extra = {}) => API.post("adminAdventures", { discordId: Session.discordId, action, ...extra });
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const errText = (e) => (e && e.data && e.data.errors && e.data.errors.join("\n")) || friendlyError(e);
  const statLine = (s) => `⚡${s.cost} ⚔️${s.atk} 🛡${s.def}`;
  const fxLine = (s) => E.describe(E.normCard({ key: "x", combatStats: s })).join(" · ");

  let C = null;                 // contenu (action content)
  let cards = [], cardsP = null; // cartes de la communaute (stats)
  let editing = null;           // carte de la communaute en cours de reglage
  let draft = null, draftIdx = -1, dirty = false, openCh = new Set([0]);
  let rewardEdit = null;        // formulaire de carte promo
  let bossDraft = null, bossKey = null, bossNew = false;
  let rulesDraft = null;
  const simRes = {};

  // ------------------------------------------------------------ outils
  function getAt(obj, path) { return path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj); }
  function setAt(obj, path, v) {
    const ks = path.split(".");
    let o = obj;
    ks.slice(0, -1).forEach((k, i) => { if (o[k] == null || typeof o[k] !== "object") o[k] = /^\d+$/.test(ks[i + 1]) ? [] : {}; o = o[k]; });
    const last = ks[ks.length - 1];
    if (v === undefined) { if (Array.isArray(o)) o.splice(Number(last), 1); else delete o[last]; } else o[last] = v;
  }
  // Chemin prefixe : @rw. carte promo, @bc. carte de boss, @ru. regles ; sinon le livre en cours.
  function target(path) {
    if (path.startsWith("@rw.")) return [rewardEdit, path.slice(4)];
    if (path.startsWith("@bc.")) return [bossDraft, path.slice(4)];
    if (path.startsWith("@ru.")) return [rulesDraft, path.slice(4)];
    return [draft, path];
  }
  const val = (path) => { const [o, p] = target(path); return o ? getAt(o, p) : undefined; };
  function put(path, v) { const [o, p] = target(path); if (o) setAt(o, p, v); if (o === draft) markDirty(); }
  function markDirty() { dirty = true; const d = $("adv-ed-dirty"); if (d) d.hidden = false; }
  const pad = (n) => String(n).padStart(2, "0");
  function toLocal(iso) { const d = new Date(iso); return iso && !isNaN(d) ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}` : ""; }
  function fromLocal(v) { const d = new Date(v); return v && !isNaN(d) ? d.toISOString() : ""; }
  const fmtDate = (iso) => { const d = new Date(iso); return iso && !isNaN(d) ? d.toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "long", timeStyle: "short" }) : ""; };
  const slug = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 36);
  const imgSrc = (v) => (window.AdvUI ? AdvUI.imgSrc(v) : String(v || ""));

  // Champs : data-p = chemin, data-k = num | bool | date | tags | int ; data-r = re-dessiner apres changement.
  function field(label, path, { type = "text", k = "", min, max, step, ph = "", wide = false, area = false, rows = 2, r = false, help = "", list = "" } = {}) {
    const v = val(path);
    const attrs = `data-p="${esc(path)}" ${k ? `data-k="${k}"` : ""} ${r ? "data-r" : ""} ${ph ? `placeholder="${esc(ph)}"` : ""}`;
    let input;
    if (area) input = `<textarea ${attrs} rows="${rows}">${esc(v == null ? "" : v)}</textarea>`;
    else if (type === "checkbox") return `<label class="adv-ed-check ${wide ? "wide" : ""}"><input type="checkbox" ${attrs} data-k="bool" ${v ? "checked" : ""} /> ${label}${help ? ` <small class="muted">${help}</small>` : ""}</label>`;
    else if (k === "date") input = `<input type="datetime-local" ${attrs} value="${esc(toLocal(v))}" />`;
    else if (k === "tags") input = `<input ${attrs} value="${esc((v || []).join(", "))}" />`;
    else input = `<input type="${type}" ${attrs} value="${esc(v == null ? "" : v)}" ${min != null ? `min="${min}"` : ""} ${max != null ? `max="${max}"` : ""} ${step ? `step="${step}"` : ""} ${list ? `list="${list}"` : ""} />`;
    return `<label class="${wide ? "wide" : ""}">${label}${input}${help ? `<small class="muted">${help}</small>` : ""}</label>`;
  }
  function select(label, path, options, { r = false, k = "", wide = false } = {}) {
    const v = val(path);
    return `<label class="${wide ? "wide" : ""}">${label}<select data-p="${esc(path)}" ${k ? `data-k="${k}"` : ""} ${r ? "data-r" : ""}>${options.map(([o, l]) => `<option value="${esc(o)}" ${String(v == null ? "" : v) === String(o) ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>`;
  }
  const effOpts = (reg, none) => [...(none ? [["", none]] : []), ...Object.keys(reg).map((x) => [x, `${reg[x].icon} ${reg[x].label} (${x})`])];
  const trigOpts = () => E.TRIGGERS.map((t) => [t, E.TRIGGER_LABEL[t]]);
  function rangeOf(reg, id) { const d = reg[id]; return d && d.range ? d.range : null; }
  function imgField(label, path, help = "") {
    const v = val(path);
    const src = imgSrc(v);
    return `<div class="adv-ed-img wide">
      <span class="adv-ed-img-label">${label}</span>
      <div class="adv-ed-img-row">
        <div class="adv-ed-thumb">${src ? `<img src="${esc(src)}" alt="" />` : `<span class="muted">Aucune</span>`}</div>
        <label class="btn-ghost adv-ed-upload">Envoyer une image<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-img="${esc(path)}" hidden /></label>
        ${v ? `<button type="button" class="btn-ghost" data-img-clear="${esc(path)}">Retirer</button>` : ""}
        <input class="adv-ed-url" data-p="${esc(path)}" data-r value="${esc(/^\d+$/.test(String(v || "")) ? "" : v || "")}" placeholder="…ou une adresse d'image (https://…)" />
      </div>${help ? `<small class="muted">${help}</small>` : ""}</div>`;
  }
  function tokenFields(path) {
    if (!val(path)) { const [o, p] = target(path); if (o) setAt(o, p, { name: "Jeton", glyph: "🎖️", atk: 1, def: 1 }); }
    return `<div class="adv-ed-token wide"><strong>Jeton invoqué</strong>
      <div class="adv-admin-grid">
        ${field("Nom", path + ".name")}${field("Emoji", path + ".glyph")}
        ${field("Attaque", path + ".atk", { type: "number", k: "int", min: 0, max: 12 })}${field("Défense", path + ".def", { type: "number", k: "int", min: 1, max: 15 })}
        ${select("Effet passif", path + ".passive.id", effOpts(E.PASSIVES, "Aucun"), { r: true })}
        ${val(path + ".passive.id") && rangeOf(E.PASSIVES, val(path + ".passive.id")) ? field("Valeur", path + ".passive.value", { type: "number", k: "int", min: rangeOf(E.PASSIVES, val(path + ".passive.id"))[0], max: rangeOf(E.PASSIVES, val(path + ".passive.id"))[1] }) : ""}
      </div></div>`;
  }
  // Effet actif : { effect|id, value, token, if } sous path ; key = "effect" (pouvoirs) ou "id" (cartes).
  function effectFields(path, key, { trigger = false, cond = false } = {}) {
    const id = val(`${path}.${key}`);
    const rg = rangeOf(E.ACTIVES, id);
    let condHtml = "";
    if (cond) {
      const raw = String(val(path + ".if") || "");
      const m = /^(hand_lt|board_lt|enemy_units_gte)_(\d+)$/.exec(raw);
      const kind = m ? m[1] : raw;
      condHtml = `<label>Condition<select data-cond="${esc(path)}" data-r>${CONDS.map(([c, l]) => `<option value="${c}" ${c === kind ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>
        ${NEEDS_N.has(kind) ? `<label>N<input type="number" min="1" max="9" data-condn="${esc(path)}" value="${m ? m[2] : 3}" /></label>` : ""}`;
    }
    let desc = id && E.ACTIVES[id] ? E.describeEffect({ effect: id, value: val(path + ".value"), token: val(path + ".token") }) : "";
    if (val(path + ".target") === "choose") desc = desc.replace(/ au hasard/g, " au choix");
    return `${select("Effet", `${path}.${key}`, effOpts(E.ACTIVES), { r: true })}
      ${rg ? field(`Valeur (${rg[0]}-${rg[1]})`, path + ".value", { type: "number", k: "int", min: rg[0], max: rg[1] }) : ""}
      ${trigger ? select("Déclencheur", path + ".trigger", trigOpts()) : ""}
      ${condHtml}
      ${desc ? `<p class="adv-admin-preview wide">→ ${esc(desc)}</p>` : ""}
      ${id === "summon_token" ? tokenFields(path + ".token") : ""}`;
  }

  // ------------------------------------------------------------ cartes (apercus)
  function ensureCards() {
    if (!cardsP) cardsP = call("cards").then((r) => { cards = r.cards; return cards; }).catch((e) => { cardsP = null; throw e; });
    return cardsP;
  }
  function bossDef(key, c) {
    let imageId = Number(c.imageId) || null;
    if (!imageId && c.imageCardId) { const src = cards.find((x) => x.id === Number(c.imageCardId)); imageId = src ? src.imageId : null; }
    return E.normCard({ key, name: c.name, rarity: c.rarity, glyph: c.glyph, imageId, tags: c.tags, combatStats: c });
  }
  const commDef = (c) => E.normCard({ key: "card:" + c.id, name: c.name, artist: c.artist, rarity: c.promo ? "promo" : c.rarity, imageId: c.imageId, tags: c.tags, combatStats: c.stats });
  function entryDef(key) {
    const m = /^(?:card:)?(\d+)$/.exec(String(key));
    if (m) { const c = cards.find((x) => x.id === Number(m[1])); return c ? commDef(c) : null; }
    const b = C && C.bossCards[key];
    return b ? bossDef(key, b) : null;
  }
  const mini = (d) => `<span class="adv-ed-glyph">${d.imageId ? `<img src="${esc(API.thumbUrl(d.imageId))}" alt="" loading="lazy" />` : esc(d.glyph || "🂠")}</span>`;
  const icons = (d) => [...d.passives.map((p) => (E.PASSIVES[p.id] || {}).icon), ...d.actives.map((a) => (E.ACTIVES[a.id] || {}).icon)].filter(Boolean).join("");
  const cardPreview = (d) => `<div class="adv-panel adv-ed-cardprev">${AdvUI.card(d)}<div class="adv-ed-cardtip">${AdvUI.detailHtml(d)}</div></div>`;

  // ------------------------------------------------------------ onglets
  const loaded = {};
  function showTab(tab) {
    document.querySelectorAll("[data-adv-tab]").forEach((b) => { const on = b.dataset.advTab === tab; b.classList.toggle("active", on); b.classList.toggle("on", on); });
    document.querySelectorAll("[data-adv-pane]").forEach((p) => { p.hidden = p.dataset.advPane !== tab; });
    if (loaded[tab]) return;
    loaded[tab] = true;
    if (tab === "overview") overview();
    if (tab === "cards") loadCards();
    if (tab === "books" || tab === "boss" || tab === "rules") loadContent().then(() => { renderBooks(); renderBoss(); renderRules(); });
  }
  let contentP = null;
  function loadContent(force) {
    if (!contentP || force) contentP = Promise.all([call("content"), ensureCards().catch(() => [])]).then(([c]) => { C = c; return C; })
      .catch((e) => { contentP = null; ["adv-admin-books", "adv-admin-boss", "adv-admin-rules"].forEach((id) => { $(id).innerHTML = `<p class="error-box">${esc(friendlyError(e))}</p>`; }); throw e; });
    return contentP;
  }

  // ------------------------------------------------------------ vue d'ensemble
  async function overview() {
    try {
      const o = await call("overview");
      const at = o.launchAt ? new Date(o.launchAt).toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "long", timeStyle: "short" }) : "?";
      $("adv-admin-overview").innerHTML = `
        <p>${o.enabled ? "✅ Activée" : "⛔ Coupée"} · ouverture aux joueurs : <strong>${esc(at)}</strong> ${o.launchAt > Date.now() ? `(dans ${Math.ceil((o.launchAt - Date.now()) / 86400000)} j)` : "(ouverte)"} · avant-première admins : ${o.early ? "oui" : "non"} · ${o.players} joueur${o.players > 1 ? "s" : ""} ont commencé.</p>
        ${o.books.map((b) => `<details class="adv-admin-book" open><summary><strong>${esc(b.title)}</strong> <small class="muted">${esc(b.id)}</small> — ${b.finished} joueur${b.finished > 1 ? "s" : ""} ont fini le livre${b.reward ? ` (récompense : ${esc(b.reward.name)}, carte n°${b.reward.cardId})` : " (aucune carte promo)"}</summary>
          <table><thead><tr><th>Chapitre</th><th>Boss</th><th>Vaincu par</th><th>Victoires</th><th>Défaites</th><th>Taux</th></tr></thead><tbody>
          ${b.chapters.map((c) => `<tr><td>${esc(c.title)}</td><td>${esc(c.bossName)}</td><td>${c.beaten}</td><td>${c.wins}</td><td>${c.losses}</td><td>${c.wins + c.losses ? Math.round((c.wins / (c.wins + c.losses)) * 100) + " %" : "—"}</td></tr>`).join("")}
          </tbody></table></details>`).join("")}`;
    } catch (e) { $("adv-admin-overview").innerHTML = `<p class="error-box">${esc(friendlyError(e))}</p>`; }
  }

  // ------------------------------------------------------------ livres : liste
  function coverHtml(b) {
    const img = b.coverImage ? `<img src="${esc(imgSrc(b.coverImage))}" alt="" />` : "";
    const stamp = b.stamp != null ? b.stamp : b.theme === "iris" ? "Confidentiel" : "";
    return `<div class="adv-panel"><div class="adv-cover adv-theme-${esc(b.theme || "default")}"${b.accent ? ` style="--accent:${esc(b.accent)}"` : ""}>
      ${img}<span class="adv-cover-glyph" aria-hidden="true">${esc(b.glyph || "📕")}</span>
      ${stamp ? `<span class="adv-cover-stamp">${esc(stamp)}</span>` : ""}${b.hidden ? `<span class="adv-cover-draft">Brouillon</span>` : ""}
      <strong class="adv-cover-title">${esc(b.title || "Sans titre")}</strong>${b.subtitle ? `<small>${esc(b.subtitle)}</small>` : ""}
    </div></div>`;
  }
  function renderBooks() {
    if (!C) return;
    if (draft) return renderEditor();
    const books = C.books || [];
    $("adv-admin-books").innerHTML = `
      <div class="adv-ed-toolbar"><button type="button" class="btn" data-b-new>+ Nouveau livre</button><a class="btn-ghost" href="bibliotheque.html" target="_blank" rel="noopener">Ouvrir la bibliothèque ↗</a>
        <small class="muted">Les livres s'affichent dans cet ordre. Un brouillon n'est visible que des admins et du compte test.</small></div>
      <div class="adv-ed-books">${books.map((b, i) => `
        <article class="adv-ed-book">
          ${coverHtml(b)}
          <div class="adv-ed-book-text">
            <strong>${esc(b.title)}</strong>
            <small class="muted">${esc(b.id)} · ${(b.chapters || []).length} chapitre${(b.chapters || []).length > 1 ? "s" : ""}${b.unlockDate ? ` · sort le ${esc(fmtDate(b.unlockDate))}` : " · sort avec la bibliothèque"}</small>
            <small>${(b.chapters || []).map((c) => `${esc(c.bossGlyph || "👤")} ${esc(c.bossName)} (${c.bossHp} PV, ${(c.deck || []).length} cartes)`).join(" → ")}</small>
            ${b.hidden ? `<span class="pill">Brouillon</span>` : `<span class="pill ok">Publié</span>`}
            <div class="adv-admin-actions">
              <button type="button" class="btn" data-b-edit="${i}">Modifier</button>
              <button type="button" class="btn-ghost" data-b-move="${i}" data-dir="-1" ${i === 0 ? "disabled" : ""} title="Monter">↑</button>
              <button type="button" class="btn-ghost" data-b-move="${i}" data-dir="1" ${i === books.length - 1 ? "disabled" : ""} title="Descendre">↓</button>
              <button type="button" class="btn-ghost" data-b-dup="${i}">Dupliquer</button>
              <button type="button" class="btn-ghost" data-b-hide="${i}">${b.hidden ? "Publier" : "Repasser en brouillon"}</button>
              <button type="button" class="btn-ghost danger" data-b-del="${i}">Supprimer</button>
            </div>
          </div>
        </article>`).join("") || `<p class="muted">Aucun livre : crée le premier.</p>`}</div>`;
  }
  async function saveBookList(books, msg) {
    try { C = { ...C, ...(await call("saveBooks", { books })) }; Toast.success(msg); renderBooks(); renderBoss(); return true; }
    catch (e) { Toast.error(errText(e)); return false; }
  }
  const newChapter = (n) => ({ id: "ch_" + n, title: "Chapitre " + n, bossName: "Boss " + n, bossGlyph: "👤", bossPortrait: "", bossDesc: "", bossHp: 15 + n * 5,
    bossPower: { name: "Pouvoir", cost: 2, desc: "", options: [{ effect: "deal_dmg", value: 1 }] }, dialogues: { intro: "", halfHp: "", victory: "", defeat: "" }, deck: [] });
  function uniqueId(base, taken) { let id = base, n = 2; while (taken.includes(id)) id = `${base}_${n++}`.slice(0, 40); return id; }
  function openEditor(i, book) {
    draft = clone(book);
    draft.chapters = draft.chapters || [];
    draft.bonusEffect = draft.bonusEffect || { stat: "def", value: 1 };
    draft.playerPower = draft.playerPower || null;
    draft.chapters.forEach((c) => { c.dialogues = c.dialogues || {}; c.deck = c.deck || []; if (c.bossPower && !Array.isArray(c.bossPower.options)) c.bossPower = { name: c.bossPower.name, cost: c.bossPower.cost, desc: c.bossPower.desc || "", options: [{ effect: c.bossPower.effect, value: c.bossPower.value, token: c.bossPower.token }] }; });
    draftIdx = i; dirty = i < 0; openCh = new Set([0]); rewardEdit = null;
    renderEditor();
    $("adv-admin-books").scrollIntoView({ block: "start", behavior: "smooth" });
  }
  async function closeEditor() {
    if (dirty && !(await Confirm.show("Quitter sans enregistrer les changements de ce livre ?", { title: "Changements non enregistrés", confirmText: "Quitter", dangerous: true }))) return;
    draft = null; dirty = false; rewardEdit = null; renderBooks();
  }

  // ------------------------------------------------------------ livres : editeur
  function renderEditor() {
    const box = $("adv-admin-books");
    box.querySelectorAll("details[data-ch]").forEach((d) => { if (d.open) openCh.add(Number(d.dataset.ch)); else openCh.delete(Number(d.dataset.ch)); });
    const secOpen = {};
    box.querySelectorAll("details[data-sec]").forEach((d) => { secOpen[d.dataset.sec] = d.open; });
    const so = (k, def) => (k in secOpen ? secOpen[k] : def) ? "open" : "";
    const b = draft;
    const pp = b.playerPower;
    const rewards = C.rewards || [];
    const rewardValue = (r) => r.key || String(r.id);
    const curReward = rewards.find((r) => rewardValue(r) === String(b.rewardCardId || "") || String(r.id) === String(b.rewardCardId || ""));
    box.innerHTML = `
      <div class="adv-ed">
        <div class="adv-ed-head">
          <button type="button" class="btn-ghost" data-ed-back>← Livres</button>
          <h3>${esc(b.title || "Nouveau livre")}</h3>
          <span class="pill warn" id="adv-ed-dirty" ${dirty ? "" : "hidden"}>Non enregistré</span>
          <button type="button" class="btn" data-ed-save>Enregistrer le livre</button>
        </div>
        <details class="adv-ed-sec" data-sec="book" ${so("book", true)}><summary>📖 Le livre</summary>
          <div class="adv-ed-bookgrid">
            <div class="adv-ed-coverprev">${coverHtml(b)}</div>
            <div class="admin-form adv-admin-grid">
              ${field("Titre", "title", { r: true })}
              ${field("Sous-titre", "subtitle", { r: true })}
              ${field("Identifiant", "id", { help: "Lettres minuscules, chiffres, _. Ne plus le changer une fois le livre ouvert : la progression y est rattachée." })}
              ${field("Emoji de couverture", "glyph", { r: true })}
              ${select("Thème", "theme", THEMES, { r: true })}
              ${field("Couleur d'accent", "accent", { type: "color", r: true, help: "Thème « Couleur d'accent », titres et combat." })}
              ${field("Tampon sur la couverture", "stamp", { r: true, ph: "ex. Confidentiel (vide = aucun)" })}
              ${field("Sortie du livre", "unlockDate", { k: "date", help: "Vide = avec l'ouverture de la bibliothèque." })}
              ${field("Brouillon (admins et compte test seulement)", "hidden", { type: "checkbox", r: true })}
              ${field("Résumé", "desc", { area: true, rows: 3, wide: true })}
              ${imgField("Image de couverture (remplace le fond, 3:4)", "coverImage")}
            </div>
          </div>
        </details>
        <details class="adv-ed-sec" data-sec="bonus" ${so("bonus", true)}><summary>🎁 Bonus, pouvoir du joueur et récompense</summary>
          <div class="admin-form adv-admin-grid">
            ${field("Tag bonus", "bonusTag", { ph: "ex. iris", help: "Les cartes du joueur portant ce tag reçoivent le bonus." })}
            ${select("Bonus sur", "bonusEffect.stat", [["def", "Défense"], ["atk", "Attaque"]])}
            ${field("Valeur du bonus (0-5)", "bonusEffect.value", { type: "number", k: "int", min: 0, max: 5 })}
          </div>
          <h4>Pouvoir du joueur</h4>
          ${pp ? `<div class="admin-form adv-admin-grid">
            ${field("Nom", "playerPower.name")}
            ${field("Coût (0-8)", "playerPower.cost", { type: "number", k: "int", min: 0, max: 8 })}
            ${select("Cible", "playerPower.target", [["choose", "Au choix du joueur"], ["", "Au hasard"]])}
            ${effectFields("playerPower", "effect")}
            ${field("Description affichée (facultatif)", "playerPower.desc", { wide: true })}
          </div><button type="button" class="btn-ghost" data-pp-off>Retirer le pouvoir du joueur</button>` : `<p class="muted">Aucun pouvoir pour le joueur dans ce livre.</p><button type="button" class="btn-ghost" data-pp-on>+ Donner un pouvoir au joueur</button>`}
          <h4>Carte promo de fin de livre</h4>
          <div class="admin-form adv-admin-grid">
            <label class="wide">Récompense (une seule fois, jamais dans les boosters)<select data-p="rewardCardId" data-r>
              <option value="">Aucune</option>
              ${rewards.map((r) => `<option value="${esc(rewardValue(r))}" ${curReward && curReward.id === r.id ? "selected" : ""}>${esc(r.name)} — n°${r.id}${r.adventure ? "" : " (promo hors Aventures)"}</option>`).join("")}
            </select></label>
          </div>
          <div class="adv-admin-actions">
            <button type="button" class="btn-ghost" data-rw-new>+ Créer une nouvelle carte promo</button>
            ${curReward && curReward.adventure ? `<button type="button" class="btn-ghost" data-rw-edit="${curReward.id}">Modifier cette carte</button><button type="button" class="btn-ghost" data-goto-card="${curReward.id}">Ses stats de combat</button>` : ""}
          </div>
          ${rewardEdit ? rewardForm() : curReward ? `<p class="muted adv-ed-rwline">${curReward.imageId ? `<img src="${esc(API.thumbUrl(curReward.imageId))}" alt="" />` : "🖼️ pas encore d'illustration"} ${esc(curReward.description || "")}</p>` : ""}
        </details>
        <h4 class="adv-ed-h">Chapitres <small class="muted">(dans l'ordre ; chacun s'ouvre quand le précédent est battu)</small></h4>
        ${b.chapters.map((c, i) => chapterHtml(c, i)).join("")}
        <div class="adv-admin-actions"><button type="button" class="btn-ghost" data-ch-add>+ Ajouter un chapitre</button></div>
        <details class="adv-ed-sec" data-sec="json" ${so("json", false)}><summary>{ } JSON du livre (copier / coller entre serveurs)</summary>
          <textarea id="adv-ed-json" rows="10" spellcheck="false">${esc(JSON.stringify(b, null, 2))}</textarea>
          <div class="adv-admin-actions"><button type="button" class="btn-ghost" data-ed-json>Remplacer le livre par ce JSON</button></div>
        </details>
        <div class="adv-ed-foot"><button type="button" class="btn" data-ed-save>Enregistrer le livre</button><button type="button" class="btn-ghost" data-ed-back>Annuler</button></div>
      </div>`;
  }
  function chapterHtml(c, i) {
    const n = draft.chapters.length;
    const base = `chapters.${i}`;
    const opts = (c.bossPower && c.bossPower.options) || [];
    const sim = simRes[i];
    return `<details class="adv-ed-ch" data-ch="${i}" ${openCh.has(i) ? "open" : ""}>
      <summary><span class="adv-ed-chglyph">${c.bossPortrait ? `<img src="${esc(imgSrc(c.bossPortrait))}" alt="" />` : esc(c.bossGlyph || "👤")}</span>
        <strong>Chapitre ${i + 1} — ${esc(c.title || "")}</strong> <small class="muted">${esc(c.bossName || "")} · ${c.bossHp} PV · ${c.deck.length} cartes</small>
        <span class="adv-ed-chbtns">
          <button type="button" class="btn-ghost" data-ch-move="${i}" data-dir="-1" ${i === 0 ? "disabled" : ""} title="Monter">↑</button>
          <button type="button" class="btn-ghost" data-ch-move="${i}" data-dir="1" ${i === n - 1 ? "disabled" : ""} title="Descendre">↓</button>
          <button type="button" class="btn-ghost" data-ch-dup="${i}">Dupliquer</button>
          <button type="button" class="btn-ghost danger" data-ch-del="${i}" ${n === 1 ? "disabled" : ""}>Supprimer</button>
        </span></summary>
      <div class="admin-form adv-admin-grid">
        ${field("Titre du chapitre", base + ".title", { r: true })}
        ${field("Identifiant", base + ".id", { help: "Unique dans le livre ; ne plus changer une fois ouvert." })}
        ${field("Nom du boss", base + ".bossName", { r: true })}
        ${field("Emoji du boss", base + ".bossGlyph", { r: true })}
        ${field("PV du boss (1-99)", base + ".bossHp", { type: "number", k: "int", min: 1, max: 99, r: true, help: "Conseil : 20 à 35." })}
        ${field("Présentation du boss", base + ".bossDesc", { area: true, wide: true })}
        ${imgField("Portrait du boss (carré)", base + ".bossPortrait")}
      </div>
      <h5>Pouvoir du boss</h5>
      ${c.bossPower ? `<div class="admin-form adv-admin-grid">
        ${field("Nom", base + ".bossPower.name")}
        ${field("Coût (0-8)", base + ".bossPower.cost", { type: "number", k: "int", min: 0, max: 8 })}
        ${field("Description affichée (facultatif)", base + ".bossPower.desc", { wide: true })}
      </div>
      <p class="muted">L'IA essaie les options dans l'ordre et utilise la première dont la condition est remplie.</p>
      ${opts.map((o, j) => `<div class="adv-ed-opt"><div class="admin-form adv-admin-grid"><strong class="wide">Option ${j + 1}</strong>${effectFields(`${base}.bossPower.options.${j}`, "effect", { cond: true })}</div>
        <button type="button" class="btn-ghost danger" data-opt-del="${i}" data-j="${j}" ${opts.length === 1 ? "disabled" : ""}>Retirer</button></div>`).join("")}
      <div class="adv-admin-actions">${opts.length < 4 ? `<button type="button" class="btn-ghost" data-opt-add="${i}">+ Option</button>` : ""}<button type="button" class="btn-ghost" data-bp-off="${i}">Pas de pouvoir</button></div>`
      : `<p class="muted">Ce boss n'a pas de pouvoir.</p><button type="button" class="btn-ghost" data-bp-on="${i}">+ Donner un pouvoir</button>`}
      <h5>Répliques</h5>
      <div class="admin-form adv-admin-grid">
        ${field("Début du combat", base + ".dialogues.intro", { area: true })}
        ${field("À la moitié de ses PV", base + ".dialogues.halfHp", { area: true })}
        ${field("Quand tu gagnes", base + ".dialogues.victory", { area: true })}
        ${field("Quand tu perds", base + ".dialogues.defeat", { area: true })}
      </div>
      <h5>Deck du boss</h5>
      <div id="adv-ed-deck-${i}">${deckList(i)}</div>
      <div class="adv-ed-pick">
        <input type="search" data-deck-q="${i}" placeholder="Ajouter une carte : nom, #tag, n° de carte… (cartes des boss en premier)" />
        <select data-deck-copy="${i}"><option value="">Copier le deck d'un autre chapitre…</option>${(C.books || []).flatMap((bk) => (bk.chapters || []).map((ch) => `<option value="${esc(bk.id + "|" + ch.id)}">${esc(bk.title)} — ${esc(ch.bossName)} (${(ch.deck || []).length})</option>`)).join("")}</select>
        <div class="adv-ed-results" id="adv-ed-res-${i}"></div>
      </div>
      <h5>Équilibrage</h5>
      <div class="adv-admin-actions"><button type="button" class="btn-ghost" data-sim="${i}">🎲 Simuler 150 combats</button>
        <span class="adv-ed-sim" id="adv-ed-sim-${i}">${sim ? simText(sim) : `<small class="muted">Un joueur automatique avec le deck de prêt affronte ce boss (version en cours d'édition, sans enregistrer). Repère : premier chapitre ≥ 85 %, dernier 30 à 50 %.</small>`}</span></div>
    </details>`;
  }
  const simText = (r) => r.error ? `<span class="error-box">${esc(r.error)}</span>` : `<strong>${Math.round(r.rate * 100)} %</strong> de victoires sur ${r.games} combats · ${r.rounds.toFixed(1)} tours en moyenne${r.games > r.wins ? ` · en cas de défaite, le boss garde ${r.bossHpLeft.toFixed(1)} PV` : ""}`;
  function deckList(i) {
    const deck = draft.chapters[i].deck;
    const counts = new Map();
    deck.forEach((k) => counts.set(k, (counts.get(k) || 0) + 1));
    const defs = deck.map(entryDef).filter(Boolean);
    const curve = Array(9).fill(0);
    defs.forEach((d) => { curve[Math.min(8, d.cost)]++; });
    const max = Math.max(1, ...curve);
    const avg = defs.length ? defs.reduce((s, d) => s + d.cost, 0) / defs.length : 0;
    const rows = [...counts].map(([k, n]) => {
      const d = entryDef(k);
      return `<li class="${d ? "" : "missing"}">${d ? mini(d) : "❓"}<span class="adv-ed-dname"><strong>${esc(d ? d.name : k)}</strong> <small class="muted">${esc(/^(card:)?\d+$/.test(k) ? "carte n°" + k.replace("card:", "") : k)}</small></span>
        <span class="adv-ed-dstats">${d ? `⚡${d.cost} ⚔️${d.atk} 🛡${d.def} ${icons(d)}` : "introuvable"}</span>
        <span class="adv-ed-dcount"><button type="button" class="btn-ghost" data-deck-rm="${i}" data-key="${esc(k)}">−</button><b>${n}</b><button type="button" class="btn-ghost" data-deck-add="${i}" data-key="${esc(k)}">+</button></span></li>`;
    }).join("");
    return `<p class="adv-ed-deckhead"><strong>${deck.length} cartes</strong>${deck.length < 10 ? ` <span class="pill warn">court : le boss risque la fatigue</span>` : ""} · coût moyen ${avg.toFixed(1)}
      <span class="adv-ed-curve">${curve.map((v, c) => `<i style="--h:${Math.round((v / max) * 100)}%" title="${v} carte${v > 1 ? "s" : ""} à ${c}"><b>${c}</b></i>`).join("")}</span></p>
      ${rows ? `<ul class="adv-ed-deck">${rows}</ul>` : `<p class="muted">Deck vide : ajoute des cartes ci-dessous (14 conseillées).</p>`}`;
  }
  function deckSearch(i, q) {
    const res = $("adv-ed-res-" + i);
    q = q.trim().toLowerCase();
    if (!q) { res.innerHTML = ""; return; }
    const boss = Object.entries(C.bossCards || {}).map(([k, c]) => ({ key: k, d: bossDef(k, c), hay: `${k} ${c.name} ${(c.tags || []).map((t) => "#" + t).join(" ")}`.toLowerCase(), boss: true }));
    const comm = cards.map((c) => ({ key: "card:" + c.id, d: commDef(c), hay: `${c.id} ${c.name} ${c.artist || ""} ${c.tags.map((t) => "#" + t).join(" ")}`.toLowerCase() }));
    const hits = [...boss, ...comm].filter((x) => x.hay.includes(q) || x.key === "card:" + q).slice(0, 14);
    res.innerHTML = hits.length ? hits.map((x) => `<button type="button" class="adv-ed-hit" data-deck-add="${i}" data-key="${esc(x.key)}">${mini(x.d)}<span><strong>${esc(x.d.name)}</strong> <small class="muted">${x.boss ? "carte de boss" : "n°" + x.key.slice(5)}</small><br><small>⚡${x.d.cost} ⚔️${x.d.atk} 🛡${x.d.def} ${icons(x.d)}</small></span></button>`).join("")
      : `<p class="muted">Aucune carte. Crée-la dans l'onglet « Cartes des boss ».</p>`;
  }
  function refreshDeck(i) {
    const el = $("adv-ed-deck-" + i);
    if (el) el.innerHTML = deckList(i);
    const sum = document.querySelector(`details[data-ch="${i}"] > summary small`);
    const c = draft.chapters[i];
    if (sum) sum.textContent = `${c.bossName || ""} · ${c.bossHp} PV · ${c.deck.length} cartes`;
  }
  function rewardForm() {
    const r = rewardEdit;
    return `<div class="adv-ed-reward">
      <strong>${r.cardId ? `Carte promo n°${r.cardId}` : "Nouvelle carte promo"}</strong>
      <div class="admin-form adv-admin-grid">
        ${field("Nom", "@rw.name")}
        ${select("Rareté", "@rw.rarity", (C.rarities || []).map((x) => [x.key, x.name]))}
        ${field("Tags de combat", "@rw.tags", { ph: "ex. iris, tech" })}
        ${field("Description", "@rw.description", { area: true, wide: true })}
        ${imgField("Illustration", "@rw.imageId")}
      </div>
      <p class="muted">Elle rejoint l'extension « Aventures » (jamais dans les boosters). Ses stats de combat se règlent dans l'onglet « Cartes des joueurs ».</p>
      <div class="adv-admin-actions"><button type="button" class="btn" data-rw-save>${r.cardId ? "Enregistrer la carte" : "Créer la carte et la choisir"}</button><button type="button" class="btn-ghost" data-rw-cancel>Annuler</button></div>
    </div>`;
  }
  async function saveReward() {
    const r = rewardEdit;
    if (!String(r.name || "").trim()) { Toast.error("La carte a besoin d'un nom."); return; }
    try {
      const res = await call("saveReward", { cardId: r.cardId || undefined, name: r.name, description: r.description, rarity: r.rarity, tags: r.tags, imageId: /^\d+$/.test(String(r.imageId || "")) ? Number(r.imageId) : undefined });
      C = { ...C, ...res };
      if (!r.cardId) { draft.rewardCardId = String(res.cardId); markDirty(); }
      rewardEdit = null;
      cardsP = null; ensureCards().catch(() => {});
      Toast.success(r.cardId ? "Carte promo enregistrée." : "Carte promo créée : enregistre le livre pour la garder comme récompense.");
      renderEditor();
    } catch (e) { Toast.error(errText(e)); }
  }
  async function saveDraft() {
    const books = clone(C.books || []);
    if (!draft.id) draft.id = uniqueId(slug(draft.title) || "livre", books.map((b) => b.id));
    if (draftIdx >= 0) books[draftIdx] = draft; else books.push(draft);
    try {
      C = { ...C, ...(await call("saveBooks", { books })) };
      if (draftIdx < 0) draftIdx = C.books.length - 1;
      draft = clone(C.books[draftIdx]);
      dirty = false;
      Toast.success(`« ${draft.title} » enregistré.`);
      renderEditor();
    } catch (e) { Toast.error(errText(e)); }
  }
  async function simulate(i) {
    const out = $("adv-ed-sim-" + i);
    out.innerHTML = `<small class="muted">Simulation…</small>`;
    try { simRes[i] = await call("simulate", { book: draft, chapterIndex: i, games: 150 }); }
    catch (e) { simRes[i] = { error: errText(e) }; }
    out.innerHTML = simText(simRes[i]);
  }

  // ------------------------------------------------------------ cartes des boss
  function usedIn(key) {
    const out = [];
    for (const b of C.books || []) for (const ch of b.chapters || []) { const n = (ch.deck || []).filter((x) => x === key).length; if (n) out.push(`${ch.bossName} ×${n}`); }
    return out;
  }
  function renderBoss() {
    if (!C) return;
    const box = $("adv-admin-boss");
    const q = (($("adv-bc-q") || {}).value || "").trim().toLowerCase();
    const entries = Object.entries(C.bossCards || {}).filter(([k, c]) => !q || `${k} ${c.name} ${(c.tags || []).map((t) => "#" + t).join(" ")}`.toLowerCase().includes(q));
    box.innerHTML = `
      <div class="adv-ed-toolbar"><button type="button" class="btn" data-bc-new>+ Nouvelle carte de boss</button>
        <input type="search" id="adv-bc-q" placeholder="Chercher (nom, id, #tag)…" value="${esc(q)}" />
        <small class="muted">${Object.keys(C.bossCards || {}).length} cartes. Elles ne servent qu'aux decks des boss : jamais dans les boosters ni dans les collections.</small></div>
      <div id="adv-bc-editor">${bossDraft ? bossEditor() : ""}</div>
      <div class="adv-panel adv-ed-bcgrid">${entries.map(([k, c]) => {
        const d = bossDef(k, c);
        const used = usedIn(k);
        return `<article class="adv-ed-bc ${bossKey === k ? "on" : ""}">${AdvUI.card(d)}
          <div><strong>${esc(c.name)}</strong><br><small class="muted">${esc(k)}</small><br><small>${esc(E.describe(d).join(" · ") || "Aucun effet")}</small><br>
          <small class="${used.length ? "" : "muted"}">${used.length ? "Dans : " + esc(used.join(", ")) : "Dans aucun deck"}</small>
          <div class="adv-admin-actions"><button type="button" class="btn-ghost" data-bc-edit="${esc(k)}">Modifier</button><button type="button" class="btn-ghost" data-bc-dup="${esc(k)}">Dupliquer</button><button type="button" class="btn-ghost danger" data-bc-del="${esc(k)}" ${used.length ? "disabled title=\"Retire-la d'abord des decks\"" : ""}>Supprimer</button></div></div>
        </article>`;
      }).join("") || `<p class="muted">Aucune carte.</p>`}</div>`;
  }
  function editBoss(key, card, isNew) {
    const c = clone(card);
    c.passives = [...(c.passives || []), ...(c.passive ? [c.passive] : [])];
    c.actives = [...(c.actives || []), ...(c.active ? [c.active] : [])];
    delete c.passive; delete c.active;
    c.key = key;
    bossDraft = c; bossKey = isNew ? null : key; bossNew = isNew;
    renderBoss();
    $("adv-bc-editor").scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
  function bossEditor() {
    const c = bossDraft;
    const d = bossDef(c.key || "x", c);
    return `<div class="adv-ed-bcedit">
      <div class="adv-ed-bcprev">${cardPreview(d)}</div>
      <div>
        <h4>${bossNew ? "Nouvelle carte de boss" : esc(c.name)}</h4>
        <div class="admin-form adv-admin-grid">
          ${field("Nom", "@bc.name", { r: true })}
          ${bossNew ? field("Identifiant", "@bc.key", { ph: "adv_monlivre_garde", help: "Minuscules, chiffres et _ ; utilisé dans les decks." }) : `<label>Identifiant<input value="${esc(c.key)}" disabled /></label>`}
          ${field("Emoji", "@bc.glyph", { r: true })}
          ${select("Rareté (couleur du cadre)", "@bc.rarity", Object.entries(RAR), { r: true })}
          ${field("Coût (0-8)", "@bc.cost", { type: "number", k: "int", min: 0, max: 8, r: true })}
          ${field("Attaque (0-12)", "@bc.atk", { type: "number", k: "int", min: 0, max: 12, r: true })}
          ${field("Défense (1-15)", "@bc.def", { type: "number", k: "int", min: 1, max: 15, r: true })}
          ${field("Tags", "@bc.tags", { k: "tags", r: true, ph: "iris, tech" })}
          ${field("Artiste (facultatif)", "@bc.artist")}
          ${field("Illustration d'une carte existante (n°)", "@bc.imageCardId", { type: "number", k: "int", min: 0, r: true, help: "Ou envoie une image ci-dessous." })}
          ${imgField("Illustration", "@bc.imageId")}
        </div>
        <h5>Effets passifs</h5>
        ${c.passives.map((p, j) => { const rg = rangeOf(E.PASSIVES, p.id); return `<div class="adv-ed-opt"><div class="admin-form adv-admin-grid">${select("Passif", `@bc.passives.${j}.id`, effOpts(E.PASSIVES), { r: true })}${rg ? field(`Valeur (${rg[0]}-${rg[1]})`, `@bc.passives.${j}.value`, { type: "number", k: "int", min: rg[0], max: rg[1], r: true }) : ""}</div><button type="button" class="btn-ghost danger" data-bc-rm="passives" data-j="${j}">Retirer</button></div>`; }).join("")}
        ${c.passives.length < 3 ? `<button type="button" class="btn-ghost" data-bc-add="passives">+ Passif</button>` : ""}
        <h5>Effets actifs</h5>
        ${c.actives.map((a, j) => `<div class="adv-ed-opt"><div class="admin-form adv-admin-grid">${effectFields(`@bc.actives.${j}`, "id", { trigger: true })}</div><button type="button" class="btn-ghost danger" data-bc-rm="actives" data-j="${j}">Retirer</button></div>`).join("")}
        ${c.actives.length < 3 ? `<button type="button" class="btn-ghost" data-bc-add="actives">+ Actif</button>` : ""}
        <div class="adv-admin-actions adv-ed-foot"><button type="button" class="btn" data-bc-save>Enregistrer la carte</button><button type="button" class="btn-ghost" data-bc-cancel>Fermer</button></div>
      </div></div>`;
  }
  async function saveBossCards(map, msg) {
    try { C = { ...C, ...(await call("saveBossCards", { cards: map })) }; Toast.success(msg); return true; }
    catch (e) { Toast.error(errText(e)); return false; }
  }
  async function saveBossDraft() {
    const c = clone(bossDraft);
    const key = String(c.key || "").trim();
    delete c.key;
    if (!/^[a-z0-9_]{2,40}$/.test(key)) { Toast.error("Identifiant invalide : minuscules, chiffres et _ (2 à 40)."); return; }
    if (bossNew && C.bossCards[key]) { Toast.error(`L'identifiant ${key} existe déjà.`); return; }
    if (!Number(c.imageCardId)) delete c.imageCardId;
    if (!/^\d+$/.test(String(c.imageId || ""))) delete c.imageId;
    const map = { ...clone(C.bossCards), [key]: c };
    if (await saveBossCards(map, "Carte de boss enregistrée.")) { bossDraft = null; bossKey = key; renderBoss(); if (draft) renderEditor(); }
  }

  // ------------------------------------------------------------ regles et ouverture
  function renderRules() {
    if (!C) return;
    rulesDraft = { ...clone(C.rules), launchAt: C.schedule.launchAt, early: C.schedule.early !== false, enabled: !!C.enabled, loanText: (C.rules.loanDeck || []).join(", ") };
    const at = Date.parse(C.schedule.launchAt);
    $("adv-admin-rules").innerHTML = `
      <div class="admin-form adv-admin-grid">
        ${field("Bibliothèque activée", "@ru.enabled", { type: "checkbox", help: "Coupée : la page annonce une fermeture." })}
        ${field("Ouverture aux joueurs", "@ru.launchAt", { k: "date", help: at > Date.now() ? `Avant : teaser et compte à rebours (dans ${Math.ceil((at - Date.now()) / 86400000)} j).` : "Ouverte." })}
        ${field("Avant-première (admins et compte test)", "@ru.early", { type: "checkbox" })}
      </div>
      <h4>Règles du combat</h4>
      <div class="admin-form adv-admin-grid">
        ${field("PV du joueur", "@ru.playerHp", { type: "number", k: "int", min: 1, max: 99 })}
        ${field("Main de départ", "@ru.startHand", { type: "number", k: "int", min: 1, max: 7 })}
        ${field("Main max (au-delà : carte brûlée)", "@ru.handMax", { type: "number", k: "int", min: 1, max: 12 })}
        ${field("Énergie max (+1 par tour)", "@ru.energyMax", { type: "number", k: "int", min: 1, max: 10 })}
        ${field("Cartes en jeu par camp", "@ru.boardMax", { type: "number", k: "int", min: 1, max: 7 })}
        ${field("Tours max (au-delà : défaite)", "@ru.maxRounds", { type: "number", k: "int", min: 5, max: 99 })}
        ${field("Fatigue (deck vide : 1, 2, 3… dégâts)", "@ru.fatigue", { type: "checkbox" })}
      </div>
      <h4>Decks des joueurs</h4>
      <div class="admin-form adv-admin-grid">
        ${field("Taille min", "@ru.deckMin", { type: "number", k: "int", min: 1, max: 40 })}
        ${field("Taille max", "@ru.deckMax", { type: "number", k: "int", min: 1, max: 40 })}
        ${field("Exemplaires max", "@ru.maxCopies", { type: "number", k: "int", min: 1, max: 4 })}
        ${field("Exemplaires max (légendaires, uniques, promo)", "@ru.maxCopiesRare", { type: "number", k: "int", min: 1, max: 4 })}
        ${field("Decks sauvegardés par joueur", "@ru.maxDecks", { type: "number", k: "int", min: 1, max: 20 })}
        ${field("Deck de prêt (n° de cartes séparés par des virgules)", "@ru.loanText", { wide: true, help: "Vide = 14 communes et rares choisies automatiquement. Proposé seulement à qui n'a pas assez de cartes." })}
      </div>
      <div class="adv-admin-actions"><button type="button" class="btn" data-ru-save>Enregistrer</button></div>`;
  }
  async function saveRules() {
    const r = rulesDraft;
    const rules = {};
    for (const k of ["playerHp", "startHand", "handMax", "energyMax", "boardMax", "deckMin", "deckMax", "maxCopies", "maxCopiesRare", "maxRounds", "maxDecks"]) rules[k] = r[k];
    rules.fatigue = !!r.fatigue;
    rules.loanDeck = String(r.loanText || "").split(/[,;\s]+/).map(Number).filter((n) => n > 0);
    try {
      C = { ...C, ...(await call("saveRules", { rules, schedule: { launchAt: r.launchAt, early: !!r.early }, enabled: !!r.enabled })) };
      Toast.success("Règles enregistrées.");
      renderRules();
      loaded.overview = false;
    } catch (e) { Toast.error(errText(e)); }
  }

  // ------------------------------------------------------------ cartes des joueurs
  async function loadCards() {
    try { await ensureCards(); list(); }
    catch (e) { $("adv-admin-list").innerHTML = `<p class="error-box">${esc(friendlyError(e))}</p>`; }
  }
  function list() {
    const q = $("adv-admin-q").value.trim().toLowerCase();
    const only = $("adv-admin-custom").checked;
    const rows = cards.filter((c) => (!only || c.custom) && (!q || `${c.name} ${c.artist || ""} ${c.tags.map((t) => "#" + t).join(" ")} ${c.id}`.toLowerCase().includes(q))).slice(0, 120);
    $("adv-admin-list").innerHTML = rows.length ? `<table><thead><tr><th>Carte</th><th>Rareté</th><th>Stats</th><th>Effets</th><th>Tags</th><th></th></tr></thead><tbody>${rows.map((c) => `
      <tr><td><strong>${esc(c.name)}</strong> <small class="muted">n°${c.id}${c.artist ? " · " + esc(c.artist) : ""}${c.promo ? " · promo" : ""}</small></td>
        <td>${esc(RAR[c.rarity] || c.rarity)}</td>
        <td>${statLine(c.stats)} ${c.custom ? `<span class="pill">réglée</span>` : `<small class="muted">auto</small>`}</td>
        <td><small>${esc(fxLine(c.stats)) || "—"}</small></td>
        <td><small>${c.tags.map((t) => "#" + esc(t)).join(" ") || "—"}</small></td>
        <td><button type="button" class="btn-ghost" data-adv-edit="${c.id}">Modifier</button></td></tr>`).join("")}</tbody></table>${rows.length === 120 ? `<p class="muted">120 premières cartes : affine la recherche.</p>` : ""}` : `<p class="muted">Aucune carte.</p>`;
  }
  const opt = (lst, cur, none) => `<option value="">${none}</option>` + lst.map((k) => `<option value="${k}" ${k === cur ? "selected" : ""}>${esc(k)} — ${esc((E.PASSIVES[k] || E.ACTIVES[k] || {}).label || "")}</option>`).join("");
  function edit(id) {
    const c = cards.find((x) => x.id === id);
    if (!c) return;
    editing = c;
    const s = c.stats;
    const p = s.passive || (s.passives && s.passives[0]) || {};
    const a = s.active || (s.actives && s.actives[0]) || {};
    const box = $("adv-admin-edit");
    box.hidden = false;
    box.innerHTML = `
      <h3>${esc(c.name)} <small class="muted">n°${c.id} · ${esc(RAR[c.rarity] || c.rarity)}</small></h3>
      <p class="muted">Automatique : ${statLine(c.auto)} ${esc(fxLine(c.auto))}</p>
      <div class="admin-form adv-admin-grid">
        <label>Coût (0-8) <input type="number" id="ae-cost" min="0" max="8" value="${s.cost}" /></label>
        <label>Attaque (0-12) <input type="number" id="ae-atk" min="0" max="12" value="${s.atk}" /></label>
        <label>Défense (1-15) <input type="number" id="ae-def" min="1" max="15" value="${s.def}" /></label>
        <label>Effet passif <select id="ae-p">${opt(Object.keys(E.PASSIVES), p.id, "Aucun")}</select></label>
        <label>Valeur <input type="number" id="ae-pv" min="0" max="5" value="${p.value || 1}" /></label>
        <label>Effet actif <select id="ae-a">${opt(Object.keys(E.ACTIVES), a.id, "Aucun")}</select></label>
        <label>Valeur <input type="number" id="ae-av" min="0" max="5" value="${a.value || 1}" /></label>
        <label>Déclencheur <select id="ae-t">${E.TRIGGERS.map((t) => `<option value="${t}" ${t === (a.trigger || "on_play") ? "selected" : ""}>${esc(E.TRIGGER_LABEL[t])}</option>`).join("")}</select></label>
        <label class="wide">Tags (séparés par des virgules ; ex. iris, tech : bonus du livre I.R.I.S) <input id="ae-tags" value="${esc(c.tags.join(", "))}" /></label>
      </div>
      <p id="ae-preview" class="adv-admin-preview"></p>
      <div class="adv-admin-actions">
        <button type="button" class="btn" data-adv-save>Enregistrer</button>
        <button type="button" class="btn-ghost" data-adv-auto ${c.custom ? "" : "disabled"}>Revenir aux stats automatiques</button>
        <button type="button" class="btn-ghost" data-adv-close>Fermer</button>
      </div>`;
    preview();
    box.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
  function formStats() {
    const v = (id) => $(id).value;
    const s = { cost: Number(v("ae-cost")), atk: Number(v("ae-atk")), def: Number(v("ae-def")) };
    if (v("ae-p")) s.passive = { id: v("ae-p"), value: Number(v("ae-pv")) };
    if (v("ae-a")) s.active = { id: v("ae-a"), value: Number(v("ae-av")), trigger: v("ae-t") };
    return s;
  }
  function preview() {
    const n = E.normCard({ key: "x", combatStats: formStats() });
    $("ae-preview").textContent = `Aperçu (bornes appliquées) : ⚡${n.cost} ⚔️${n.atk} 🛡${n.def} — ${E.describe(n).join(" · ") || "aucun effet"}`;
  }
  async function save(stats) {
    try {
      const r = await call("setCard", { cardId: editing.id, stats, tags: $("ae-tags").value });
      Object.assign(editing, { stats: r.card.stats, tags: r.card.tags, custom: r.card.custom });
      Toast.success("Stats de combat enregistrées.");
      list(); edit(editing.id);
    } catch (e) { Toast.error(friendlyError(e)); }
  }

  // ------------------------------------------------------------ images
  function toWebpData(file, maxSize = 900) {
    return new Promise((resolve, reject) => {
      if (file.type === "image/gif") { const fr = new FileReader(); fr.onload = () => resolve({ data: String(fr.result).split(",")[1] || "", mime: file.type }); fr.onerror = reject; fr.readAsDataURL(file); return; }
      createImageBitmap(file).then((bm) => {
        const k = Math.min(1, maxSize / Math.max(bm.width, bm.height));
        const cv = document.createElement("canvas");
        cv.width = Math.max(1, Math.round(bm.width * k)); cv.height = Math.max(1, Math.round(bm.height * k));
        cv.getContext("2d").drawImage(bm, 0, 0, cv.width, cv.height);
        const url = cv.toDataURL("image/webp", 0.86);
        resolve(url.startsWith("data:image/webp") ? { data: url.split(",")[1], mime: "image/webp" } : { data: cv.toDataURL("image/png").split(",")[1], mime: "image/png" });
      }).catch(reject);
    });
  }
  async function upload(path, file) {
    if (file.size > 12 * 1024 * 1024) { Toast.error("Image trop lourde."); return; }
    try {
      const { data, mime } = await toWebpData(file);
      const r = await call("upload", { data, mime, fileName: file.name.replace(/\.[^.]+$/, "") + (mime === "image/webp" ? ".webp" : mime === "image/gif" ? ".gif" : ".png") });
      put(path, r.imageId);
      Toast.success("Image envoyée.");
      rerender(path);
    } catch (e) { Toast.error(errText(e)); }
  }
  function rerender(path) {
    if (path.startsWith("@bc.")) renderBoss();
    else if (path.startsWith("@ru.")) { /* rien */ } else renderEditor();
  }

  // ------------------------------------------------------------ evenements
  function readInput(el) {
    const k = el.dataset.k;
    if (k === "bool") return el.checked;
    if (k === "int") return el.value === "" ? undefined : Math.round(Number(el.value));
    if (k === "date") return fromLocal(el.value);
    if (k === "tags") return el.value.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean);
    return el.value;
  }
  function onInput(e) {
    const el = e.target;
    if (el.dataset.p != null) {
      let v = readInput(el);
      if (el.dataset.p === "playerPower.target") v = v || undefined;
      if (/\.(passive)\.id$/.test(el.dataset.p) && !v) { put(el.dataset.p.replace(/\.id$/, ""), undefined); }
      else put(el.dataset.p, v);
      if (e.type === "change" && el.dataset.r !== undefined) rerender(el.dataset.p);
      return;
    }
    if (el.dataset.cond != null || el.dataset.condn != null) {
      const path = el.dataset.cond || el.dataset.condn;
      const sel = document.querySelector(`[data-cond="${CSS.escape(path)}"]`);
      const nIn = document.querySelector(`[data-condn="${CSS.escape(path)}"]`);
      const kind = sel ? sel.value : "";
      put(path + ".if", kind ? (NEEDS_N.has(kind) ? `${kind}_${Math.max(1, Number(nIn && nIn.value) || 3)}` : kind) : undefined);
      if (e.type === "change" && el.dataset.cond != null) rerender(path);
      return;
    }
    if (el.dataset.deckQ != null && e.type === "input") deckSearch(Number(el.dataset.deckQ), el.value);
    if (el.id === "adv-bc-q" && e.type === "input") { const pos = el.selectionStart; renderBoss(); const s = $("adv-bc-q"); s.focus(); s.setSelectionRange(pos, pos); }
  }
  async function onClick(e) {
    const t = (sel) => e.target.closest(sel);
    let el;
    if ((el = t("[data-adv-tab]"))) return showTab(el.dataset.advTab);
    // Livres : liste
    if (t("[data-b-new]")) {
      const ids = (C.books || []).map((b) => b.id);
      return openEditor(-1, { id: uniqueId("livre_" + (ids.length + 1), ids), title: "Nouveau livre", subtitle: "", desc: "", theme: "default", glyph: "📕", stamp: "", accent: "", unlockDate: "", coverImage: "", hidden: true,
        bonusTag: "", bonusEffect: { stat: "def", value: 1 }, rewardCardId: "", playerPower: { name: "Coup de crayon", cost: 2, effect: "deal_dmg", value: 1, target: "choose", desc: "" }, chapters: [newChapter(1)] });
    }
    if ((el = t("[data-b-edit]"))) return openEditor(Number(el.dataset.bEdit), C.books[Number(el.dataset.bEdit)]);
    if ((el = t("[data-b-move]"))) {
      const i = Number(el.dataset.bMove), j = i + Number(el.dataset.dir);
      const books = clone(C.books); [books[i], books[j]] = [books[j], books[i]];
      return saveBookList(books, "Ordre des livres enregistré.");
    }
    if ((el = t("[data-b-dup]"))) {
      const src = clone(C.books[Number(el.dataset.bDup)]);
      src.id = uniqueId(src.id + "_copie", C.books.map((b) => b.id)); src.title += " (copie)"; src.hidden = true;
      return saveBookList([...clone(C.books), src], "Livre dupliqué (en brouillon).");
    }
    if ((el = t("[data-b-hide]"))) {
      const books = clone(C.books); const b = books[Number(el.dataset.bHide)];
      if (b.hidden && !(await Confirm.show(`Publier « ${b.title} » ? Les joueurs le verront dès que la bibliothèque (et sa date de sortie) le permet.`, { title: "Publier", confirmText: "Publier" }))) return;
      b.hidden = !b.hidden;
      return saveBookList(books, b.hidden ? "Livre repassé en brouillon." : "Livre publié.");
    }
    if ((el = t("[data-b-del]"))) {
      const b = C.books[Number(el.dataset.bDel)];
      if (!(await Confirm.show(`Supprimer « ${b.title} » ? La progression des joueurs sur ce livre ne sera plus affichée (elle reste en base : recréer un livre avec l'identifiant ${b.id} la retrouve). Les cartes promo déjà données restent.`, { title: "Supprimer le livre", confirmText: "Supprimer", dangerous: true }))) return;
      return saveBookList(C.books.filter((x) => x !== b), "Livre supprimé.");
    }
    // Livres : editeur
    if (t("[data-ed-back]")) return closeEditor();
    if (t("[data-ed-save]")) return saveDraft();
    if (t("[data-ed-json]")) {
      try { const v = JSON.parse($("adv-ed-json").value); if (!v || typeof v !== "object" || !Array.isArray(v.chapters)) throw new Error("bad"); const keep = draftIdx; openEditor(keep, v); dirty = true; markDirty(); Toast.success("JSON appliqué : enregistre pour le garder."); }
      catch (err) { Toast.error("JSON illisible : il faut un objet livre avec une liste chapters."); }
      return;
    }
    if (t("[data-pp-on]")) { draft.playerPower = { name: "Coup de crayon", cost: 2, effect: "deal_dmg", value: 1, target: "choose", desc: "" }; markDirty(); return renderEditor(); }
    if (t("[data-pp-off]")) { draft.playerPower = null; markDirty(); return renderEditor(); }
    if (t("[data-rw-new]")) { rewardEdit = { cardId: null, name: "", description: `Bibliothèque d’Aventures : ${draft.title}.`, rarity: "legendaire", tags: draft.bonusTag || "", imageId: "" }; return renderEditor(); }
    if ((el = t("[data-rw-edit]"))) { const r = C.rewards.find((x) => x.id === Number(el.dataset.rwEdit)); rewardEdit = { cardId: r.id, name: r.name, description: r.description, rarity: r.rarity, tags: r.tags.join(", "), imageId: r.imageId || "" }; return renderEditor(); }
    if (t("[data-rw-cancel]")) { rewardEdit = null; return renderEditor(); }
    if (t("[data-rw-save]")) return saveReward();
    if ((el = t("[data-goto-card]"))) { showTab("cards"); await ensureCards(); $("adv-admin-q").value = String(el.dataset.gotoCard); list(); return edit(Number(el.dataset.gotoCard)); }
    if ((el = t("[data-img-clear]"))) { put(el.dataset.imgClear, ""); return rerender(el.dataset.imgClear); }
    if (t("[data-ch-add]")) { const ids = draft.chapters.map((c) => c.id); const ch = newChapter(draft.chapters.length + 1); ch.id = uniqueId(ch.id, ids); draft.chapters.push(ch); openCh.add(draft.chapters.length - 1); markDirty(); return renderEditor(); }
    if ((el = t("[data-ch-move]"))) { e.preventDefault(); const i = Number(el.dataset.chMove), j = i + Number(el.dataset.dir); [draft.chapters[i], draft.chapters[j]] = [draft.chapters[j], draft.chapters[i]]; openCh = new Set([j]); markDirty(); return renderEditor(); }
    if ((el = t("[data-ch-dup]"))) { e.preventDefault(); const i = Number(el.dataset.chDup); const ch = clone(draft.chapters[i]); ch.id = uniqueId(ch.id + "_b", draft.chapters.map((c) => c.id)); ch.title += " (copie)"; draft.chapters.splice(i + 1, 0, ch); openCh = new Set([i + 1]); markDirty(); return renderEditor(); }
    if ((el = t("[data-ch-del]"))) {
      e.preventDefault();
      const i = Number(el.dataset.chDel);
      if (!(await Confirm.show(`Supprimer le chapitre « ${draft.chapters[i].title} » (${draft.chapters[i].bossName}) ?`, { title: "Supprimer le chapitre", confirmText: "Supprimer", dangerous: true }))) return;
      draft.chapters.splice(i, 1); openCh = new Set(); markDirty(); return renderEditor();
    }
    if ((el = t("[data-bp-on]"))) { draft.chapters[Number(el.dataset.bpOn)].bossPower = { name: "Pouvoir", cost: 2, desc: "", options: [{ effect: "deal_dmg", value: 1 }] }; markDirty(); return renderEditor(); }
    if ((el = t("[data-bp-off]"))) { draft.chapters[Number(el.dataset.bpOff)].bossPower = null; markDirty(); return renderEditor(); }
    if ((el = t("[data-opt-add]"))) { draft.chapters[Number(el.dataset.optAdd)].bossPower.options.push({ effect: "draw_card", value: 1 }); markDirty(); return renderEditor(); }
    if ((el = t("[data-opt-del]"))) { draft.chapters[Number(el.dataset.optDel)].bossPower.options.splice(Number(el.dataset.j), 1); markDirty(); return renderEditor(); }
    if ((el = t("[data-deck-add]"))) {
      const i = Number(el.dataset.deckAdd);
      if (draft.chapters[i].deck.length >= 30) { Toast.error("30 cartes au plus."); return; }
      draft.chapters[i].deck.push(el.dataset.key); markDirty(); return refreshDeck(i);
    }
    if ((el = t("[data-deck-rm]"))) {
      const i = Number(el.dataset.deckRm); const d = draft.chapters[i].deck; const at = d.lastIndexOf(el.dataset.key);
      if (at >= 0) d.splice(at, 1); markDirty(); return refreshDeck(i);
    }
    if ((el = t("[data-sim]"))) return simulate(Number(el.dataset.sim));
    // Cartes des boss
    if (t("[data-bc-new]")) return editBoss("", { name: "", glyph: "❔", rarity: "commune", tags: [], cost: 2, atk: 2, def: 2 }, true);
    if ((el = t("[data-bc-edit]"))) return editBoss(el.dataset.bcEdit, C.bossCards[el.dataset.bcEdit], false);
    if ((el = t("[data-bc-dup]"))) { const k = el.dataset.bcDup; const c = clone(C.bossCards[k]); c.name += " (copie)"; editBoss(uniqueId(k + "_b", Object.keys(C.bossCards)), c, true); return; }
    if ((el = t("[data-bc-del]"))) {
      const k = el.dataset.bcDel;
      if (!(await Confirm.show(`Supprimer la carte de boss « ${C.bossCards[k].name} » (${k}) ?`, { title: "Supprimer la carte", confirmText: "Supprimer", dangerous: true }))) return;
      const map = clone(C.bossCards); delete map[k];
      if (await saveBossCards(map, "Carte supprimée.")) { if (bossKey === k) { bossDraft = null; bossKey = null; } renderBoss(); }
      return;
    }
    if ((el = t("[data-bc-add]"))) { bossDraft[el.dataset.bcAdd].push(el.dataset.bcAdd === "passives" ? { id: "taunt" } : { id: "deal_dmg", value: 1, trigger: "on_play" }); return renderBoss(); }
    if ((el = t("[data-bc-rm]"))) { bossDraft[el.dataset.bcRm].splice(Number(el.dataset.j), 1); return renderBoss(); }
    if (t("[data-bc-save]")) return saveBossDraft();
    if (t("[data-bc-cancel]")) { bossDraft = null; return renderBoss(); }
    // Regles
    if (t("[data-ru-save]")) return saveRules();
    // Cartes des joueurs
    if ((el = t("[data-adv-edit]"))) return edit(Number(el.dataset.advEdit));
    if (t("[data-adv-save]")) return save(formStats());
    if (t("[data-adv-auto]")) return save(null);
    if (t("[data-adv-close]")) { $("adv-admin-edit").hidden = true; editing = null; }
  }
  async function onChange(e) {
    const el = e.target;
    if (el.dataset.img != null && el.files && el.files[0]) return upload(el.dataset.img, el.files[0]);
    if (el.dataset.deckCopy != null && el.value) {
      const i = Number(el.dataset.deckCopy);
      const [bid, cid] = el.value.split("|");
      const src = ((C.books.find((b) => b.id === bid) || {}).chapters || []).find((c) => c.id === cid);
      if (src && (!draft.chapters[i].deck.length || (await Confirm.show(`Remplacer les ${draft.chapters[i].deck.length} cartes du deck par celles de ${src.bossName} ?`, { title: "Copier un deck", confirmText: "Remplacer" })))) { draft.chapters[i].deck = [...src.deck]; markDirty(); refreshDeck(i); }
      el.value = "";
      return;
    }
    if (el.closest("#adv-admin-edit")) return preview();
    onInput(e);
  }

  document.addEventListener("DOMContentLoaded", () => {
    if (!Session.isLoggedIn() || !Session.isAdmin()) return;
    const root = $("adventures-admin");
    showTab("overview");
    root.addEventListener("input", (e) => { if (e.target.closest("#adv-admin-edit")) return preview(); onInput(e); });
    root.addEventListener("change", onChange);
    root.addEventListener("click", onClick);
    $("adv-admin-q").addEventListener("input", list);
    $("adv-admin-custom").addEventListener("change", list);
    window.addEventListener("beforeunload", (e) => { if (draft && dirty) { e.preventDefault(); e.returnValue = ""; } });
    $("adv-admin-reset").addEventListener("submit", async (e) => {
      e.preventDefault();
      const id = Number($("adv-admin-user").value);
      if (!id || !(await Confirm.show(`Effacer la progression du joueur n°${id} dans la Bibliothèque d'Aventures (chapitres, combat en cours ; la carte promo déjà reçue reste) ?`, { title: "Remettre à zéro", confirmText: "Effacer", dangerous: true }))) return;
      try { await call("resetPlayer", { userId: id }); Toast.success("Progression effacée."); overview(); } catch (err) { Toast.error(friendlyError(err)); }
    });
  });
})();

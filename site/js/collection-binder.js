// Page collection - mode Classeur : grille par extension (repliable), une
// vignette par variante possedee, modale avec navigation, actions rapides
// (decraft, echange, vitrine, fusion, restauration, craft d'une carte
// manquante), favoris, wishlist, cartes vues, selection multiple, grille
// compacte, plein ecran, couleur du classeur et pochettes.
// Donnees et filtres : collection-core.js (Coll).

(() => {
  const { FINISH_ORDER, FINISH_LABELS, QUALITY_ORDER, QUALITY_LABELS, state, escapeHtml } = Coll;
  const NEW_BADGE_WINDOW_SECONDS = 24 * 3600;
  const FAVORITES_KEY = "2gatcha_favorites";
  const SEEN_KEY = "2gatcha_seen_cards";
  const COLLAPSED_EXT_KEY = "2gatcha_collapsed_extensions";

  const prefs = Coll.prefs;
  let sortMode = prefs.sortMode || "extension";
  let missingOnly = !!prefs.missingOnly;
  let favoritesOnly = false;
  // Filtres par variante (finition, etat, #001) et vue Album.
  let finishFilter = "";
  let qualityFilter = "";
  let editionFilter = "";
  let firstOnly = false;
  let albumMode = !!prefs.albumMode;
  let albumExt = null;
  let albumPage = 0;
  let bulkSelectMode = false;
  const bulkSelected = new Set();
  const favorites = Coll.loadSet(FAVORITES_KEY);
  const seenCards = Coll.loadSet(SEEN_KEY);
  const collapsedExtensions = Coll.loadSet(COLLAPSED_EXT_KEY);

  const $ = (id) => document.getElementById(id);
  const cardOf = (id) => state.byId.get(id);
  const navKeyOf = (cardId, finish, quality) => `${cardId}::${finish}::${quality}`;
  function parseNavKey(navKey) {
    const [id, finish, quality] = navKey.split("::");
    return { cardId: Number(id), finish: finish || null, quality: quality || null };
  }
  function variantCopies(owned, finish, quality) {
    return (owned?.copies || []).filter((c) => Coll.finishOf(c) === finish && Coll.qualityOf(c) === quality);
  }
  // Fusion / restauration possibles pour CETTE variante (assez de doublons
  // identiques + palier de niveau atteint).
  function upgrades(card, owned, finish, quality) {
    const canAct = !card.isPromo && !!owned;
    const nextFinish = FINISH_ORDER[FINISH_ORDER.indexOf(finish) + 1];
    const nextQuality = QUALITY_ORDER[QUALITY_ORDER.indexOf(quality) + 1];
    return {
      nextFinish, nextQuality,
      finish: canAct && !!nextFinish && !featureNeed("finish", state.level) && (owned.finishCounts?.[finish] || 0) >= 5,
      quality: canAct && !!nextQuality && !featureNeed("quality", state.level) && (owned.qualityCounts?.[quality] || 0) >= 3
    };
  }
  const variantFilterActive = () => !!(finishFilter || qualityFilter || editionFilter || firstOnly);
  // editions : editions des exemplaires de la variante ("" = sans edition).
  function variantMatches(finish, quality, serials, editions = [""]) {
    return (!finishFilter || finish === finishFilter) && (!qualityFilter || quality === qualityFilter) && (!firstOnly || serials.includes(1)) && editionMatches(editionFilter, editions);
  }
  const copyEditions = (copies) => (copies || []).map((c) => (state.editions && state.editions.get(c.pullId)) || "");

  function canDisenchant(card) {
    return (!card.isPromo || card.isSecret) && card.rarity?.disenchantValue != null;
  }
  function disenchantLabel(card, finish, quality) {
    return card.isSecret ? "1 booster" : `${Coll.estimateDust(card.rarity.disenchantValue, finish, quality)} poussières`;
  }

  // ---------------------------------------------------------------- personnalisation
  function applyBinderAccent(hex) {
    if (hex) {
      document.documentElement.style.setProperty("--accent", hex);
      document.documentElement.style.setProperty("--accent-2", lightenColor(hex, 0.35));
    } else {
      document.documentElement.style.removeProperty("--accent");
      document.documentElement.style.removeProperty("--accent-2");
    }
    document.querySelectorAll(".binder-swatch").forEach((s) => s.classList.toggle("active", (s.dataset.accent || "") === (hex || "")));
  }

  // Pochettes : verrouillees selon le niveau (SLEEVE_UNLOCK_LEVEL, core.js,
  // pilotable par l'admin ; data-level de l'HTML en repli).
  function sleeveLevel(sw) {
    return (typeof SLEEVE_UNLOCK_LEVEL !== "undefined" && SLEEVE_UNLOCK_LEVEL[sw.dataset.sleeve] != null)
      ? SLEEVE_UNLOCK_LEVEL[sw.dataset.sleeve] : (Number(sw.dataset.level) || 1);
  }
  function applySleeve(sleeve) {
    if (sleeve) document.body.dataset.sleeve = sleeve; else delete document.body.dataset.sleeve;
    document.querySelectorAll(".sleeve-swatch").forEach((s) => s.classList.toggle("active", (s.dataset.sleeve || "") === (sleeve || "")));
  }
  function refreshSleeveLocks() {
    let currentIsLocked = false;
    const current = Coll.loadPrefs().sleeve || "";
    document.querySelectorAll(".sleeve-swatch").forEach((sw) => {
      const required = sleeveLevel(sw);
      const locked = state.level < required;
      sw.classList.toggle("locked", locked);
      sw.title = locked ? `Débloqué au niveau ${required}` : "";
      if (locked && sw.dataset.sleeve === current) currentIsLocked = true;
    });
    if (currentIsLocked) { applySleeve(""); Coll.savePrefs({ sleeve: "" }); }
  }

  // ---------------------------------------------------------------- vignettes
  function protectedTilesHtml(card) {
    const imgSrc = API.thumbUrl(card.imageId) || PLACEHOLDER_IMG; // vignette (2026-11-02)
    return (state.protectedMap.get(card.cardId) || []).filter((c) => variantMatches(Coll.finishOf(c), "mint", c.serialNumber === 1 ? [1] : [], copyEditions([c]))).map((c) => `
      <div class="collection-card protected-card" data-card-id="${card.cardId}" data-rarity="${card.rarity?.key || "commune"}" data-finish="${Coll.finishOf(c)}" data-quality="mint"${copyEditions([c])[0] ? ` data-edition="${copyEditions([c])[0]}"` : ""} title="Rangée dans ton coffre-fort : clique pour l'examiner">
        <button type="button" class="fav-btn ${favorites.has(card.cardId) ? "active" : ""}" data-fav-id="${card.cardId}" title="Favori" aria-label="Marquer comme favori">&#9733;</button>
        <div class="card-art">
          <img src="${imgSrc}" alt="${escapeHtml(card.name)}" loading="lazy" decoding="async" />
          ${Coll.finishOf(c) !== "normal" ? `<span class="finish-indicator" data-finish="${c.finish}">${FINISH_LABELS[c.finish]}</span>` : ""}
          <span class="quality-indicator" data-quality="mint">${QUALITY_LABELS.mint}</span>
          ${c.serialNumber === 1 ? `<span class="serial-one-badge">#001</span>` : ""}
          ${copyEditions([c])[0] ? editionBadge(copyEditions([c])[0]) : ""}
        </div>
        <div class="card-info">
          <div class="card-name">${escapeHtml(card.name)}</div>
          <span class="protected-badge">&#128274; Protégé</span>
          <div class="quick-actions-row">
            <button type="button" class="card-quick-action quick-showcase-btn ${state.showcase.has(card.cardId) ? "active" : ""}" data-act="showcase" title="${state.showcase.has(card.cardId) ? "Retirer de ma vitrine" : "Ajouter à ma vitrine"}" aria-label="${state.showcase.has(card.cardId) ? "Retirer de ma vitrine" : "Ajouter à ma vitrine"}">&#128444;</button>
            <a class="card-quick-action" href="coffre.html" title="Gérer au coffre-fort" aria-label="Gérer au coffre-fort">&#128274;</a>
          </div>
        </div>
      </div>`);
  }

  // Liste de souhaits (2026-10-21) : un coeur avec son libelle, distinct de
  // l'etoile des favoris (cartes possedees).
  const wishBtnInner = (on) => `<span class="wl-ico" aria-hidden="true">${on ? "&#9829;" : "&#9825;"}</span><span class="wl-txt">${on ? "Souhaitée" : "Souhaiter"}</span>`;

  function lockedTileHtml(card) {
    const imgSrc = API.thumbUrl(card.imageId) || PLACEHOLDER_IMG; // vignette (2026-11-02)
    const craftCost = Coll.craftCostOf(card);
    const coupon = Coll.couponOf(card);
    const craftable = card.inCatalog && !card.isPromo && craftCost != null && Coll.canCraftNow(card) && !Coll.isLocked("craft");
    const inWishlist = state.wishlist.has(card.cardId);
    const wl = inWishlist ? "Retirer de ma liste de souhaits" : "Ajouter à ma liste de souhaits : tu seras prévenu dès qu'elle est disponible";
    return `
      <div class="collection-card locked" data-rarity="${card.rarity?.key || "commune"}" data-card-id="${card.cardId}" data-promo="0">
        <button type="button" class="wishlist-btn ${inWishlist ? "active" : ""}" data-wishlist-id="${card.cardId}" title="${wl}" aria-label="${wl}">${wishBtnInner(inWishlist)}</button>
        <div class="card-art">
          <img src="${imgSrc}" alt="Carte non découverte" loading="lazy" decoding="async" />
          <span class="locked-card-number">${Coll.serial(state.cardNumber.get(card.cardId) || 0)}</span>
        </div>
        <div class="card-info">
          <div class="card-name">???</div>
          ${Coll.rarityBadge(card)}
          ${craftable ? `<button type="button" class="card-quick-action quick-craft-btn" data-card-id="${card.cardId}">&#10024; Crafter (${coupon ? `${craftCost - coupon.refund} avec ton bon` : craftCost})</button>` : ""}
        </div>
      </div>`;
  }

  // Une vignette par VARIANTE possedee (finition + qualite) : le decraft
  // d'une vignette cible exactement sa variante.
  // V2 (2026-11-07) : une seule vignette par carte (sa plus belle variante),
  // les autres exemplaires sont dans la fiche. "Par exemplaire" et la
  // selection multiple gardent une vignette par variante.
  const groupByCard = () => Coll.prefs.cv2Group !== "variant" && !bulkSelectMode;
  function cardTilesHtml(card, now) {
    const owned = state.ownedMap.get(card.cardId);
    const protectedTiles = protectedTilesHtml(card);
    if (!owned) return protectedTiles.length ? (groupByCard() ? [protectedTiles[protectedTiles.length - 1]] : protectedTiles) : [lockedTileHtml(card)];
    const grouped = groupByCard();
    const allVariants = Coll.buildVariants(owned).filter((v) => variantMatches(v.finish, v.quality, v.serialNumbers, copyEditions(v.copies)));
    const vaultN = (state.protectedMap.get(card.cardId) || []).length;

    const imgSrc = API.thumbUrl(card.imageId) || PLACEHOLDER_IMG; // vignette (2026-11-02)
    const isFav = favorites.has(card.cardId);
    const inShowcase = state.showcase.has(card.cardId);
    const canQuickAct = !card.isPromo;
    const disenchantable = canDisenchant(card);
    const bulkEligible = canQuickAct && card.rarity?.disenchantValue != null;
    const isNew = !!(owned.lastObtainedAt && (now - owned.lastObtainedAt) < NEW_BADGE_WINDOW_SECONDS && !seenCards.has(card.cardId));
    const name = escapeHtml(card.name);

    return (grouped && allVariants.length ? [allVariants[allVariants.length - 1]] : allVariants).map((variant, i) => {
      const { finish, quality } = variant;
      const count = grouped ? owned.count : variant.count;
      const navKey = navKeyOf(card.cardId, finish, quality);
      const inBulk = bulkSelectMode && bulkEligible;
      const checked = inBulk && bulkSelected.has(navKey);
      const up = upgrades(card, owned, finish, quality);
      const edCopy = state.editions ? variant.copies.find((c) => state.editions.has(c.pullId)) : null;
      const edition = edCopy ? state.editions.get(edCopy.pullId) : "";
      const gemCopy = state.gems && state.gems.size ? variant.copies.find((c) => state.gems.has(c.pullId)) : null;
      const gem = gemCopy ? state.gemInfo[state.gems.get(gemCopy.pullId)] : null;
      return `
        <div class="collection-card ${inBulk ? "bulk-mode" : ""} ${checked ? "selected" : ""} ${variant.copies.some((c) => state.starred && state.starred.has(c.pullId)) ? "has-star" : ""}" data-rarity="${card.rarity?.key || "commune"}" data-card-id="${card.cardId}" data-nav-key="${navKey}" data-promo="${card.isPromo ? "1" : "0"}" data-finish="${finish}" data-quality="${quality}"${edition ? ` data-edition="${edition}"` : ""}>
          ${isNew && i === 0 ? '<span class="new-badge">New</span>' : ""}
          ${inBulk ? `<label class="bulk-checkbox"><input type="checkbox" data-bulk-key="${navKey}" ${checked ? "checked" : ""} aria-label="Sélectionner ${name}" /></label>` : `<button type="button" class="fav-btn ${isFav ? "active" : ""}" data-fav-id="${card.cardId}" title="Favori" aria-label="Marquer comme favori">&#9733;</button>`}
          <div class="card-art" tabindex="0" role="button" aria-label="Voir la carte ${name}">
            <img src="${imgSrc}" alt="" loading="lazy" decoding="async" />
            ${finish !== "normal" ? `<span class="finish-indicator" data-finish="${finish}">${FINISH_LABELS[finish]}</span>` : ""}
            <span class="quality-indicator" data-quality="${quality}">${QUALITY_LABELS[quality]}</span>
            ${variant.serialNumbers.includes(1) ? `<span class="serial-one-badge" title="Premier exemplaire en circulation">#001</span>` : ""}
            ${edition ? editionBadge(edition) : ""}
            ${gem ? gemBadge(gem) : ""}
            <span class="tile-marks">${i === 0 && state.firstMine && state.firstMine.has(card.cardId) ? `<span class="first-mine-badge" title="Tu as été le premier du serveur à l'obtenir${state.firstMine.get(card.cardId) ? " (" + new Date(state.firstMine.get(card.cardId) * 1000).toLocaleDateString("fr-FR") + ")" : ""}">&#129351;</span>` : ""}${variant.copies.some((c) => state.starred && state.starred.has(c.pullId)) ? '<span class="star-badge" title="Exemplaire ★">&#9733;</span>' : ""}${variant.copies.some((c) => state.insured && state.insured.has(c.pullId)) ? '<span class="insured-badge" title="Exemplaire assuré">&#128737;&#65039;</span>' : ""}${variant.copies.some((c) => state.forged && state.forged.has(c.pullId)) ? '<span class="forged-badge" title="Forgée dans les flammes (arc-en-ciel obtenue en mode Hard)">&#128293;</span>' : ""}${state.mastered && state.mastered.has(card.cardId) ? '<span class="master-badge" title="Maître : les 6 finitions de cette carte">&#128081;</span>' : ""}</span>
          </div>
          <div class="card-info">
            <div class="card-name">${name}${card.isPromo && card.rarity?.key !== "unique" ? '<span class="promo-badge">Promo</span>' : ""}</div>
            ${Coll.rarityBadge(card)}
            <div class="count-badge">x${count}</div>
            ${grouped && (allVariants.length > 1 || vaultN) ? `<span class="cv2-stack" title="${allVariants.length} variante${allVariants.length > 1 ? "s" : ""} possédée${allVariants.length > 1 ? "s" : ""}${vaultN ? ` · ${vaultN} au coffre` : ""} : tout est dans la fiche">${allVariants.length > 1 ? `&#129695; ${allVariants.length}` : ""}${vaultN ? ` &#128274; ${vaultN}` : ""}</span>` : ""}
            ${(canQuickAct || disenchantable) ? `
              <div class="quick-actions-row">
                ${disenchantable ? `<button type="button" class="card-quick-action" data-act="disenchant" data-finish="${finish}" data-quality="${quality}" title="Décrafter contre ${disenchantLabel(card, finish, quality)}" aria-label="Décrafter">&#9851;</button>` : ""}
                ${canQuickAct ? `<button type="button" class="card-quick-action" data-act="trade" title="Proposer un échange" aria-label="Proposer un échange">&#8644;</button>` : ""}
                ${canQuickAct ? `<button type="button" class="card-quick-action quick-showcase-btn ${inShowcase ? "active" : ""}" data-act="showcase" title="${inShowcase ? "Retirer de ma vitrine" : "Ajouter à ma vitrine"}" aria-label="${inShowcase ? "Retirer de ma vitrine" : "Ajouter à ma vitrine"}">&#128444;</button>` : ""}
                ${up.finish ? `<button type="button" class="card-quick-action" data-act="finish" data-finish="${finish}" title="Fusionner 5x ${FINISH_LABELS[finish]} en ${FINISH_LABELS[up.nextFinish]}" aria-label="Améliorer la finition">&#10024;</button>` : ""}
                ${up.quality ? `<button type="button" class="card-quick-action" data-act="quality" data-quality="${quality}" title="Restaurer 3x ${QUALITY_LABELS[quality]} en ${QUALITY_LABELS[up.nextQuality]}" aria-label="Améliorer la qualité">&#128295;</button>` : ""}
              </div>` : ""}
          </div>
        </div>`;
    }).concat(grouped ? [] : protectedTiles);
  }

  // ---------------------------------------------------------------- grille
  function visibleCards() {
    let cards = Coll.filterCards(state.cards, { ownedOnlySearch: true });
    if (missingOnly) cards = cards.filter((c) => !Coll.isDiscovered(c.cardId));
    if (favoritesOnly) cards = cards.filter((c) => favorites.has(c.cardId));
    if (variantFilterActive()) {
      cards = cards.filter((c) => {
        const owned = state.ownedMap.get(c.cardId);
        if (owned && Coll.buildVariants(owned).some((v) => variantMatches(v.finish, v.quality, v.serialNumbers, copyEditions(v.copies)))) return true;
        return (state.protectedMap.get(c.cardId) || []).some((cp) => variantMatches(Coll.finishOf(cp), "mint", cp.serialNumber === 1 ? [1] : [], copyEditions([cp])));
      });
    }
    return cards;
  }

  function sortCards(cards) {
    const num = (c) => state.cardNumber.get(c.cardId) || 0;
    if (sortMode === "name") return [...cards].sort((a, b) => (a.name || "").localeCompare(b.name || ""));
    if (sortMode === "artist") return [...cards].sort((a, b) => (a.artist || "").localeCompare(b.artist || "") || (a.name || "").localeCompare(b.name || ""));
    if (sortMode === "recent") return [...cards].sort((a, b) => (state.ownedMap.get(b.cardId)?.lastObtainedAt || 0) - (state.ownedMap.get(a.cardId)?.lastObtainedAt || 0));
    // Par edition : cartes ayant un exemplaire en edition d'abord (ordre du
    // catalogue des editions), puis les autres ; nom ensuite.
    if (sortMode === "edition") {
      const best = (c) => Math.min(...copyEditions([...(state.ownedMap.get(c.cardId)?.copies || []), ...(state.protectedMap.get(c.cardId) || [])]).map(editionRank), 99);
      return [...cards].sort((a, b) => (best(a) - best(b)) || (a.name || "").localeCompare(b.name || ""));
    }
    // Par extension (SortOrder puis cle unique, pour garder chaque extension
    // contigue), puis numero de catalogue.
    return [...cards].sort((a, b) =>
      ((a.extension?.sortOrder ?? 999) - (b.extension?.sortOrder ?? 999)) ||
      (a.extension?.key || "").localeCompare(b.extension?.key || "") ||
      (num(a) - num(b)));
  }

  // Badge de set complet sur l'en-tete d'une extension (api/src/native/sets.js).
  function setChip(extKey) {
    const set = state.sets.find((x) => x.key === extKey);
    if (!set || !set.complete) return "";
    return set.claimed
      ? `<span class="set-chip set-chip-done" title="Set complet, récompense récupérée">&#127942; Complet</span>`
      : `<button type="button" class="set-chip set-chip-claim" data-claim-set="${set.extensionId}" title="Récupérer la récompense du set complet">&#127873; Récompense</button>`;
  }

  function render() {
    if (albumMode) { renderAlbum(); return; }
    const container = $("collection-grid");
    const now = Math.floor(Date.now() / 1000);
    const cards = visibleCards();
    if (!cards.length) {
      container.innerHTML = `<div class="empty-state">Aucune carte ne correspond.${missingOnly && !state.cards.some((c) => !Coll.isDiscovered(c.cardId)) ? " Il ne te manque aucune carte !" : ""}</div>`;
      updateBulkBar();
      return;
    }
    const sorted = sortCards(cards);
    let groups;
    if (sortMode === "extension") {
      groups = [];
      let current = null;
      for (const card of sorted) {
        const key = card.extension?.key || "__none__";
        if (!current || current.key !== key) { current = { key, name: card.extension?.name || "Sans extension", cards: [] }; groups.push(current); }
        current.cards.push(card);
      }
    } else {
      groups = [{ key: "__flat__", name: "", cards: sorted }];
    }
    const isDense = document.body.classList.contains("dense-view");
    const showHeadings = groups.length > 1;
    const gridCls = "collection-grid" + (isDense ? " dense" : "");
    gridCols = Coll.VGrid.cols(container, gridCls);
    container.innerHTML = groups.map((group) => {
      const ownedCount = group.cards.filter((c) => Coll.isDiscovered(c.cardId)).length;
      const collapsed = showHeadings && collapsedExtensions.has(group.key);
      return `
        <div class="collection-ext-group ${collapsed ? "collapsed" : ""}" data-ext-key="${escapeHtml(group.key)}">
          ${showHeadings ? `
            <h2 class="collection-extension-heading">
              <button type="button" class="ext-fold-toggle" aria-label="${collapsed ? "Déplier" : "Plier"} ${escapeHtml(group.name)}" aria-expanded="${!collapsed}">&#9662;</button>
              <span class="ext-heading-name">${escapeHtml(group.name)}</span>
              <span class="ext-heading-count">${ownedCount}/${group.cards.length}</span>
              ${setChip(group.key)}
            </h2>` : ""}
          ${Coll.VGrid.html(group.cards.flatMap((c) => cardTilesHtml(c, now)), gridCls, gridCols)}
        </div>`;
    }).join("");
    Coll.VGrid.fit(container);
    container.querySelectorAll(".collection-card:not(.locked):not(.protected-card)").forEach(Coll.attachTilt);
    updateBulkBar();
  }

  // Colonnes de la grille au dernier rendu : un changement (rotation,
  // fenetre redimensionnee) refait les blocs de la grille virtualisee.
  let gridCols = 0, resizeTimer = 0;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      const container = $("collection-grid");
      if (albumMode || !gridCols || !container || !container.querySelector(".vgrid")) return;
      const cls = "collection-grid" + (document.body.classList.contains("dense-view") ? " dense" : "");
      if (Coll.VGrid.cols(container, cls) !== gridCols) render();
    }, 200);
  });

  function visibleNavKeys() {
    return [...document.querySelectorAll("#collection-grid .collection-card[data-nav-key]")].map((el) => el.dataset.navKey);
  }

  // Delegation : un seul jeu d'ecouteurs pour toute la grille, pose une fois.
  function wireGrid() {
    const container = $("collection-grid");
    container.addEventListener("click", (e) => {
      const claim = e.target.closest("[data-claim-set]");
      if (claim) { e.stopPropagation(); Coll.claimSet(Number(claim.dataset.claimSet), claim); return; }
      if (albumClick(e)) return;
      const heading = e.target.closest(".collection-extension-heading");
      if (heading) {
        const groupEl = heading.closest(".collection-ext-group");
        const collapsed = groupEl.classList.toggle("collapsed");
        heading.querySelector(".ext-fold-toggle").setAttribute("aria-expanded", String(!collapsed));
        if (collapsed) collapsedExtensions.add(groupEl.dataset.extKey); else collapsedExtensions.delete(groupEl.dataset.extKey);
        Coll.saveSet(COLLAPSED_EXT_KEY, collapsedExtensions);
        return;
      }
      const tile = e.target.closest(".collection-card");
      if (!tile) return;
      const cardId = Number(tile.dataset.cardId);
      const fav = e.target.closest(".fav-btn");
      if (fav) {
        if (favorites.has(cardId)) favorites.delete(cardId); else favorites.add(cardId);
        Coll.saveSet(FAVORITES_KEY, favorites);
        fav.classList.toggle("active", favorites.has(cardId));
        return;
      }
      const wl = e.target.closest(".wishlist-btn");
      if (wl) { toggleWishlist(cardId, wl); return; }
      if (e.target.closest(".quick-craft-btn")) { craftQuick(cardId); return; }
      const act = e.target.closest("[data-act]");
      if (act) {
        const a = act.dataset.act;
        if (a === "disenchant") disenchantQuick(cardId, act.dataset.finish, act.dataset.quality, tile);
        else if (a === "trade") openQuickTrade(cardId);
        else if (a === "showcase") toggleShowcase(cardId, act);
        else if (a === "finish") upgradeFinish(cardId, act.dataset.finish);
        else if (a === "quality") repairQuality(cardId, act.dataset.quality);
        return;
      }
      // Carte au coffre (2026-10-26) : l'inspecteur avec ses exemplaires rangés, et un lien vers le coffre.
      if (tile.classList.contains("protected-card") && !e.target.closest("a")) {
        const card = cardOf(cardId);
        const copies = state.protectedMap.get(cardId) || [];
        const variants = copies.map((c) => ({ finish: Coll.finishOf(c), quality: "mint", edition: copyEditions([c])[0] || "", count: 1 }));
        LazyJs.load("js/lazy/card-inspector.js").then(() => CardInspector.open({ card, finish: tile.dataset.finish || "normal", quality: "mint", edition: tile.dataset.edition || "", variants, actions: [{ label: "🔒 Gérer au coffre", href: "coffre.html" }] })).catch(() => { location.href = "coffre.html"; });
        return;
      }
      if (!tile.dataset.navKey) return;
      // Selection multiple : un clic n'importe ou sur la vignette la coche.
      if (bulkSelectMode && tile.classList.contains("bulk-mode")) {
        if (e.target.closest(".bulk-checkbox")) return;
        const cb = tile.querySelector("[data-bulk-key]");
        if (cb) { cb.checked = !cb.checked; cb.dispatchEvent(new Event("change", { bubbles: true })); }
        return;
      }
      showCardModal(tile.dataset.navKey, visibleNavKeys());
    });
    container.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      if (albumMode) {
        const slot = e.target.closest(".album-slot[data-nav-key]");
        if (slot && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); slot.click(); }
        return;
      }
      const art = e.target.closest(".card-art[role=button]");
      const tile = art && art.closest(".collection-card[data-nav-key]");
      if (!tile || e.target !== art) return;
      e.preventDefault();
      showCardModal(tile.dataset.navKey, visibleNavKeys());
    });
    container.addEventListener("change", (e) => {
      const cb = e.target.closest("[data-bulk-key]");
      if (!cb) return;
      if (cb.checked) bulkSelected.add(cb.dataset.bulkKey); else bulkSelected.delete(cb.dataset.bulkKey);
      cb.closest(".collection-card").classList.toggle("selected", cb.checked);
      updateBulkBar();
    });
  }

  // ---------------------------------------------------------------- album
  // Une extension a la fois, page par page (9 emplacements, 18 en double page
  // sur grand ecran), dans l'ordre du catalogue : chaque emplacement vide
  // porte son numero (#014), comme un vrai classeur.
  function albumExtensions() {
    return state.extensions.filter((x) => state.cards.some((c) => c.extension?.id === x.id));
  }
  // Pages d'album (V2) : ordre et decoupage du serveur (api/src/native/collection-v2.js),
  // pour que chaque page affichee soit exactement celle qui est recompensee.
  const albumData = () => (state.album && state.album.extensions || []).find((e) => e.extensionId === albumExt) || null;
  const albumSize = () => (state.album && state.album.size) || 9;
  function albumCards() {
    const list = state.cards.filter((c) => c.extension?.id === albumExt).sort((a, b) => (state.cardNumber.get(a.cardId) || 0) - (state.cardNumber.get(b.cardId) || 0));
    const ext = albumData();
    if (!ext) return list;
    const order = ext.pages.flatMap((p) => p.cardIds);
    const pos = new Map(order.map((id, i) => [id, i]));
    return list.slice().sort((a, b) => (pos.has(a.cardId) ? pos.get(a.cardId) : 1e9) - (pos.has(b.cardId) ? pos.get(b.cardId) : 1e9));
  }
  const albumPerView = () => albumSize() * (window.innerWidth >= 1100 ? 2 : 1);
  function albumPageHead(n) {
    const ext = albumData();
    const pg = ext && ext.pages.find((p) => p.page === n);
    if (!pg) return "";
    const r = state.album.reward || {};
    const gift = `${r.boosters ? `+${r.boosters} &#127915;` : ""}${r.dust ? ` +${r.dust} &#10024;` : ""}`;
    const status = pg.claimed ? `<span class="album-page-done" title="Récompense de page récupérée">&#10004;</span>`
      : pg.complete ? `<button type="button" class="album-page-claim" data-album-claim="${pg.page}" title="Récupérer la récompense de cette page">&#127873; ${gift}</button>`
      : `<span class="album-page-gift" title="Récompense quand la page est complète">${gift}</span>`;
    return `<div class="album-page-head"><span>Page ${n}</span><span class="album-page-count">${pg.owned}/${pg.total}</span>${status}</div>`;
  }
  // Cartes deja vues dans l'album (2026-10-07) : une carte obtenue depuis la
  // derniere visite "se glisse" dans son emplacement, avec un petit son.
  const ALBUM_SEEN_KEY = '2gatcha_album_seen';
  let albumTurn = 0;
  function albumSeen() { try { const v = JSON.parse(localStorage.getItem(ALBUM_SEEN_KEY) || 'null'); return Array.isArray(v) ? new Set(v) : null; } catch (e) { return null; } }
  function saveAlbumSeen(set) { try { localStorage.setItem(ALBUM_SEEN_KEY, JSON.stringify([...set])); } catch (e) { /* stockage indisponible */ } }

  function albumSlot(card) {
    const num = Coll.serial(state.cardNumber.get(card.cardId) || 0);
    const owned = state.ownedMap.get(card.cardId);
    const vault = state.protectedMap.get(card.cardId) || [];
    const color = card.rarity?.colorHex || "#9aa0b4";
    if (!owned && !vault.length) {
      return `<div class="album-slot album-empty" style="--slot-color:${color};" title="Carte ${num} pas encore découverte"><span class="album-num">${num}</span><span class="album-q">?</span></div>`;
    }
    const variants = owned ? Coll.buildVariants(owned) : [];
    const best = variants[variants.length - 1];
    const finish = best ? best.finish : Coll.finishOf(vault[0]);
    const count = (owned ? owned.count : 0) + vault.length;
    const navKey = best ? navKeyOf(card.cardId, best.finish, best.quality) : "";
    return `
      <div class="album-slot album-owned ${owned ? "" : "album-vault"}" data-card-id="${card.cardId}" data-rarity="${card.rarity?.key || "commune"}" data-finish="${finish}" style="--slot-color:${color};" ${navKey ? `data-nav-key="${navKey}" role="button" tabindex="0" aria-label="Voir la carte ${escapeHtml(card.name)}"` : ""}>
        <img src="${API.imageUrl(card.imageId) || PLACEHOLDER_IMG}" alt="" loading="lazy" decoding="async" />
        <span class="album-num">${num}</span>
        ${finish !== "normal" ? `<span class="finish-indicator" data-finish="${finish}">${FINISH_LABELS[finish]}</span>` : ""}
        <span class="album-name">${escapeHtml(card.name)}</span>
        <span class="album-count">${owned ? "x" + count : "&#128274; coffre"}</span>
      </div>`;
  }

  function renderAlbum() {
    const container = $("collection-grid");
    const exts = albumExtensions();
    if (!exts.length) { container.innerHTML = `<div class="empty-state">Aucune extension.</div>`; return; }
    if (Coll.filters.extension && exts.some((x) => String(x.id) === Coll.filters.extension)) albumExt = Number(Coll.filters.extension);
    if (!exts.some((x) => x.id === albumExt)) albumExt = exts[0].id;
    const cards = albumCards();
    const per = albumPerView();
    const pages = Math.max(1, Math.ceil(cards.length / per));
    albumPage = Math.min(Math.max(0, albumPage), pages - 1);
    const slice = cards.slice(albumPage * per, albumPage * per + per);
    const sheets = [];
    const size = albumSize();
    for (let i = 0; i < slice.length; i += size) sheets.push(slice.slice(i, i + size));
    const ext = exts.find((x) => x.id === albumExt);
    const ownedCount = cards.filter((c) => Coll.isDiscovered(c.cardId)).length;
    container.innerHTML = `
      <div class="album">
        <div class="album-head">
          <select id="album-ext" aria-label="Extension de l'album">${exts.map((x) => `<option value="${x.id}" ${x.id === albumExt ? "selected" : ""}>${escapeHtml(x.name)}</option>`).join("")}</select>
          <span class="album-progress">${ownedCount}/${cards.length} cartes</span>
          ${setChip(ext && ext.key)}
        </div>
        <div class="album-spread ${albumTurn > 0 ? 'turn-next' : albumTurn < 0 ? 'turn-prev' : ''}">${sheets.map((sheet, k) => `<div class="album-page">${albumPageHead(Math.floor((albumPage * per) / size) + k + 1)}${sheet.map(albumSlot).join("")}</div>`).join("")}</div>
        <div class="album-nav">
          <button type="button" class="btn-secondary" data-album-page="-1" ${albumPage === 0 ? "disabled" : ""} aria-label="Page précédente">&#10094;</button>
          <span>Page ${albumPage + 1} / ${pages}</span>
          <button type="button" class="btn-secondary" data-album-page="1" ${albumPage >= pages - 1 ? "disabled" : ""} aria-label="Page suivante">&#10095;</button>
        </div>
      </div>`;
    container.querySelectorAll(".album-owned[data-finish]:not([data-finish='normal'])").forEach(Coll.attachTilt);
    $("album-ext").addEventListener("change", (e) => { albumExt = Number(e.target.value); albumPage = 0; renderAlbum(); });
    albumTurn = 0;
    // Nouvelles cartes de la page : animation d'arrivee + son (3 max).
    const seen = albumSeen();
    const discovered = state.cards.filter((c) => Coll.isDiscovered(c.cardId)).map((c) => c.cardId);
    if (!seen) { saveAlbumSeen(new Set(discovered)); return; }
    const fresh = [...container.querySelectorAll('.album-owned[data-card-id]')].filter((el) => !seen.has(Number(el.dataset.cardId)));
    fresh.forEach((el, i) => {
      el.style.setProperty('--slot-delay', (0.25 + i * 0.35) + 's');
      el.classList.add('album-slot-in');
      if (i < 3) setTimeout(() => { try { Sfx.reveal(el.dataset.rarity); } catch (e) { /* son coupe */ } }, 250 + i * 350);
      seen.add(Number(el.dataset.cardId));
    });
    if (fresh.length) saveAlbumSeen(seen);
  }

  function albumPageBy(delta) {
    albumPage += delta;
    albumTurn = delta;
    try { Sfx.flip(); } catch (e) { /* son coupe */ }
    renderAlbum();
  }

  // Clics dans l'album (true si traite).
  function albumClick(e) {
    if (!albumMode) return false;
    const claim = e.target.closest("[data-album-claim]");
    if (claim) { if (window.CollV2) CollV2.claimPage(albumExt, Number(claim.dataset.albumClaim), claim); return true; }
    const nav = e.target.closest("[data-album-page]");
    if (nav) { albumPageBy(Number(nav.dataset.albumPage)); return true; }
    const slot = e.target.closest(".album-slot[data-nav-key]");
    if (slot) {
      const keys = [...document.querySelectorAll("#collection-grid .album-slot[data-nav-key]")].map((x) => x.dataset.navKey);
      showCardModal(slot.dataset.navKey, keys);
      return true;
    }
    return true;
  }

  function setAlbumMode(on) {
    albumMode = on;
    albumPage = 0;
    Coll.savePrefs({ albumMode: on });
    $("album-toggle").classList.toggle("active", on);
    $("album-toggle").setAttribute("aria-pressed", String(on));
    document.body.classList.toggle("album-view", on);
    render();
  }

  // ---------------------------------------------------------------- fiche V2
  // Etoiles de maitrise d'une carte (affichage seul) : decouverte, parfait
  // etat, 3 finitions, les 6 finitions, emeraude au coffre.
  const ALL_FINISHES = [...FINISH_ORDER, "emerald"];
  function masteryOf(card) {
    const owned = state.ownedMap.get(card.cardId);
    const vault = state.protectedMap.get(card.cardId) || [];
    const all = [...((owned && owned.copies) || []), ...vault.map((c) => ({ ...c, quality: "mint" }))];
    const fins = new Set(all.map(Coll.finishOf).filter((f) => f !== "emerald"));
    const steps = [
      { ok: all.length > 0, label: "Découverte" },
      { ok: all.some((c) => Coll.qualityOf(c) === "mint"), label: "Un exemplaire en parfait état" },
      { ok: fins.size >= 3, label: `3 finitions différentes (${Math.min(fins.size, 3)}/3)` },
      { ok: fins.size >= 6 || (state.mastered && state.mastered.has(card.cardId)), label: `Les 6 finitions (${Math.min(fins.size, 6)}/6)` },
      { ok: vault.some((c) => Coll.finishOf(c) === "emerald"), label: "Carte émeraude au coffre-fort" }
    ];
    return { n: steps.filter((s) => s.ok).length, steps };
  }
  function sheetHtml(card, owned, finish, quality, copies) {
    const m = masteryOf(card);
    const vault = state.protectedMap.get(card.cardId) || [];
    const stars = `<div class="cv2-mastery" title="${m.steps.map((s) => (s.ok ? "★ " : "☆ ") + s.label).join(" · ")}"><span class="cv2-stars" aria-label="Maîtrise ${m.n} sur 5">${"★".repeat(m.n)}<span class="off">${"★".repeat(5 - m.n)}</span></span><span class="cv2-mastery-next">${m.n >= 5 ? "Carte maîtrisée" : "Prochaine étoile : " + m.steps.find((s) => !s.ok).label}</span></div>`;
    if (!owned && !vault.length) return stars;
    // Matrice finitions x etats : combien d'exemplaires de chaque variante.
    const count = (f, q) => ((owned && owned.copies) || []).filter((c) => Coll.finishOf(c) === f && Coll.qualityOf(c) === q).length;
    const inVault = (f) => vault.filter((c) => Coll.finishOf(c) === f).length;
    const fins = ALL_FINISHES.filter((f) => f !== "emerald" || inVault("emerald"));
    const matrix = `<div class="cv2-matrix" role="grid" aria-label="Exemplaires par finition et par état">
      <span></span>${QUALITY_ORDER.map((q) => `<span class="cv2-mx-h">${QUALITY_LABELS[q]}</span>`).join("")}<span class="cv2-mx-h" title="Au coffre-fort">&#128274;</span>
      ${fins.map((f) => `<span class="cv2-mx-f" data-finish="${f}">${FINISH_LABELS[f]}</span>${QUALITY_ORDER.map((q) => {
        const n = f === "emerald" ? 0 : count(f, q);
        const cur = owned && f === finish && q === quality;
        return n ? `<button type="button" class="cv2-mx-c has ${cur ? "cur" : ""}" data-sheet-variant="${f}::${q}" title="${FINISH_LABELS[f]} · ${QUALITY_LABELS[q]} : ${n}">${n}</button>` : `<span class="cv2-mx-c"></span>`;
      }).join("")}<span class="cv2-mx-c vault ${inVault(f) ? "has" : ""}">${inVault(f) ? "&#10003;" : ""}</span>`).join("")}
    </div>`;
    // Ranger au coffre : deja dans la fiche (card-extras.js, bouton "Ranger au coffre").
    const vaultLine = vault.length ? `<div class="cv2-vault-line">&#128274; Au coffre : ${vault.map((c) => `${FINISH_LABELS[Coll.finishOf(c)] || c.finish} ${Coll.serial(c.serialNumber)}`).join(", ")} · <a href="coffre.html">Voir le coffre</a></div>` : "";
    return stars + matrix + vaultLine;
  }

  // ---------------------------------------------------------------- modale
  function showCardModal(navKey, navList) {
    navList = navList.slice();
    const overlay = document.createElement("div");
    overlay.className = "card-modal-overlay cv2-sheet-overlay";
    let index = Math.max(0, navList.indexOf(navKey));

    function renderAt(newIndex, direction) {
      index = newIndex;
      const { cardId, finish: vf, quality: vq } = parseNavKey(navList[index]);
      const card = cardOf(cardId);
      if (!card) return;
      const owned = state.ownedMap.get(cardId);
      const finish = owned ? (vf || "normal") : "normal";
      const quality = owned ? (vq || "damaged") : "mint";
      const copies = owned ? variantCopies(owned, finish, quality) : [];
      const serials = copies.map((c) => c.serialNumber).filter((n) => n != null).sort((a, b) => a - b);
      const up = upgrades(card, owned, finish, quality);
      const imgSrc = API.thumbUrl(card.imageId) || PLACEHOLDER_IMG; // vignette (2026-11-02)
      const isFirstObtainer = card.firstObtainedBy && card.firstObtainedBy === Session.pseudo;
      const disenchantable = owned && canDisenchant(card);
      // Edition limitee de la variante affichee (effet + badge, comme sur la vignette).
      const modalEdition = state.editions && copies ? (copies.map((c) => state.editions.get(c.pullId)).find(Boolean) || "") : "";
      const modalGem = state.gems && copies ? state.gemInfo[copies.map((c) => state.gems.get(c.pullId)).find(Boolean)] : null;
      overlay.innerHTML = `
        <div class="card-modal ${direction ? "slide-" + direction : ""}" data-card-id="${card.cardId}" data-rarity="${card.rarity?.key || "commune"}" data-finish="${finish}" data-quality="${quality}"${modalEdition ? ` data-edition="${modalEdition}"` : ""} role="dialog" aria-modal="true" aria-label="${escapeHtml(card.name)}">
          <button class="card-modal-close" aria-label="Fermer">&times;</button>
          <div class="card-art">
            <img src="${imgSrc}" alt="${escapeHtml(card.name)}" />
            ${navList.length > 1 ? `<span class="card-modal-position">${index + 1} / ${navList.length}</span>
              <button class="card-modal-nav prev" aria-label="Carte précédente">&#10094;</button>
              <button class="card-modal-nav next" aria-label="Carte suivante">&#10095;</button>` : ""}
          </div>
          <div class="card-modal-body">
            <div class="card-modal-name">${escapeHtml(card.name)}${card.isPromo && card.rarity?.key !== "unique" ? '<span class="promo-badge">Promo</span>' : ""}</div>
            <div class="card-modal-artist">${card.artist ? `<a class="artist-link" href="${artistHref(card.artist)}" title="Voir la page de l'artiste">&#127912; ${escapeHtml(card.artist)}</a>` : ""}${card.extension ? " &middot; " + escapeHtml(card.extension.name) : ""}</div>
            <div class="card-modal-badges">
              ${Coll.rarityBadge(card)}
              ${owned && finish !== "normal" ? `<span class="finish-indicator" data-finish="${finish}" style="position:static;">${FINISH_LABELS[finish]}</span>` : ""}
              ${owned ? `<span class="quality-indicator" data-quality="${quality}" style="position:static;">${QUALITY_LABELS[quality]}</span>` : ""}
              ${serials.includes(1) ? `<span class="serial-one-badge" style="position:static;" title="Premier exemplaire en circulation">#001</span>` : ""}
              ${modalEdition ? editionBadge(modalEdition).replace('class="edition-badge"', 'class="edition-badge" style="position:static;"') : ""}
              ${modalGem ? gemBadge(modalGem, "position:static;transform:none;") : ""}
            </div>
            ${sheetHtml(card, owned, finish, quality, copies)}
            ${owned ? `<div class="card-modal-stats"><span>Possédée &times;${copies.length}${owned.count > copies.length ? ` (${owned.count} toutes variantes)` : ""}</span>${serials.length ? `<span>${serials.map(Coll.serial).join(", ")}</span>` : ""}</div>` : ""}
            ${card.description ? `<p class="card-modal-description">${escapeHtml(card.description)}</p>` : ""}
            <div class="card-modal-info" data-card-info="${card.cardId}" aria-live="polite"><div class="card-info-loading">Chargement des infos…</div></div>
            ${card.firstObtainedBy ? `<div class="first-obtainer-badge">&#127942; ${isFirstObtainer ? "C'est toi qui as" : `<strong>${escapeHtml(card.firstObtainedBy)}</strong> a`} obtenu cette carte en premier sur le serveur${state.firstMine && state.firstMine.get(card.cardId) ? ` le ${new Date(state.firstMine.get(card.cardId) * 1000).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}` : ""} !</div>` : ""}
            ${owned && copies.length ? `<details class="copy-manager" ${copies.some((c) => state.starred.has(c.pullId) || state.insured.has(c.pullId)) ? "open" : ""}>
              <summary>&#128737;&#65039; Mes exemplaires (${copies.length}) : assurance${finish === "rainbow" && quality === "mint" ? ", carte ★" : ""}</summary>
              <ul class="copy-list">${copies.map((c) => `<li>
                <span class="copy-serial">${c.serialNumber != null ? Coll.serial(c.serialNumber) : "?"}${state.starred.has(c.pullId) ? ' <span class="star-badge" style="position:static;">&#9733;</span>' : ""}</span>
                <button type="button" class="btn-ghost copy-insure ${state.insured.has(c.pullId) ? "on" : ""}" data-insure="${c.pullId}" title="${state.insured.has(c.pullId) ? "Retirer l'assurance (gratuit)" : "Assurer : ne pourra plus être décrafté, fusionné, sacrifié, déposé ni échangé par erreur"}">${state.insured.has(c.pullId) ? "&#128737;&#65039; Assuré" : "Assurer"}</button>
              </li>`).join("")}</ul>
              ${finish === "rainbow" && quality === "mint" ? `<p class="copy-star-hint">Fusionne <strong>3 exemplaires</strong> arc-en-ciel en parfait état en une <strong>carte ★</strong> : cadre animé, et elle vaut ×3 au décraft.</p>
                <button type="button" class="btn copy-forge" data-forge="1" ${copies.filter((c) => !state.starred.has(c.pullId) && !state.insured.has(c.pullId)).length >= 3 ? "" : "disabled"}>&#9733; Forger une carte ★</button>` : ""}
            </details>` : ""}
            <div class="card-modal-actions">
              ${owned && finish === "normal" && !card.isPromo && card.rarity?.key !== "unique" && copies.some((c) => !state.insured.has(c.pullId)) ? `<button type="button" class="btn-ghost" data-modal-act="reroll" title="Payer des poussières pour retenter une finition spéciale sur un de tes exemplaires">&#127922; Relancer la finition</button>` : ""}
              ${disenchantable ? `<button type="button" class="btn-ghost" data-modal-act="disenchant">&#9851; Décrafter (${card.isSecret ? "+1 booster" : "+" + Coll.estimateDust(card.rarity.disenchantValue, finish, quality, copies && copies.length && copies.every((c) => state.editions.get(c.pullId) === "forbidden" && !state.forgedForbidden.has(c.pullId)) ? "forbidden" : "")})</button>` : ""}
              ${owned && !card.isPromo ? `<button type="button" class="btn-secondary" data-modal-act="trade">&#8644; Échanger</button>` : ""}
              ${up.finish ? `<button type="button" class="btn-secondary" data-modal-act="finish">&#10024; Fusionner en ${FINISH_LABELS[up.nextFinish]}</button>` : ""}
              ${up.quality ? `<button type="button" class="btn-secondary" data-modal-act="quality">&#128295; Restaurer en ${QUALITY_LABELS[up.nextQuality]}</button>` : ""}
              ${owned && !card.isPromo ? `<button type="button" class="btn-ghost ${state.showcase.has(card.cardId) ? "active" : ""}" data-sheet-showcase="1">&#128444;&#65039; ${state.showcase.has(card.cardId) ? "En vitrine" : "Vitrine"}</button>` : ""}
              ${!owned && !(state.protectedMap.get(card.cardId) || []).length && !card.isPromo ? `<button type="button" class="btn-ghost" data-sheet-wish="1">${state.wishlist.has(card.cardId) ? "&#9829; Souhaitée" : "&#9825; Souhaiter"}</button>` : ""}
              ${owned && (owned.count > 1) && !card.isPromo ? `<button type="button" class="btn-ghost" data-modal-act="workshop" title="Voir cette carte dans le mode Décrafter">&#9881; Atelier</button>` : ""}
            </div>
          </div>
        </div>`;
      overlay.querySelector(".card-modal-close").addEventListener("click", close);
      // Fiche V2 : changer de variante (matrice), ranger au coffre, vitrine, souhait.
      overlay.querySelectorAll("[data-sheet-variant]").forEach((b) => b.addEventListener("click", () => {
        const [f, q] = b.dataset.sheetVariant.split("::");
        navList[index] = navKeyOf(cardId, f, q);
        renderAt(index, null);
      }));
      overlay.querySelector("[data-sheet-showcase]")?.addEventListener("click", (ev) => toggleShowcase(cardId, ev.currentTarget).then(() => renderAt(index, null)));
      overlay.querySelector("[data-sheet-wish]")?.addEventListener("click", (ev) => toggleWishlist(cardId, ev.currentTarget).then(() => renderAt(index, null)));
      overlay.querySelector(".card-modal-nav.prev")?.addEventListener("click", () => go(-1));
      overlay.querySelector(".card-modal-nav.next")?.addEventListener("click", () => go(1));
      overlay.querySelectorAll("[data-modal-act]").forEach((btn) => btn.addEventListener("click", () => {
        close();
        const a = btn.dataset.modalAct;
        if (a === "disenchant") disenchantQuick(cardId, finish, quality, null);
        else if (a === "trade") openQuickTrade(cardId);
        else if (a === "finish") upgradeFinish(cardId, finish);
        else if (a === "quality") repairQuality(cardId, quality);
        else if (a === "reroll") rerollFinish(cardId, quality);
        else if (a === "workshop") {
          Coll.filters.search = card.name;
          document.getElementById("search-input").value = card.name;
          Coll.setMode("disenchant");
        }
      }));
      // Inclinaison 3D, verso, historique, cote, partage (card-extras.js).
      // Variantes possedees (finition x etat x edition) : bandeau de l'inspecteur.
      const variants = Object.values((owned?.copies || []).reduce((m, c) => {
        const v = { finish: Coll.finishOf(c), quality: Coll.qualityOf(c), edition: (state.editions && state.editions.get(c.pullId)) || "" };
        const k = v.finish + "|" + v.quality + "|" + v.edition;
        (m[k] = m[k] || { ...v, count: 0 }).count++;
        return m;
      }, {}));
      if (window.CardExtras) CardExtras.attach(overlay.querySelector(".card-modal"), { card, copies, finish, quality, edition: modalEdition, owned: !!owned, number: state.cardNumber.get(card.cardId), variants });
      else if (finish !== "normal") Coll.attachTilt(overlay.querySelector(".card-modal"));
      // Effet de carte secrete (glitch, fourrure...) tout de suite, sans attendre le balayage de SecretFx.
      if (typeof SecretFx !== "undefined") SecretFx.apply();
      // Assurance et carte ★ (api/src/native/market.js, progression.js).
      overlay.querySelectorAll("[data-insure]").forEach((btn) => btn.addEventListener("click", async () => {
        const pullId = Number(btn.dataset.insure);
        const on = state.insured.has(pullId);
        btn.disabled = true;
        try {
          if (!on) {
            const st = await API.insurance(Session.userId, pullId, "status");
            const okIns = await Confirm.show(`Assurer cet exemplaire pour <strong>${st.cost} poussières</strong> ? Il ne pourra plus être décrafté, fusionné, sacrifié, déposé ni échangé tant qu'il est assuré. Tu pourras retirer l'assurance gratuitement (sans remboursement).`, { title: "Assurer cet exemplaire ?", confirmText: "Assurer" });
            if (!okIns) { btn.disabled = false; return; }
          }
          await API.insurance(Session.userId, pullId, on ? "remove" : "insure");
          if (on) state.insured.delete(pullId); else state.insured.add(pullId);
          Toast.success(on ? "Assurance retirée." : "&#128737;&#65039; Exemplaire assuré.");
          renderAt(index, null);
          Coll.refresh();
        } catch (e) { btn.disabled = false; Toast.error(e.code === "not_enough_dust" ? "Pas assez de poussières." : friendlyError(e)); }
      }));
      overlay.querySelector("[data-forge]")?.addEventListener("click", async (ev) => {
        // Exemplaires en edition en dernier (la carte ★ garde au plus une edition).
        const pick = copies.filter((c) => !state.starred.has(c.pullId) && !state.insured.has(c.pullId)).sort((a, b) => (Coll.isEdition(a) - Coll.isEdition(b)) || (a.serialNumber || 1e9) - (b.serialNumber || 1e9)).slice(0, 3);
        const okForge = await Confirm.show(`Fusionner <strong>3 exemplaires arc-en-ciel parfait état</strong> de ${escapeHtml(card.name)} (${pick.map((c) => Coll.serial(c.serialNumber)).join(", ")}) en <strong>une carte ★</strong> ? Le plus petit numéro est conservé, les 2 autres disparaissent.`, { title: "Forger une carte ★ ?", confirmText: "Forger" });
        if (!okForge) return;
        forgeBtn.disabled = true;
        try {
          const res = await API.cardPrestige(Session.userId, pick.map((c) => c.pullId));
          Toast.success(`&#9733; Carte ★ forgée : ${escapeHtml(card.name)} ${Coll.serial(res.serialNumber)} !`);
          if (typeof confetti === "function") confetti({ particleCount: 160, spread: 110, colors: ["#ffd76e", "#ff6ec7", "#7dd3fc", "#a78bfa"], origin: { y: 0.4 } });
          close();
          await Coll.refresh();
        } catch (e) { Toast.error(friendlyError(e)); }
      });
      loadCardInfo(overlay, card, owned);
    }
    // Fiche enrichie (api/src/native/social.js) : circulation, proprietaires,
    // ou l'obtenir, et qui la cherche (proposer un echange en 2 clics).
    async function loadCardInfo(root, card, owned) {
      const box = root.querySelector(`[data-card-info="${card.cardId}"]`);
      if (!box) return;
      try {
        const info = await API.getCardInfo(card.cardId, Session.isLoggedIn() ? Session.userId : null);
        if (!document.body.contains(box)) return;
        const canOffer = owned && owned.count > 1 && !card.isPromo;
        box.innerHTML = `
          <div class="card-info-row"><strong>${info.copies}</strong> exemplaire${info.copies > 1 ? "s" : ""} en circulation · <strong>${info.ownersCount}</strong> propriétaire${info.ownersCount > 1 ? "s" : ""}</div>
          ${info.owners.length ? `<div class="card-info-owners">${info.owners.map((o) => `<a class="card-info-owner" href="profile.html?pseudo=${encodeURIComponent(o.pseudo)}" title="${escapeHtml(o.pseudo)} : ${o.count} exemplaire${o.count > 1 ? "s" : ""}">${o.avatar ? `<img src="${o.avatar}" alt="" />` : escapeHtml(o.pseudo.slice(0, 1))}<span>×${o.count}</span></a>`).join("")}</div>` : ""}
          <details class="card-info-sources"><summary>Où l'obtenir ?</summary><ul>${info.sources.map((s) => `<li>${escapeHtml(s)}</li>`).join("")}</ul></details>
          ${info.wishedBy.length ? `<div class="card-info-wishers"><span>&#11088; Elle est dans la liste de souhaits de :</span>${info.wishedBy.map((w) => canOffer
            ? `<a class="btn-secondary card-info-offer" href="trade.html?to=${encodeURIComponent(w.pseudo)}&offer=${card.cardId}">Proposer à ${escapeHtml(w.pseudo)}</a>`
            : `<span class="card-info-wisher">${escapeHtml(w.pseudo)}</span>`).join("")}</div>` : ""}`;
      } catch (e) {
        box.innerHTML = "";
      }
    }
    function go(delta) { renderAt((index + delta + navList.length) % navList.length, delta > 0 ? "left" : "right"); }
    function close() {
      document.removeEventListener("keydown", onKey);
      if (!overlay.isConnected) return;
      CardFly.close(overlay, syncScrollLock);
    }
    // Echap est gere globalement par ui.js (retire l'overlay) : on se
    // desinscrit si l'overlay a deja disparu.
    function onKey(e) {
      if (!document.body.contains(overlay)) { document.removeEventListener("keydown", onKey); return; }
      if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
    }
    overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
    document.addEventListener("keydown", onKey);
    let touchStartX = null;
    overlay.addEventListener("touchstart", (e) => { touchStartX = e.touches[0].clientX; }, { passive: true });
    overlay.addEventListener("touchend", (e) => {
      if (touchStartX == null) return;
      const dx = e.changedTouches[0].clientX - touchStartX;
      if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
      touchStartX = null;
    }, { passive: true });
    document.body.appendChild(overlay);
    renderAt(index, null);
    syncScrollLock();
  }

  // ---------------------------------------------------------------- actions
  async function craftQuick(cardId) {
    const card = cardOf(cardId);
    const cost = (card && Coll.craftCostOf(card)) || 0;
    const coupon = Coll.couponOf(card);
    const back = coupon ? coupon.refund : 0;
    const ok = await Confirm.show(
      `Crafter <strong>${escapeHtml(card?.name || "cette carte")}</strong> pour <strong>${cost} poussières d'étoile</strong>${back ? `, dont <strong>${back}</strong> rendues tout de suite par ton bon de craft (−${coupon.pct} %)` : ""} ? Solde : ${state.stardust} &rarr; <strong>${state.stardust - cost + back}</strong>.`,
      { title: "Crafter cette carte ?", confirmText: "Crafter" });
    if (!ok) return;
    try {
      const res = await API.craftCard(Session.userId, cardId);
      const receipt = Coll.craftReceipt(res);
      Toast.success(`${res.card.name} craftée !${receipt ? ` ${receipt}` : ""}`);
      if (typeof confetti === "function") confetti({ particleCount: 100, spread: 90, origin: { y: 0.5 } });
      await Coll.refresh();
    } catch (e) {
      Toast.error(Coll.errorText("craft", e));
    }
  }

  // Decraft d'UN exemplaire de la variante cliquee : le numero le plus haut,
  // jamais le #001 tant qu'il en reste un autre.
  // Relance de finition (api/src/native/upgrades.js) : une chance de finition
  // speciale contre des poussieres, sur l'exemplaire normal au plus haut numero.
  async function rerollFinish(cardId, quality) {
    const card = cardOf(cardId);
    const copy = Coll.copiesToSpend(variantCopies(state.ownedMap.get(cardId), "normal", quality), 1)[0];
    if (!card || !copy) return;
    try {
      const st = await API.finishReroll(Session.userId, copy.pullId, "status");
      const ok = await Confirm.show(`Payer <strong>${st.cost} poussières</strong> pour retenter une finition spéciale sur <strong>${escapeHtml(card.name)}</strong> ${Coll.serial(copy.serialNumber)} ? <strong>${Math.round(st.chance * 100)} %</strong> de chance (holo, dorée, ghost, diamant ou arc-en-ciel). Sinon elle reste normale et les poussières sont perdues.`, { title: "Relancer la finition ?", confirmText: `Relancer (${st.cost} ✨)` });
      if (!ok) return;
      const res = await API.finishReroll(Session.userId, copy.pullId, "reroll");
      if (res.success) { Toast.success(`&#127752; ${escapeHtml(card.name)} devient ${FINISH_LABELS[res.finish] || res.finish} !`); if (typeof confetti === "function") confetti({ particleCount: 120, spread: 90, origin: { y: 0.5 } }); }
      else Toast.info("Pas de chance : la finition reste normale.");
      if (typeof loadHeaderBoosterBadge === "function") loadHeaderBoosterBadge();
      await Coll.refresh();
    } catch (e) {
      Toast.error({ not_enough_dust: "Pas assez de poussières.", protected_copy: "Cet exemplaire est protégé (assuré ou au coffre).", already_special: "Cet exemplaire a déjà une finition spéciale." }[e.code] || friendlyError(e));
    }
  }

  async function disenchantQuick(cardId, finish, quality, tile) {
    const card = cardOf(cardId);
    const owned = state.ownedMap.get(cardId);
    if (!card || !owned) return;
    const copy = Coll.copiesToSpend(variantCopies(owned, finish, quality), 1)[0];
    const label = `${card.name} (${finish !== "normal" ? FINISH_LABELS[finish] + ", " : ""}${QUALITY_LABELS[quality]}${copy && copy.serialNumber != null ? " " + Coll.serial(copy.serialNumber) : ""})`;
    const ed = copy && copy.edition && EDITIONS[copy.edition];
    const warn = copy && Coll.isPrecious(copy) ? `<br><br>&#9888; Exemplaire précieux${copy.serialNumber === 1 ? " : c'est le <strong>#001</strong>" : ed ? ` : édition limitée <strong>${ed.icon} ${ed.label}</strong>` : ""}.` : "";
    const lastOne = owned.count === 1 ? "<br>C'est ton <strong>dernier exemplaire</strong> de cette carte." : "";
    const ok = await Confirm.show(
      `Décrafter <strong>${escapeHtml(label)}</strong> contre <strong>${disenchantLabel(card, finish, quality)}</strong> ? Cette action est irréversible.${lastOne}${warn}`,
      { title: "Décrafter cette carte ?", confirmText: "Décrafter", dangerous: true });
    if (!ok) return;
    try {
      const res = await API.disenchantCard(Session.userId, cardId, finish, quality, copy?.pullId);
      Toast.success(res.boosterGranted ? `+1 booster (${res.cardName})` : `+${res.dustGained} poussières (${res.cardName})`);
      if (res.boosterGranted && typeof loadHeaderBoosterBadge === "function") loadHeaderBoosterBadge();
      await playDustDissolve(tile);
      await Coll.refresh();
    } catch (e) {
      Toast.error(Coll.errorText("disenchant", e));
    }
  }

  async function upgradeFinish(cardId, fromFinish) {
    const card = cardOf(cardId);
    const toFinish = FINISH_ORDER[FINISH_ORDER.indexOf(fromFinish) + 1];
    const copies = (state.ownedMap.get(cardId)?.copies || []).filter((c) => !c.inVault && Coll.finishOf(c) === fromFinish);
    const selection = await FusionPicker.open({
      title: "Fusionner en " + FINISH_LABELS[toFinish],
      intro: `Choisis les <strong>5 exemplaires ${FINISH_LABELS[fromFinish]}</strong> de <strong>${escapeHtml(card?.name || "cette carte")}</strong> à sacrifier, et le numéro que gardera le nouvel exemplaire <strong>${FINISH_LABELS[toFinish]}</strong>. La meilleure qualité sacrifiée est conservée.`,
      copies, required: 5,
      otherRank: (c) => FUSION_QUALITY_RANK.indexOf(Coll.qualityOf(c))
    });
    if (!selection) return;
    try {
      const res = await API.foilUpgrade(Session.userId, cardId, fromFinish, selection);
      Toast.success(`${card?.name || "Carte"} passe en ${FINISH_LABELS[res.toFinish]} !`);
      if (typeof confetti === "function") confetti({ particleCount: 130, spread: 100, origin: { y: 0.5 } });
      await Coll.refresh();
    } catch (e) {
      Toast.error(Coll.errorText("finish", e));
    }
  }

  async function repairQuality(cardId, fromQuality) {
    const card = cardOf(cardId);
    const toQuality = QUALITY_ORDER[QUALITY_ORDER.indexOf(fromQuality) + 1];
    const copies = (state.ownedMap.get(cardId)?.copies || []).filter((c) => !c.inVault && Coll.qualityOf(c) === fromQuality);
    const selection = await FusionPicker.open({
      title: "Restaurer en " + QUALITY_LABELS[toQuality],
      intro: `Choisis les <strong>3 exemplaires ${QUALITY_LABELS[fromQuality]}</strong> de <strong>${escapeHtml(card?.name || "cette carte")}</strong> à consommer, et le numéro que gardera le nouvel exemplaire <strong>${QUALITY_LABELS[toQuality]}</strong>. La meilleure finition consommée est conservée.`,
      copies, required: 3,
      otherRank: (c) => FUSION_FINISH_RANK.indexOf(Coll.finishOf(c)),
      confirmText: "Restaurer"
    });
    if (!selection) return;
    try {
      const res = await API.repairCardQuality(Session.userId, cardId, fromQuality, selection);
      Toast.success(`${card?.name || "Carte"} passe en ${QUALITY_LABELS[res.toQuality]} !`);
      if (typeof confetti === "function") confetti({ particleCount: 100, spread: 90, origin: { y: 0.5 } });
      await Coll.refresh();
    } catch (e) {
      Toast.error(Coll.errorText("quality", e));
    }
  }

  async function openQuickTrade(cardId) {
    const card = cardOf(cardId);
    if (!card) return;
    const tradeNeed = featureNeed("trade", state.level);
    if (tradeNeed) {
      Toast.info(tradeNeed < 0 ? "Pas encore découvert : continue à jouer." : `${FEATURE_LABELS.trade || "L'échange"} se débloque au niveau ${tradeNeed} (tu es niveau ${state.level}).`);
      return;
    }
    let usersRes;
    try { usersRes = await API.listUsers(); } catch (e) { Toast.error("Impossible de charger la liste des joueurs."); return; }
    const others = (usersRes.users || []).filter((u) => String(u.userId) !== String(Session.userId));
    if (!others.length) { Toast.info("Aucun autre joueur à qui proposer un échange pour l'instant."); return; }

    // Exemplaires proposables : les moins precieux d'abord.
    const copies = Coll.copiesToSpend(state.ownedMap.get(cardId)?.copies || [], Infinity);
    const pullOptions = copies.map((c) => `<option value="${c.pullId}">${c.serialNumber != null ? Coll.serial(c.serialNumber) : "?"} · ${Coll.finishOf(c) !== "normal" ? FINISH_LABELS[c.finish] + ", " : ""}${QUALITY_LABELS[Coll.qualityOf(c)]}</option>`).join("");
    const overlay = document.createElement("div");
    overlay.className = "card-modal-overlay confirm-overlay";
    overlay.innerHTML = `
      <div class="confirm-box quick-trade-box" role="dialog" aria-modal="true">
        <div class="confirm-title">Échanger ${escapeHtml(card.name)}</div>
        <div class="quick-trade-form">
          <label>Exemplaire à donner <select id="qt-pull">${pullOptions || `<option value="">Aucun exemplaire</option>`}</select></label>
          <label>À qui ? <select id="qt-target">${others.map((u) => `<option value="${escapeHtml(u.pseudo)}">${escapeHtml(u.pseudo)}</option>`).join("")}</select></label>
          <label>Contre quelle carte ? (optionnel) <select id="qt-requested"><option value="">Choisis d'abord un joueur cible</option></select></label>
        </div>
        <div class="confirm-actions">
          <button type="button" class="btn-ghost qt-cancel">Annuler</button>
          <button type="button" class="qt-submit">Proposer l'échange</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    syncScrollLock();
    const pullSelect = overlay.querySelector("#qt-pull");
    const targetSelect = overlay.querySelector("#qt-target");
    const requestedSelect = overlay.querySelector("#qt-requested");
    // La carte demandee ne peut porter que sur ce que la cible possede.
    async function refreshRequested() {
      requestedSelect.innerHTML = `<option value="">Chargement…</option>`;
      if (requestedSelect._fancyRefresh) requestedSelect._fancyRefresh();
      try {
        const profile = await API.getPublicProfile(targetSelect.value);
        const options = (profile.cards || []).filter((c) => !c.isPromo);
        requestedSelect.innerHTML = `<option value="">Aucune (don)</option>` + options.map((c) => `<option value="${c.cardId}">${escapeHtml(c.name)} (x${c.count})</option>`).join("");
      } catch (e) {
        requestedSelect.innerHTML = `<option value="">Aucune (don)</option>`;
      }
      if (requestedSelect._fancyRefresh) requestedSelect._fancyRefresh();
    }
    targetSelect.addEventListener("change", refreshRequested);
    refreshRequested();
    enhanceSelect(pullSelect);
    enhanceSelect(targetSelect);
    enhanceSelect(requestedSelect);
    function close() { overlay.remove(); syncScrollLock(); }
    overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
    overlay.querySelector(".qt-cancel").addEventListener("click", close);
    overlay.querySelector(".qt-submit").addEventListener("click", async () => {
      const offeredPullId = Number(pullSelect.value);
      const requestedCardId = requestedSelect.value ? Number(requestedSelect.value) : null;
      if (!offeredPullId) { Toast.error("Aucun exemplaire disponible à offrir."); return; }
      try {
        await API.createTrade(Session.userId, targetSelect.value, cardId, offeredPullId, requestedCardId);
        Toast.success(`Échange proposé à ${targetSelect.value}.`);
        close();
      } catch (e) {
        Toast.error(Coll.errorText("trade", e));
      }
    });
  }

  // Liste de souhaits / vitrine : mise a jour du Set local et du bouton.
  async function toggleWishlist(cardId, btn) {
    const wasIn = state.wishlist.has(cardId);
    try {
      if (wasIn) { await API.removeFromWishlist(Session.userId, cardId); state.wishlist.delete(cardId); Toast.info("Retirée de ta liste de souhaits."); }
      else { await API.addToWishlist(Session.userId, cardId); state.wishlist.add(cardId); Toast.success(`&#9829; Ajoutée à ta liste de souhaits : tu seras prévenu dès qu'un joueur l'a en double. <a href="#" data-wishlist-open>Voir ma liste</a>`); }
      btn.classList.toggle("active", !wasIn);
      btn.innerHTML = wishBtnInner(!wasIn);
      btn.title = !wasIn ? "Retirer de ma liste de souhaits" : "Ajouter à ma liste de souhaits : tu seras prévenu dès qu'elle est disponible";
      btn.setAttribute("aria-label", btn.title);
    } catch (e) {
      Toast.error(friendlyError(e));
    }
  }

  async function toggleShowcase(cardId, btn) {
    if (state.level < FEATURE_UNLOCK_LEVEL.showcase) {
      Toast.info(`${FEATURE_LABELS.showcase} se débloque au niveau ${FEATURE_UNLOCK_LEVEL.showcase} (tu es niveau ${state.level}).`);
      return;
    }
    const wasIn = state.showcase.has(cardId);
    try {
      if (wasIn) { await API.removeFromShowcase(Session.userId, cardId); state.showcase.delete(cardId); Toast.info("Retirée de ta vitrine."); }
      else if (state.showcase.size >= 6) {
        // Vitrine pleine (2026-10-26) : on choisit la carte a remplacer.
        await LazyJs.load("js/lazy/showcase.js");
        const r = await ShowcaseKit.add(cardId, (cardOf(cardId) || {}).name);
        if (!r) return;
        state.showcase = new Set(r.items.map((c) => c.cardId));
        Toast.success("Ajoutée à ta vitrine à la place d'une autre.");
      } else { await API.addToShowcase(Session.userId, cardId); state.showcase.add(cardId); Toast.success(`Ajoutée à ta vitrine (${state.showcase.size}/6) !`); }
      document.querySelectorAll("#collection-grid .collection-card[data-card-id] .quick-showcase-btn").forEach((b) => {
        const on = state.showcase.has(Number(b.closest("[data-card-id]").dataset.cardId));
        b.classList.toggle("active", on);
        b.title = on ? "Retirer de ma vitrine" : "Ajouter à ma vitrine";
        b.setAttribute("aria-label", b.title);
      });
    } catch (e) {
      Toast.error(Coll.errorText("showcase", e));
    }
  }

  // ---------------------------------------------------------------- selection multiple
  function bulkTotal() {
    return [...bulkSelected].reduce((sum, key) => {
      const { cardId, finish, quality } = parseNavKey(key);
      return sum + Coll.estimateDust(cardOf(cardId)?.rarity?.disenchantValue || 0, finish, quality);
    }, 0);
  }

  function updateBulkBar() {
    const bar = $("bulk-disenchant-bar");
    if (!bulkSelectMode || !bulkSelected.size) { bar.style.display = "none"; return; }
    bar.style.display = "flex";
    $("bulk-disenchant-summary").textContent = `${bulkSelected.size} carte${bulkSelected.size > 1 ? "s" : ""} sélectionnée${bulkSelected.size > 1 ? "s" : ""} · +${bulkTotal()} poussières`;
  }

  function setBulkMode(on) {
    bulkSelectMode = on;
    bulkSelected.clear();
    $("bulk-select-toggle").classList.toggle("active", on);
    $("bulk-select-toggle").setAttribute("aria-pressed", String(on));
    render();
  }

  async function bulkDisenchant() {
    const keys = [...bulkSelected];
    if (!keys.length) return;
    const ok = await Confirm.show(
      `Décrafter ces <strong>${keys.length} cartes</strong> pour <strong>+${bulkTotal()} poussières d'étoile</strong> ? Un seul exemplaire de chaque variante sélectionnée sera détruit (le numéro le plus haut). Cette action est irréversible.`,
      { title: "Décrafter la sélection ?", confirmText: "Décrafter tout", dangerous: true });
    if (!ok) return;
    const btn = $("bulk-disenchant-btn");
    btn.disabled = true;
    let successCount = 0, dust = 0;
    const items = keys.map((key) => {
      const { cardId, finish, quality } = parseNavKey(key);
      const copy = Coll.copiesToSpend(variantCopies(state.ownedMap.get(cardId), finish, quality), 1)[0];
      return { userId: Session.userId, cardId, finish, quality, pullId: copy?.pullId };
    });
    const tally = (res) => { dust += res.dustGained || 0; successCount++; };
    let results = [];
    try { results = await API.batchWrite("disenchant", items); } catch (e) { /* bilan a 0 ci-dessous */ }
    for (const [i, r] of results.entries()) {
      if (r.status === 200 && r.json && !r.json.error) { tally(r.json); continue; }
      // Edition limitee : l'appel seul demande confirmation au joueur.
      if (r.json && r.json.error === "edition_copy") {
        const { cardId, finish, quality, pullId } = items[i];
        try { tally(await API.disenchantCard(Session.userId, cardId, finish, quality, pullId)); } catch (e) { /* on continue avec les suivantes */ }
      }
    }
    btn.disabled = false;
    Toast.success(`${successCount} carte${successCount > 1 ? "s" : ""} décraftée${successCount > 1 ? "s" : ""} (+${dust} poussières).`);
    bulkSelectMode = false;
    bulkSelected.clear();
    $("bulk-select-toggle").classList.remove("active");
    await Coll.refresh();
  }

  // ---------------------------------------------------------------- compteur + reset
  function newCount() {
    const now = Math.floor(Date.now() / 1000);
    let n = 0;
    state.ownedMap.forEach((o, id) => { if (o.lastObtainedAt && (now - o.lastObtainedAt) < NEW_BADGE_WINDOW_SECONDS && !seenCards.has(id)) n++; });
    return n;
  }

  function reset() {
    sortMode = "extension";
    missingOnly = false;
    favoritesOnly = false;
    bulkSelectMode = false;
    bulkSelected.clear();
    finishFilter = ""; qualityFilter = ""; editionFilter = ""; firstOnly = false;
    $("finish-filter").value = ""; $("quality-filter").value = ""; $("edition-filter").value = "";
    $("first-serial-toggle").classList.remove("active");
    if (albumMode) { albumMode = false; document.body.classList.remove("album-view"); $("album-toggle").classList.remove("active"); Coll.savePrefs({ albumMode: false }); }
    document.body.classList.remove("dense-view", "cinema-mode");
    applyBinderAccent("");
    Coll.savePrefs({ sortMode, missingOnly, denseView: false, binderAccent: "" });
    $("sort-select").value = sortMode;
    ["missing-toggle", "favorites-toggle", "dense-toggle", "cinema-toggle", "bulk-select-toggle"].forEach((id) => $(id).classList.remove("active"));
  }

  Coll.registerPane("binder", {
    render() { refreshSleeveLocks(); render(); },
    count: newCount,
    reset
  });

  // ---------------------------------------------------------------- init
  document.addEventListener("DOMContentLoaded", () => {
    if (!Session.isLoggedIn()) return;
    // Lien « Voir mes cartes manquantes » de la liste de souhaits.
    try { if (localStorage.getItem("2gatcha_coll_missing_hint")) { localStorage.removeItem("2gatcha_coll_missing_hint"); missingOnly = true; Coll.savePrefs({ missingOnly }); } } catch (e) { /* stockage indisponible */ }
    // Carte retiree depuis « Ma liste de souhaits » (js/lazy/wishlist.js).
    document.addEventListener("wishlist:change", (e) => { if (e.detail.on) state.wishlist.add(e.detail.cardId); else state.wishlist.delete(e.detail.cardId); render(); });
    wireGrid();
    $("sort-select").value = sortMode;
    $("missing-toggle").classList.toggle("active", missingOnly);
    if (prefs.denseView) { document.body.classList.add("dense-view"); $("dense-toggle").classList.add("active"); }
    if (prefs.binderAccent) applyBinderAccent(prefs.binderAccent);
    if (prefs.sleeve) applySleeve(prefs.sleeve);

    document.querySelectorAll(".binder-swatch").forEach((sw) => sw.addEventListener("click", () => {
      applyBinderAccent(sw.dataset.accent);
      Coll.savePrefs({ binderAccent: sw.dataset.accent });
    }));
    document.querySelectorAll(".sleeve-swatch").forEach((sw) => sw.addEventListener("click", () => {
      if (sw.classList.contains("locked")) { Toast.info(`Pochette débloquée au niveau ${sleeveLevel(sw)}.`); return; }
      applySleeve(sw.dataset.sleeve);
      Coll.savePrefs({ sleeve: sw.dataset.sleeve });
    }));
    $("sort-select").addEventListener("change", (e) => { sortMode = e.target.value; Coll.savePrefs({ sortMode }); render(); });
    $("missing-toggle").addEventListener("click", (e) => {
      missingOnly = !missingOnly;
      Coll.savePrefs({ missingOnly });
      e.currentTarget.classList.toggle("active", missingOnly);
      render();
    });
    $("favorites-toggle").addEventListener("click", (e) => {
      favoritesOnly = !favoritesOnly;
      e.currentTarget.classList.toggle("active", favoritesOnly);
      render();
    });
    $("mark-seen-btn").addEventListener("click", () => {
      const now = Math.floor(Date.now() / 1000);
      let count = 0;
      state.ownedMap.forEach((o, id) => {
        if (o.lastObtainedAt && (now - o.lastObtainedAt) < NEW_BADGE_WINDOW_SECONDS && !seenCards.has(id)) { seenCards.add(id); count++; }
      });
      Coll.saveSet(SEEN_KEY, seenCards);
      render();
      Coll.updateCounts();
      Toast.info(count ? `${count} carte${count > 1 ? "s" : ""} marquée${count > 1 ? "s" : ""} comme vue${count > 1 ? "s" : ""}.` : "Rien de nouveau à marquer.");
    });
    $("dense-toggle").addEventListener("click", (e) => {
      const isDense = document.body.classList.toggle("dense-view");
      Coll.savePrefs({ denseView: isDense });
      e.currentTarget.classList.toggle("active", isDense);
      render();
    });
    $("cinema-toggle").addEventListener("click", (e) => {
      e.currentTarget.classList.toggle("active", document.body.classList.toggle("cinema-mode"));
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && document.body.classList.contains("cinema-mode")) {
        document.body.classList.remove("cinema-mode");
        $("cinema-toggle").classList.remove("active");
      }
    });
    $("finish-filter").addEventListener("change", (e) => { finishFilter = e.target.value; render(); });
    $("quality-filter").addEventListener("change", (e) => { qualityFilter = e.target.value; render(); });
    $("edition-filter").innerHTML = editionFilterOptions("Éditions");
    $("edition-filter").addEventListener("change", (e) => { editionFilter = e.target.value; render(); });
    $("first-serial-toggle").addEventListener("click", (e) => { firstOnly = !firstOnly; e.currentTarget.classList.toggle("active", firstOnly); render(); });
    $("album-toggle").addEventListener("click", () => setAlbumMode(!albumMode));
    if (albumMode) { $("album-toggle").classList.add("active"); document.body.classList.add("album-view"); }
    // Fleches gauche/droite : pages de l'album (hors modale et hors champ de saisie).
    document.addEventListener("keydown", (e) => {
      if (!albumMode || Coll.mode !== "binder" || document.querySelector(".card-modal-overlay")) return;
      if (/INPUT|SELECT|TEXTAREA/.test((document.activeElement || {}).tagName || "")) return;
      if (e.key === "ArrowRight") albumPageBy(1);
      else if (e.key === "ArrowLeft") albumPageBy(-1);
    });
    let albumTouchX = null;
    $("collection-grid").addEventListener("touchstart", (e) => { if (albumMode) albumTouchX = e.touches[0].clientX; }, { passive: true });
    $("collection-grid").addEventListener("touchend", (e) => {
      if (!albumMode || albumTouchX == null) return;
      const dx = e.changedTouches[0].clientX - albumTouchX;
      albumTouchX = null;
      if (Math.abs(dx) > 60) albumPageBy(dx < 0 ? 1 : -1);
    }, { passive: true });
    $("bulk-select-toggle").addEventListener("click", () => setBulkMode(!bulkSelectMode));
    $("bulk-disenchant-btn").addEventListener("click", bulkDisenchant);
    advancedFilters();
  });

  // Telephone (2026-10-26) : les lignes Affiner / Affichage sont repliees
  // derriere un bouton qui compte les filtres actifs, pour que les cartes
  // arrivent plus vite a l'ecran. Rien ne change sur ordinateur.
  function advancedFilters() {
    const bar = $("shared-toolbar"), btn = $("adv-filters-toggle"), out = $("adv-count");
    if (!bar || !btn) return;
    const KEY = "2gatcha_coll_adv";
    let open = false;
    try { open = localStorage.getItem(KEY) === "1"; } catch (e) { /* stockage indisponible */ }
    const paint = () => { bar.classList.toggle("adv-open", open); btn.setAttribute("aria-expanded", String(open)); };
    const count = () => {
      const rows = [...bar.querySelectorAll(".toolbar-row[data-only-mode]")];
      const n = rows.reduce((a, r) => a + [...r.querySelectorAll("select")].filter((s) => s.value).length + r.querySelectorAll(".btn-secondary.active").length, 0);
      out.textContent = n; out.hidden = !n;
    };
    btn.addEventListener("click", () => { open = !open; paint(); try { localStorage.setItem(KEY, open ? "1" : "0"); } catch (e) { /* idem */ } });
    bar.addEventListener("change", count);
    bar.addEventListener("click", () => setTimeout(count, 0));
    paint(); count();
  }
})();

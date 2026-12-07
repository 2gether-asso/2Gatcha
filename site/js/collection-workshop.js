// Page collection - modes Atelier : Décrafter, Crafter, Autel, Finitions,
// Qualité (ancienne page craft.html). Donnees et filtres : collection-core.js.
//
// Decraft : une pile par variante (finition + etat), quantite reglable,
// selection multiple, et "Sélectionner les doublons" qui garde le meilleur
// exemplaire de chaque carte et ne touche jamais un #001, une arc-en-ciel ou
// un parfait etat. Les exemplaires detruits sont choisis ICI (numeros les
// plus hauts d'abord) et envoyes par pullId : aucune surprise cote serveur.

(() => {
  const { FINISH_ORDER, FINISH_LABELS, FINISH_LABELS_LONG, QUALITY_ORDER, QUALITY_LABELS, state, escapeHtml } = Coll;
  const $ = (id) => document.getElementById(id);
  const cardOf = (id) => state.byId.get(id);
  const variantKey = (cardId, finish, quality) => `${cardId}::${finish}::${quality}`;
  const plural = (n, word) => `${n} ${word}${n > 1 ? "s" : ""}`;
  const variantLabel = (finish, quality) => `${finish !== "normal" ? FINISH_LABELS[finish] + ", " : ""}${QUALITY_LABELS[quality]}`;

  // ======================================================== Décrafter
  let dBulk = false;
  const dSelected = new Set();
  const dQty = new Map();
  let dVariants = new Map(); // key -> { card, variant, totalOwned }

  function disenchantable() {
    return state.cards.filter((c) => c.inCatalog && (!c.isPromo || c.isSecret) && state.ownedMap.has(c.cardId) && c.rarity?.disenchantValue != null);
  }

  function qtyOf(key) {
    const entry = dVariants.get(key);
    return entry ? Math.min(Math.max(dQty.get(key) || 1, 1), entry.variant.count) : 1;
  }

  function rewardText(card, variant, qty) {
    if (card.isSecret) return `+${plural(qty, "booster")}`;
    return `+${Coll.estimateDust(card.rarity.disenchantValue, variant.finish, variant.quality) * qty} poussières`;
  }

  function disenchantTile({ card, variant, totalOwned }) {
    const { finish, quality, count } = variant;
    const key = variantKey(card.cardId, finish, quality);
    const checked = dSelected.has(key);
    const qty = qtyOf(key);
    const hasFirst = variant.serialNumbers.includes(1);
    const lastCopies = totalOwned === count;
    // Carte secrete (contrepartie en boosters) exclue de la selection multiple.
    const checkable = dBulk && !card.isSecret;
    return `
      <div class="craft-card ${dBulk ? "bulk-mode" : ""} ${checked ? "selected" : ""}" data-card-id="${card.cardId}" data-variant-key="${key}" data-rarity="${card.rarity?.key || "commune"}" data-finish="${finish}" data-quality="${quality}">
        ${checkable ? `<label class="bulk-checkbox"><input type="checkbox" data-bulk-id="${key}" ${checked ? "checked" : ""} aria-label="Sélectionner ${escapeHtml(card.name)}" /></label>` : ""}
        <div class="card-art">
          <img src="${API.imageUrl(card.imageId) || PLACEHOLDER_IMG}" alt="${escapeHtml(card.name)}" loading="lazy" decoding="async" />
          ${finish !== "normal" ? `<span class="finish-indicator" data-finish="${finish}">${FINISH_LABELS[finish]}</span>` : ""}
          <span class="quality-indicator" data-quality="${quality}">${QUALITY_LABELS[quality]}</span>
          ${hasFirst ? `<span class="serial-one-badge" title="Premier exemplaire en circulation">#001</span>` : ""}
        </div>
        <div class="card-info">
          <div class="card-name">${escapeHtml(card.name)}</div>
          <div class="owned-count">x${count}${totalOwned > count ? ` · ${totalOwned} en tout` : ""}${hasFirst ? " · dont le #001" : ""}</div>
          ${lastCopies ? `<div class="owned-count coll-last-copies">${count > 1 ? "Tes seuls exemplaires" : "Ton seul exemplaire"}</div>` : ""}
          <div class="craft-cost" data-reward="${key}">${rewardText(card, variant, qty)}</div>
          ${count > 1 ? `
            <div class="qty-stepper">
              <button type="button" class="qty-btn" data-dqty="-1" data-key="${key}" aria-label="Moins" ${qty <= 1 ? "disabled" : ""}>&minus;</button>
              <span class="qty-value" data-qty-display="${key}">${qty}</span>
              <button type="button" class="qty-btn" data-dqty="1" data-key="${key}" aria-label="Plus" ${qty >= count ? "disabled" : ""}>+</button>
            </div>` : ""}
          <button type="button" class="disenchant-btn" data-key="${key}" ${dBulk ? "disabled" : ""}>${qty > 1 ? `Décrafter x${qty}` : "Décrafter"}</button>
        </div>
      </div>`;
  }

  function renderDisenchant() {
    const grid = $("disenchant-grid");
    dVariants = new Map();
    const entries = [];
    Coll.filterCards(disenchantable()).forEach((card) => {
      const owned = state.ownedMap.get(card.cardId);
      Coll.buildVariants(owned).forEach((variant) => {
        const entry = { card, variant, totalOwned: owned.count || 0 };
        dVariants.set(variantKey(card.cardId, variant.finish, variant.quality), entry);
        entries.push(entry);
      });
    });
    // Les plus gros doublons d'abord, puis les plus rentables, puis par nom.
    entries.sort((a, b) =>
      (b.totalOwned - a.totalOwned) ||
      ((b.card.rarity?.disenchantValue || 0) - (a.card.rarity?.disenchantValue || 0)) ||
      a.card.name.localeCompare(b.card.name) || (a.card.cardId - b.card.cardId));
    [...dSelected].forEach((k) => { if (!dVariants.has(k)) dSelected.delete(k); });
    grid.innerHTML = entries.length
      ? entries.map(disenchantTile).join("")
      : `<div class="empty-state">Aucune carte décraftable ne correspond.</div>`;
    grid.querySelectorAll(".craft-card").forEach(Coll.attachTilt);
    $("select-all-disenchant-btn").style.display = dBulk ? "" : "none";
    updateDisenchantBar();
  }

  function adjustDisenchantQty(key, delta) {
    const entry = dVariants.get(key);
    if (!entry) return;
    const max = entry.variant.count;
    const next = Math.min(Math.max(qtyOf(key) + delta, 1), max);
    dQty.set(key, next);
    const tile = document.querySelector(`#disenchant-grid .craft-card[data-variant-key="${key}"]`);
    if (!tile) return;
    tile.querySelector(`[data-qty-display="${key}"]`).textContent = next;
    tile.querySelector(".disenchant-btn").textContent = next > 1 ? `Décrafter x${next}` : "Décrafter";
    tile.querySelector('[data-dqty="-1"]').disabled = next <= 1;
    tile.querySelector('[data-dqty="1"]').disabled = next >= max;
    tile.querySelector(`[data-reward="${key}"]`).textContent = rewardText(entry.card, entry.variant, next);
    if (dSelected.has(key)) updateDisenchantBar();
  }

  // Plan exact : quels exemplaires (pullId) partent, pour chaque variante.
  function disenchantPlan(keys) {
    return keys.map((key) => {
      const entry = dVariants.get(key);
      if (!entry) return null;
      const qty = qtyOf(key);
      const copies = Coll.copiesToSpend(entry.variant.copies, qty);
      const dust = entry.card.isSecret ? 0 : Coll.estimateDust(entry.card.rarity.disenchantValue, entry.variant.finish, entry.variant.quality) * copies.length;
      return { key, ...entry, copies, dust };
    }).filter(Boolean);
  }

  function updateDisenchantBar() {
    const bar = $("disenchant-bulk-bar");
    if (!dBulk || !dSelected.size) { bar.style.display = "none"; return; }
    const plan = disenchantPlan([...dSelected]);
    const copies = plan.reduce((s, p) => s + p.copies.length, 0);
    const dust = plan.reduce((s, p) => s + p.dust, 0);
    bar.style.display = "flex";
    $("disenchant-bulk-summary").textContent = `${plural(copies, "exemplaire")} (${plural(plan.length, "variante")}) · +${dust} poussières`;
  }

  function setDisenchantBulk(on) {
    dBulk = on;
    dSelected.clear();
    if (!on) dQty.clear();
    $("disenchant-bulk-toggle").classList.toggle("active", on);
    $("disenchant-bulk-toggle").setAttribute("aria-pressed", String(on));
    renderDisenchant();
  }

  // Garde le MEILLEUR exemplaire de chaque carte (finition, puis etat, puis
  // le plus petit numero) ; ne selectionne jamais un exemplaire precieux.
  function selectDuplicates() {
    const fRank = (c) => FINISH_ORDER.indexOf(Coll.finishOf(c));
    const qRank = (c) => QUALITY_ORDER.indexOf(Coll.qualityOf(c));
    const picks = new Map();
    let protectedCount = 0;
    Coll.filterCards(disenchantable()).forEach((card) => {
      if (card.isSecret) return;
      const owned = state.ownedMap.get(card.cardId);
      if (!owned || owned.count < 2) return;
      const best = [...owned.copies].sort((a, b) => (fRank(b) - fRank(a)) || (qRank(b) - qRank(a)) || ((a.serialNumber || 1e9) - (b.serialNumber || 1e9)));
      best.slice(1).forEach((c) => {
        if (Coll.isPrecious(c)) { protectedCount++; return; }
        const key = variantKey(card.cardId, Coll.finishOf(c), Coll.qualityOf(c));
        picks.set(key, (picks.get(key) || 0) + 1);
      });
    });
    if (!picks.size) {
      Toast.info(protectedCount ? `Aucun doublon ordinaire : ${plural(protectedCount, "exemplaire précieux")} gardé${protectedCount > 1 ? "s" : ""} (#001, arc-en-ciel, parfait état).` : "Aucun doublon à décrafter.");
      return;
    }
    dBulk = true;
    dSelected.clear();
    dQty.clear();
    picks.forEach((n, key) => { dSelected.add(key); dQty.set(key, n); });
    $("disenchant-bulk-toggle").classList.add("active");
    renderDisenchant();
    const total = [...picks.values()].reduce((s, n) => s + n, 0);
    Toast.info(`${plural(total, "doublon")} sélectionné${total > 1 ? "s" : ""}${protectedCount ? ` · ${protectedCount} précieux gardé${protectedCount > 1 ? "s" : ""}` : ""}. Vérifie puis valide en bas.`);
    $("disenchant-bulk-bar").scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  async function runDisenchant(plan, btn) {
    let count = 0, dust = 0, boosters = 0, lastError = null;
    const tally = (res) => { dust += res.dustGained || 0; if (res.boosterGranted) boosters++; count++; };
    const items = plan.flatMap((p) => p.copies.map((copy) => ({ p, copy })));
    if (items.length > 1) {
      // En lot (2026-10-18) ; une edition limitee repasse par l'appel seul (confirmation).
      let results = [];
      try { results = await API.batchWrite("disenchant", items.map(({ p, copy }) => ({ userId: Session.userId, cardId: p.card.cardId, finish: p.variant.finish, quality: p.variant.quality, pullId: copy.pullId }))); }
      catch (e) { lastError = e; }
      for (const [i, r] of results.entries()) {
        if (r.status === 200 && r.json && !r.json.error) { tally(r.json); continue; }
        if (r.json && r.json.error === "edition_copy") {
          const { p, copy } = items[i];
          try { tally(await API.disenchantCard(Session.userId, p.card.cardId, p.variant.finish, p.variant.quality, copy.pullId)); } catch (e) { lastError = e; }
          continue;
        }
        lastError = Object.assign(new Error((r.json && r.json.error) || "error"), { code: r.json && r.json.error, status: r.status, data: r.json });
      }
    } else {
      for (const { p, copy } of items) {
        try { tally(await API.disenchantCard(Session.userId, p.card.cardId, p.variant.finish, p.variant.quality, copy.pullId)); } catch (e) { lastError = e; }
      }
    }
    if (!count) { Toast.error(Coll.errorText("disenchant", lastError)); return false; }
    const parts = [];
    if (dust) parts.push(`+${dust} poussières`);
    if (boosters) parts.push(`+${plural(boosters, "booster")}`);
    Toast.success(`${plural(count, "exemplaire")} décrafté${count > 1 ? "s" : ""} (${parts.join(", ") || "+0"}).`);
    if (boosters && typeof loadHeaderBoosterBadge === "function") loadHeaderBoosterBadge();
    if (btn) await playDustDissolve(btn.closest(".craft-card"));
    return true;
  }

  function preciousWarning(plan) {
    const precious = plan.flatMap((p) => p.copies.filter(Coll.isPrecious).map((c) => `${p.card.name} ${Coll.serial(c.serialNumber)}`));
    return precious.length ? `<br><br>&#9888; Exemplaires précieux inclus : <strong>${escapeHtml(precious.join(", "))}</strong>.` : "";
  }

  async function disenchantOne(key, btn) {
    const plan = disenchantPlan([key]);
    if (!plan.length) return;
    const p = plan[0];
    const qty = p.copies.length;
    const serials = p.copies.map((c) => c.serialNumber).filter((n) => n != null).map(Coll.serial).join(", ");
    const lastOne = p.totalOwned === qty ? "<br>Ce sont tes <strong>derniers exemplaires</strong> de cette carte." : "";
    const ok = await Confirm.show(
      `Décrafter <strong>${qty > 1 ? qty + "x " : ""}${escapeHtml(p.card.name)}</strong> (${variantLabel(p.variant.finish, p.variant.quality)}${serials ? " · " + serials : ""}) contre <strong>${rewardText(p.card, p.variant, qty)}</strong> ?` +
      (p.card.isSecret ? "" : ` Solde : ${state.stardust} &rarr; <strong>${state.stardust + p.dust}</strong>.`) +
      ` Cette action est irréversible.${lastOne}${preciousWarning(plan)}`,
      { title: "Décrafter cette carte ?", confirmText: qty > 1 ? `Décrafter x${qty}` : "Décrafter", dangerous: true });
    if (!ok) return;
    if (btn) btn.disabled = true;
    if (await runDisenchant(plan, btn)) { dQty.delete(key); await Coll.refresh(); }
    else if (btn) btn.disabled = false;
  }

  async function disenchantSelection() {
    const plan = disenchantPlan([...dSelected]);
    if (!plan.length) return;
    const copies = plan.reduce((s, p) => s + p.copies.length, 0);
    const dust = plan.reduce((s, p) => s + p.dust, 0);
    const lines = plan.slice(0, 8).map((p) => `<li>${p.copies.length > 1 ? p.copies.length + "x " : ""}${escapeHtml(p.card.name)} — ${variantLabel(p.variant.finish, p.variant.quality)}</li>`).join("");
    const ok = await Confirm.show(
      `Décrafter <strong>${plural(copies, "exemplaire")}</strong> pour <strong>+${dust} poussières d'étoile</strong> ?` +
      `<ul style="text-align:left;margin:8px 0;font-size:0.85rem;">${lines}${plan.length > 8 ? `<li>… et ${plan.length - 8} autre(s)</li>` : ""}</ul>` +
      `Solde : ${state.stardust} &rarr; <strong>${state.stardust + dust}</strong>. Cette action est irréversible.${preciousWarning(plan)}`,
      { title: "Décrafter la sélection ?", confirmText: "Décrafter tout", dangerous: true });
    if (!ok) return;
    const btn = $("disenchant-bulk-btn");
    btn.disabled = true;
    await runDisenchant(plan, null);
    btn.disabled = false;
    dBulk = false;
    dSelected.clear();
    dQty.clear();
    $("disenchant-bulk-toggle").classList.remove("active");
    await Coll.refresh();
  }

  // ======================================================== Crafter
  let cBulk = false;
  const cSelected = new Set();
  const cQty = new Map();
  let hideOwned = false;

  // Prix reel (Bourse comprise en mode Medium). Combien d'affilee : chaque
  // craft demande d'avoir le prix de base en poche (Coll.craftNeedOf).
  const craftCost = (card) => Coll.craftCostOf(card) || 0;
  const canAfford = (card, dust = state.stardust) => Coll.canCraftNow(card, dust);
  const maxAffordable = (card) => { const need = Coll.craftNeedOf(card) || 0, cost = craftCost(card); if (cost <= 0) return 1; return state.stardust < need ? 0 : 1 + Math.floor((state.stardust - need) / cost); };
  function craftableCards() {
    return state.cards.filter((c) => c.inCatalog && !c.isPromo && c.rarity?.craftCost != null);
  }
  function craftQtyOf(card) {
    return Math.min(Math.max(cQty.get(card.cardId) || 1, 1), Math.max(maxAffordable(card), 1));
  }

  function craftTile(card) {
    const cost = craftCost(card);
    const affordable = canAfford(card);
    const coupon = Coll.couponOf(card);
    const owned = state.ownedMap.get(card.cardId);
    const checked = cSelected.has(card.cardId);
    const qty = craftQtyOf(card);
    const showStepper = !cBulk && affordable && maxAffordable(card) > 1;
    const wished = state.wishlist.has(card.cardId);
    // Carte jamais obtenue : nom visible (on la vise), image floutee comme au classeur.
    return `
      <div class="craft-card ${affordable ? "" : "unavailable"} ${coupon ? "has-coupon" : ""} ${cBulk ? "bulk-mode" : ""} ${checked ? "selected" : ""} ${Coll.isDiscovered(card.cardId) ? "" : "coll-missing"}" data-card-id="${card.cardId}" data-rarity="${card.rarity?.key || "commune"}">
        ${cBulk ? `<label class="bulk-checkbox"><input type="checkbox" data-craft-bulk-id="${card.cardId}" ${checked ? "checked" : ""} ${affordable ? "" : "disabled"} aria-label="Sélectionner ${escapeHtml(card.name)}" /></label>` : ""}
        ${wished ? `<span class="coll-wish-flag" title="Dans ta liste de souhaits">&#9829;</span>` : ""}
        ${coupon ? `<span class="craft-coupon" title="Bon de craft (Devine la carte) : ${coupon.refund} poussières rendues juste après le craft, valable jusqu'au ${new Date(coupon.until * 1000).toLocaleDateString("fr-FR")}">&#127915; −${coupon.pct} %</span>` : ""}
        <img src="${API.imageUrl(card.imageId) || PLACEHOLDER_IMG}" alt="${escapeHtml(card.name)}" loading="lazy" decoding="async" />
        <div class="card-info">
          <div class="card-name">${escapeHtml(card.name)}</div>
          <div class="owned-count">${owned ? `Possédée x${owned.count}` : state.protectedMap.has(card.cardId) ? "&#128274; Au coffre-fort" : "<strong>Manquante</strong>"}</div>
          <div class="craft-cost">${Coll.craftPriceHtml(card)}</div>
          ${!affordable ? `<div class="craft-missing">Il te manque ${(Coll.craftNeedOf(card) || cost) - state.stardust} poussières${coupon ? " (le bon est rendu après le craft)" : ""}</div>` : ""}
          ${showStepper ? `
            <div class="qty-stepper">
              <button type="button" class="qty-btn" data-cqty="-1" data-card-id="${card.cardId}" aria-label="Moins" ${qty <= 1 ? "disabled" : ""}>&minus;</button>
              <span class="qty-value" data-cqty-display="${card.cardId}">${qty}</span>
              <button type="button" class="qty-btn" data-cqty="1" data-card-id="${card.cardId}" aria-label="Plus" ${qty >= maxAffordable(card) ? "disabled" : ""}>+</button>
            </div>` : ""}
          <button type="button" class="craft-btn" data-card-id="${card.cardId}" ${affordable && !cBulk ? "" : "disabled"}>${qty > 1 ? `Crafter x${qty}` : "Crafter"}</button>
        </div>
      </div>`;
  }

  function renderCraft() {
    let list = Coll.filterCards(craftableCards());
    if (hideOwned) list = list.filter((c) => !Coll.isDiscovered(c.cardId));
    // A portee d'abord, puis manquantes, puis wishlist, puis cout croissant.
    list = [...list].sort((a, b) =>
      ((canAfford(a) ? 0 : 1) - (canAfford(b) ? 0 : 1)) ||
      ((Coll.couponOf(b) ? 1 : 0) - (Coll.couponOf(a) ? 1 : 0)) ||
      ((Coll.isDiscovered(a.cardId) ? 1 : 0) - (Coll.isDiscovered(b.cardId) ? 1 : 0)) ||
      ((state.wishlist.has(b.cardId) ? 1 : 0) - (state.wishlist.has(a.cardId) ? 1 : 0)) ||
      (craftCost(a) - craftCost(b)) || a.name.localeCompare(b.name));
    [...cSelected].forEach((id) => { const c = cardOf(id); if (!c || !canAfford(c)) cSelected.delete(id); });
    $("craft-grid").innerHTML = list.length
      ? list.map(craftTile).join("")
      : `<div class="empty-state">${hideOwned ? "Aucune carte manquante ne correspond." : "Aucune carte craftable ne correspond."}</div>`;
    $("hide-owned-toggle").classList.toggle("active", hideOwned);
    $("hide-owned-toggle").setAttribute("aria-pressed", String(hideOwned));
    $("select-all-craft-btn").style.display = cBulk ? "" : "none";
    updateCraftBar();
  }

  function adjustCraftQty(cardId, delta) {
    const card = cardOf(cardId);
    if (!card) return;
    const max = Math.max(maxAffordable(card), 1);
    const next = Math.min(Math.max(craftQtyOf(card) + delta, 1), max);
    cQty.set(cardId, next);
    const tile = document.querySelector(`#craft-grid .craft-card[data-card-id="${cardId}"]`);
    if (!tile) return;
    tile.querySelector(`[data-cqty-display="${cardId}"]`).textContent = next;
    tile.querySelector(".craft-btn").textContent = next > 1 ? `Crafter x${next}` : "Crafter";
    tile.querySelector('[data-cqty="-1"]').disabled = next <= 1;
    tile.querySelector('[data-cqty="1"]').disabled = next >= max;
  }

  function updateCraftBar() {
    const bar = $("craft-bulk-bar");
    if (!cBulk || !cSelected.size) { bar.style.display = "none"; return; }
    const cost = [...cSelected].reduce((s, id) => s + craftCost(cardOf(id) || {}), 0);
    const refund = [...cSelected].reduce((s, id) => s + ((Coll.couponOf(cardOf(id)) || {}).refund || 0), 0);
    const ok = lotAffordable([...cSelected]);
    bar.style.display = "flex";
    $("craft-bulk-summary").textContent = `${plural(cSelected.size, "carte")} · ${cost} poussières` + (refund ? ` (−${refund} rendues par tes bons)` : "") + (ok ? ` · reste ${state.stardust - cost + refund}` : ` (solde insuffisant : ${state.stardust})`);
    $("craft-bulk-btn").disabled = !ok;
  }

  // Le lot passe-t-il jusqu'au bout ? Simulation dans l'ordre d'envoi : chaque
  // craft doit trouver son prix de base en poche, puis le bon est rendu.
  function lotAffordable(ids) {
    let dust = state.stardust;
    const used = new Set();
    for (const id of ids) {
      const c = cardOf(id);
      if (!c || !canAfford(c, dust)) return false;
      dust -= craftCost(c);
      const k = Coll.couponOf(c);
      if (k && !used.has(id)) { dust += k.refund; used.add(id); }
    }
    return true;
  }
  function setCraftBulk(on) {
    cBulk = on;
    cSelected.clear();
    $("craft-bulk-toggle").classList.toggle("active", on);
    $("craft-bulk-toggle").setAttribute("aria-pressed", String(on));
    renderCraft();
  }

  async function runCraft(ids) {
    let count = 0, lastError = null, lastName = "";
    const receipts = [];
    if (ids.length > 1) {
      // En lot (2026-10-18).
      let results = [];
      try { results = await API.batchWrite("craft", ids.map((id) => ({ userId: Session.userId, cardId: id }))); } catch (e) { lastError = e; }
      results.forEach((r) => {
        if (r.status === 200 && r.json && !r.json.error && r.json.card) { lastName = r.json.card.name; count++; receipts.push(Coll.craftReceipt(r.json)); }
        else lastError = Object.assign(new Error((r.json && r.json.error) || "error"), { code: r.json && r.json.error, status: r.status, data: r.json });
      });
    } else {
      for (const id of ids) {
        try { const res = await API.craftCard(Session.userId, id); lastName = res.card.name; count++; receipts.push(Coll.craftReceipt(res)); }
        catch (e) { lastError = e; }
      }
    }
    if (!count) { Toast.error(Coll.errorText("craft", lastError)); return false; }
    const receipt = receipts.filter(Boolean).join(" · ");
    if (typeof confetti === "function") confetti({ particleCount: 100, spread: 90, origin: { y: 0.5 } });
    Toast.success((ids.every((x) => x === ids[0]) ? (count > 1 ? `${count}x ${lastName} craftées !` : `${lastName} craftée !`) : `${plural(count, "carte")} craftée${count > 1 ? "s" : ""}.`) + (receipt ? ` ${receipt}` : ""));
    if (lastError) Toast.error(Coll.errorText("craft", lastError));
    return true;
  }

  async function craftOne(cardId) {
    const card = cardOf(cardId);
    if (!card) return;
    const qty = craftQtyOf(card);
    const total = craftCost(card) * qty;
    const coupon = Coll.couponOf(card);
    const back = coupon ? coupon.refund : 0;
    const ok = await Confirm.show(
      `Crafter <strong>${qty > 1 ? qty + "x " : ""}${escapeHtml(card.name)}</strong> pour <strong>${total} poussières d'étoile</strong>${back ? `, dont <strong>${back}</strong> rendues tout de suite par ton bon de craft (−${coupon.pct} %${qty > 1 ? ", sur le premier exemplaire seulement" : ""})` : ""} ? Solde : ${state.stardust} &rarr; <strong>${state.stardust - total + back}</strong>.`,
      { title: "Crafter cette carte ?", confirmText: qty > 1 ? `Crafter x${qty}` : "Crafter" });
    if (!ok) return;
    if (await runCraft(Array(qty).fill(cardId))) { cQty.delete(cardId); await Coll.refresh(); }
  }

  async function craftSelection() {
    const ids = [...cSelected];
    const cost = ids.reduce((s, id) => s + craftCost(cardOf(id) || {}), 0);
    const back = ids.reduce((s, id) => s + ((Coll.couponOf(cardOf(id)) || {}).refund || 0), 0);
    if (!ids.length || !lotAffordable(ids)) return;
    const ok = await Confirm.show(
      `Crafter ces <strong>${plural(ids.length, "carte")}</strong> pour <strong>${cost} poussières d'étoile</strong> au total${back ? `, dont <strong>${back}</strong> rendues par tes bons de craft` : ""} ? Solde : ${state.stardust} &rarr; <strong>${state.stardust - cost + back}</strong>.`,
      { title: "Crafter la sélection ?", confirmText: "Crafter tout" });
    if (!ok) return;
    await runCraft(ids);
    cBulk = false;
    cSelected.clear();
    $("craft-bulk-toggle").classList.remove("active");
    await Coll.refresh();
  }

  // ======================================================== Autel
  // 3 emplacements remplis avec des exemplaires PRECIS (pullId).
  let altarSlots = [null, null, null];
  let altarSearch = "";

  // Exemplaires posables : cartes non promo possedees en 2+ exemplaires
  // (on en garde toujours 1), d'une rarete qui a un palier au-dessus.
  function altarCopies() {
    const pool = state.cards.filter((c) => c.inCatalog && !c.isPromo && c.rarity);
    const maxOrder = pool.length ? Math.max(...pool.map((c) => c.rarity.sortOrder ?? 0)) : 0;
    const list = [];
    pool.forEach((card) => {
      if ((card.rarity.sortOrder ?? 0) >= maxOrder) return;
      const owned = state.ownedMap.get(card.cardId);
      if (!owned || owned.count < 2) return;
      (owned.copies || []).forEach((c) => list.push({ ...c, card, ownedCount: owned.count }));
    });
    return list.sort((a, b) =>
      ((a.card.rarity.sortOrder ?? 0) - (b.card.rarity.sortOrder ?? 0)) ||
      a.card.name.localeCompare(b.card.name) ||
      (FINISH_ORDER.indexOf(Coll.finishOf(a)) - FINISH_ORDER.indexOf(Coll.finishOf(b))) ||
      (QUALITY_ORDER.indexOf(Coll.qualityOf(a)) - QUALITY_ORDER.indexOf(Coll.qualityOf(b))) ||
      ((b.serialNumber || 0) - (a.serialNumber || 0)));
  }

  const altarCopyLabel = (c) => [Coll.finishOf(c) !== "normal" ? FINISH_LABELS[c.finish] : null, QUALITY_LABELS[Coll.qualityOf(c)]].filter(Boolean).join(" · ");

  function renderAltar() {
    const root = $("altar-tiers");
    const copies = altarCopies();
    const byPull = new Map(copies.map((c) => [c.pullId, c]));
    altarSlots = altarSlots.map((id) => (id != null && byPull.has(id) ? id : null));
    const slotted = altarSlots.filter((id) => id != null).map((id) => byPull.get(id));
    const lockedRarity = slotted.length ? slotted[0].card.rarity.key : null;
    const perCard = new Map();
    slotted.forEach((c) => perCard.set(c.card.cardId, (perCard.get(c.card.cardId) || 0) + 1));
    let nextRarity = null;
    if (lockedRarity) {
      const order = slotted[0].card.rarity.sortOrder ?? 0;
      const higher = state.cards.filter((c) => c.inCatalog && c.rarity && !c.isPromo && (c.rarity.sortOrder ?? 0) > order)
        .sort((a, b) => (a.rarity.sortOrder ?? 0) - (b.rarity.sortOrder ?? 0))[0];
      nextRarity = higher ? higher.rarity : null;
    }
    const precious = slotted.filter(Coll.isPrecious);
    const q = Coll.normalize(altarSearch);

    const slotHtml = altarSlots.map((id, i) => {
      const c = id != null ? byPull.get(id) : null;
      if (!c) return `<div class="altar-slot empty"><span>Emplacement ${i + 1}</span></div>`;
      return `
        <button type="button" class="altar-slot filled" data-slot="${i}" title="Retirer de l'autel" style="--slot-color:${c.card.rarity.colorHex || "#9aa0b4"};">
          <img src="${API.imageUrl(c.card.imageId) || PLACEHOLDER_IMG}" alt="" />
          <span class="altar-slot-name">${escapeHtml(c.card.name)}</span>
          <span class="altar-slot-meta">${Coll.serial(c.serialNumber)} · ${altarCopyLabel(c)}</span>
          <span class="altar-slot-remove" aria-hidden="true">&times;</span>
        </button>`;
    }).join("");

    const visible = copies.filter((c) => !altarSlots.includes(c.pullId) && (!q || Coll.normalize(c.card.name).includes(q)));
    const gridHtml = visible.length ? visible.map((c) => {
      const keepsOne = c.ownedCount - (perCard.get(c.card.cardId) || 0) > 1;
      const sameRarity = !lockedRarity || c.card.rarity.key === lockedRarity;
      const full = slotted.length >= 3;
      const disabled = !keepsOne || !sameRarity || full;
      const reason = !sameRarity ? "Autre rareté que les cartes déjà posées" : !keepsOne ? "Tu dois garder au moins 1 exemplaire de cette carte" : full ? "L'autel est plein" : "Poser sur l'autel";
      return `
        <button type="button" class="altar-copy ${disabled ? "disabled" : ""}" data-pull="${c.pullId}" ${disabled ? "disabled" : ""} title="${reason}" data-rarity="${c.card.rarity.key}">
          <img src="${API.imageUrl(c.card.imageId) || PLACEHOLDER_IMG}" alt="" loading="lazy" decoding="async" />
          <span class="altar-copy-name">${escapeHtml(c.card.name)}</span>
          <span class="altar-copy-meta">${Coll.serial(c.serialNumber)} · ${altarCopyLabel(c)}</span>
          ${Coll.isPrecious(c) ? '<span class="altar-copy-precious">précieux</span>' : ""}
        </button>`;
    }).join("") : `<div class="empty-state">${copies.length ? "Aucun exemplaire ne correspond." : "Aucun doublon sacrifiable pour l'instant (il faut 2 exemplaires d'une carte, hors rareté maximale)."}</div>`;

    root.innerHTML = `
      <div class="altar-board">
        <div class="altar-slots">${slotHtml}</div>
        <div class="altar-odds">${lockedRarity
          ? `<strong>${escapeHtml(slotted[0].card.rarity.name)}</strong> &rarr; <strong>${nextRarity ? escapeHtml(nextRarity.name) : "?"}</strong> · 50% de réussite · échec : un os &#129460;`
          : "Pose 3 exemplaires d'une même rareté. 50% de réussite · échec : un os " + resIcon("bone")}</div>
        ${precious.length ? `<div class="altar-warning">&#9888; Tu poses des exemplaires précieux : ${precious.map((c) => Coll.serial(c.serialNumber) + " " + escapeHtml(c.card.name)).join(", ")}</div>` : ""}
        <div class="altar-actions">
          <button type="button" class="btn-ghost" data-altar="auto" ${slotted.length >= 3 ? "disabled" : ""} title="Complète l'autel avec les exemplaires les moins précieux d'une même rareté">&#10024; Remplir automatiquement</button>
          <button type="button" class="btn-ghost" data-altar="clear" ${slotted.length ? "" : "disabled"}>Vider l'autel</button>
          <button type="button" class="btn-secondary" data-altar="smart" title="Sacrifie tes doublons par 3, selon tes règles, avec un aperçu">&#129504; Sacrifice intelligent</button>
          <button type="button" class="btn-danger altar-confirm-btn" data-altar="sacrifice" ${slotted.length === 3 ? "" : "disabled"}>&#128293; Sacrifier</button>
        </div>
      </div>
      <div class="craft-toolbar">
        <input type="text" id="altar-search" placeholder="Rechercher un exemplaire…" autocomplete="off" aria-label="Rechercher un exemplaire" value="${escapeHtml(altarSearch)}" />
      </div>
      <div class="altar-copy-grid">${gridHtml}</div>`;
  }

  // Remplissage auto : jamais d'exemplaire precieux, toujours 1 exemplaire
  // garde par carte, rarete des cartes deja posees (sinon la plus basse
  // qui permet de completer l'autel).
  function autoFillAltar() {
    const copies = altarCopies().filter((c) => !Coll.isPrecious(c) && !altarSlots.includes(c.pullId));
    const slotted = altarSlots.filter((id) => id != null).map((id) => altarCopies().find((c) => c.pullId === id)).filter(Boolean);
    const used = new Map();
    slotted.forEach((c) => used.set(c.card.cardId, (used.get(c.card.cardId) || 0) + 1));
    const rarities = slotted.length ? [slotted[0].card.rarity.key] : [...new Set(copies.map((c) => c.card.rarity.key))];
    for (const rk of rarities) {
      const picked = [];
      const u = new Map(used);
      for (const c of copies) {
        if (c.card.rarity.key !== rk) continue;
        if (c.ownedCount - (u.get(c.card.cardId) || 0) <= 1) continue;
        picked.push(c.pullId);
        u.set(c.card.cardId, (u.get(c.card.cardId) || 0) + 1);
        if (picked.length + slotted.length >= 3) break;
      }
      if (picked.length + slotted.length >= 3) {
        altarSlots = altarSlots.map((id) => (id != null ? id : picked.shift() ?? null));
        renderAltar();
        return;
      }
    }
    Toast.info("Pas assez de doublons ordinaires d'une même rareté pour remplir l'autel.");
  }

  async function sacrifice() {
    const pullIds = altarSlots.filter((id) => id != null);
    if (pullIds.length !== 3) return;
    const byPull = new Map(altarCopies().map((c) => [c.pullId, c]));
    const names = pullIds.map((id) => { const c = byPull.get(id); return c ? `${escapeHtml(c.card.name)} (${Coll.serial(c.serialNumber)})` : "?"; }).join(", ");
    const ok = await Confirm.show(
      `Sacrifier <strong>${names}</strong> pour tenter d'obtenir une carte aléatoire de la rareté supérieure ?<br><br>50% de réussite. En cas d'échec, ces 3 cartes sont perdues (l'autel te laisse un os &#129460;).`,
      { title: "Sacrifice à l'autel ?", confirmText: "Sacrifier", dangerous: true });
    if (!ok) return;
    const btn = document.querySelector(".altar-confirm-btn");
    if (btn) btn.disabled = true;
    try {
      const res = await API.altarSacrifice(Session.userId, pullIds);
      altarSlots = [null, null, null];
      await Coll.refresh();
      showAltarResult(res);
    } catch (e) {
      if (btn) btn.disabled = false;
      Toast.error(Coll.errorText("altar", e));
    }
  }

  // Resultat en modale a fermer soi-meme (jamais de disparition automatique).
  function showAltarResult(res) {
    const overlay = document.createElement("div");
    overlay.className = "card-modal-overlay confirm-overlay";
    let body;
    if (res.success) {
      const card = res.card;
      const color = card.rarity?.colorHex || "#9aa0b4";
      body = `
        <div class="confirm-title">&#128293; Sacrifice réussi !</div>
        <img src="${API.imageUrl(card.imageId) || PLACEHOLDER_IMG}" alt="${escapeHtml(card.name)}" class="altar-result-img" style="box-shadow:0 0 24px ${color}88;" />
        <div class="confirm-message">
          <strong>${escapeHtml(card.name)}</strong> obtenue !<br />
          <span class="rarity-badge" style="margin-top:8px;background:${color}22;color:${rarityTextColor(color)};border:1px solid ${color};">${escapeHtml(card.rarity?.name || "Commune")}</span>
          ${res.isFirstEver ? `<div class="first-obtainer-badge" style="margin-top:10px;">&#127942; Première obtention du serveur !</div>` : ""}
        </div>`;
    } else {
      body = `
        <div class="confirm-title">&#128165; Sacrifice échoué</div>
        <div class="confirm-message">Les 3 cartes sacrifiées sont perdues.${res.boneGained ? `<br><br><span class="altar-bone-gain">&#129460; L'autel te laisse un <strong>os</strong>${res.newBoneCount ? ` (tu en as ${res.newBoneCount})` : ""}. Milo saura quoi en faire dans la Fouille...</span>` : ""}</div>`;
    }
    overlay.innerHTML = `<div class="confirm-box" role="dialog" aria-modal="true">${body}<div class="confirm-actions"><button type="button" class="altar-result-close-btn">Fermer</button></div></div>`;
    document.body.appendChild(overlay);
    const close = () => { overlay.remove(); syncScrollLock(); };
    overlay.querySelector(".altar-result-close-btn").addEventListener("click", close);
    overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
    syncScrollLock();
    if (res.success) {
      if (typeof confetti === "function") confetti({ particleCount: 100, spread: 90, origin: { y: 0.5 } });
      Sfx.reveal(res.card.rarity?.key);
    }
  }

  // ======================================================== Finitions / Qualité
  // Fusions deterministes : 5 identiques (finition) ou 3 identiques (etat).
  // Recherche par nom (2026-10-05) ; en Qualite, avec une recherche, toutes les
  // cartes restaurables apparaissent (les exemplaires manquants peuvent se
  // payer en poussieres).
  const fusionSearch = { finish: "", quality: "" };
  // Filtre par niveau de depart (2026-10-18).
  const fusionFrom = { finish: "", quality: "" };
  // Options du mode rapide (2026-11-16) : le bouton Rapide et « Tout en
  // rapide » peuvent compléter une fusion avec une pièce détachée (au plus 1
  // par fusion, comme le serveur), une restauration avec des poussières (au
  // plus 1 exemplaire payé, dans la limite dustMax pour tout le lot), et
  // transmuter (minerais Or / Diamants) les cartes qui n'ont pas encore la
  // finition Dorée ou Diamant, avec un exemplaire en double dans sa finition.
  const QUICK_OPTS_KEY = "2gatcha_quick_opts";
  let quickOpts = { parts: false, dust: false, dustMax: 1000, gold: false, diamond: false };
  try { quickOpts = { ...quickOpts, ...(JSON.parse(localStorage.getItem(QUICK_OPTS_KEY) || "{}") || {}) }; } catch (e) { /* stockage indisponible */ }
  const saveQuickOpts = () => { try { localStorage.setItem(QUICK_OPTS_KEY, JSON.stringify(quickOpts)); } catch (e) { /* stockage indisponible */ } };
  const quickBudget = () => ({ parts: quickOpts.parts ? Number(state.spareParts) || 0 : 0, dust: quickOpts.dust ? Math.min(Number(state.stardust) || 0, Math.max(0, Number(quickOpts.dustMax) || 0)) : 0 });
  // Exemplaires manquants comblés : { parts, dustCopies } ou null.
  function quickFill(kind, have, budget) {
    const need = kind === "finish" ? 5 : 3;
    const missing = need - have;
    if (missing <= 0) return { parts: 0, dustCopies: 0 };
    if (have < 1) return null;
    const parts = budget.parts > 0 ? 1 : 0;
    const dustCopies = kind === "quality" && missing - parts >= 1 && budget.dust >= repairDustPerCopy ? 1 : 0;
    return parts + dustCopies >= missing ? { parts, dustCopies } : null;
  }
  const quickCopies = (kind, cardId, from) => {
    const isFinish = kind === "finish";
    const otherRank = (c) => (isFinish ? FUSION_QUALITY_RANK.indexOf(Coll.qualityOf(c)) : FUSION_FINISH_RANK.indexOf(Coll.finishOf(c)));
    return (state.ownedMap.get(cardId)?.copies || [])
      .filter((c) => (isFinish ? Coll.finishOf(c) : Coll.qualityOf(c)) === from)
      .filter((c) => !Coll.isPrecious(c) && !(state.insured && state.insured.has(c.pullId)) && !c.inVault)
      .sort((a, b) => otherRank(a) - otherRank(b) || (b.serialNumber || 0) - (a.serialNumber || 0));
  };
  // Selection automatique sans exemplaire precieux (#001, arc-en-ciel,
  // parfait etat, edition, ★, assure) ; null si pas assez d'exemplaires
  // (meme avec les options du mode rapide).
  function autoFusion(kind, cardId, from) {
    const need = kind === "finish" ? 5 : 3;
    const copies = quickCopies(kind, cardId, from);
    const fill = copies.length >= need ? { parts: 0, dustCopies: 0 } : quickFill(kind, copies.length, quickBudget());
    if (!fill) return null;
    const picked = copies.slice(0, need - fill.parts - fill.dustCopies);
    const keepCopy = [...picked].sort((a, b) => (a.serialNumber || 9999) - (b.serialNumber || 9999))[0];
    return { pullIds: picked.map((c) => c.pullId), keepPullId: keepCopy.pullId, parts: fill.parts, dustCopies: fill.dustCopies, keepSerial: keepCopy.serialNumber, picked };
  }
  // Transmutations du mode rapide : une par carte et par finition visee.
  function transmutePlan() {
    if (!state.transmute) return [];
    const out = [];
    for (const to of ["gold", "diamond"]) {
      const t = state.transmute[to];
      if (!quickOpts[to] || !t) continue;
      let own = Number(t.own) || 0;
      const rank = FINISH_ORDER.indexOf(to);
      const allowed = to === "gold" ? ["normal", "holo"] : FINISH_ORDER.slice(0, rank);
      const list = [];
      state.ownedMap.forEach((owned, cardId) => {
        const card = cardOf(cardId);
        if (!card || card.isPromo || card.rarity?.key === "unique") return;
        const copies = (owned.copies || []).filter((c) => !c.inVault);
        if (copies.some((c) => Coll.finishOf(c) === to)) return;
        const count = (f) => copies.filter((c) => Coll.finishOf(c) === f).length;
        const cand = copies.filter((c) => allowed.includes(Coll.finishOf(c)) && count(Coll.finishOf(c)) >= 2 && !Coll.isPrecious(c) && !(state.insured && state.insured.has(c.pullId)))
          .sort((a, b) => count(Coll.finishOf(b)) - count(Coll.finishOf(a)) || FUSION_QUALITY_RANK.indexOf(Coll.qualityOf(b)) - FUSION_QUALITY_RANK.indexOf(Coll.qualityOf(a)));
        if (!cand.length) return;
        list.push({ card, to, from: Coll.finishOf(cand[0]), pullId: cand[0].pullId, cost: t.costs[card.rarity?.key] || t.costs.default || 10, mineral: t.mineral });
      });
      // Les cartes les plus rares d'abord, tant qu'il reste des minerais.
      list.sort((a, b) => (b.card.rarity?.sortOrder || 0) - (a.card.rarity?.sortOrder || 0) || a.card.name.localeCompare(b.card.name));
      for (const u of list) { if (own < u.cost) continue; own -= u.cost; out.push(u); }
    }
    return out;
  }
  function quickOptsHtml(kind) {
    const isFinish = kind === "finish";
    const chk = (k, label, title, on = true) => (on ? `<label class="quick-opt" title="${title}"><input type="checkbox" data-qopt="${k}" ${quickOpts[k] ? "checked" : ""} /> ${label}</label>` : "");
    return `<span class="quick-opts-title">Options du rapide :</span>`
      + chk("parts", `${resIcon("part")} Pièces détachées <small>${fmtNum(state.spareParts || 0)}</small>`, "Une pièce détachée remplace un exemplaire manquant (une par " + (isFinish ? "fusion" : "restauration") + ")")
      + (isFinish ? "" : chk("dust", `&#10024; Poussières <small>jusqu'à <input type="number" min="0" step="100" class="quick-opt-num" data-qopt-num="dustMax" value="${Number(quickOpts.dustMax) || 0}" aria-label="Poussières au plus pour le lot" /></small>`, `Un exemplaire manquant payé ${repairDustPerCopy} poussières (un par restauration)`))
      + (isFinish && state.transmute ? chk("gold", `&#9879;&#65039; Transmuter en Doré`, "Avec tes minerais Or : les cartes sans exemplaire Doré, à partir d'un exemplaire en double") + chk("diamond", `&#9879;&#65039; en Diamant`, "Avec tes Diamants : les cartes sans exemplaire Diamant, à partir d'un exemplaire en double") : "");
  }
  let repairDustPerCopy = 60;
  API.getEconomyRules(Session.isLoggedIn() ? Session.userId : undefined).then((r) => { repairDustPerCopy = r.repairDustPerCopy || 60; }).catch(() => {});
  function fusionList(kind) {
    const order = kind === "finish" ? FINISH_ORDER : QUALITY_ORDER;
    const need = kind === "finish" ? 5 : 3;
    const q = (fusionSearch[kind] || "").trim().toLowerCase();
    const out = [];
    state.ownedMap.forEach((owned, cardId) => {
      const card = cardOf(cardId);
      if (!card || card.isPromo) return;
      if (q && !card.name.toLowerCase().includes(q)) return;
      const counts = (kind === "finish" ? owned.finishCounts : owned.qualityCounts) || {};
      // Une piece detachee (pechee) peut remplacer un des exemplaires ; en
      // Qualite, une recherche montre aussi les cartes a 1 exemplaire.
      const minNeed = kind === "quality" && q ? 1 : Math.max(1, need - (state.spareParts > 0 ? 1 : 0) - (kind === "quality" && quickOpts.dust ? 1 : 0));
      for (let i = 0; i < order.length - 1; i++) {
        if ((counts[order[i]] || 0) >= minNeed) out.push({ card, from: order[i], to: order[i + 1], available: counts[order[i]], need, withPart: (counts[order[i]] || 0) < need });
      }
    });
    return out.sort((a, b) => a.card.name.localeCompare(b.card.name) || (order.indexOf(a.from) - order.indexOf(b.from)));
  }

  // Transmutation (2026-11-06, api/src/native/stones.js) : des minéraux Or
  // passent un exemplaire normal ou holo en Doré, des Diamants un exemplaire
  // sous le Diamant en Diamant. Le même exemplaire change de finition.
  // Affichée seulement si le serveur l'envoie (porte de la salle ouverte).
  let transmuteTo = "gold";
  function transmuteList(to) {
    const rank = FINISH_ORDER.indexOf(to);
    const q = (fusionSearch.finish || "").trim().toLowerCase();
    const out = [];
    state.ownedMap.forEach((owned, cardId) => {
      const card = cardOf(cardId);
      if (!card || card.isPromo || card.rarity?.key === "unique") return;
      if (q && !card.name.toLowerCase().includes(q)) return;
      const groups = new Map();
      (owned.copies || []).forEach((c) => {
        const f = Coll.finishOf(c);
        if (c.inVault || FINISH_ORDER.indexOf(f) >= rank) return;
        const cur = groups.get(f);
        if (!cur) groups.set(f, { copy: c, n: 1 });
        else { cur.n++; if (FUSION_QUALITY_RANK.indexOf(Coll.qualityOf(c)) > FUSION_QUALITY_RANK.indexOf(Coll.qualityOf(cur.copy))) cur.copy = c; }
      });
      const costs = state.transmute[to].costs;
      groups.forEach((g, from) => out.push({ card, from, copy: g.copy, n: g.n, cost: costs[card.rarity?.key] || costs.default || 10 }));
    });
    return out.sort((a, b) => (b.card.rarity?.sortOrder || 0) - (a.card.rarity?.sortOrder || 0) || a.card.name.localeCompare(b.card.name) || FINISH_ORDER.indexOf(b.from) - FINISH_ORDER.indexOf(a.from));
  }
  function renderTransmute(el) {
    let box = el.parentNode.querySelector(":scope > .transmute-box");
    if (!state.transmute) { box?.remove(); return; }
    if (!box) {
      box = document.createElement("details");
      box.className = "transmute-box";
      el.parentNode.insertBefore(box, el.parentNode.querySelector(":scope > .fusion-search") || el);
      box.addEventListener("click", onTransmuteClick);
    }
    const t = state.transmute[transmuteTo];
    const list = transmuteList(transmuteTo);
    const shown = list.slice(0, 30);
    const ico = (img) => `<img class="ico-token" src="assets/${encodeURI(img)}" alt="" />`;
    box.innerHTML = `
      <summary><span>&#9879;&#65039; Transmutation minérale</span><small>${Object.values(state.transmute).map((x) => `${ico(x.mineral.img)} ${fmtNum(x.own)}`).join(" · ")}</small></summary>
      <p class="coll-pane-help">Les pierres les plus précieuses de la fouille changent une carte d'un coup, sans fusion : de l'<strong>Or</strong> la passe en <strong>Doré</strong> (depuis Normal ou Holographique), du <strong>Diamant</strong> en <strong>Diamant</strong> (depuis Normal, Holo, Doré ou Ghost). C'est le même exemplaire : il garde son numéro, son état et son édition. Les autres usages des pierres (Cœur, forge interdite, sertissage) sont dans <a href="salamandre.html#pierres">la salle</a>.</p>
      <div class="transmute-tabs" role="radiogroup" aria-label="Finition visée">${Object.entries(state.transmute).map(([k, x]) => `<button type="button" role="radio" class="fusion-chip ${k === transmuteTo ? "active" : ""}" aria-checked="${k === transmuteTo}" data-transmute-to="${k}">${ico(x.mineral.img)} ${escapeHtml(x.mineral.name)} &#8594; <span class="finish-tag" data-finish="${k}">${FINISH_LABELS_LONG[k]}</span></button>`).join("")}</div>
      ${shown.length ? `<div class="transmute-list">${shown.map((u) => `
        <div class="finish-upgrade-row transmute-row" data-card-id="${u.card.cardId}">
          <img src="${API.imageUrl(u.card.imageId) || PLACEHOLDER_IMG}" alt="" loading="lazy" decoding="async" />
          <div class="finish-upgrade-info">
            <div class="finish-upgrade-name">${escapeHtml(u.card.name)}</div>
            <div class="finish-upgrade-path"><span class="finish-tag" data-finish="${u.from}">${FINISH_LABELS_LONG[u.from]}</span> <span aria-hidden="true">&#8594;</span> <span class="finish-tag" data-finish="${transmuteTo}">${FINISH_LABELS_LONG[transmuteTo]}</span></div>
            <div class="finish-upgrade-count">${u.copy.serialNumber != null ? Coll.serial(u.copy.serialNumber) + " · " : ""}${QUALITY_LABELS[Coll.qualityOf(u.copy)] || ""}${u.n > 1 ? ` · ${u.n} exemplaires ${FINISH_LABELS_LONG[u.from]}` : ""}</div>
          </div>
          <div class="fusion-actions"><button type="button" class="btn" data-transmute="${u.copy.pullId}" ${t.own >= u.cost ? "" : "disabled"}>${ico(t.mineral.img)} ${u.cost} · Transmuter</button></div>
        </div>`).join("")}</div>${list.length > shown.length ? `<p class="coll-pane-help">${list.length - shown.length} autres : cherche une carte par son nom.</p>` : ""}`
      : `<div class="empty-state">Aucune carte à transmuter${fusionSearch.finish ? " pour cette recherche" : ""}.</div>`}`;
  }
  async function onTransmuteClick(e) {
    const tab = e.target.closest("[data-transmute-to]");
    if (tab) { e.preventDefault(); transmuteTo = tab.dataset.transmuteTo; renderTransmute($("finish-tiers")); return; }
    const b = e.target.closest("[data-transmute]");
    if (!b || b.disabled) return;
    const pullId = Number(b.dataset.transmute);
    const u = transmuteList(transmuteTo).find((x) => x.copy.pullId === pullId);
    if (!u) return;
    const t = state.transmute[transmuteTo];
    if (!(await Confirm.show(`Passer <strong>${escapeHtml(u.card.name)}</strong> ${u.copy.serialNumber != null ? Coll.serial(u.copy.serialNumber) + " " : ""}de <strong>${FINISH_LABELS_LONG[u.from]}</strong> à <strong>${FINISH_LABELS_LONG[transmuteTo]}</strong> pour <strong>${u.cost} ${escapeHtml(t.mineral.name)}</strong> ?`, { title: "Transmutation", confirmText: "Transmuter" }))) return;
    b.disabled = true;
    try {
      const res = await API.post("forbidden", { userId: Session.userId, action: "transmute", pullId, to: transmuteTo });
      Toast.success(`&#9879;&#65039; ${escapeHtml(res.transmuted.name)} passe en ${FINISH_LABELS_LONG[res.transmuted.to]} !`);
      (res.notices || []).forEach((n, i) => setTimeout(() => Toast.success(`${n.icon || ""} ${escapeHtml(n.label || n.text || "")}`), 600 + i * 700));
      if (typeof confetti === "function") confetti({ particleCount: 110, spread: 90, origin: { y: 0.5 }, colors: transmuteTo === "gold" ? ["#fbbf24", "#fde68a", "#b45309"] : ["#a5f3fc", "#e0f2fe", "#60a5fa"] });
      if (typeof Sfx !== "undefined" && Sfx.reveal) Sfx.reveal(u.card.rarity?.key);
      await Coll.refresh();
    } catch (err) {
      b.disabled = false;
      Toast.error(err.code === "not_enough_minerals" ? `Pas assez de ${escapeHtml(t.mineral.name)}.` : friendlyError(err));
    }
  }

  function renderFusions(kind) {
    const el = $(kind === "finish" ? "finish-tiers" : "quality-tiers");
    if (kind === "finish") renderTransmute(el);
    if (!el.parentNode.querySelector(":scope > .fusion-search")) {
      const input = document.createElement("input");
      input.type = "search";
      input.className = "fusion-search";
      input.placeholder = kind === "finish" ? "Rechercher une carte à fusionner…" : "Rechercher une carte à restaurer (même à 1 exemplaire)…";
      input.setAttribute("aria-label", "Rechercher une carte");
      input.addEventListener("input", () => { fusionSearch[kind] = input.value; renderFusions(kind); });
      el.parentNode.insertBefore(input, el);
    }
    const all = fusionList(kind);
    const labels = kind === "finish" ? FINISH_LABELS_LONG : QUALITY_LABELS;
    const tag = kind === "finish" ? "finish" : "quality";
    // Puces de filtre par niveau de depart (seulement les niveaux presents).
    let chips = el.parentNode.querySelector(":scope > .fusion-from-chips");
    if (!chips) { chips = document.createElement("div"); chips.className = "fusion-from-chips"; el.parentNode.insertBefore(chips, el); }
    const levels = [...new Set(all.map((u) => u.from))];
    if (fusionFrom[kind] && !levels.includes(fusionFrom[kind])) fusionFrom[kind] = "";
    chips.innerHTML = levels.length > 1 ? `<button type="button" class="fusion-chip ${fusionFrom[kind] ? "" : "active"}" data-from-filter="">Tout <small>${all.length}</small></button>` + levels.map((l) => `<button type="button" class="fusion-chip ${fusionFrom[kind] === l ? "active" : ""}" data-from-filter="${l}"><span class="${tag}-tag" data-${tag}="${l}">${labels[l]}</span> <small>${all.filter((u) => u.from === l).length}</small></button>`).join("") : "";
    chips.onclick = (e) => { const b = e.target.closest("[data-from-filter]"); if (b) { fusionFrom[kind] = b.dataset.fromFilter; renderFusions(kind); } };
    const list = fusionFrom[kind] ? all.filter((u) => u.from === fusionFrom[kind]) : all;
    // Tout en rapide : visible des qu'au moins une fusion rapide est possible.
    let bar = el.parentNode.querySelector(":scope > .fusion-all-bar");
    if (!bar) {
      bar = document.createElement("div");
      bar.className = "fusion-all-bar";
      bar.innerHTML = `<div class="quick-opts"></div><button type="button" class="btn" data-fuse-all="${kind}" title="Toutes les ${kind === "finish" ? "fusions" : "restaurations"} rapides d'un coup, avec un aperçu">&#9889; Tout en rapide…</button>`;
      bar.addEventListener("click", (e) => { if (e.target.closest("[data-fuse-all]")) openQuickAll(kind); });
      bar.addEventListener("change", (e) => {
        const t = e.target;
        if (t.dataset.qopt) quickOpts[t.dataset.qopt] = t.checked;
        else if (t.dataset.qoptNum) quickOpts[t.dataset.qoptNum] = Math.max(0, Math.floor(Number(t.value) || 0));
        else return;
        saveQuickOpts();
        renderFusions(kind);
      });
      el.parentNode.insertBefore(bar, chips);
    }
    bar.querySelector(".quick-opts").innerHTML = quickOptsHtml(kind);
    const quickCount = quickPlan(kind, null).length + (kind === "finish" ? transmutePlan().length : 0);
    bar.hidden = false;
    const allBtn = bar.querySelector("[data-fuse-all]");
    allBtn.hidden = !quickCount;
    allBtn.innerHTML = `&#9889; Tout en rapide <small>${quickCount}</small>`;
    if (!list.length) {
      el.innerHTML = `<div class="empty-state">${kind === "finish"
        ? "Aucune fusion possible pour l'instant : il te faut 5 exemplaires identiques (même carte, même finition) d'un coup."
        : "Aucune restauration possible pour l'instant : il te faut 3 exemplaires identiques (même carte, même qualité) d'un coup."}</div>`;
      return;
    }
    el.innerHTML = list.map((u) => `
      <div class="finish-upgrade-row" data-card-id="${u.card.cardId}">
        <img src="${API.imageUrl(u.card.imageId) || PLACEHOLDER_IMG}" alt="${escapeHtml(u.card.name)}" loading="lazy" decoding="async" />
        <div class="finish-upgrade-info">
          <div class="finish-upgrade-name">${escapeHtml(u.card.name)}</div>
          <div class="finish-upgrade-path">
            <span class="${tag}-tag" data-${tag}="${u.from}">${labels[u.from]}</span>
            <span aria-hidden="true">&#8594;</span>
            <span class="${tag}-tag" data-${tag}="${u.to}">${labels[u.to]}</span>
          </div>
          <div class="finish-upgrade-count">${u.available} exemplaires disponibles (${u.need} requis${u.withPart ? (kind === "quality" ? " · compléter avec une pièce " + resIcon("part") + " ou des poussières &#10024;" : " · avec une pièce détachée " + resIcon("part")) : u.available >= u.need * 2 ? ` · ${Math.floor(u.available / u.need)} fusions possibles` : ""})</div>
        </div>
        <div class="fusion-actions">
          ${autoFusion(kind, u.card.cardId, u.from) ? `<button type="button" class="btn" data-fuse-quick="${kind}" data-card-id="${u.card.cardId}" data-from="${u.from}" title="Choix automatique des exemplaires les moins précieux, jamais de #001, d'arc-en-ciel, de parfait état ni d'édition">&#9889; Rapide</button>` : ""}
          <button type="button" class="btn-secondary" data-fuse="${kind}" data-card-id="${u.card.cardId}" data-from="${u.from}">${kind === "finish" ? "Choisir…" : "Choisir…"}</button>
        </div>
      </div>`).join("");
  }

  async function fuse(kind, cardId, from) {
    const card = cardOf(cardId);
    const isFinish = kind === "finish";
    const order = isFinish ? FINISH_ORDER : QUALITY_ORDER;
    const labels = isFinish ? FINISH_LABELS_LONG : QUALITY_LABELS;
    const to = order[order.indexOf(from) + 1];
    // Exemplaires au coffre : ignores par le serveur (GlitchTip #124).
    const copies = (state.ownedMap.get(cardId)?.copies || []).filter((c) => !c.inVault && (isFinish ? Coll.finishOf(c) : Coll.qualityOf(c)) === from);
    const selection = await FusionPicker.open(isFinish ? {
      title: "Fusionner en " + labels[to],
      intro: `Choisis les <strong>5 exemplaires ${labels[from]}</strong> de <strong>${escapeHtml(card?.name || "cette carte")}</strong> à sacrifier, et le numéro que gardera le nouvel exemplaire <strong>${labels[to]}</strong>. La meilleure qualité sacrifiée est conservée.`,
      copies, required: 5, parts: state.spareParts,
      otherRank: (c) => FUSION_QUALITY_RANK.indexOf(Coll.qualityOf(c)),
      resultLabel: (picked) => `${labels[to]} · ${QUALITY_LABELS[[...picked].map((c) => Coll.qualityOf(c)).sort((a, b) => FUSION_QUALITY_RANK.indexOf(b) - FUSION_QUALITY_RANK.indexOf(a))[0] || "damaged"]}`
    } : {
      title: "Restaurer en " + labels[to],
      intro: `Choisis les <strong>3 exemplaires ${labels[from]}</strong> de <strong>${escapeHtml(card?.name || "cette carte")}</strong> à consommer, et le numéro que gardera le nouvel exemplaire <strong>${labels[to]}</strong>. La meilleure finition consommée est conservée.`,
      copies, required: 3, parts: state.spareParts, dustPerCopy: repairDustPerCopy, stardust: state.stardust,
      otherRank: (c) => FUSION_FINISH_RANK.indexOf(Coll.finishOf(c)),
      resultLabel: (picked) => `${labels[to]} · ${FINISH_LABELS_LONG[[...picked].map((c) => Coll.finishOf(c)).sort((a, b) => FUSION_FINISH_RANK.indexOf(b) - FUSION_FINISH_RANK.indexOf(a))[0] || "normal"]}`,
      confirmText: "Restaurer"
    });
    if (!selection) return;
    await runFuse(kind, cardId, from, selection);
  }

  // Fusion rapide : selection automatique, une simple confirmation.
  async function quickFuse(kind, cardId, from) {
    const sel = autoFusion(kind, cardId, from);
    if (!sel) return fuse(kind, cardId, from);
    const isFinish = kind === "finish";
    const labels = isFinish ? FINISH_LABELS_LONG : QUALITY_LABELS;
    const order = isFinish ? FINISH_ORDER : QUALITY_ORDER;
    const to = order[order.indexOf(from) + 1];
    const card = cardOf(cardId);
    const serial = (n) => "#" + String(n ?? "?").padStart(3, "0");
    const fills = [sel.parts ? `une pièce détachée ${resIcon("part")}` : "", sel.dustCopies ? `${sel.dustCopies * repairDustPerCopy} poussières &#10024;` : ""].filter(Boolean).join(" et ");
    const ok = await Confirm.show(`${isFinish ? "Fusionner" : "Restaurer"} <strong>${sel.pullIds.length} exemplaire${sel.pullIds.length > 1 ? "s" : ""} ${labels[from]}</strong>${fills ? ` (+ ${fills})` : ""} de <strong>${escapeHtml(card?.name || "cette carte")}</strong> (${[...sel.picked].sort((a, b) => (a.serialNumber || 0) - (b.serialNumber || 0)).map((c) => serial(c.serialNumber)).join(", ")}) en un exemplaire <strong>${labels[to]}</strong> qui garde le numéro <strong>${serial(sel.keepSerial)}</strong> ?`, { title: isFinish ? "Fusion rapide" : "Restauration rapide", confirmText: isFinish ? "Fusionner" : "Restaurer" });
    if (!ok) return;
    await runFuse(kind, cardId, from, { pullIds: sel.pullIds, keepPullId: sel.keepPullId, parts: sel.parts || 0, dustCopies: sel.dustCopies || 0 });
  }

  // Tout en rapide (2026-10-28) : toutes les fusions rapides possibles d'un
  // coup, avec les memes regles que le bouton Rapide (jamais de #001,
  // d'arc-en-ciel, de parfait etat, d'edition, de ★, d'assure ni de coffre),
  // filtrables par niveau de depart ; option « enchainer » : les exemplaires
  // obtenus refusionnent au niveau suivant tant que c'est possible. Une requete
  // par niveau atteint (/webhook/batch-write) : le suivant depend du resultat.
  const QUICK_PREF_KEY = "2gatcha_fuse_all_prefs";
  function quickPlan(kind, levels) {
    const isFinish = kind === "finish";
    const need = isFinish ? 5 : 3;
    const levelOf = (c) => (isFinish ? Coll.finishOf(c) : Coll.qualityOf(c));
    const otherRank = (c) => (isFinish ? FUSION_QUALITY_RANK.indexOf(Coll.qualityOf(c)) : FUSION_FINISH_RANK.indexOf(Coll.finishOf(c)));
    const order = isFinish ? FINISH_ORDER : QUALITY_ORDER;
    const out = [];
    const budget = quickBudget();
    state.ownedMap.forEach((owned, cardId) => {
      const card = cardOf(cardId);
      if (!card || card.isPromo) return;
      for (let i = 0; i < order.length - 1; i++) {
        const from = order[i];
        if (levels && !levels.includes(from)) continue;
        const copies = (owned.copies || [])
          .filter((c) => levelOf(c) === from && !Coll.isPrecious(c) && !(state.insured && state.insured.has(c.pullId)) && !c.inVault)
          .sort((a, b) => otherRank(a) - otherRank(b) || (b.serialNumber || 0) - (a.serialNumber || 0));
        let k = 0;
        for (; k + need <= copies.length; k += need) {
          const picked = copies.slice(k, k + need);
          const keep = [...picked].sort((a, b) => (a.serialNumber || 9999) - (b.serialNumber || 9999))[0];
          out.push({ card, from, to: order[i + 1], pullIds: picked.map((c) => c.pullId), keepPullId: keep.pullId, parts: 0, dustCopies: 0 });
        }
        // Reste complete avec les options du mode rapide (budget partage par tout le lot).
        const fill = copies.length - k > 0 ? quickFill(kind, copies.length - k, budget) : null;
        if (fill && (fill.parts || fill.dustCopies)) {
          const picked = copies.slice(k);
          const keep = [...picked].sort((a, b) => (a.serialNumber || 9999) - (b.serialNumber || 9999))[0];
          budget.parts -= fill.parts;
          budget.dust -= fill.dustCopies * repairDustPerCopy;
          out.push({ card, from, to: order[i + 1], pullIds: picked.map((c) => c.pullId), keepPullId: keep.pullId, parts: fill.parts, dustCopies: fill.dustCopies });
        }
      }
    });
    return out.sort((a, b) => a.card.name.localeCompare(b.card.name) || order.indexOf(a.from) - order.indexOf(b.from));
  }

  function openQuickAll(kind) {
    const isFinish = kind === "finish";
    const labels = isFinish ? FINISH_LABELS_LONG : QUALITY_LABELS;
    const order = isFinish ? FINISH_ORDER : QUALITY_ORDER;
    const tag = isFinish ? "finish" : "quality";
    const verb = isFinish ? "Fusionner" : "Restaurer";
    let prefs = { cascade: false, skip: [] };
    try { prefs = { ...prefs, ...(JSON.parse(localStorage.getItem(QUICK_PREF_KEY) || "{}")[kind] || {}) }; } catch (e) { /* stockage indisponible */ }
    const savePrefs = () => { try { const all = JSON.parse(localStorage.getItem(QUICK_PREF_KEY) || "{}"); all[kind] = prefs; localStorage.setItem(QUICK_PREF_KEY, JSON.stringify(all)); } catch (e) { /* stockage indisponible */ } };
    const present = [...new Set(quickPlan(kind, null).map((u) => u.from))];
    const levels = () => present.filter((l) => !prefs.skip.includes(l));
    let running = null;
    const overlay = document.createElement("div");
    overlay.className = "card-modal-overlay recycle-overlay";
    overlay.innerHTML = `
      <div class="recycle-modal" role="dialog" aria-modal="true" aria-labelledby="fuse-all-title">
        <header class="contract-modal-head">
          <div><span aria-hidden="true">&#9889;</span> <strong id="fuse-all-title">${isFinish ? "Fusions" : "Restaurations"} rapides en lot</strong><small>Toutes les ${isFinish ? "fusions" : "restaurations"} rapides d'un coup, avec tes exemplaires les moins précieux.</small></div>
          <button type="button" class="card-modal-close" data-close aria-label="Fermer">&times;</button>
        </header>
        <div class="recycle-body">
          <fieldset class="recycle-group"><legend>Niveaux de départ</legend>
            <div class="recycle-chips">${present.map((l) => `<label class="recycle-chip"><input type="checkbox" data-level="${l}" ${prefs.skip.includes(l) ? "" : "checked"} /> <span class="${tag}-tag" data-${tag}="${l}">${labels[l]}</span></label>`).join("")}</div>
          </fieldset>
          <fieldset class="recycle-group"><legend>Options</legend>
            <label class="recycle-check"><input type="checkbox" data-pref="cascade" ${prefs.cascade ? "checked" : ""} /> Enchaîner : refusionner les nouveaux exemplaires au niveau suivant tant que c'est possible</label>
            <p class="recycle-note">Jamais touchés : #001, arc-en-ciel, parfait état, éditions limitées, cartes ★, exemplaires assurés ou au coffre. Pièces détachées${isFinish ? "" : ", poussières"}${isFinish && state.transmute ? " et transmutations" : ""} : selon les options du rapide, sous la liste des ${isFinish ? "fusions" : "restaurations"}${isFinish ? "" : " ; le supplément de poussières des restaurations répétées dans la semaine s'applique comme à l'unité"}.</p>
          </fieldset>
          <div class="recycle-preview" id="fuse-all-preview" aria-live="polite"></div>
        </div>
        <footer class="contract-modal-foot">
          <span class="contract-count" id="fuse-all-count"></span>
          <button type="button" class="btn-ghost" data-close>Fermer</button>
          <button type="button" class="btn" id="fuse-all-go">${verb}</button>
        </footer>
      </div>`;
    document.body.appendChild(overlay);
    syncScrollLock();
    const close = () => { if (running) running.stop = true; overlay.remove(); syncScrollLock(); };
    const draw = () => {
      const list = quickPlan(kind, levels());
      const trans = isFinish ? transmutePlan() : [];
      // Une ligne par carte et niveau de depart (×n fusions).
      const groups = [];
      list.forEach((u) => { const g = groups[groups.length - 1]; if (g && g.card === u.card && g.from === u.from) { g.n++; g.parts += u.parts || 0; g.dust += u.dustCopies || 0; } else groups.push({ card: u.card, from: u.from, to: u.to, n: 1, parts: u.parts || 0, dust: u.dustCopies || 0 }); });
      const parts = list.reduce((n, u) => n + (u.parts || 0), 0), dust = list.reduce((n, u) => n + (u.dustCopies || 0), 0) * repairDustPerCopy;
      const fills = [parts ? `${parts} pièce${parts > 1 ? "s" : ""} détachée${parts > 1 ? "s" : ""} ${resIcon("part")}` : "", dust ? `${fmtNum(dust)} poussières &#10024;` : ""].filter(Boolean).join(" et ");
      const minerals = {};
      trans.forEach((u) => { const k = u.mineral.name; minerals[k] = (minerals[k] || 0) + u.cost; });
      $("fuse-all-preview").innerHTML = (list.length
        ? `<p><strong>${list.length}</strong> ${isFinish ? "fusion" : "restauration"}${list.length > 1 ? "s" : ""} sur ${groups.length} ligne${groups.length > 1 ? "s" : ""}${prefs.cascade ? ", puis les niveaux suivants si possible" : ""}${fills ? ` · utilise ${fills}` : ""}</p>
           <ul class="recycle-list">${groups.slice(0, 40).map((g) => `<li><span>${escapeHtml(g.card.name)}</span><small><span class="${tag}-tag" data-${tag}="${g.from}">${labels[g.from]}</span> &#8594; <span class="${tag}-tag" data-${tag}="${g.to}">${labels[g.to]}</span>${g.parts ? ` ${resIcon("part")}` : ""}${g.dust ? " &#10024;" : ""}</small><b>×${g.n}</b></li>`).join("")}${groups.length > 40 ? `<li class="recycle-more">… et ${groups.length - 40} autre${groups.length - 40 > 1 ? "s" : ""}</li>` : ""}</ul>`
        : `<p class="recycle-empty">Aucune ${isFinish ? "fusion" : "restauration"} rapide avec ces réglages.</p>`)
        + (trans.length ? `<p><strong>${trans.length}</strong> transmutation${trans.length > 1 ? "s" : ""} ensuite (${Object.entries(minerals).map(([k, n]) => `${n} ${escapeHtml(k)}`).join(", ")})</p>
           <ul class="recycle-list">${trans.slice(0, 30).map((u) => `<li><span>${escapeHtml(u.card.name)}</span><small><span class="finish-tag" data-finish="${u.from}">${labels[u.from]}</span> &#8594; <span class="finish-tag" data-finish="${u.to}">${labels[u.to]}</span></small><b>${u.cost}</b></li>`).join("")}${trans.length > 30 ? `<li class="recycle-more">… et ${trans.length - 30} autre${trans.length - 30 > 1 ? "s" : ""}</li>` : ""}</ul>` : "");
      const total = list.length + trans.length;
      $("fuse-all-go").disabled = !total;
      $("fuse-all-go").textContent = total ? `${verb} (${total})` : verb;
    };
    draw();
    overlay.addEventListener("change", (e) => {
      const t = e.target;
      if (t.dataset.level) prefs.skip = present.filter((l) => !overlay.querySelector(`[data-level="${l}"]`).checked);
      else if (t.dataset.pref) prefs[t.dataset.pref] = t.checked;
      savePrefs();
      if (!running) draw();
    });
    overlay.addEventListener("click", async (e) => {
      if (e.target === overlay || e.target.closest("[data-close]")) { close(); return; }
      if (!e.target.closest("#fuse-all-go")) return;
      if (running && !running.done) { running.stop = true; return; }
      let list = quickPlan(kind, levels());
      const transCount = isFinish ? transmutePlan().length : 0;
      if (!list.length && !transCount) return;
      const go = $("fuse-all-go");
      go.disabled = true;
      if (!(await Confirm.show(`${verb} en lot : <strong>${list.length} ${isFinish ? "fusion" : "restauration"}${list.length > 1 ? "s" : ""}</strong>${prefs.cascade ? ", puis les niveaux suivants" : ""}${transCount ? ` et <strong>${transCount} transmutation${transCount > 1 ? "s" : ""}</strong>` : ""} ? Les exemplaires consommés disparaissent.`, { title: `${isFinish ? "Fusions" : "Restaurations"} rapides`, confirmText: verb }))) { go.disabled = false; return; }
      running = { stop: false, done: false };
      overlay.querySelectorAll("input").forEach((i) => { i.disabled = true; });
      go.textContent = "En cours…";
      let ok = 0, failed = 0, done = 0, broke = false, transmuted = 0;
      const reached = {};
      const path = isFinish ? "foil-upgrade" : "card-quality-repair";
      try {
        // Un passage par niveau atteint (enchainer), au plus un par niveau.
        for (let round = 0; round < order.length && list.length && !running.stop; round++) {
          const bodies = list.map((u) => isFinish
            ? { userId: Session.userId, cardId: u.card.cardId, fromFinish: u.from, pullIds: u.pullIds, keepPullId: u.keepPullId, parts: u.parts || 0, dustCopies: 0 }
            : { userId: Session.userId, cardId: u.card.cardId, fromQuality: u.from, pullIds: u.pullIds, keepPullId: u.keepPullId, parts: u.parts || 0, dustCopies: u.dustCopies || 0 });
          const progress = (n) => { $("fuse-all-count").innerHTML = `${done + n} ${isFinish ? "fusion" : "restauration"}${done + n > 1 ? "s" : ""}`; };
          // API pas encore a jour : API.batchWrite repasse seul par un appel par fusion.
          const results = await API.batchWrite(path, bodies, { shouldStop: () => running.stop, onChunk: progress });
          results.forEach((r, i) => {
            if (r.status === 200 && r.json && !r.json.error) { ok++; const to = (isFinish ? r.json.toFinish : r.json.toQuality) || list[i].to; reached[to] = (reached[to] || 0) + 1; } else { failed++; if (r.json && /dust/.test(r.json.error || "")) broke = true; }
          });
          done += results.length;
          await Coll.refresh();
          if (!prefs.cascade) break;
          // Niveau suivant (sauf les niveaux decoches) : les nouveaux exemplaires s'ajoutent aux autres.
          const next = [...new Set(list.map((u) => u.to))].filter((l) => order.indexOf(l) < order.length - 1 && !prefs.skip.includes(l));
          list = quickPlan(kind, next);
        }
        // Transmutations (options du rapide), apres les fusions : le plan est recalcule.
        if (isFinish && !running.stop) {
          for (const u of transmutePlan()) {
            if (running.stop) break;
            try {
              await API.post("forbidden", { userId: Session.userId, action: "transmute", pullId: u.pullId, to: u.to });
              ok++; reached[u.to] = (reached[u.to] || 0) + 1; transmuted++;
            } catch (e2) { failed++; }
            $("fuse-all-count").innerHTML = `${done + transmuted} opération${done + transmuted > 1 ? "s" : ""}`;
          }
          if (transmuted) await Coll.refresh();
        }
      } catch (err) {
        Toast.error(friendlyError(err));
      }
      running.done = true;
      const recap = Object.entries(reached).sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])).map(([l, n]) => `${n} ${labels[l]}`).join(", ");
      if (ok) {
        Toast.success(`&#9889; ${ok - transmuted} ${isFinish ? "fusion" : "restauration"}${ok - transmuted > 1 ? "s" : ""}${transmuted ? ` et ${transmuted} transmutation${transmuted > 1 ? "s" : ""}` : ""} : ${recap}${failed ? ` (${failed} ignorée${failed > 1 ? "s" : ""}${broke ? " : plus assez de poussières pour le supplément" : ""})` : ""}.`);
        if (typeof confetti === "function") confetti({ particleCount: 120, spread: 100, origin: { y: 0.5 } });
      } else Toast.info(broke ? "Plus assez de poussières pour le supplément de restauration." : "Aucune fusion n'a pu se faire.");
      close();
    });
  }

  async function runFuse(kind, cardId, from, selection) {
    const card = cardOf(cardId);
    const isFinish = kind === "finish";
    const order = isFinish ? FINISH_ORDER : QUALITY_ORDER;
    const labels = isFinish ? FINISH_LABELS_LONG : QUALITY_LABELS;
    const to = order[order.indexOf(from) + 1];
    try {
      if (selection.parts) await screwPartAnimation();
      if (selection.dustCopies) Toast.info(`&#10024; ${selection.dustCopies * repairDustPerCopy} poussières à la place de ${selection.dustCopies} exemplaire${selection.dustCopies > 1 ? "s" : ""}.`);
      const res = isFinish
        ? await API.foilUpgrade(Session.userId, cardId, from, selection)
        : await API.repairCardQuality(Session.userId, cardId, from, selection);
      Toast.success(`${card?.name || "Carte"} passe en ${labels[isFinish ? res.toFinish : res.toQuality] || labels[to]} !${res.partsUsed ? " (une pièce détachée utilisée)" : ""}`);
      if (typeof confetti === "function") confetti({ particleCount: isFinish ? 130 : 100, spread: isFinish ? 100 : 90, origin: { y: 0.5 } });
      await Coll.refresh();
    } catch (e) {
      Toast.error(Coll.errorText(kind, e));
    }
  }

  // ======================================================== enregistrement
  Coll.registerPane("disenchant", {
    render: renderDisenchant,
    // Doublons decraftables (exemplaires au-dela du premier de chaque carte).
    count: () => disenchantable().reduce((s, c) => s + Math.max(0, (state.ownedMap.get(c.cardId)?.count || 0) - 1), 0),
    reset() { dBulk = false; dSelected.clear(); dQty.clear(); $("disenchant-bulk-toggle").classList.remove("active"); }
  });
  Coll.registerPane("craft", {
    render: renderCraft,
    // Cartes manquantes que le solde permet deja de crafter.
    count: () => craftableCards().filter((c) => !Coll.isDiscovered(c.cardId) && canAfford(c)).length,
    reset() { hideOwned = false; cBulk = false; cSelected.clear(); cQty.clear(); $("craft-bulk-toggle").classList.remove("active"); },
    showMissingOnly() { hideOwned = true; }
  });
  Coll.registerPane("altar", { render: renderAltar });
  Coll.registerPane("finish", { render: () => renderFusions("finish"), count: () => fusionList("finish").length });
  Coll.registerPane("quality", { render: () => renderFusions("quality"), count: () => fusionList("quality").length });

  // ======================================================== evenements
  document.addEventListener("DOMContentLoaded", () => {
    if (!Session.isLoggedIn()) return;

    const dGrid = $("disenchant-grid");
    dGrid.addEventListener("click", (e) => {
      const step = e.target.closest("[data-dqty]");
      if (step) { adjustDisenchantQty(step.dataset.key, Number(step.dataset.dqty)); return; }
      const btn = e.target.closest(".disenchant-btn");
      if (btn) { disenchantOne(btn.dataset.key, btn); return; }
      // Selection multiple : clic n'importe ou sur la tuile.
      const tile = e.target.closest(".craft-card.bulk-mode");
      if (tile && !e.target.closest(".bulk-checkbox, .qty-stepper")) {
        const cb = tile.querySelector("[data-bulk-id]");
        if (cb) { cb.checked = !cb.checked; cb.dispatchEvent(new Event("change", { bubbles: true })); }
      }
    });
    dGrid.addEventListener("change", (e) => {
      const cb = e.target.closest("[data-bulk-id]");
      if (!cb) return;
      if (cb.checked) dSelected.add(cb.dataset.bulkId); else dSelected.delete(cb.dataset.bulkId);
      cb.closest(".craft-card").classList.toggle("selected", cb.checked);
      updateDisenchantBar();
    });
    $("disenchant-bulk-toggle").addEventListener("click", () => setDisenchantBulk(!dBulk));
    $("disenchant-bulk-btn").addEventListener("click", disenchantSelection);
    $("select-duplicates-btn").addEventListener("click", selectDuplicates);
    $("select-all-disenchant-btn").addEventListener("click", () => {
      dGrid.querySelectorAll("[data-bulk-id]").forEach((cb) => { if (!cb.checked) { cb.checked = true; cb.dispatchEvent(new Event("change", { bubbles: true })); } });
    });

    const cGrid = $("craft-grid");
    cGrid.addEventListener("click", (e) => {
      const step = e.target.closest("[data-cqty]");
      if (step) { adjustCraftQty(Number(step.dataset.cardId), Number(step.dataset.cqty)); return; }
      const btn = e.target.closest(".craft-btn");
      if (btn) { craftOne(Number(btn.dataset.cardId)); return; }
      const tile = e.target.closest(".craft-card.bulk-mode");
      if (tile && !e.target.closest(".bulk-checkbox")) {
        const cb = tile.querySelector("[data-craft-bulk-id]:not(:disabled)");
        if (cb) { cb.checked = !cb.checked; cb.dispatchEvent(new Event("change", { bubbles: true })); }
      }
    });
    cGrid.addEventListener("change", (e) => {
      const cb = e.target.closest("[data-craft-bulk-id]");
      if (!cb) return;
      const id = Number(cb.dataset.craftBulkId);
      if (cb.checked) cSelected.add(id); else cSelected.delete(id);
      cb.closest(".craft-card").classList.toggle("selected", cb.checked);
      updateCraftBar();
    });
    $("craft-bulk-toggle").addEventListener("click", () => setCraftBulk(!cBulk));
    $("craft-bulk-btn").addEventListener("click", craftSelection);
    $("select-all-craft-btn").addEventListener("click", () => {
      cGrid.querySelectorAll("[data-craft-bulk-id]:not(:disabled)").forEach((cb) => { if (!cb.checked) { cb.checked = true; cb.dispatchEvent(new Event("change", { bubbles: true })); } });
    });
    $("hide-owned-toggle").addEventListener("click", () => { hideOwned = !hideOwned; renderCraft(); Coll.updateCounts(); });

    const altar = $("altar-tiers");
    altar.addEventListener("click", (e) => {
      const slot = e.target.closest(".altar-slot.filled");
      if (slot) { altarSlots[Number(slot.dataset.slot)] = null; renderAltar(); return; }
      const copy = e.target.closest(".altar-copy:not(.disabled)");
      if (copy) {
        const free = altarSlots.indexOf(null);
        if (free >= 0) { altarSlots[free] = Number(copy.dataset.pull); renderAltar(); }
        return;
      }
      const act = e.target.closest("[data-altar]");
      if (!act) return;
      if (act.dataset.altar === "clear") { altarSlots = [null, null, null]; renderAltar(); }
      else if (act.dataset.altar === "auto") autoFillAltar();
      else if (act.dataset.altar === "sacrifice") sacrifice();
      else if (act.dataset.altar === "smart" && window.AltarSmart) AltarSmart.open();
    });
    altar.addEventListener("input", (e) => {
      if (e.target.id !== "altar-search") return;
      altarSearch = e.target.value;
      const pos = e.target.selectionStart;
      renderAltar();
      const again = $("altar-search");
      again.focus();
      again.setSelectionRange(pos, pos);
    });

    ["finish-tiers", "quality-tiers"].forEach((id) => $(id).addEventListener("click", (e) => {
      const quick = e.target.closest("[data-fuse-quick]");
      if (quick) { quickFuse(quick.dataset.fuseQuick, Number(quick.dataset.cardId), quick.dataset.from); return; }
      const btn = e.target.closest("[data-fuse]");
      if (btn) fuse(btn.dataset.fuse, Number(btn.dataset.cardId), btn.dataset.from);
    }));
  });
})();

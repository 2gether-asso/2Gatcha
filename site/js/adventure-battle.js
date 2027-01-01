// Bibliotheque d'Aventures (2026-12-18) : ecran de combat (plein ecran) et
// rendu des cartes de combat (AdvUI.card), partages avec js/adventures.js.
// Le moteur (js/adventure-engine.js, window.AdvEngine) fait tout le calcul ;
// ici : affichage, clics, tour de l'IA rejoue action par action avec un
// delai, chiffres de degats, repliques du boss. Le journal des actions du
// joueur est garde dans le navigateur (reprise apres rechargement) puis
// envoye au serveur, qui rejoue le combat pour valider le resultat.
(function () {
  if (typeof AdvEngine === "undefined") return;
  const E = AdvEngine;
  const esc = escHtml;
  const LOG_KEY = "2gatcha_adv_battle";
  const AI_DELAY = 650;
  const reduced = () => { try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; } };
  const wait = (ms) => new Promise((r) => setTimeout(r, reduced() ? Math.min(ms, 120) : ms));

  // ------------------------------------------------------------ cartes
  const RAR = { commune: "Commune", rare: "Rare", epique: "Épique", legendaire: "Légendaire", mythique: "Mythique", unique: "Unique", promo: "Promo", token: "Jeton" };
  function artHtml(def) {
    if (def.imageId && typeof API !== "undefined") return `<img src="${API.thumbUrl(def.imageId)}" alt="" loading="lazy" draggable="false" />`;
    return `<span class="advc-glyph" aria-hidden="true">${esc(def.glyph || "🂠")}</span>`;
  }
  function fxIcons(passives, actives, silenced) {
    if (silenced) return `<span title="Neutralisée">🔇</span>`;
    return [...(passives || []).map((p) => E.PASSIVES[p.id] && `<span title="${esc(E.PASSIVES[p.id].label)}">${E.PASSIVES[p.id].icon}</span>`), ...(actives || []).map((a) => E.ACTIVES[a.id] && `<span title="${esc(E.ACTIVES[a.id].label)}">${E.ACTIVES[a.id].icon}</span>`)].filter(Boolean).join("");
  }
  // def : definition normalisee (AdvEngine.normCard) ; u : unite en jeu (facultatif) ; st : etat (aura).
  function card(def, { u = null, st = null, cls = "", attrs = "", count = null } = {}) {
    const atk = u ? E.atkOf(st, u) : def.atk;
    const dv = u ? u.def : def.def;
    const hurt = u && u.def < u.maxDef;
    const buffedAtk = u && atk > def.atk, buffedDef = u && u.maxDef > def.def;
    const flags = u ? [u.shield > 0 ? "has-shield" : "", u.stealth && !u.silenced ? "is-stealth" : "", u.frozen > 0 ? "is-frozen" : "", u.passives.some((p) => p.id === "taunt") && !u.silenced ? "is-taunt" : "", u.sick ? "is-sick" : "", u.bonus ? "has-bonus" : ""].join(" ") : "";
    return `<div class="advc r-${esc(def.rarity || "commune")} ${flags} ${cls}" ${attrs}>
      <div class="advc-art">${artHtml(def)}</div>
      ${u ? "" : `<span class="advc-cost" title="Coût en énergie">${def.cost}</span>`}
      <span class="advc-atk ${buffedAtk ? "up" : ""}" title="Attaque">${atk}</span>
      <span class="advc-def ${hurt ? "hurt" : buffedDef ? "up" : ""}" title="Défense">${dv}</span>
      <div class="advc-fx">${fxIcons(u ? u.passives : def.passives, u ? u.actives : def.actives, u && u.silenced)}${u && u.shield > 1 ? `<small>×${u.shield}</small>` : ""}</div>
      <div class="advc-name">${esc(def.name)}</div>
      ${count != null ? `<span class="advc-count">${count}</span>` : ""}
    </div>`;
  }
  function detailHtml(def, u, st) {
    const lines = E.describe(u ? { passives: u.silenced ? [] : u.passives, actives: u.silenced ? [] : u.actives } : def);
    const atk = u ? E.atkOf(st, u) : def.atk;
    const bits = [];
    if (u && u.silenced) bits.push("🔇 Neutralisée : plus aucun effet.");
    if (u && u.frozen > 0) bits.push("🧊 Gelée : ne peut pas attaquer ce tour-ci.");
    if (u && u.sick) bits.push("💤 Vient d'arriver : attaque au prochain tour.");
    if (u && u.bonus) bits.push("📁 Bonus du livre appliqué.");
    if (u && u.shield > 0) bits.push(`🔰 Bouclier : ${u.shield} charge${u.shield > 1 ? "s" : ""}.`);
    return `<strong>${esc(def.name)}</strong>${def.artist ? ` <em>· ${esc(def.artist)}</em>` : ""}
      <div class="ab-tip-stats"><span class="c">⚡ ${def.cost}</span><span class="a">⚔️ ${atk}</span><span class="d">🛡 ${u ? `${u.def}/${u.maxDef}` : def.def}</span>${def.rarity ? `<span class="r">${esc(RAR[def.rarity] || def.rarity)}</span>` : ""}</div>
      ${lines.length ? `<ul>${lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>` : `<p class="muted">Aucun effet : des statistiques brutes.</p>`}
      ${bits.length ? `<p class="ab-tip-state">${bits.map(esc).join("<br>")}</p>` : ""}
      ${def.tags && def.tags.length ? `<p class="ab-tip-tags">${def.tags.map((t) => `#${esc(t)}`).join(" ")}</p>` : ""}`;
  }
  // Image reglee dans l'admin : id de piece jointe (envoyee depuis l'admin) ou adresse.
  function imgSrc(v) {
    if (v == null || v === "") return "";
    if (/^\d+$/.test(String(v))) return typeof API !== "undefined" ? API.imageUrl(Number(v)) : "";
    return String(v);
  }
  window.AdvUI = { card, detailHtml, artHtml, RAR, imgSrc };

  // ------------------------------------------------------------ journal local
  function saveLog(id, actions) { try { localStorage.setItem(LOG_KEY, JSON.stringify({ id, actions })); } catch (e) { /* stockage plein ou indisponible */ } }
  function readLog(id) { try { const v = JSON.parse(localStorage.getItem(LOG_KEY) || "null"); return v && v.id === id && Array.isArray(v.actions) ? v.actions : []; } catch (e) { return []; } }
  function clearLog() { try { localStorage.removeItem(LOG_KEY); } catch (e) { /* rien */ } }

  // ------------------------------------------------------------ combat
  // opts : { battle: { id, setup }, book, chapter, onFinish(actions) -> Promise<resultat>, onClose(resultat|null), onAbandon() -> Promise }
  function open(opts) {
    const { battle, book, chapter } = opts;
    const saved = readLog(battle.id);
    let st, actions;
    if (saved.length) {
      const r = E.replay(battle.setup, saved);
      if (r.error) { st = E.createGame(battle.setup); actions = []; }
      else { st = r.state; actions = saved.slice(0, r.at); }
    } else { st = E.createGame(battle.setup); actions = []; }
    let busy = false, sel = null, powerMode = false, finished = false, result = null;
    const ov = document.createElement("div");
    ov.className = `ab-overlay adv-theme-${esc(book.theme || "default")}`;
    if (book.accent) ov.style.setProperty("--brass", book.accent);
    ov.setAttribute("role", "dialog");
    ov.setAttribute("aria-modal", "true");
    ov.setAttribute("aria-label", `Combat contre ${chapter.bossName}`);
    document.body.appendChild(ov);
    document.body.classList.add("ab-open");
    const boss = battle.setup.boss;

    function bossPortrait() {
      if (boss.portrait) return `<img src="${esc(imgSrc(boss.portrait))}" alt="" />`;
      return `<span aria-hidden="true">${esc(boss.glyph || "👤")}</span>`;
    }
    function crystals(s) {
      const max = st.rules.energyMax;
      let h = "";
      for (let i = 0; i < Math.max(max, s.energy); i++) h += `<i class="${i < s.energy ? "on" : i < s.maxEnergy ? "used" : ""}"></i>`;
      return `<span class="ab-crystals" title="Énergie ${s.energy}/${s.maxEnergy}">${h}</span><b>${s.energy}/${s.maxEnergy}</b>`;
    }
    function hpBar(s) { const pct = Math.max(0, Math.min(100, (s.hp / s.maxHp) * 100)); return `<span class="ab-hp"><i style="width:${pct}%"></i><b>${Math.max(0, s.hp)} / ${s.maxHp}</b></span>`; }
    function slotHtml(side) {
      const s = st.sides[side];
      const myTurn = st.active === "p" && !busy && !st.over;
      const legal = sel ? E.attackTargets(st, E.findUnit(st, sel) || {}) : powerMode ? E.powerTargets(st, "p") || [] : [];
      let h = "";
      for (let i = 0; i < st.rules.boardMax; i++) {
        const u = s.board[i];
        if (!u) { h += `<div class="ab-slot empty"></div>`; continue; }
        const def = st.defs[u.key];
        const cls = [side === "p" && myTurn && E.canAttack(st, u) ? "can-act" : "", sel === u.uid ? "selected" : "", legal.includes(u.uid) ? "targetable" : ""].join(" ");
        h += `<div class="ab-slot">${card(def, { u, st, cls, attrs: `data-uid="${u.uid}" data-side="${side}" tabindex="0" role="button" aria-label="${esc(def.name)} ${E.atkOf(st, u)} attaque ${u.def} défense"` })}</div>`;
      }
      return h;
    }
    function render() {
      const p = st.sides.p, b = st.sides.b;
      const myTurn = st.active === "p" && !busy && !st.over;
      const legal = sel ? E.attackTargets(st, E.findUnit(st, sel) || {}) : powerMode ? E.powerTargets(st, "p") || [] : [];
      const pw = p.power;
      ov.innerHTML = `
        <div class="ab-wrap">
          <header class="ab-top">
            <button type="button" class="ab-icon-btn" data-act="quit" title="Abandonner le combat" aria-label="Abandonner le combat">🏳️</button>
            <div class="ab-title"><small>${esc(book.title)}</small><strong>${esc(chapter.title || chapter.bossName)}</strong></div>
            <span class="ab-round">Tour ${st.round}</span>
            <button type="button" class="ab-icon-btn" data-act="help" title="Règles du combat" aria-label="Règles du combat">❔</button>
          </header>
          <section class="ab-hero ab-boss ${legal.includes("hero") ? "targetable" : ""}" data-target="hero" ${legal.includes("hero") ? `role="button" tabindex="0" aria-label="Attaquer ${esc(boss.name)}"` : ""}>
            <div class="ab-portrait">${bossPortrait()}</div>
            <div class="ab-hero-info">
              <strong>${esc(boss.name)}</strong>
              ${hpBar(b)}
              <div class="ab-hero-meta">${crystals(b)} <span title="Cartes en main">🂠 ${b.hand.length}</span> <span title="Cartes dans le deck">📚 ${b.deck.length}</span></div>
            </div>
            ${b.power ? `<div class="ab-power boss ${b.powerUsed ? "used" : ""}" title="${esc(chapter.power && chapter.power.desc || "")}"><b>${esc(b.power.name)}</b><span>⚡${b.power.cost}</span></div>` : ""}
            <div class="ab-bubble" id="ab-bubble" hidden></div>
          </section>
          <div class="ab-hand-b">${b.hand.map(() => `<i></i>`).join("")}</div>
          <section class="ab-board b">${slotHtml("b")}</section>
          <div class="ab-mid"><span id="ab-status">${st.over ? "" : st.active === "p" ? (sel ? "Choisis une cible à attaquer." : powerMode ? "Choisis la cible de ton pouvoir." : "À toi de jouer.") : `${esc(boss.name)} réfléchit…`}</span></div>
          <section class="ab-board p">${slotHtml("p")}</section>
          <section class="ab-hero ab-me">
            <div class="ab-hero-info">
              <strong>${esc(battle.setup.player.name || "Toi")}</strong>
              ${hpBar(p)}
              <div class="ab-hero-meta">${crystals(p)} <span title="Cartes dans ton deck">📚 ${p.deck.length}</span></div>
            </div>
            ${pw ? `<button type="button" class="ab-power ${powerMode ? "selected" : ""}" data-act="power" ${myTurn && E.canPower(st, "p") ? "" : "disabled"} title="${esc(book.playerPower && book.playerPower.desc || "")}"><b>${esc(pw.name)}</b><span>⚡${pw.cost}</span></button>` : ""}
            <button type="button" class="btn ab-end" data-act="end" ${myTurn ? "" : "disabled"}>${myTurn && !p.hand.some((c) => st.defs[c.key].cost <= p.energy && p.board.length < st.rules.boardMax) && !p.board.some((u) => E.canAttack(st, u)) ? "Fin du tour ✓" : "Fin du tour"}</button>
          </section>
          <section class="ab-hand" aria-label="Ta main">${p.hand.map((c) => {
            const def = st.defs[c.key];
            const playable = myTurn && def.cost <= p.energy && p.board.length < st.rules.boardMax;
            return card(def, { cls: `in-hand ${playable ? "playable" : ""}`, attrs: `data-hand="${c.uid}" tabindex="0" role="button" aria-label="Jouer ${esc(def.name)}, coût ${def.cost}"` });
          }).join("") || `<p class="ab-hand-empty">Main vide</p>`}</section>
        </div>
        <div class="ab-tip" id="ab-tip" hidden></div>
        <div class="ab-fx" id="ab-fx" aria-hidden="true"></div>`;
    }

    // -------------------------------------------------------- effets visuels
    function rectOf(target) {
      if (target === "hero-b") return ov.querySelector(".ab-boss .ab-portrait")?.getBoundingClientRect();
      if (target === "hero-p") return ov.querySelector(".ab-me .ab-hp")?.getBoundingClientRect();
      return ov.querySelector(`[data-uid="${target}"]`)?.getBoundingClientRect();
    }
    function floater(rect, text, cls) {
      const fx = ov.querySelector("#ab-fx");
      if (!fx || !rect) return;
      const el = document.createElement("span");
      el.className = `ab-float ${cls}`;
      el.textContent = text;
      el.style.left = `${rect.left + rect.width / 2}px`;
      el.style.top = `${rect.top + rect.height / 2}px`;
      fx.appendChild(el);
      setTimeout(() => el.remove(), 1300);
    }
    function say(text) {
      const b = ov.querySelector("#ab-bubble");
      if (!b || !text) return;
      b.textContent = text;
      b.hidden = false;
      clearTimeout(say.t);
      say.t = setTimeout(() => { const x = ov.querySelector("#ab-bubble"); if (x) x.hidden = true; }, 4200);
    }
    // Avant le rendu : positions des unites (pour les morts) ; apres : chiffres et repliques.
    function snapshot() { const m = {}; ov.querySelectorAll("[data-uid]").forEach((el) => { m[el.dataset.uid] = el.getBoundingClientRect(); }); return m; }
    function playEvents(events, before) {
      let lastSay = null;
      for (const e of events) {
        const where = e.target === "hero" ? `hero-${e.who}` : e.target;
        if (e.type === "damage") floater(rectOf(where) || before[where], `-${e.value}`, "dmg");
        else if (e.type === "heal") floater(rectOf(where) || before[where], `+${e.value}`, "heal");
        else if (e.type === "shield") floater(rectOf(e.uid) || before[e.uid], "Bouclier !", "shield");
        else if (e.type === "buff") floater(rectOf(e.target), `+${e.atk}/+${e.def}`, "buff");
        else if (e.type === "freeze") floater(rectOf(e.target), "Gelé", "freeze");
        else if (e.type === "silence") floater(rectOf(e.target), "Neutralisé", "silence");
        else if (e.type === "death") floater(before[e.uid], "✖", "death");
        else if (e.type === "fatigue") floater(rectOf(`hero-${e.who}`), `Fatigue -${e.value}`, "dmg");
        else if (e.type === "burn" && e.who === "p") Toast.info("Main pleine : la carte piochée est brûlée.");
        else if (e.type === "say") lastSay = e.text;
        else if (e.type === "power" && e.who === "b") floater(rectOf("hero-b"), e.name, "power");
        else if (e.type === "timeout") Toast.info("Le combat s'éternise : la partie est perdue.");
      }
      if (lastSay) say(lastSay);
      const shake = events.some((e) => e.type === "damage" && e.target === "hero" && e.who === "p");
      if (shake && !reduced()) { ov.classList.remove("ab-shake"); void ov.offsetWidth; ov.classList.add("ab-shake"); }
    }
    async function lunge(uid, target) {
      const el = ov.querySelector(`[data-uid="${uid}"]`);
      const to = target === "hero" ? (el && el.closest(".ab-board.p") ? ov.querySelector(".ab-boss .ab-portrait") : ov.querySelector(".ab-me .ab-hp")) : ov.querySelector(`[data-uid="${target}"]`);
      if (!el || !to || reduced()) return;
      const a = el.getBoundingClientRect(), b = to.getBoundingClientRect();
      el.style.transition = "transform 180ms ease-in";
      el.style.transform = `translate(${(b.left - a.left) * 0.6}px, ${(b.top - a.top) * 0.6}px) scale(1.05)`;
      el.style.zIndex = 5;
      await wait(190);
    }
    async function doAction(a) {
      if (a.t === "attack") await lunge(a.uid, a.target);
      const before = snapshot();
      const r = E.apply(st, a);
      if (!r.ok) { render(); return r; }
      render();
      playEvents(r.events, before);
      return r;
    }

    // -------------------------------------------------------- deroulement
    async function playerAction(a) {
      if (busy || st.over || st.active !== "p") return;
      sel = null; powerMode = false;
      busy = true;
      const r = await doAction(a);
      busy = false;
      if (!r.ok) { render(); return; }
      actions.push(a);
      saveLog(battle.id, actions);
      if (st.active === "b" && !st.over) await aiTurn();
      else render();
      if (st.over) end();
    }
    async function aiTurn() {
      busy = true;
      render();
      await wait(AI_DELAY);
      for (let guard = 0; guard < 200 && st.active === "b" && !st.over; guard++) {
        const a = E.aiNext(st);
        if (!a) break;
        const r = await doAction(a);
        if (!r.ok) { const r2 = E.apply(st, { t: "end" }); render(); playEvents(r2.events, {}); }
        await wait(a.t === "end" ? 250 : AI_DELAY);
      }
      busy = false;
      render();
    }
    async function end() {
      if (finished) return;
      finished = true;
      busy = true;
      await wait(900);
      const won = st.winner === "p";
      showResult({ pending: true, won });
      try {
        result = await opts.onFinish(actions);
        clearLog();
        showResult({ won: result.result === "win", result });
      } catch (e) {
        showResult({ won, error: e });
      }
    }
    function showResult({ pending = false, won, result: res = null, error = null }) {
      let box = ov.querySelector(".ab-result");
      if (!box) { box = document.createElement("div"); box.className = "ab-result"; ov.appendChild(box); }
      const line = won ? (boss.dialogues && boss.dialogues.victory) : (boss.dialogues && boss.dialogues.defeat);
      const reward = res && res.reward;
      box.innerHTML = `<div class="ab-result-card ${won ? "win" : "lose"}">
        <div class="ab-result-stamp">${won ? "Dossier résolu" : "Échec de la mission"}</div>
        <h2>${won ? "Victoire !" : "Défaite…"}</h2>
        ${line ? `<blockquote><span>${esc(boss.name)} :</span> « ${esc(line)} »</blockquote>` : ""}
        ${pending ? `<p class="muted">Le serveur vérifie le combat…</p>` : ""}
        ${res && res.firstClear ? `<p class="ab-result-new">📖 Chapitre terminé pour la première fois${res.rounds ? ` en ${res.rounds} tours` : ""} !</p>` : ""}
        ${reward ? `<div class="ab-reward"><p>🎁 Livre terminé ! Carte exclusive ajoutée à ta collection :</p><div class="ab-reward-card">${reward.imageId ? `<img src="${API.imageUrl(reward.imageId)}" alt="" />` : `<span>${esc(book.glyph || "📁")}</span>`}<strong>${esc(reward.name)}</strong><small>Collection Aventures · n°${reward.serialNumber}</small></div></div>` : ""}
        ${error ? `<p class="error-box">${esc(friendlyError(error))}</p><button type="button" class="btn" data-act="retry">Réessayer l'envoi</button>` : ""}
        ${pending || error ? "" : `<div class="ab-result-actions"><button type="button" class="btn" data-act="close">${won ? "Continuer" : "Retour à la bibliothèque"}</button></div>`}
      </div>`;
    }
    function close() {
      clearTimeout(say.t);
      document.removeEventListener("keydown", onKey);
      ov.remove();
      document.body.classList.remove("ab-open");
      opts.onClose && opts.onClose(result);
    }
    function showTip(el) {
      const tip = ov.querySelector("#ab-tip");
      if (!tip || !el) return;
      const uid = Number(el.dataset.uid || el.dataset.hand);
      let def, u = null;
      if (el.dataset.uid) { u = E.findUnit(st, uid); def = u && st.defs[u.key]; }
      else { const c = st.sides.p.hand.find((x) => x.uid === uid); def = c && st.defs[c.key]; }
      if (!def) return;
      tip.innerHTML = detailHtml(def, u, st);
      tip.hidden = false;
      const r = el.getBoundingClientRect();
      const w = Math.min(280, window.innerWidth - 16);
      tip.style.width = `${w}px`;
      tip.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
      const above = r.top > window.innerHeight / 2;
      tip.style.top = above ? "" : `${r.bottom + 8}px`;
      tip.style.bottom = above ? `${window.innerHeight - r.top + 8}px` : "";
    }
    function hideTip() { const tip = ov.querySelector("#ab-tip"); if (tip) tip.hidden = true; }
    function rulesHelp() {
      const r = st.rules;
      const html = `<ul class="ab-rules">
        <li><b>Énergie</b> : 1 au premier tour, +1 à chaque tour (${r.energyMax} au plus), rechargée au début de ton tour.</li>
        <li><b>Jouer une carte</b> : touche-la si tu as assez d'énergie (⚡ en haut à gauche) et une place libre (${r.boardMax} cartes en jeu au plus).</li>
        <li><b>Attaquer</b> : touche une de tes cartes prêtes (bord lumineux) puis sa cible. Les deux cartes s'infligent leur attaque. Une carte posée ce tour-ci attend le prochain.</li>
        <li><b>🛡️ Rempart</b> : doit être attaqué en premier. <b>🌫️ Discrétion</b> : invisible tant qu'elle n'a pas attaqué.</li>
        <li><b>Pouvoir</b> : une fois par tour, contre de l'énergie.</li>
        <li><b>Main</b> : ${r.startHand} cartes au départ, 1 piochée par tour, ${r.handMax} au plus. Deck vide : tu prends des dégâts de fatigue.</li>
        <li>Appuie longuement (ou survole) une carte pour lire ses effets. Gagne en mettant les PV du boss à 0 avant ${r.maxRounds} tours.</li>
      </ul>`;
      const tip = ov.querySelector("#ab-tip");
      tip.innerHTML = `<strong>Règles du combat</strong>${html}<button type="button" class="btn btn-secondary" data-act="tipclose">Compris</button>`;
      tip.hidden = false;
      tip.style.width = `${Math.min(360, window.innerWidth - 16)}px`;
      tip.style.left = `${Math.max(8, (window.innerWidth - Math.min(360, window.innerWidth - 16)) / 2)}px`;
      tip.style.top = "64px"; tip.style.bottom = "";
    }

    // -------------------------------------------------------- clics
    let pressTimer = null, longPressed = false;
    ov.addEventListener("pointerdown", (e) => {
      const el = e.target.closest("[data-uid],[data-hand]");
      longPressed = false;
      clearTimeout(pressTimer);
      if (el && e.pointerType !== "mouse") pressTimer = setTimeout(() => { longPressed = true; showTip(el); }, 420);
    });
    ov.addEventListener("pointerup", () => clearTimeout(pressTimer));
    ov.addEventListener("pointerover", (e) => { if (e.pointerType !== "mouse") return; const el = e.target.closest("[data-uid],[data-hand]"); if (el) showTip(el); });
    ov.addEventListener("pointerout", (e) => { if (e.pointerType === "mouse" && e.target.closest("[data-uid],[data-hand]") && !(e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest("[data-uid],[data-hand]"))) hideTip(); });
    ov.addEventListener("contextmenu", (e) => { const el = e.target.closest("[data-uid],[data-hand]"); if (el) { e.preventDefault(); showTip(el); } });
    ov.addEventListener("click", async (e) => {
      if (longPressed) { longPressed = false; return; }
      const act = e.target.closest("[data-act]");
      if (act) {
        const a = act.dataset.act;
        if (a === "close") return close();
        if (a === "tipclose") return hideTip();
        if (a === "help") return rulesHelp();
        if (a === "retry") { finished = false; return end(); }
        if (a === "quit") {
          if (st.over) return;
          if (!(await confirmDialog("Abandonner ce combat ? Il comptera comme une défaite."))) return;
          busy = true;
          try { await opts.onAbandon(); } catch (err) { Toast.error(friendlyError(err)); }
          clearLog();
          return close();
        }
        if (a === "end") { hideTip(); return playerAction({ t: "end" }); }
        if (a === "power") {
          if (busy || st.active !== "p") return;
          const ch = E.powerTargets(st, "p");
          if (!ch) return playerAction({ t: "power" });
          if (!ch.length) { Toast.info("Aucune cible possible pour ton pouvoir."); return; }
          sel = null; powerMode = !powerMode; render(); return;
        }
      }
      if (busy || st.over || st.active !== "p") return;
      hideTip();
      const hand = e.target.closest("[data-hand]");
      if (hand) {
        const uid = Number(hand.dataset.hand);
        const c = st.sides.p.hand.find((x) => x.uid === uid);
        const def = c && st.defs[c.key];
        if (!def) return;
        if (def.cost > st.sides.p.energy) { Toast.info(`Il faut ${def.cost} d'énergie.`); return; }
        if (st.sides.p.board.length >= st.rules.boardMax) { Toast.info("Plus de place sur le plateau."); return; }
        return playerAction({ t: "play", uid });
      }
      const unitEl = e.target.closest("[data-uid]");
      const heroEl = e.target.closest("[data-target='hero']");
      const target = unitEl ? Number(unitEl.dataset.uid) : heroEl ? "hero" : null;
      if (powerMode) {
        const ch = E.powerTargets(st, "p") || [];
        if (target != null && ch.includes(target)) return playerAction({ t: "power", target });
        powerMode = false; render(); return;
      }
      if (sel) {
        const u = E.findUnit(st, sel);
        const legal = u ? E.attackTargets(st, u) : [];
        if (target != null && legal.includes(target)) return playerAction({ t: "attack", uid: sel, target });
        if (unitEl && unitEl.dataset.side === "p" && E.canAttack(st, E.findUnit(st, target))) { sel = target; render(); return; }
        if (target != null && unitEl && unitEl.dataset.side === "b") { const fu = E.findUnit(st, target); if (fu && fu.stealth) Toast.info("Discrétion : impossible de la cibler."); else Toast.info("Un Rempart protège les autres cibles."); }
        sel = null; render(); return;
      }
      if (unitEl && unitEl.dataset.side === "p") {
        const u = E.findUnit(st, target);
        if (!u) return;
        if (E.canAttack(st, u)) { sel = target; render(); return; }
        Toast.info(u.sick ? "Elle vient d'arriver : elle attaquera au prochain tour." : u.frozen > 0 ? "Gelée : elle ne peut pas attaquer ce tour-ci." : u.attacked ? "Elle a déjà attaqué ce tour-ci." : "Sans attaque, elle ne peut pas attaquer.");
      }
    });
    function onKey(e) {
      if (e.key === "Escape") { if (sel || powerMode) { sel = null; powerMode = false; render(); } else hideTip(); }
      if ((e.key === "Enter" || e.key === " ") && document.activeElement && ov.contains(document.activeElement) && document.activeElement.matches("[data-uid],[data-hand],[data-target]")) { e.preventDefault(); document.activeElement.click(); }
    }
    document.addEventListener("keydown", onKey);

    render();
    if (!actions.length) { playEvents(st.startEvents || [], {}); }
    if (st.over) end();
    else if (st.active === "b") aiTurn();
  }

  // Confirmation stylisee du site (ui.js) ; z-index au-dessus du combat (adventures.css).
  function confirmDialog(text) {
    return Confirm.show(esc(text), { title: "Abandonner", confirmText: "Abandonner", dangerous: true });
  }

  window.AdvBattle = { open, readLog, clearLog };
})();

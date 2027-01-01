// Bibliotheque d'Aventures (2026-12-18) : moteur de combat PvE au tour par
// tour, PUR (aucun DOM, aucun reseau, aucun Math.random). Le meme fichier sert
// au site (window.AdvEngine, bibliotheque.html) et a l'API
// (api/src/native/adventures.js, via require) : le serveur rejoue le journal
// des actions du joueur avec la meme graine pour verifier une victoire.
//
// - Etat = objet JSON (serialisable) ; apply(state, action) le modifie et
//   renvoie { ok, error?, events } (evenements pour les animations).
// - Actions du joueur : { t: 'play', uid } | { t: 'attack', uid, target: uid | 'hero' }
//   | { t: 'power', target?: uid | 'hero' } | { t: 'end' }.
// - Tour de l'IA : aiNext(state) donne sa prochaine action (deterministe) ;
//   stepAI(state) l'applique. Le site les rejoue une par une avec un delai,
//   le serveur d'un coup (runAI) : meme suite d'actions, meme tirage.
// - Effets : registre PASSIVES / ACTIVES (cahier des charges, 2.2) ; un effet
//   s'attribue a n'importe quelle carte (combatStats.passive / active, ou
//   listes passives / actives).
// - autoStats(card) : statistiques de combat deduites d'une carte de la
//   communaute (rarete + empreinte de son id), tant qu'un admin ne les a pas
//   reglees a la main (Cards.CombatStats).
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.AdvEngine = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const VERSION = 1;
  const RULES = { playerHp: 25, startHand: 3, handMax: 7, energyMax: 6, boardMax: 4, deckMin: 12, deckMax: 15, maxCopies: 2, maxCopiesRare: 1, maxRounds: 30, fatigue: true };
  const TRIGGERS = ["on_play", "on_death", "on_attack", "on_turn_start", "on_turn_end"];
  const TRIGGER_LABEL = { on_play: "En arrivant", on_death: "À sa destruction", on_attack: "En attaquant", on_turn_start: "Début de tour", on_turn_end: "Fin de tour" };

  // ------------------------------------------------------------ catalogue des effets
  // range : bornes de value ; icon / label / text pour l'affichage.
  const PASSIVES = {
    taunt: { label: "Rempart", icon: "🛡️", range: null, text: () => "L'adversaire doit l'attaquer avant les autres cartes ou le héros." },
    shield: { label: "Bouclier", icon: "🔰", range: [1, 3], text: (v) => `Annule ${v > 1 ? `les ${v} premières sources` : "la première source"} de dégâts reçue.` },
    stealth: { label: "Discrétion", icon: "🌫️", range: null, text: () => "Ne peut pas être ciblée tant qu'elle n'a pas attaqué." },
    lifesteal: { label: "Siphon", icon: "🩸", range: null, text: () => "Ses dégâts soignent son héros d'autant." },
    thorns: { label: "Riposte", icon: "🌵", range: [1, 3], text: (v) => `Inflige ${v} dégât${v > 1 ? "s" : ""} de plus à toute carte qui l'attaque.` },
    aura_atk: { label: "Inspiration", icon: "🎺", range: [1, 2], text: (v) => `Les autres cartes alliées ont +${v} ATQ.` },
    regen: { label: "Récupération", icon: "💚", range: [1, 2], text: (v) => `Récupère ${v} DEF au début de chaque tour allié.` },
    synergy_artist: { label: "Complicité", icon: "🤝", range: [1, 2], text: (v) => `+${v}/+${v} tant qu'une autre carte du même artiste est en jeu.` }
  };
  const ACTIVES = {
    deal_dmg: { label: "Impact", icon: "💥", range: [1, 4], text: (v) => `Inflige ${v} dégât${v > 1 ? "s" : ""} à une cible ennemie au hasard.` },
    deal_dmg_all: { label: "Onde de choc", icon: "🌊", range: [1, 2], text: (v) => `Inflige ${v} dégât${v > 1 ? "s" : ""} à toutes les cartes ennemies.` },
    heal_hero: { label: "Soin", icon: "❤️", range: [1, 5], text: (v) => `Rend ${v} PV à son héros.` },
    heal_allies: { label: "Soutien", icon: "💞", range: [1, 3], text: (v) => `Rend ${v} DEF à toutes les cartes alliées blessées.` },
    draw_card: { label: "Analyse", icon: "📖", range: [1, 2], text: (v) => `Pioche ${v} carte${v > 1 ? "s" : ""}.` },
    gain_energy: { label: "Surcharge", icon: "⚡", range: [1, 2], text: (v) => `+${v} énergie pour ce tour.` },
    buff_random: { label: "Renfort", icon: "💪", range: [1, 2], text: (v) => `Donne +${v}/+${v} à une autre carte alliée au hasard.` },
    summon_token: { label: "Déploiement", icon: "🎖️", range: [1, 2], text: (v, e) => `Invoque ${v} ${tokenName(e)} si la place est libre.` },
    freeze: { label: "Verrouillage", icon: "🧊", range: [1, 2], text: (v) => `Une carte ennemie au hasard ne peut pas attaquer ${v > 1 ? `pendant ${v} tours` : "au prochain tour"}.` },
    silence: { label: "Neutralisation", icon: "🔇", range: null, text: () => "Désactive les effets d'une carte ennemie au hasard." }
  };
  function tokenName(e) {
    const t = (e && e.token) || null;
    return t ? `${t.name || "jeton"} ${num(t.atk, 1)}/${num(t.def, 1)}` : "jeton 1/1";
  }

  // ------------------------------------------------------------ outils
  function num(v, d) { const n = Number(v); return Number.isFinite(n) ? n : d; }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, Math.round(num(v, a)))); }
  function hash(s) { let h = 2166136261; for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
  // mulberry32 : etat = un entier 32 bits, garde dans state.rng.
  function rand(state) {
    let t = (state.rng = (state.rng + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function pick(state, list) { return list.length ? list[Math.floor(rand(state) * list.length)] : null; }
  function shuffle(state, list) {
    for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rand(state) * (i + 1)); const x = list[i]; list[i] = list[j]; list[j] = x; }
    return list;
  }
  const other = (side) => (side === "p" ? "b" : "p");

  // ------------------------------------------------------------ cartes
  // Normalise un effet { id, value, trigger?, token? } ; null si inconnu.
  function normEffect(e, kind) {
    if (!e || typeof e !== "object") return null;
    const reg = kind === "passive" ? PASSIVES : ACTIVES;
    const def = reg[e.id];
    if (!def) return null;
    const out = { id: e.id, value: def.range ? clamp(e.value == null ? def.range[0] : e.value, def.range[0], def.range[1]) : null };
    if (kind === "active") out.trigger = TRIGGERS.includes(e.trigger) ? e.trigger : "on_play";
    if (kind === "active" && e.id === "summon_token" && e.token && typeof e.token === "object") {
      const tp = e.token.passive ? normEffect(e.token.passive, "passive") : null;
      out.token = { name: String(e.token.name || "Jeton").slice(0, 40), atk: clamp(e.token.atk == null ? 1 : e.token.atk, 0, 12), def: clamp(e.token.def == null ? 1 : e.token.def, 1, 15), glyph: String(e.token.glyph || "🎖️").slice(0, 8), ...(tp ? { passive: tp } : {}) };
    }
    return out;
  }
  const asList = (x) => (Array.isArray(x) ? x : x ? [x] : []);
  // Definition de carte prete pour le combat (bornes du cahier des charges).
  function normCard(c) {
    const s = c.combatStats || c;
    const passives = [...asList(s.passive), ...asList(s.passives)].map((e) => normEffect(e, "passive")).filter(Boolean).slice(0, 3);
    const actives = [...asList(s.active), ...asList(s.actives)].map((e) => normEffect(e, "active")).filter(Boolean).slice(0, 3);
    return {
      key: String(c.key || c.id),
      name: String(c.name || "Carte").slice(0, 60),
      artist: c.artist ? String(c.artist).slice(0, 60) : null,
      rarity: String(c.rarity || "commune"),
      imageId: c.imageId || null,
      glyph: c.glyph ? String(c.glyph).slice(0, 8) : null,
      tags: asList(c.tags).map((t) => String(t).toLowerCase().trim()).filter(Boolean).slice(0, 8),
      cost: clamp(s.cost, 0, 8), atk: clamp(s.atk, 0, 12), def: clamp(s.def, 1, 15),
      passives, actives
    };
  }

  // Statistiques automatiques d'une carte de la communaute (rarete + id).
  const TIER = { commune: 0, common: 0, rare: 1, epique: 2, epic: 2, legendaire: 3, legendary: 3, mythique: 3, unique: 3, promo: 3 };
  const AUTO_PASSIVES = [
    ["taunt", 0, 1, 0], ["shield", 0, 2, 1], ["thorns", 0, 1, 1], ["regen", 0, 1, 1], ["stealth", 1, 1, 0],
    ["lifesteal", 1, 2, 0], ["synergy_artist", 1, 1, 1], ["aura_atk", 2, 2, 1]
  ];
  const AUTO_ACTIVES = [
    ["deal_dmg", 0, 1, 1, "on_play"], ["heal_hero", 0, 1, 2, "on_play"], ["draw_card", 1, 2, 1, "on_play"], ["deal_dmg", 1, 1, 1, "on_death"],
    ["buff_random", 1, 2, 1, "on_play"], ["summon_token", 1, 2, 1, "on_death"], ["deal_dmg", 1, 1, 1, "on_attack"], ["heal_allies", 1, 1, 1, "on_turn_end"],
    ["freeze", 2, 1, 1, "on_play"], ["silence", 2, 2, null, "on_play"], ["deal_dmg_all", 2, 2, 1, "on_play"], ["gain_energy", 2, 2, 1, "on_play"],
    ["draw_card", 2, 2, 1, "on_turn_start"]
  ];
  function autoStats(card) {
    const tier = TIER[String(card.rarity || "").toLowerCase()] != null ? TIER[String(card.rarity).toLowerCase()] : 0;
    let h = hash("adv:" + card.id);
    const r = (n) => { const v = h % n; h = Math.imul(h ^ (h >>> 13), 2654435761) >>> 0; return v; };
    const cost = [1, 2, 3, 4][tier] + r(3);
    let budget = cost * 2 + 1 + tier;
    const out = { cost };
    // Commune : un effet une fois sur deux ; rare : un ; epique : deux ; legendaire : deux, plus forts.
    const wantPassive = tier >= 2 || (tier === 1 ? r(2) === 0 : r(4) === 0);
    const wantActive = tier >= 2 || (tier === 1 ? !wantPassive : !wantPassive && r(3) === 0);
    if (wantPassive) {
      const pool = AUTO_PASSIVES.filter((p) => p[1] <= tier);
      const p = pool[r(pool.length)];
      const value = p[3] ? Math.min(PASSIVES[p[0]].range[1], p[3] + (tier >= 3 ? 1 : 0)) : null;
      out.passive = { id: p[0], value };
      budget -= p[2] * (value || 1);
    }
    if (wantActive) {
      const pool = AUTO_ACTIVES.filter((a) => a[1] <= tier);
      const a = pool[r(pool.length)];
      const value = a[3] ? Math.min(ACTIVES[a[0]].range[1], a[3] + (tier >= 3 && a[0] !== "gain_energy" ? 1 : 0)) : null;
      out.active = { id: a[0], value, trigger: a[4] };
      budget -= a[2] * (value || 1);
    }
    budget = Math.max(2, budget);
    const atk = Math.max(0, Math.min(12, Math.round(budget * (0.35 + r(26) / 100))));
    out.atk = atk;
    out.def = Math.max(1, Math.min(15, budget - atk));
    return out;
  }

  // Texte d'une carte (bulle d'aide).
  function describe(def) {
    const lines = [];
    for (const p of def.passives || []) { const d = PASSIVES[p.id]; if (d) lines.push(`${d.icon} ${d.label} : ${d.text(p.value)}`); }
    for (const a of def.actives || []) { const d = ACTIVES[a.id]; if (d) lines.push(`${d.icon} ${TRIGGER_LABEL[a.trigger] || ""} — ${d.label} : ${d.text(a.value, a)}`); }
    return lines;
  }
  function describeEffect(e) {
    const d = ACTIVES[e && e.effect];
    return d ? `${d.label} : ${d.text(num(e.value, d.range ? d.range[0] : 1), e)}` : "";
  }

  // ------------------------------------------------------------ partie
  // setup : { seed, rules?, bonus?: { tag, stat, value }, player: { hp?, deck: [defs], power? },
  //           boss: { name, hp, deck: [defs], power?, dialogues? } }
  function createGame(setup) {
    const rules = Object.assign({}, RULES, setup.rules || {});
    const state = {
      v: VERSION, rng: (num(setup.seed, 1) >>> 0) || 1, rules, round: 1, active: "p", over: false, winner: null, uid: 0,
      bonus: setup.bonus && setup.bonus.tag ? { tag: String(setup.bonus.tag).toLowerCase(), stat: setup.bonus.stat === "atk" ? "atk" : "def", value: clamp(setup.bonus.value, 0, 5) } : null,
      defs: {}, said: {}, sides: {}
    };
    const mkSide = (who, conf) => {
      const deck = asList(conf.deck).map((c) => {
        const d = normCard(c);
        let k = d.key; let i = 1;
        while (state.defs[k] && JSON.stringify(state.defs[k]) !== JSON.stringify(d)) k = d.key + "#" + i++;
        state.defs[k] = Object.assign(d, { key: k });
        return k;
      });
      const power = conf.power ? normPower(conf.power) : null;
      return { who, name: String(conf.name || (who === "p" ? "Toi" : "Boss")), hp: clamp(conf.hp || (who === "p" ? rules.playerHp : 25), 1, 99), maxHp: clamp(conf.hp || (who === "p" ? rules.playerHp : 25), 1, 99), energy: 0, maxEnergy: 0, deck: shuffle(state, deck.map((key) => ({ uid: ++state.uid, key }))), hand: [], board: [], fatigue: 0, powerUsed: false, power };
    };
    state.sides.p = mkSide("p", setup.player || {});
    state.sides.b = mkSide("b", setup.boss || {});
    state.dialogues = (setup.boss && setup.boss.dialogues) || {};
    const ev = [];
    for (let i = 0; i < rules.startHand; i++) { draw(state, "p", ev); draw(state, "b", ev); }
    if (state.dialogues.intro) ev.push({ type: "say", who: "b", key: "intro", text: state.dialogues.intro });
    startTurn(state, "p", ev);
    state.startEvents = ev;
    return state;
  }
  // Pouvoir : { name, cost, effect, value, token?, target?: 'choose' } ou { name, cost, options: [effet + if?] }.
  function normPower(p) {
    const opts = (Array.isArray(p.options) && p.options.length ? p.options : [p]).map((o) => {
      const e = normEffect({ id: o.effect || o.id, value: o.value, token: o.token }, "active");
      return e ? Object.assign(e, { if: o.if ? String(o.if) : null }) : null;
    }).filter(Boolean);
    if (!opts.length) return null;
    return { name: String(p.name || "Pouvoir").slice(0, 40), cost: clamp(p.cost == null ? 2 : p.cost, 0, 8), options: opts, target: p.target === "choose" ? "choose" : null, desc: p.desc ? String(p.desc).slice(0, 200) : null };
  }

  function draw(state, who, ev, n = 1) {
    const s = state.sides[who];
    for (let i = 0; i < n; i++) {
      if (!s.deck.length) {
        if (!state.rules.fatigue) continue;
        s.fatigue++;
        s.hp -= s.fatigue;
        ev.push({ type: "fatigue", who, value: s.fatigue });
        continue;
      }
      const c = s.deck.shift();
      if (s.hand.length >= state.rules.handMax) { ev.push({ type: "burn", who, key: c.key }); continue; }
      s.hand.push(c);
      ev.push({ type: "draw", who, uid: who === "p" ? c.uid : null });
    }
  }

  // ------------------------------------------------------------ unites
  const has = (u, id) => !u.silenced && u.passives.some((p) => p.id === id);
  const passiveValue = (u, id) => (u.silenced ? 0 : u.passives.filter((p) => p.id === id).reduce((t, p) => t + (p.value || 0), 0));
  function atkOf(state, u) {
    const s = state.sides[u.owner];
    let a = u.atk;
    for (const o of s.board) if (o !== u && o.uid !== u.uid) a += passiveValue(o, "aura_atk");
    return Math.max(0, a);
  }
  function findUnit(state, uid) {
    for (const who of ["p", "b"]) { const u = state.sides[who].board.find((x) => x.uid === uid); if (u) return u; }
    return null;
  }
  function makeUnit(state, who, def, uid) {
    const u = { uid: uid || ++state.uid, key: def.key, owner: who, atk: def.atk, def: def.def, maxDef: def.def, passives: def.passives.map((p) => Object.assign({}, p)), actives: def.actives.map((a) => Object.assign({}, a)), artist: def.artist, tags: def.tags.slice(), shield: 0, stealth: false, sick: true, attacked: false, frozen: 0, silenced: false, synergy: 0 };
    u.shield = u.passives.filter((p) => p.id === "shield").reduce((t, p) => t + (p.value || 1), 0);
    u.stealth = u.passives.some((p) => p.id === "stealth");
    // Bonus du livre (ex. tag iris : +1 DEF), seulement pour le joueur.
    const b = state.bonus;
    if (who === "p" && b && b.value && u.tags.includes(b.tag)) {
      if (b.stat === "atk") u.atk += b.value; else { u.def += b.value; u.maxDef += b.value; }
      u.bonus = true;
    }
    return u;
  }
  function summon(state, who, def, ev, uid) {
    const s = state.sides[who];
    if (s.board.length >= state.rules.boardMax) return null;
    const u = makeUnit(state, who, def, uid);
    s.board.push(u);
    ev.push({ type: "summon", who, uid: u.uid, key: u.key });
    refreshSynergy(state);
    return u;
  }
  // Complicite : +v/+v tant qu'un autre allie du meme artiste est en jeu.
  function refreshSynergy(state) {
    for (const who of ["p", "b"]) {
      const board = state.sides[who].board;
      for (const u of board) {
        const v = passiveValue(u, "synergy_artist");
        const on = v > 0 && u.artist && board.some((o) => o !== u && o.artist && o.artist.toLowerCase() === u.artist.toLowerCase());
        const want = on ? v : 0;
        if (want === u.synergy) continue;
        const d = want - u.synergy;
        u.atk = Math.max(0, u.atk + d); u.maxDef = Math.max(1, u.maxDef + d); u.def = d > 0 ? u.def + d : Math.max(1, Math.min(u.def, u.maxDef));
        u.synergy = want;
      }
    }
  }
  // Cibles ennemies possibles (Discretion exclue) ; Rempart oblige pour les attaques.
  function targetable(state, who) { return state.sides[who].board.filter((u) => !(u.stealth && !u.silenced)); }
  function taunts(state, who) { return targetable(state, who).filter((u) => has(u, "taunt")); }

  function heroDamage(state, who, amount, ev, src) {
    if (amount <= 0) return 0;
    const s = state.sides[who];
    s.hp -= amount;
    ev.push({ type: "damage", who, target: "hero", value: amount, src: src || null });
    if (who === "b" && !state.said.halfHp && s.hp > 0 && s.hp <= s.maxHp / 2 && state.dialogues.halfHp) { state.said.halfHp = true; ev.push({ type: "say", who: "b", key: "halfHp", text: state.dialogues.halfHp }); }
    return amount;
  }
  function unitDamage(state, u, amount, ev, src) {
    if (amount <= 0) return 0;
    if (u.shield > 0) { u.shield--; ev.push({ type: "shield", uid: u.uid, left: u.shield }); return 0; }
    u.def -= amount;
    ev.push({ type: "damage", target: u.uid, value: amount, src: src || null });
    return amount;
  }
  function lifesteal(state, u, dealt, ev) {
    if (dealt > 0 && has(u, "lifesteal")) healHero(state, u.owner, dealt, ev, u.uid);
  }
  function healHero(state, who, v, ev, src) {
    const s = state.sides[who];
    const got = Math.max(0, Math.min(v, s.maxHp - s.hp));
    if (got) { s.hp += got; ev.push({ type: "heal", who, target: "hero", value: got, src: src || null }); }
  }

  // Morts (et leurs effets on_death, qui peuvent en causer d'autres), puis fin de partie.
  function cleanup(state, ev) {
    for (let guard = 0; guard < 20; guard++) {
      const dead = [];
      for (const who of ["p", "b"]) {
        const s = state.sides[who];
        const keep = [];
        for (const u of s.board) (u.def <= 0 ? dead : keep).push(u);
        s.board = keep;
      }
      if (!dead.length) break;
      for (const u of dead) ev.push({ type: "death", uid: u.uid, who: u.owner, key: u.key });
      refreshSynergy(state);
      for (const u of dead) trigger(state, u, "on_death", ev);
    }
    checkOver(state, ev);
  }
  function checkOver(state, ev) {
    if (state.over) return;
    const p = state.sides.p.hp <= 0, b = state.sides.b.hp <= 0;
    if (!p && !b) return;
    state.over = true;
    // Les deux a zero en meme temps : le boss l'emporte (la victoire doit etre nette).
    state.winner = p ? "b" : "p";
    const key = state.winner === "p" ? "victory" : "defeat";
    if (state.dialogues[key]) ev.push({ type: "say", who: "b", key, text: state.dialogues[key] });
    ev.push({ type: "over", winner: state.winner });
  }

  // ------------------------------------------------------------ effets actifs
  // ctx : { who (camp qui lance), self (unite ou null), target (choisie, facultative) }
  const EFFECTS = {
    deal_dmg(state, e, ctx, ev) {
      const foe = other(ctx.who);
      let t = ctx.target;
      if (!t) {
        const list = [...targetable(state, foe).map((u) => u), "hero"];
        t = pick(state, list);
      }
      if (t === "hero") { const d = heroDamage(state, foe, e.value, ev, ctx.self ? ctx.self.uid : "power"); if (ctx.self) lifesteal(state, ctx.self, d, ev); }
      else if (t) { const d = unitDamage(state, t, e.value, ev, ctx.self ? ctx.self.uid : "power"); if (ctx.self) lifesteal(state, ctx.self, d, ev); }
    },
    deal_dmg_all(state, e, ctx, ev) {
      for (const u of state.sides[other(ctx.who)].board.slice()) { const d = unitDamage(state, u, e.value, ev, ctx.self ? ctx.self.uid : "power"); if (ctx.self) lifesteal(state, ctx.self, d, ev); }
    },
    heal_hero(state, e, ctx, ev) { healHero(state, ctx.who, e.value, ev, ctx.self ? ctx.self.uid : "power"); },
    heal_allies(state, e, ctx, ev) {
      for (const u of state.sides[ctx.who].board) {
        const got = Math.max(0, Math.min(e.value, u.maxDef - u.def));
        if (got && u.def > 0) { u.def += got; ev.push({ type: "heal", target: u.uid, value: got }); }
      }
    },
    draw_card(state, e, ctx, ev) { draw(state, ctx.who, ev, e.value); },
    gain_energy(state, e, ctx, ev) { state.sides[ctx.who].energy += e.value; ev.push({ type: "energy", who: ctx.who, value: e.value }); },
    buff_random(state, e, ctx, ev) {
      const list = state.sides[ctx.who].board.filter((u) => u.def > 0 && (!ctx.self || u.uid !== ctx.self.uid));
      const u = ctx.target && ctx.target !== "hero" && ctx.target.owner === ctx.who ? ctx.target : pick(state, list);
      if (!u) return;
      u.atk += e.value; u.def += e.value; u.maxDef += e.value;
      ev.push({ type: "buff", target: u.uid, atk: e.value, def: e.value });
    },
    summon_token(state, e, ctx, ev) {
      const t = e.token || { name: "Recrue", atk: 1, def: 1, glyph: "🎖️" };
      const key = "token:" + t.name + ":" + t.atk + ":" + t.def + (t.passive ? ":" + t.passive.id : "");
      if (!state.defs[key]) state.defs[key] = normCard({ key, name: t.name, rarity: "token", glyph: t.glyph || "🎖️", cost: 0, atk: t.atk, def: t.def, passive: t.passive || null });
      for (let i = 0; i < e.value; i++) if (!summon(state, ctx.who, state.defs[key], ev)) break;
    },
    freeze(state, e, ctx, ev) {
      const u = ctx.target && ctx.target !== "hero" ? ctx.target : pick(state, targetable(state, other(ctx.who)));
      if (!u) return;
      u.frozen = Math.max(u.frozen, e.value);
      ev.push({ type: "freeze", target: u.uid, value: e.value });
    },
    silence(state, e, ctx, ev) {
      const list = targetable(state, other(ctx.who));
      const withFx = list.filter((u) => !u.silenced && (u.passives.length || u.actives.length));
      const u = ctx.target && ctx.target !== "hero" ? ctx.target : pick(state, withFx.length ? withFx : list);
      if (!u) return;
      silenceUnit(state, u);
      ev.push({ type: "silence", target: u.uid });
    }
  };
  function silenceUnit(state, u) {
    if (u.synergy) { u.atk = Math.max(0, u.atk - u.synergy); u.maxDef = Math.max(1, u.maxDef - u.synergy); u.def = Math.min(u.def, u.maxDef); u.synergy = 0; }
    u.silenced = true; u.shield = 0; u.stealth = false; u.frozen = 0;
  }
  function runEffect(state, e, ctx, ev) {
    const fn = EFFECTS[e.id];
    if (fn) fn(state, e, ctx, ev);
  }
  function trigger(state, u, when, ev) {
    if (u.silenced) return;
    for (const a of u.actives) {
      if (a.trigger !== when || state.over) continue;
      ev.push({ type: "trigger", uid: u.uid, effect: a.id, when });
      runEffect(state, a, { who: u.owner, self: u }, ev);
    }
  }

  // ------------------------------------------------------------ tours
  function startTurn(state, who, ev) {
    const s = state.sides[who];
    state.active = who;
    s.maxEnergy = Math.min(state.rules.energyMax, s.maxEnergy + 1);
    s.energy = s.maxEnergy;
    s.powerUsed = false;
    for (const u of s.board) { u.sick = false; u.attacked = false; }
    ev.push({ type: "turn", who, round: state.round, energy: s.energy });
    draw(state, who, ev);
    for (const u of s.board.slice()) {
      const r = passiveValue(u, "regen");
      if (r > 0 && u.def < u.maxDef) { const got = Math.min(r, u.maxDef - u.def); u.def += got; ev.push({ type: "heal", target: u.uid, value: got }); }
    }
    for (const u of s.board.slice()) trigger(state, u, "on_turn_start", ev);
    cleanup(state, ev);
  }
  function endTurn(state, ev) {
    const who = state.active;
    const s = state.sides[who];
    for (const u of s.board.slice()) trigger(state, u, "on_turn_end", ev);
    cleanup(state, ev);
    if (state.over) return;
    for (const u of s.board) if (u.frozen > 0) u.frozen--;
    if (who === "b") {
      state.round++;
      if (state.round > state.rules.maxRounds) {
        state.over = true; state.winner = "b";
        ev.push({ type: "timeout" });
        if (state.dialogues.defeat) ev.push({ type: "say", who: "b", key: "defeat", text: state.dialogues.defeat });
        ev.push({ type: "over", winner: "b" });
        return;
      }
    }
    startTurn(state, other(who), ev);
  }

  // ------------------------------------------------------------ actions
  function canAttack(state, u) { return u && u.owner === state.active && !u.sick && !u.attacked && u.frozen <= 0 && atkOf(state, u) > 0; }
  // Cibles d'attaque legales pour l'unite u : uids et/ou 'hero'.
  function attackTargets(state, u) {
    const foe = other(u.owner);
    const t = taunts(state, foe);
    if (t.length) return t.map((x) => x.uid);
    return [...targetable(state, foe).map((x) => x.uid), "hero"];
  }
  function powerTargets(state, who) {
    const s = state.sides[who];
    if (!s.power || s.power.target !== "choose") return null;
    const e = s.power.options[0];
    if (e.id === "buff_random") return s.board.map((u) => u.uid);
    const foe = other(who);
    const list = targetable(state, foe).map((u) => u.uid);
    return e.id === "deal_dmg" ? [...list, "hero"] : list;
  }
  function canPower(state, who) {
    const s = state.sides[who];
    return !!(s.power && !s.powerUsed && s.energy >= s.power.cost && state.active === who && !state.over);
  }

  function apply(state, action) {
    const ev = [];
    if (!action || typeof action !== "object") return { ok: false, error: "bad_action", events: ev };
    if (state.over) return { ok: false, error: "game_over", events: ev };
    const who = state.active;
    const s = state.sides[who];
    switch (action.t) {
      case "play": {
        const i = s.hand.findIndex((c) => c.uid === action.uid);
        if (i < 0) return { ok: false, error: "not_in_hand", events: ev };
        const def = state.defs[s.hand[i].key];
        if (def.cost > s.energy) return { ok: false, error: "no_energy", events: ev };
        if (s.board.length >= state.rules.boardMax) return { ok: false, error: "board_full", events: ev };
        const c = s.hand.splice(i, 1)[0];
        s.energy -= def.cost;
        ev.push({ type: "play", who, uid: c.uid, key: c.key, cost: def.cost });
        const u = summon(state, who, def, ev, c.uid);
        if (u) trigger(state, u, "on_play", ev);
        cleanup(state, ev);
        break;
      }
      case "attack": {
        const u = s.board.find((x) => x.uid === action.uid);
        if (!canAttack(state, u)) return { ok: false, error: "cannot_attack", events: ev };
        const legal = attackTargets(state, u);
        if (!legal.includes(action.target)) return { ok: false, error: "bad_target", events: ev };
        u.attacked = true;
        u.stealth = false;
        ev.push({ type: "attack", who, uid: u.uid, target: action.target });
        trigger(state, u, "on_attack", ev);
        cleanup(state, ev);
        if (state.over || u.def <= 0) break;
        const atk = atkOf(state, u);
        if (action.target === "hero") {
          const d = heroDamage(state, other(who), atk, ev, u.uid);
          lifesteal(state, u, d, ev);
        } else {
          const t = findUnit(state, action.target);
          if (t) {
            const back = atkOf(state, t) + passiveValue(t, "thorns");
            const d1 = unitDamage(state, t, atk, ev, u.uid);
            lifesteal(state, u, d1, ev);
            const d2 = unitDamage(state, u, back, ev, t.uid);
            lifesteal(state, t, d2, ev);
          }
        }
        cleanup(state, ev);
        break;
      }
      case "power": {
        if (!canPower(state, who)) return { ok: false, error: "no_power", events: ev };
        let target = null;
        const choices = powerTargets(state, who);
        if (choices) {
          if (!choices.includes(action.target)) return { ok: false, error: "bad_target", events: ev };
          target = action.target === "hero" ? "hero" : findUnit(state, action.target);
        }
        const opt = action.option != null ? s.power.options[clamp(action.option, 0, s.power.options.length - 1)] : s.power.options[0];
        s.energy -= s.power.cost;
        s.powerUsed = true;
        ev.push({ type: "power", who, name: s.power.name, effect: opt.id, target: action.target || null });
        runEffect(state, opt, { who, self: null, target }, ev);
        cleanup(state, ev);
        break;
      }
      case "end":
        ev.push({ type: "end", who });
        endTurn(state, ev);
        break;
      default:
        return { ok: false, error: "bad_action", events: ev };
    }
    return { ok: true, events: ev };
  }

  // ------------------------------------------------------------ IA (cahier des charges, 4.3)
  function powerOptionOk(state, who, o) {
    const s = state.sides[who], foe = state.sides[other(who)];
    const cond = o.if || "";
    let m;
    if ((m = /^hand_lt_(\d+)$/.exec(cond)) && !(s.hand.length < Number(m[1]))) return false;
    if ((m = /^board_lt_(\d+)$/.exec(cond)) && !(s.board.length < Number(m[1]))) return false;
    if ((m = /^enemy_units_gte_(\d+)$/.exec(cond)) && !(targetable(state, other(who)).length >= Number(m[1]))) return false;
    if (cond === "enemy_effects" && !targetable(state, other(who)).some((u) => !u.silenced && (u.passives.length || u.actives.length))) return false;
    if (cond === "hurt" && !(s.hp < s.maxHp)) return false;
    switch (o.id) {
      case "draw_card": return s.hand.length < state.rules.handMax && s.deck.length > 0;
      case "buff_random": return s.board.length > 0;
      case "summon_token": return s.board.length < state.rules.boardMax;
      case "silence": case "freeze": return targetable(state, other(who)).length > 0;
      case "heal_hero": return s.hp < s.maxHp;
      case "heal_allies": return s.board.some((u) => u.def < u.maxDef);
      case "deal_dmg_all": return foe.board.length > 0;
      default: return true;
    }
  }
  function aiNext(state) {
    const who = state.active;
    if (state.over || who !== "b") return null;
    const s = state.sides.b, foe = "p";
    // 1. Jouer la carte la plus chere possible.
    if (s.board.length < state.rules.boardMax) {
      const playable = s.hand.map((c, i) => ({ c, i, d: state.defs[c.key] })).filter((x) => x.d.cost <= s.energy);
      playable.sort((a, b) => b.d.cost - a.d.cost || (b.d.atk + b.d.def) - (a.d.atk + a.d.def) || a.i - b.i);
      if (playable.length) return { t: "play", uid: playable[0].c.uid };
    }
    // 2. Pouvoir de boss, si l'energie et la condition le permettent.
    if (canPower(state, who)) {
      const i = s.power.options.findIndex((o) => powerOptionOk(state, who, o));
      if (i >= 0) {
        const act = { t: "power", option: i };
        const choices = powerTargets(state, who);
        if (choices) { if (!choices.length) return endOrAttack(state); act.target = choices.includes("hero") ? "hero" : choices[0]; }
        return act;
      }
    }
    return endOrAttack(state);
  }
  function endOrAttack(state) {
    const s = state.sides.b, foe = "p";
    const ready = s.board.filter((u) => canAttack(state, u));
    if (!ready.length) return { t: "end" };
    const u = ready[0];
    const legal = attackTargets(state, u);
    const tauntList = taunts(state, foe);
    // Priorite 1 : letal (pas de Rempart).
    const total = ready.reduce((t, x) => t + atkOf(state, x), 0);
    if (!tauntList.length && total >= state.sides.p.hp) return { t: "attack", uid: u.uid, target: "hero" };
    const atk = atkOf(state, u);
    // Priorite 2 : Rempart (celui qu'on detruit, sinon le plus fragile).
    if (tauntList.length) {
      const sorted = tauntList.slice().sort((a, b) => (killable(a, atk) ? 0 : 1) - (killable(b, atk) ? 0 : 1) || a.def - b.def || a.uid - b.uid);
      return { t: "attack", uid: u.uid, target: sorted[0].uid };
    }
    // Priorite 3 : echange favorable (on tue sans mourir).
    const good = targetable(state, foe).filter((t) => legal.includes(t.uid) && killable(t, atk) && atkOf(state, t) + passiveValue(t, "thorns") < u.def + (u.shield > 0 ? 99 : 0));
    if (good.length) {
      good.sort((a, b) => (atkOf(state, b) + b.def) - (atkOf(state, a) + a.def) || a.uid - b.uid);
      return { t: "attack", uid: u.uid, target: good[0].uid };
    }
    // Priorite 4 : pression sur le heros.
    return { t: "attack", uid: u.uid, target: "hero" };
  }
  const killable = (t, atk) => t.shield <= 0 && atk >= t.def;
  function stepAI(state) {
    const a = aiNext(state);
    if (!a) return null;
    const r = apply(state, a);
    // Garde-fou : une action refusee termine le tour de l'IA.
    if (!r.ok) return Object.assign(apply(state, { t: "end" }), { action: { t: "end" } });
    return Object.assign(r, { action: a });
  }
  function runAI(state) {
    const ev = [];
    for (let guard = 0; guard < 200 && !state.over && state.active === "b"; guard++) { const r = stepAI(state); if (!r) break; ev.push(...r.events); }
    return ev;
  }
  // Joueur automatique « raisonnable » (camp p) : simulation d'equilibrage dans
  // l'admin et tests. Meme logique que l'IA, plus un pouvoir cible et un coup
  // fatal compte sur toute l'attaque.
  function botNext(state) {
    if (state.over || state.active !== "p") return null;
    const p = state.sides.p;
    if (p.board.length < state.rules.boardMax) {
      const c = p.hand.map((x) => ({ x, d: state.defs[x.key] })).filter((o) => o.d.cost <= p.energy).sort((a, b) => b.d.cost - a.d.cost)[0];
      if (c) return { t: "play", uid: c.x.uid };
    }
    if (canPower(state, "p")) {
      const ch = powerTargets(state, "p");
      if (!ch) return { t: "power" };
      const one = ch.find((u) => u !== "hero" && (findUnit(state, u) || {}).def === 1 && !(findUnit(state, u) || {}).shield);
      return { t: "power", target: one || (ch.includes("hero") ? "hero" : ch[0]) };
    }
    const ready = p.board.filter((u) => canAttack(state, u));
    if (!ready.length) return { t: "end" };
    const u = ready[0];
    const legal = attackTargets(state, u);
    const atk = atkOf(state, u);
    const total = ready.reduce((s, x) => s + atkOf(state, x), 0);
    if (legal.includes("hero") && total >= state.sides.b.hp) return { t: "attack", uid: u.uid, target: "hero" };
    const units = legal.filter((x) => x !== "hero").map((x) => findUnit(state, x));
    const good = units.filter((x) => !x.shield && atk >= x.def && atkOf(state, x) < u.def).sort((a, b) => (b.atk + b.def) - (a.atk + a.def));
    if (good.length) return { t: "attack", uid: u.uid, target: good[0].uid };
    if (legal.includes("hero")) return { t: "attack", uid: u.uid, target: "hero" };
    return { t: "attack", uid: u.uid, target: units.sort((a, b) => a.def - b.def)[0].uid };
  }
  // Simule n combats (bot contre IA) : { wins, games, rounds (moyenne), hpLeft (moyenne des PV restants du boss en cas de defaite) }.
  function simulate(setup, n) {
    let wins = 0, rounds = 0, bossHp = 0;
    const games = Math.max(1, Math.min(500, Number(n) || 100));
    for (let g = 0; g < games; g++) {
      const st = createGame(JSON.parse(JSON.stringify(Object.assign({}, setup, { seed: hash("sim" + g + ":" + (setup.seed || 0)) || 1 }))));
      for (let i = 0; i < 3000 && !st.over; i++) {
        if (st.active === "b") { runAI(st); continue; }
        const r = apply(st, botNext(st) || { t: "end" });
        if (!r.ok) apply(st, { t: "end" });
      }
      if (st.winner === "p") wins++; else bossHp += Math.max(0, st.sides.b.hp);
      rounds += st.round;
    }
    return { games, wins, rate: wins / games, rounds: rounds / games, bossHpLeft: games - wins ? bossHp / (games - wins) : 0 };
  }

  // Rejoue un combat : setup + actions du joueur -> etat final (serveur).
  function replay(setup, actions) {
    const state = createGame(setup);
    let n = 0;
    for (const a of asList(actions)) {
      if (state.over) break;
      if (state.active !== "p") runAI(state);
      if (state.over) break;
      const r = apply(state, a);
      if (!r.ok) return { state, error: r.error, at: n };
      n++;
      if (state.active === "b") runAI(state);
    }
    return { state, error: null, at: n };
  }

  // Deck valide ? defs = definitions normalisees (avec rarity) ; renvoie null ou un code d'erreur.
  function deckError(keys, rarityOf, rules) {
    const r = Object.assign({}, RULES, rules || {});
    if (!Array.isArray(keys)) return "deck_invalid";
    if (keys.length < r.deckMin) return "deck_too_small";
    if (keys.length > r.deckMax) return "deck_too_big";
    const count = {};
    for (const k of keys) count[k] = (count[k] || 0) + 1;
    for (const [k, n] of Object.entries(count)) {
      const rar = String(rarityOf(k) || "");
      const max = ["legendaire", "legendary", "unique", "promo", "mythique"].includes(rar) ? r.maxCopiesRare : r.maxCopies;
      if (n > max) return "deck_too_many_copies";
    }
    return null;
  }

  return { VERSION, RULES, TRIGGERS, TRIGGER_LABEL, PASSIVES, ACTIVES, normCard, normPower, autoStats, describe, describeEffect, createGame, apply, aiNext, stepAI, runAI, botNext, simulate, replay, atkOf, canAttack, attackTargets, powerTargets, canPower, deckError, findUnit, hash };
});

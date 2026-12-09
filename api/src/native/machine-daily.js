// Salle des machines V2 (2026-12-09) : la salle vit tous les jours, plus
// seulement au moment du vote mensuel (machine.js garde les 5 sacrifices et
// les votes ; ce module est appele par la meme route machine-room).
//  1. Usure : chaudiere, engrenages, generateur et calibreur perdent de l'etat
//     chaque jour (Hard plus vite, Chaos au hasard du jour). Un geste par
//     machine et par jour (graisser, vidanger, resserrer, regler) coute un peu
//     de ressources et la remet en etat. L'etat moyen releve chaque soir donne
//     un bonus au vote du mois (+1 voix si la moyenne du mois est assez haute).
//  2. Pannes du jour : 1 a 3 par joueur et par jour (tirees du jour), chacune
//     un petit jeu verifie par le serveur : fuite (rejouer l'ordre des vannes),
//     court-circuit (suivre les cables), surchauffe (purger juste ce qu'il faut).
//     Reparer donne poussieres, vapeur, parfois une piece detachee. Hard : une
//     panne laissee ou ratee abime sa machine ; Chaos : elle se propage au
//     lendemain.
//  3. Vapeur : produite en continu selon l'etat des machines (plafond).
//  4. Compresseur : convertit des ressources contre de la vapeur, cours du jour.
//  7. Moteur commun : chaque geste, reparation, vapeur depensee ou plan donne
//     des points a une jauge du serveur ; le lendemain, chacun recupere la
//     prime des paliers atteints la veille.
// 10. Plans perdus : fragments trouves en fouille, a la peche et en
//     archeologie ; deposes avec de la vapeur, ils construisent pour tout le
//     serveur une nouvelle machine (turbine, alambic, horloge).
// 14. Compagnon mecanicien : un compagnon affecte a la salle repare seul une
//     panne par jour (sauf en mission).
// Donnees : Users.MachineDaily (JSON, un objet par joueur), AppSettings
// machineEngine (jauge du jour + veille) et machineBuild (plans deposes,
// machines construites). Tous les chiffres : reglages MachineDaily*.

import { fail, now, parisDay, parseJson, hash } from './common.js';
import { setting } from './settings.js';
import { parisEpoch } from './daily.js';
import { currentMode } from './presets.js';
import { addFeed } from './feed.js';
import { PETS } from './pets.js';
import { petAdopted } from './starter.js';
import { missionResting } from './companion-core.js';
import { companionEvent } from './companions.js';

export const schema = { Users: { MachineDaily: { type: 'Text' } } };

export const MACHINES = [
  { key: 'boiler', icon: '🔥', label: 'Chaudière', gesture: 'Vidanger', wear: 1.1, kind: 'leak' },
  { key: 'gears', icon: '⚙️', label: 'Engrenages', gesture: 'Graisser', wear: 1, kind: 'heat' },
  { key: 'generator', icon: '⚡', label: 'Générateur', gesture: 'Resserrer', wear: 0.9, kind: 'short' },
  { key: 'calibrator', icon: '🎛️', label: 'Calibreur', gesture: 'Régler', wear: 1, kind: 'heat' }
];
const MKEYS = MACHINES.map((m) => m.key);
export const KINDS = {
  leak: { icon: '💧', label: 'Fuite', help: 'Regarde l’ordre dans lequel les vannes sifflent, puis ferme-les dans le même ordre.' },
  short: { icon: '⚡', label: 'Court-circuit', help: 'Suis chaque câble des yeux et rebranche chaque couleur sur sa borne.' },
  heat: { icon: '🌡️', label: 'Surchauffe', help: 'Ouvre les purges pour faire tomber l’aiguille pile dans la zone verte.' }
};

// Ressources : cle courte des reglages -> colonne Users.
export const RES = {
  dust: { field: 'StardustCount', icon: '✨', label: 'poussières' },
  worms: { field: 'Worms', icon: '🪱', label: 'vers' },
  bait: { field: 'GoldBait', icon: '🪝', label: 'appâts dorés' },
  parts: { field: 'SpareParts', icon: '🔩', label: 'pièces détachées' },
  keys: { field: 'KeyCount', icon: '🔑', label: 'clés' },
  boosters: { field: 'BoosterCount', icon: '🃏', label: 'jetons booster' },
  chests: { field: 'ChestCount', icon: '🎁', label: 'coffres' }
};

const DEF = {
  wearPerDay: 10, startCond: 75, tendGain: 30, repairGain: 15, breakdownsMin: 1, breakdownsMax: 3, tries: 3,
  repairDust: 25, repairSteam: 5, repairPartsChance: 0.3, careThreshold: 70, careMinDays: 7,
  steamPerDay: 24, steamCap: 150, steamMinCond: 25,
  hardWear: 1.5, hardPenalty: 10, chaosWearMin: 0.5, chaosWearMax: 2, chaosSpread: 2, petXp: 20
};
export const cfg = (store) => ({ ...DEF, ...(setting(store, 'MachineDaily') || {}) });
const tendCosts = (store) => ({ boiler: { dust: 20 }, gears: { worms: 3 }, generator: { dust: 20 }, calibrator: { worms: 3 }, ...(setting(store, 'MachineTendCosts') || {}) });
const engineCfg = (store) => {
  const e = setting(store, 'MachineEngine') || {};
  return { tiers: Array.isArray(e.tiers) ? e.tiers : [], points: { tend: 3, repair: 10, steam: 1, plan: 5, ...(e.points || {}) } };
};
const planDrops = (store) => ({ dig: 0.004, fish: 0.01, tablet: 0.1, perDay: 3, ...(setting(store, 'MachinePlanDrops') || {}) });
const blueprints = (store) => (Array.isArray(setting(store, 'MachineBlueprints')) ? setting(store, 'MachineBlueprints') : []);
const recipes = (store) => (Array.isArray(setting(store, 'MachineCompressor')) ? setting(store, 'MachineCompressor') : []);

export const enabled = (store) => !!setting(store, 'MachineRoomEnabled') && !!setting(store, 'MachineDailyEnabled');
const modeKey = (store) => { try { return currentMode(store).key; } catch (e) { return 'medium'; } };

// ------------------------------------------------------------------ temps
const dayOf = (t) => parisDay(0, t * 1000);
const nextDay = (day) => parisDay(1, Date.parse(day + 'T12:00:00Z'));
const prevDay = (day) => parisDay(-1, Date.parse(day + 'T12:00:00Z'));
const midnightAfter = (day) => parisEpoch(nextDay(day), 0);
const monthOf = (day) => day.slice(0, 7);

// Generateur pseudo-aleatoire graine (pannes du jour, cours du compresseur).
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const ri = (r, a, b) => a + Math.floor(r() * (b - a + 1));

// ------------------------------------------------------------------ etat partage
function appRead(store, key) {
  const row = store.tables.has('AppSettings') ? store.getAll('AppSettings').find((r) => r.Key === key) : null;
  return row ? parseJson(row.Value, {}) || {} : {};
}
function appSave(store, key, value) {
  const row = store.getAll('AppSettings').find((r) => r.Key === key);
  if (row) store.update('AppSettings', row.id, { Value: JSON.stringify(value) }); else store.create('AppSettings', { Key: key, Value: JSON.stringify(value) });
}
const buildState = (store) => { const b = appRead(store, 'machineBuild'); return { built: b.built || {}, progress: b.progress || {} }; };
export const isBuilt = (store, key) => !!buildState(store).built[key];

// Jauge du moteur commun : bascule a minuit (la veille garde ses points).
function engineState(store, t = now()) {
  const today = dayOf(t);
  let e = appRead(store, 'machineEngine');
  if (e.day !== today) {
    e = { day: today, pts: 0, by: {}, prev: e.day ? { day: e.day, pts: Number(e.pts) || 0, players: Object.keys(e.by || {}).length } : e.prev || null };
    appSave(store, 'machineEngine', e);
  }
  return e;
}
function engineAdd(store, userId, pts) {
  if (!(pts > 0)) return;
  const e = engineState(store);
  e.pts = (Number(e.pts) || 0) + pts;
  e.by = { ...(e.by || {}), [userId]: (Number((e.by || {})[userId]) || 0) + pts };
  appSave(store, 'machineEngine', e);
}
const tiersReached = (store, pts) => engineCfg(store).tiers.filter((x) => (Number(pts) || 0) >= (Number(x.pts) || 0));
function sumRewards(list) {
  const out = {};
  for (const x of list) for (const [k, v] of Object.entries(x.reward || {})) if (RES[k]) out[k] = (out[k] || 0) + (Number(v) || 0);
  return out;
}
const rewardText = (r) => Object.entries(r).filter(([k, n]) => RES[k] && n > 0).map(([k, n]) => `${RES[k].icon} ${n} ${RES[k].label}`).join(', ');

// ------------------------------------------------------------------ etat du joueur
function fresh(store, t) {
  const c = cfg(store);
  return { v: 1, last: t, month: monthOf(dayOf(t)), cond: Object.fromEntries(MKEYS.map((k) => [k, c.startCond])), days: {}, steam: 0, plans: 0, log: [] };
}
export function loadState(store, user, t = now()) {
  const s = parseJson(user && user.MachineDaily, null);
  if (!s || typeof s !== 'object' || !s.cond) return fresh(store, t);
  for (const k of MKEYS) if (!Number.isFinite(Number(s.cond[k]))) s.cond[k] = cfg(store).startCond;
  if (!s.days || typeof s.days !== 'object') s.days = {};
  if (!Array.isArray(s.log)) s.log = [];
  return s;
}
const avgCond = (s) => MKEYS.reduce((a, k) => a + (Number(s.cond[k]) || 0), 0) / MKEYS.length;
const clamp = (v) => Math.max(0, Math.min(100, v));
function logLine(s, icon, text, t = now()) { s.log = [{ at: t, icon, text }, ...s.log].slice(0, 12); }

// Facteur d'usure du jour selon le mode (Chaos : le meme pour tout le monde).
function wearFactor(store, day) {
  const c = cfg(store), mode = modeKey(store);
  let f = 1;
  if (mode === 'hard') f = c.hardWear;
  else if (mode === 'chaos') f = c.chaosWearMin + (hash('machine-chaos:' + day) % 1000) / 1000 * (c.chaosWearMax - c.chaosWearMin);
  if (isBuilt(store, 'horloge')) f *= 0.6;
  return f;
}
const steamMult = (store) => (isBuilt(store, 'turbine') ? 1.25 : 1);

// Pannes d'un jour (memes pour un joueur et un jour donnes).
export function breakdownsFor(store, userId, day, extra = 0) {
  const c = cfg(store), mode = modeKey(store);
  const seed = hash(`machine:${userId}:${day}`);
  const lo = Math.max(0, Math.round(c.breakdownsMin)), hi = Math.max(lo, Math.round(c.breakdownsMax));
  const n = lo + (seed % (hi - lo + 1)) + Math.max(0, extra);
  const hardish = mode === 'hard' || mode === 'chaos';
  const list = [];
  for (let i = 0; i < n; i++) {
    const r = rng(hash(`${seed}:${i}`));
    const m = MACHINES[ri(r, 0, MACHINES.length - 1)];
    const b = { id: i + 1, machine: m.key, kind: m.kind, state: 'open', tries: 0 };
    if (m.kind === 'leak') {
      const len = 4 + (mode === 'hard' ? 1 : mode === 'chaos' ? 2 : 0);
      b.puzzle = { valves: 4, seq: Array.from({ length: len }, () => ri(r, 0, 3)) };
    } else if (m.kind === 'short') {
      const size = hardish ? 5 : 4;
      const perm = Array.from({ length: size }, (_, k) => k);
      for (let k = size - 1; k > 0; k--) { const j = ri(r, 0, k); [perm[k], perm[j]] = [perm[j], perm[k]]; }
      if (perm.every((v, k) => v === k)) [perm[0], perm[1]] = [perm[1], perm[0]];
      b.puzzle = { size, perm, bend: ri(r, 0, 999) };
    } else {
      const pool = [2, 3, 4, 5, 6, 7, 8, 9];
      const vals = [];
      while (vals.length < 3) { const v = pool.splice(ri(r, 0, pool.length - 1), 1)[0]; vals.push(v); }
      vals.sort((a, b2) => b2 - a);
      const counts = vals.map(() => ri(r, 0, hardish ? 4 : 3));
      if (counts.every((x) => !x)) counts[2] = 1;
      const target = ri(r, 8, 20);
      b.puzzle = { valves: vals, target, start: target + counts.reduce((a, x, k) => a + x * vals[k], 0) };
    }
    list.push(b);
  }
  return list;
}
// La solution n'est jamais renvoyee pour la surchauffe (tout calcul juste est accepte) ;
// fuite et cables se jouent a vue (la sequence et le trace sont le jeu).
function checkAnswer(b, answer) {
  const a = Array.isArray(answer) ? answer.map(Number) : [];
  if (b.kind === 'leak') return a.length === b.puzzle.seq.length && a.every((v, i) => v === b.puzzle.seq[i]);
  if (b.kind === 'short') return a.length === b.puzzle.size && a.every((v, i) => v === b.puzzle.perm[i]);
  if (b.kind === 'heat') {
    if (a.length !== b.puzzle.valves.length || a.some((x) => !Number.isInteger(x) || x < 0 || x > 20)) return false;
    return b.puzzle.start - a.reduce((s, x, i) => s + x * b.puzzle.valves[i], 0) === b.puzzle.target;
  }
  return false;
}

// Compagnon de la salle : adopte (Paprika seulement une fois la salle interdite ouverte).
function petChoices(store, user) {
  return Object.keys(PETS).filter((p) => petAdopted(store, user, p) && (p !== 'paprika' || Number(user.ForbiddenUnlocked) > 0));
}
function petAvailable(store, user, pet) {
  return !!pet && setting(store, 'CompanionsEnabled') && petChoices(store, user).includes(pet) && !missionResting(user, pet);
}

// Recompense d'une reparation (joueur ou compagnon) : champs Users ajoutes a `gain`.
function repairReward(store, s, b, gain, { pet = false } = {}) {
  const c = cfg(store);
  b.state = pet ? 'pet' : 'fixed';
  s.cond[b.machine] = clamp((Number(s.cond[b.machine]) || 0) + c.repairGain);
  s.steam = Math.min(c.steamCap, (Number(s.steam) || 0) + c.repairSteam);
  gain.dust = (gain.dust || 0) + c.repairDust;
  let part = false;
  if (Math.random() < c.repairPartsChance) { gain.parts = (gain.parts || 0) + 1; part = true; }
  return { dust: c.repairDust, steam: c.repairSteam, parts: part ? 1 : 0 };
}

// Le compagnon repare la premiere panne ouverte du jour (une par jour).
function petFix(store, user, s, day, gain, events) {
  if (!s.pet || (s.petDay && s.petDay === day) || !petAvailable(store, user, s.pet)) return;
  const bd = s.bd && s.bd.day === day ? s.bd.list : null;
  const b = bd && bd.find((x) => x.state === 'open');
  if (!b) return;
  s.petDay = day;
  const r = repairReward(store, s, b, gain, { pet: true });
  const m = MACHINES.find((x) => x.key === b.machine);
  const p = PETS[s.pet];
  logLine(s, p.icon, `${p.label} a réparé ${KINDS[b.kind].label.toLowerCase()} (${m.label.toLowerCase()}) : +${r.dust} ✨${r.parts ? ' +1 🔩' : ''}`);
  events.push({ pet: s.pet });
}

// Ouvre la liste des pannes du jour (une fois par jour).
function ensureDay(store, user, s, day) {
  if (s.bd && s.bd.day === day) return;
  const spread = s.spread && s.spread.day === day ? Number(s.spread.n) || 0 : 0;
  s.bd = { day, list: breakdownsFor(store, user.id, day, spread) };
}

// Fin d'une journee : releve de l'etat, pannes laissees (Hard / Chaos).
function closeDay(store, user, s, day, gain, events) {
  const c = cfg(store), mode = modeKey(store);
  ensureDay(store, user, s, day);
  petFix(store, user, s, day, gain, events);
  if (monthOf(day) === s.month) s.days[day.slice(8)] = Math.round(avgCond(s));
  const open = s.bd.list.filter((b) => b.state === 'open');
  if (open.length && mode === 'hard') {
    open.forEach((b) => { s.cond[b.machine] = clamp((Number(s.cond[b.machine]) || 0) - c.hardPenalty); });
    logLine(s, '🔥', `${open.length} panne${open.length > 1 ? 's' : ''} laissée${open.length > 1 ? 's' : ''} hier : les machines ont souffert (Hard).`, midnightAfter(day));
  }
  if (open.length && mode === 'chaos') {
    s.spread = { day: nextDay(day), n: Math.min(c.chaosSpread, open.length) };
    logLine(s, '👾', `Les pannes d'hier se sont propagées : ${s.spread.n} de plus aujourd'hui (Chaos).`, midnightAfter(day));
  }
}

// Usure et vapeur entre deux instants d'une meme journee.
function advance(store, s, from, to, day) {
  const dt = Math.max(0, to - from);
  if (!dt) return;
  const c = cfg(store);
  const before = avgCond(s);
  const f = wearFactor(store, day);
  for (const m of MACHINES) s.cond[m.key] = clamp((Number(s.cond[m.key]) || 0) - (c.wearPerDay * f * m.wear * dt) / 86400);
  const avg = (before + avgCond(s)) / 2;
  if (avg >= c.steamMinCond) s.steam = Math.min(c.steamCap, (Number(s.steam) || 0) + (c.steamPerDay * steamMult(store) * (avg / 100) * dt) / 86400);
}

// Met l'etat du joueur a l'heure : usure, vapeur, fins de journee, mois.
// Renvoie { s, gain, events } ; rien n'est ecrit ici.
export function settle(store, user, t = now()) {
  const s = loadState(store, user, t);
  const gain = {}, events = [];
  let cur = Math.min(Number(s.last) || t, t);
  if (t - cur > 45 * 86400) cur = t - 45 * 86400;
  for (let guard = 0; cur < t && guard < 50; guard++) {
    const day = dayOf(cur);
    if (monthOf(day) !== s.month) rollMonth(store, s, monthOf(day));
    const edge = midnightAfter(day);
    const end = Math.min(t, edge);
    advance(store, s, cur, end, day);
    if (end === edge) closeDay(store, user, s, day, gain, events);
    cur = end === cur ? cur + 1 : end;
  }
  const today = dayOf(t);
  if (monthOf(today) !== s.month) rollMonth(store, s, monthOf(today));
  s.last = t;
  ensureDay(store, user, s, today);
  petFix(store, user, s, today, gain, events);
  return { s, gain, events };
}
function rollMonth(store, s, month) {
  s.prev = { month: s.month, ...careOf(store, s.days) };
  s.days = {};
  s.month = month;
}
function careOf(store, days) {
  const c = cfg(store);
  const vals = Object.values(days || {}).map(Number).filter(Number.isFinite);
  const score = vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : 0;
  return { score, n: vals.length, bonus: vals.length >= c.careMinDays && score >= c.careThreshold };
}
// Bonus de vote d'un joueur pour le mois m (machine.js, decompte).
export function careBonus(store, user, m) {
  if (!setting(store, 'MachineDailyEnabled')) return false;
  const s = parseJson(user && user.MachineDaily, null);
  if (!s || typeof s !== 'object') return false;
  if (s.month === m) return careOf(store, s.days).bonus;
  if (s.prev && s.prev.month === m) return !!s.prev.bonus;
  return false;
}

// Ecrit l'etat et les gains ; XP du compagnon s'il a travaille.
function save(store, user, s, gain = {}, events = []) {
  const fields = { MachineDaily: JSON.stringify(s) };
  for (const [k, n] of Object.entries(gain)) if (RES[k] && n) fields[RES[k].field] = (Number((fields[RES[k].field] ?? user[RES[k].field])) || 0) + n;
  for (const ev of events) {
    if (!ev.pet) continue;
    try { Object.assign(fields, companionEvent(store, { ...user, ...fields }, ev.pet, { xp: cfg(store).petXp }).fields); } catch (e) { /* compagnons coupes */ }
  }
  return store.update('Users', user.id, fields);
}

// ------------------------------------------------------------------ vue
const costView = (user, cost) => Object.entries(cost || {}).filter(([k]) => RES[k]).map(([k, n]) => ({ key: k, icon: RES[k].icon, label: RES[k].label, need: Number(n) || 0, have: Number(user[RES[k].field]) || 0 }));
const affordable = (user, cost) => costView(user, cost).every((c) => c.have >= c.need);
function rateOf(day, key) { return 0.7 + (hash(`compress:${day}:${key}`) % 601) / 1000; }
function recipeView(store, user, s, r, day) {
  const rate = rateOf(day, r.key);
  const from = Object.fromEntries(Object.entries(r.from || {}).map(([k, n]) => [k, Math.max(1, Math.round((Number(n) || 0) * rate))]));
  const used = s.comp && s.comp.day === day ? Number(s.comp.uses[r.key]) || 0 : 0;
  const locked = r.needs && !isBuilt(store, r.needs);
  return { key: r.key, label: r.label, icon: r.icon || '🧪', from: costView(user, from), fromRaw: from, to: costView(user, r.to), steam: Number(r.steam) || 0, used, perDay: Number(r.perDay) || 0, rate: Math.round(rate * 100), locked: !!locked, needs: r.needs || null };
}
function machineState(cond) { return cond >= 70 ? 'ok' : cond >= 40 ? 'worn' : 'broken'; }

export function view(store, user, s) {
  const c = cfg(store), t = now(), day = dayOf(t);
  const tended = s.tend && s.tend.day === day ? s.tend.done || {} : {};
  const costs = tendCosts(store);
  const care = careOf(store, s.days);
  const e = engineState(store, t);
  const ec = engineCfg(store);
  const yday = prevDay(day);
  const prevPts = e.prev && e.prev.day === yday ? e.prev.pts : 0;
  const prevTiers = tiersReached(store, prevPts);
  const b = buildState(store);
  const pets = petChoices(store, user);
  const list = (s.bd && s.bd.day === day ? s.bd.list : []).map((x) => {
    const out = { id: x.id, machine: x.machine, kind: x.kind, state: x.state, triesLeft: Math.max(0, c.tries - (x.tries || 0)) };
    if (x.kind === 'leak') out.puzzle = { valves: x.puzzle.valves, seq: x.puzzle.seq };
    else if (x.kind === 'short') { out.puzzle = { size: x.puzzle.size, bend: x.puzzle.bend, ends: x.puzzle.perm }; }
    else out.puzzle = { valves: x.puzzle.valves, target: x.puzzle.target, start: x.puzzle.start };
    return out;
  });
  const mode = modeKey(store);
  return {
    enabled: true, day, mode, endsAt: midnightAfter(day),
    machines: MACHINES.map((m) => ({ key: m.key, icon: m.icon, label: m.label, gesture: m.gesture, cond: Math.round(s.cond[m.key]), state: machineState(s.cond[m.key]), tended: !!tended[m.key], cost: costView(user, costs[m.key]), gain: c.tendGain, breakdown: list.some((x) => x.machine === m.key && x.state === 'open') })),
    avg: Math.round(avgCond(s)),
    care: { ...care, threshold: c.careThreshold, minDays: c.careMinDays, days: s.days },
    steam: { n: Math.floor(Number(s.steam) || 0), cap: c.steamCap, perDay: Math.round(c.steamPerDay * steamMult(store) * (avgCond(s) / 100) * (avgCond(s) >= c.steamMinCond ? 1 : 0)), minCond: c.steamMinCond },
    breakdowns: list, tries: c.tries,
    rules: { wear: Math.round(c.wearPerDay * wearFactor(store, day) * 10) / 10, hardPenalty: mode === 'hard' ? c.hardPenalty : 0, chaosSpread: mode === 'chaos' ? c.chaosSpread : 0, repairDust: c.repairDust, repairSteam: c.repairSteam, repairGain: c.repairGain },
    compressor: recipes(store).filter((r) => r && r.key).map((r) => { const v = recipeView(store, user, s, r, day); delete v.fromRaw; return v; }),
    engine: {
      pts: Number(e.pts) || 0, mine: Number((e.by || {})[user.id]) || 0, players: Object.keys(e.by || {}).length, points: ec.points,
      tiers: ec.tiers.map((x) => ({ pts: Number(x.pts) || 0, reward: rewardText(x.reward || {}), reached: (Number(e.pts) || 0) >= (Number(x.pts) || 0) })),
      yesterday: { pts: prevPts, tiers: prevTiers.length, reward: rewardText(sumRewards(prevTiers)), claimable: prevTiers.length > 0 && s.engineClaim !== yday, claimed: s.engineClaim === yday }
    },
    plans: Number(s.plans) || 0,
    drops: (() => { const d = planDrops(store); return { perDay: d.perDay, today: s.planDay && s.planDay.day === day ? s.planDay.n : 0 }; })(),
    blueprints: blueprints(store).filter((x) => x && x.key).map((x) => {
      const p = b.progress[x.key] || {};
      return { key: x.key, icon: x.icon || '🛠️', label: x.label, desc: x.desc || '', built: !!b.built[x.key], plans: { have: Number(p.plans) || 0, need: Number(x.plans) || 0 }, steam: { have: Number(p.steam) || 0, need: Number(x.steam) || 0 }, by: Object.keys(p.by || {}).length };
    }),
    pet: { key: s.pet || null, label: s.pet && PETS[s.pet] ? PETS[s.pet].label : null, icon: s.pet && PETS[s.pet] ? PETS[s.pet].icon : null, available: petAvailable(store, user, s.pet), fixedToday: s.petDay === day, choices: setting(store, 'CompanionsEnabled') ? pets.map((p) => ({ key: p, label: PETS[p].label, icon: PETS[p].icon })) : [] },
    log: s.log.slice(0, 8)
  };
}

// Etat a jour pour l'affichage (appele par machine.js a chaque reponse).
export function dailyStatus(store, user) {
  if (!enabled(store)) return { enabled: false };
  const { s, gain, events } = settle(store, user);
  const u = save(store, user, s, gain, events);
  return view(store, u, s);
}

// ------------------------------------------------------------------ actions
export const ACTIONS = new Set(['tend', 'tendAll', 'repair', 'compress', 'claimEngine', 'contribute', 'assign']);

export function handleDaily(store, user, body) {
  if (!enabled(store)) return fail('machine_daily_closed');
  const action = body.action;
  const { s, gain, events } = settle(store, user);
  const day = dayOf(now());
  const extra = {};
  const cur = () => ({ ...user, ...Object.fromEntries(Object.entries(gain).filter(([k]) => RES[k]).map(([k, n]) => [RES[k].field, (Number(user[RES[k].field]) || 0) + n])) });
  const pay = (cost) => { for (const [k, n] of Object.entries(cost || {})) if (RES[k]) gain[k] = (gain[k] || 0) - (Number(n) || 0); };
  const ec = engineCfg(store);

  if (action === 'tend' || action === 'tendAll') {
    const c = cfg(store);
    const costs = tendCosts(store);
    if (!s.tend || s.tend.day !== day) s.tend = { day, done: {} };
    const keys = action === 'tendAll' ? MKEYS.filter((k) => !s.tend.done[k]) : [String(body.machine || '')];
    if (action === 'tend' && !MKEYS.includes(keys[0])) return fail('unknown_machine');
    if (action === 'tend' && s.tend.done[keys[0]]) return fail('already_tended');
    const done = [];
    for (const k of keys) {
      if (!affordable(cur(), costs[k])) { if (action === 'tend') return fail('not_enough'); continue; }
      pay(costs[k]);
      s.tend.done[k] = true;
      s.cond[k] = clamp((Number(s.cond[k]) || 0) + c.tendGain);
      done.push(k);
    }
    if (!done.length) return fail(action === 'tendAll' && keys.length ? 'not_enough' : 'already_tended');
    engineAdd(store, user.id, ec.points.tend * done.length);
    extra.tended = done;
  } else if (action === 'repair') {
    const c = cfg(store);
    const b = (s.bd && s.bd.day === day ? s.bd.list : []).find((x) => x.id === Number(body.id));
    if (!b) return fail('unknown_breakdown');
    if (b.state !== 'open') return fail('already_repaired');
    b.tries = (b.tries || 0) + 1;
    if (checkAnswer(b, body.answer)) {
      extra.repaired = { id: b.id, ...repairReward(store, s, b, gain) };
      engineAdd(store, user.id, ec.points.repair);
    } else {
      extra.wrong = { id: b.id, triesLeft: Math.max(0, c.tries - b.tries) };
      if (b.tries >= c.tries) {
        b.state = 'failed';
        extra.wrong.failed = true;
        if (modeKey(store) === 'hard') { s.cond[b.machine] = clamp((Number(s.cond[b.machine]) || 0) - c.hardPenalty); extra.wrong.penalty = c.hardPenalty; }
      }
    }
  } else if (action === 'compress') {
    const r = recipes(store).find((x) => x && x.key === String(body.recipe || ''));
    if (!r) return fail('unknown_recipe');
    const v = recipeView(store, cur(), s, r, day);
    if (v.locked) return fail('recipe_locked');
    if (v.perDay && v.used >= v.perDay) return fail('daily_limit');
    if ((Number(s.steam) || 0) < v.steam) return fail('not_enough_steam');
    if (!affordable(cur(), v.fromRaw)) return fail('not_enough');
    pay(v.fromRaw);
    for (const [k, n] of Object.entries(r.to || {})) if (RES[k]) gain[k] = (gain[k] || 0) + (Number(n) || 0);
    s.steam = (Number(s.steam) || 0) - v.steam;
    if (!s.comp || s.comp.day !== day) s.comp = { day, uses: {} };
    s.comp.uses[r.key] = (Number(s.comp.uses[r.key]) || 0) + 1;
    engineAdd(store, user.id, ec.points.steam * v.steam);
    extra.compressed = { key: r.key, got: rewardText(r.to || {}) };
  } else if (action === 'claimEngine') {
    const e = engineState(store);
    const yday = prevDay(day);
    const pts = e.prev && e.prev.day === yday ? e.prev.pts : 0;
    const tiers = tiersReached(store, pts);
    if (!tiers.length) return fail('nothing_to_claim');
    if (s.engineClaim === yday) return fail('already_claimed');
    s.engineClaim = yday;
    const r = sumRewards(tiers);
    for (const [k, n] of Object.entries(r)) gain[k] = (gain[k] || 0) + n;
    extra.engineReward = rewardText(r);
    logLine(s, '🏭', `Prime du moteur commun d'hier : ${extra.engineReward}`);
  } else if (action === 'contribute') {
    const bp = blueprints(store).find((x) => x && x.key === String(body.blueprint || ''));
    if (!bp) return fail('unknown_blueprint');
    const st = appRead(store, 'machineBuild');
    st.built = st.built || {}; st.progress = st.progress || {};
    if (st.built[bp.key]) return fail('already_built');
    const p = st.progress[bp.key] = { plans: 0, steam: 0, by: {}, ...(st.progress[bp.key] || {}) };
    const plans = Math.min(Number(s.plans) || 0, Math.max(0, (Number(bp.plans) || 0) - p.plans), body.plans == null ? Infinity : Math.max(0, Math.floor(Number(body.plans) || 0)));
    const steam = Math.min(Math.floor(Number(s.steam) || 0), Math.max(0, (Number(bp.steam) || 0) - p.steam), body.steam == null ? Infinity : Math.max(0, Math.floor(Number(body.steam) || 0)));
    if (!plans && !steam) return fail('nothing_to_give');
    s.plans = (Number(s.plans) || 0) - plans;
    s.steam = (Number(s.steam) || 0) - steam;
    p.plans += plans; p.steam += steam;
    p.by[user.id] = (Number(p.by[user.id]) || 0) + plans * 10 + steam;
    engineAdd(store, user.id, ec.points.plan * plans + ec.points.steam * steam);
    extra.contributed = { blueprint: bp.key, plans, steam };
    if (p.plans >= (Number(bp.plans) || 0) && p.steam >= (Number(bp.steam) || 0)) {
      st.built[bp.key] = now();
      extra.built = bp.label;
      addFeed(store, { userId: user.id, kind: 'machine', icon: bp.icon || '🛠️', text: `pose la dernière pièce : la salle des machines a maintenant ${bp.label} pour tout le monde !` });
    }
    appSave(store, 'machineBuild', st);
  } else if (action === 'assign') {
    const pet = body.pet ? String(body.pet) : '';
    if (pet && !petChoices(store, user).includes(pet)) return fail('pet_unavailable');
    s.pet = pet || null;
    extra.assigned = s.pet;
    if (pet) { logLine(s, PETS[pet].icon, `${PETS[pet].label} prend son poste de mécanicien.`); petFix(store, user, s, day, gain, events); }
  } else return fail('unknown_action');

  const u = save(store, user, s, gain, events);
  return { user: u, extra };
}

// ------------------------------------------------------------------ plans perdus
// Fouille (par case), peche (par prise), archeologie (par tablette finie).
const DROP_EVENTS = { dig: 'dig', fish: 'fish', tablet: 'tablet' };
const DROP_PLACE = { dig: 'en fouillant', fish: 'au bout de ta ligne', tablet: 'dans ta tablette' };
export function onEvents(store, events) {
  if (!enabled(store) || !blueprints(store).length) return [];
  const st = buildState(store);
  if (blueprints(store).every((x) => st.built[x.key])) return [];
  const d = planDrops(store);
  const notices = [];
  for (const ev of events) {
    const k = DROP_EVENTS[ev.type];
    if (!k || !ev.userId) continue;
    const chance = Number(d[k]) || 0;
    if (!(chance > 0)) continue;
    const n = Math.max(1, Math.min(50, Number(ev.n) || 1));
    if (Math.random() >= 1 - Math.pow(1 - chance, n)) continue;
    const user = store.get('Users', ev.userId);
    if (!user) continue;
    const s = loadState(store, user);
    const day = dayOf(now());
    const today = s.planDay && s.planDay.day === day ? s.planDay.n : 0;
    if (today >= (Number(d.perDay) || 0)) continue;
    s.planDay = { day, n: today + 1 };
    s.plans = (Number(s.plans) || 0) + 1;
    logLine(s, '📜', `Fragment de plan trouvé ${DROP_PLACE[k]}.`);
    store.update('Users', user.id, { MachineDaily: JSON.stringify(s) });
    notices.push({ userId: user.id, kind: 'machine', icon: '📜', label: `Fragment de plan trouvé ${DROP_PLACE[k]} ! À déposer dans la salle des machines.` });
  }
  return notices;
}

// Resume pour l'accueil (« Ma journee ») : ce qui reste a faire aujourd'hui.
export function todo(v) {
  if (!v || !v.enabled) return null;
  return {
    tend: v.machines.filter((m) => !m.tended).length,
    tendAffordable: v.machines.filter((m) => !m.tended && m.cost.every((c) => c.have >= c.need)).length,
    breakdowns: v.breakdowns.filter((b) => b.state === 'open').length,
    engine: v.engine.yesterday.claimable
  };
}

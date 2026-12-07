// Mode Hard, deuxieme vague (2026-12-01) : le Hard a gagne le vote mensuel.
// 20 mecaniques de plus, une regle de moderules.js chacune (interrupteur dans
// Admin > Difficultes), reglages dans le setting JSON « HardPlus ». Comme les
// vacances du Chill, chacune s'affiche dans la page ou l'on joue deja
// (site/js/hard-ui.js), la page Mode du moment ne garde qu'un sommaire.
//
//  hard.lives        Trois vies : une vie perdue sur un eboulement, un raid
//                    perdu, un vol subi ou une malediction echue (une par jour au
//                    plus) ; recompense par vie gardee a la fin du Hard.     (accueil)
//  hard.oath         Serment du jour : 3 serments proposes, une mise ; tenu =
//                    mise x HardPlus.oathMult.                                (accueil)
//  hard.emberPack    Booster de braise : 1 jeton + pierres de braise -> 3 cartes
//                    rares ou mieux, une chance d'edition Braise.             (ouverture)
//  hard.rush         Heure de la ruee : une heure par jour, une carte de plus
//                    par booster ouvert (crochet open-pack).                  (ouverture)
//  hard.monster      Monstre des profondeurs : combat de tension a la peche.  (jeux : peche)
//  hard.pests        Nuisibles : une bestiole par jour au jardin, a ecraser
//                    dans les 2 h qui suivent son arrivee (a la visite du
//                    joueur), sinon elle mange le garde-manger.         (jeux : jardin)
//  hard.banquet      Banquet du survivant : grosse recette hebdomadaire.     (jeux : cuisine)
//  hard.perish       Denrees perissables : le surplus du garde-manger au-dela
//                    d'un plafond s'abime chaque jour (crochet booster-status). (jeux : cuisine)
//  hard.arena        Arene des dinos : un combat par jour contre l'enclos
//                    d'un autre joueur.                                       (jeux : dinos)
//  hard.sarcophagus  Sarcophage maudit : une cle, tresor ou malediction.     (jeux : archeologie)
//  hard.ashTrail     Col des cendres : lieu de promenade (walk.js), pierres de braise. (jeux : promenade)
//  hard.furnace      Fournaise : un doublon libre au feu, une rarete de plus ou rien. (collection : decrafter)
//  hard.temper       Trempe : +1 cran d'etat et immunise contre l'usure, ou -1. (collection : qualite)
//  hard.guard        Garde de nuit : un compagnon veille 24 h, larcins moins
//                    surs contre toi (modefun.js).                            (compagnons)
//  hard.smuggler     Contrebandier : 3 offres par jour, risque de saisie.    (boutique)
//  hard.rampart      Rempart commun : defense collective de la semaine.      (communaute : ensemble)
//  hard.lastStanding Dernier debout : tournoi a elimination quotidienne.     (communaute : classements)
//  hard.scars        Carnet de survie : exploits du Hard, titres a paliers.  (profil)
//  hard.thiefNight   Nuit des voleurs : de 22 h a 6 h, larcin plus sur et payant. (collection, communaute)
//  hard.trap         Piege a voleur : le prochain larcin contre toi echoue et
//                    le voleur paie une amende.                               (coffre)
//
//   POST /webhook/hard-plus { userId, action, ... } (status + une action par mecanique)

import { refId, now, ok, fail, userById, parisDay, parisHour, parseJson, cardSummary, firstAttachment, nextSerial, hash } from './common.js';
import { REGISTRY, setting } from './settings.js';
import { ruleOn, modeKeyOf } from './moderules.js';
import { lastPreset } from './presets.js';
import { weekKey } from './levels.js';
import { parisEpoch } from './daily.js';
import { grantCosmetic } from './cosmetics.js';
import { addFeed } from './feed.js';
import { inbox } from './modefun.js';
import { MINERALS, mineralsOf } from './digdepth.js';
import { INGREDIENTS, pantryFields, pantryOf } from './cooking.js';
import { PETS } from './pets.js';
import { petAdopted } from './starter.js';
import { onMission } from './companion-core.js';
import { dinoMood } from './dino.js';

export const schema = {
  Users: {
    HardLives: { type: 'Text' }, HardOath: { type: 'Text' }, HardRush: { type: 'Text' }, HardMonster: { type: 'Text' }, HardPest: { type: 'Text' },
    HardBanquetWeek: { type: 'Text' }, HardPerishDay: { type: 'Text' }, HardArena: { type: 'Text' }, HardSarcoDay: { type: 'Text' }, HardFurnace: { type: 'Text' },
    HardTemperDay: { type: 'Text' }, HardGuard: { type: 'Text' }, HardSmuggler: { type: 'Text' }, HardFeats: { type: 'Text' }, HardTrapUntil: { type: 'Numeric' }
  },
  Pulls: { Tempered: { type: 'Bool' } }
};

// ------------------------------------------------------------------ outils
const n = (v) => Number(v) || 0;
// Heure de Paris (forcable pour les tests : ruee, nuisibles, nuit des voleurs).
let fakeHour = null;
export function setHourForTests(h) { fakeHour = h; }
const hourNow = () => (fakeHour == null ? parisHour() : fakeHour);
const today = () => parisDay(0);
const rnd = (list) => list[Math.floor(Math.random() * list.length)];
const between = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
export const hardCfg = (store) => ({ ...REGISTRY.HardPlus.def, ...(setting(store, 'HardPlus') || {}) });
function appGet(store, key, def) { const r = store.tables.has('AppSettings') ? store.getAll('AppSettings').find((x) => x.Key === key) : null; return r ? parseJson(r.Value, def) : def; }
function appSet(store, key, value) {
  const r = store.getAll('AppSettings').find((x) => x.Key === key);
  if (r) store.update('AppSettings', r.id, { Value: JSON.stringify(value) }); else store.create('AppSettings', { Key: key, Value: JSON.stringify(value) });
}
function sessionOf(store) { const last = lastPreset(store); return last && last.key === 'hard' ? n(last.at) || 1 : 1; }
const addDays = (day, k) => new Date(Date.parse(day + 'T12:00:00Z') + k * 86400000).toISOString().slice(0, 10);
const QUALITY = ['damaged', 'worn', 'good', 'mint'];
const rarities = (store) => store.getAll('Rarities').filter((r) => r.Key !== 'unique' && n(r.Weight) > 0).sort((a, b) => n(a.SortOrder) - n(b.SortOrder));
const playable = (store) => store.getAll('Cards').filter((c) => c.Active !== false && !c.IsPromo);
const rarityView = (r) => (r ? { id: r.id, name: r.Name, key: r.Key, colorHex: r.ColorHex, sortOrder: r.SortOrder || 0 } : null);
const freeCopy = (p) => p && !p.Edition && !p.InVault && !p.VaultLocked && !p.Insured && !p.Starred && !p.Unstable && !n(p.CursedUntil);
const copiesOf = (store, userId, cardId) => store.rowsBy('Pulls', 'User', userId).filter((p) => refId(p.Card) === cardId);
const ownPull = (store, user, id) => { const p = store.get('Pulls', Number(id)); return p && refId(p.User) === user.id ? p : null; };
const spareCopy = (store, user, id) => { const p = ownPull(store, user, id); return p && freeCopy(p) && p.SerialNumber !== 1 && copiesOf(store, user.id, refId(p.Card)).length >= 2 ? p : null; };
function pullView(store, p) { const c = p && store.get('Cards', refId(p.Card)); return c ? { ...cardSummary(store, c), pullId: p.id, serialNumber: p.SerialNumber, finish: p.Finish || 'normal', quality: p.Quality || 'good', edition: p.Edition || null, tempered: !!p.Tempered } : null; }
function newPull(store, userId, card, extra = {}) {
  const serial = nextSerial(store, card.id);
  const p = store.create('Pulls', { User: userId, Card: card.id, SerialNumber: serial, Finish: 'normal', Quality: 'good', ObtainedAt: now(), ...extra });
  if ('FirstObtainedBy' in card && !refId(card.FirstObtainedBy)) store.update('Cards', card.id, { FirstObtainedBy: userId });
  return p;
}
// Carte « telle qu'ouverte » pour l'ecran d'ouverture.
function openedCard(store, card, rarity, p) {
  return { cardId: card.id, name: card.Name, artist: card.Artist, description: card.Description || null, imageId: firstAttachment(card.Image), rarity: rarityView(rarity), serialNumber: p.SerialNumber, finish: p.Finish || 'normal', quality: p.Quality || 'good', edition: p.Edition || null, isFirstEver: false };
}
function weightedRarity(list) { let r = Math.random() * list.reduce((s, x) => s + n(x.Weight), 0); for (const x of list) { r -= n(x.Weight); if (r <= 0) return x; } return list[list.length - 1]; }
const cardOfRarity = (store, rarity) => { const pool = playable(store).filter((c) => refId(c.Rarity) === rarity.id); return pool.length ? rnd(pool) : null; };
// Points d'une carte obtenue (comme le duel) : 1, 2, 4, 8... selon la rarete.
function scoreBetween(store, userId, from, to) {
  const ranks = rarities(store);
  return store.rowsBy('Pulls', 'User', userId).filter((p) => n(p.ObtainedAt) >= from && n(p.ObtainedAt) < to).reduce((s, p) => {
    const c = store.get('Cards', refId(p.Card));
    const i = ranks.findIndex((r) => r.id === refId(c && c.Rarity));
    return s + (i < 0 ? 0 : 2 ** i);
  }, 0);
}
const activeUsers = (store, days = 7) => store.getAll('Users').filter((u) => u.Pseudo && n(u.LastSeenAt) >= now() - days * 86400);

// ------------------------------------------------------------------ exploits (carnet de survie)
export function featBump(store, userId, key, k = 1) {
  const u = store.get('Users', userId);
  if (!u) return;
  const f = parseJson(u.HardFeats, {});
  f[key] = n(f[key]) + k;
  store.update('Users', userId, { HardFeats: JSON.stringify(f) });
}
const FEATS = [
  { key: 'monster', icon: '🐙', label: 'Monstres des profondeurs remontés' },
  { key: 'arena', icon: '🏟️', label: 'Combats d’arène gagnés' },
  { key: 'pests', icon: '🐛', label: 'Nuisibles écrasés' },
  { key: 'banquet', icon: '🍗', label: 'Banquets servis' },
  { key: 'furnace', icon: '⚒️', label: 'Cartes sorties de la fournaise' },
  { key: 'temper', icon: '🗡️', label: 'Cartes trempées' },
  { key: 'oath', icon: '📜', label: 'Serments tenus' },
  { key: 'sarco', icon: '⚱️', label: 'Sarcophages pillés sans malédiction' },
  { key: 'trapped', icon: '🪤', label: 'Voleurs pris au piège' },
  { key: 'rampart', icon: '🏰', label: 'Remparts tenus' },
  { key: 'survivor', icon: '👑', label: 'Tournois « Dernier debout » survécus' }
];
const SCAR_TIERS = [
  { need: 5, key: 'title-ecorche', label: 'Écorché vif' },
  { need: 15, key: 'title-veteran-hard', label: 'Vétéran du Hard' },
  { need: 30, key: 'title-legende-braise', label: 'Légende de braise' }
];
function scarsView(store, user) {
  const f = parseJson(user.HardFeats, {});
  const d = parseJson(user.HardDescent, {}) || {};
  const r = parseJson(user.HardRaid, {}) || {};
  const extra = [
    { key: 'descent', icon: '⛏️', label: 'Record de la descente (palier)', n: n(d.best) },
    { key: 'raids', icon: '🦖', label: 'Raids repoussés', n: n(r.wins) },
    { key: 'duels', icon: '⚔️', label: 'Duels gagnés', n: n(user.HardDuelWins) }
  ];
  const list = [...FEATS.map((x) => ({ ...x, n: n(f[x.key]) })), ...extra];
  const total = list.reduce((s, x) => s + (x.key === 'descent' ? Math.floor(x.n / 3) : x.n), 0);
  const claimed = f.tiers || [];
  return { list, total, tiers: SCAR_TIERS.map((t, i) => ({ i, need: t.need, label: t.label, claimed: claimed.includes(i), ready: total >= t.need })) };
}
function scarsClaim(store, user, i) {
  const v = scarsView(store, user);
  const t = v.tiers[Number(i)];
  if (!t) return fail('unknown_step');
  if (t.claimed) return fail('already_claimed', 400, { scars: v });
  if (!t.ready) return fail('goal_not_reached', 400, { scars: v });
  const f = parseJson(user.HardFeats, {});
  f.tiers = [...(f.tiers || []), t.i];
  store.update('Users', user.id, { HardFeats: JSON.stringify(f) });
  grantCosmetic(store, user.id, SCAR_TIERS[t.i].key, { type: 'title', label: t.label });
  if (t.i === SCAR_TIERS.length - 1) addFeed(store, { userId: user.id, kind: 'hard', icon: '🪦', text: `devient une « ${t.label} » !` });
  return ok({ title: t.label, scars: scarsView(store, store.get('Users', user.id)) });
}

// ------------------------------------------------------------------ trois vies
function livesRaw(user) { return parseJson(user.HardLives, null); }
function livesOf(store, user) {
  const s = sessionOf(store);
  const l = livesRaw(user);
  return l && l.session === s ? l : { session: s, lives: hardCfg(store).livesMax, lost: [], healed: 0 };
}
// Fin du Hard : une recompense par vie gardee (a la visite suivante).
export function livesSettle(store, user) {
  const l = livesRaw(user);
  if (!l || l.settled) return null;
  if (modeKeyOf(store) === 'hard' && l.session === sessionOf(store)) return null;
  const c = hardCfg(store);
  const boosters = n(l.lives) * c.livesBoosters;
  store.update('Users', user.id, { HardLives: JSON.stringify({ ...l, settled: true }), BoosterCount: n(user.BoosterCount) + boosters });
  if (n(l.lives) >= c.livesMax) grantCosmetic(store, user.id, 'title-indemne', { type: 'title', label: 'Indemne' });
  if (!boosters) return { icon: '🩸', text: 'Le Hard est fini : tu y as laissé toutes tes vies. La prochaine fois !' };
  return { icon: '🩸', text: `Le Hard est fini : ${l.lives} vie${l.lives > 1 ? 's' : ''} gardée${l.lives > 1 ? 's' : ''}, +${boosters} jeton${boosters > 1 ? 's' : ''} booster${n(l.lives) >= c.livesMax ? ' et le titre « Indemne »' : ''} !` };
}
// Une vie perdue (une par jour au plus). Appele par modex.js (eboulement,
// raid perdu), modefun.js (vol subi, malediction echue).
export function loseLife(store, userId, why) {
  if (!ruleOn(store, 'hard.lives')) return null;
  const user = store.get('Users', userId);
  if (!user) return null;
  const l = livesOf(store, user);
  if (l.lives <= 0 || (l.lost || []).some((x) => x.day === today())) return null;
  l.lives -= 1;
  l.lost = [...(l.lost || []), { day: today(), why }].slice(-10);
  store.update('Users', userId, { HardLives: JSON.stringify(l) });
  inbox(store, userId, '🩸', `Une vie perdue (${why}) : ${l.lives ? `plus que ${l.lives}` : 'plus aucune'}.`);
  if (!l.lives) addFeed(store, { userId, kind: 'hard', icon: '🪦', text: 'est tombé au combat : plus aucune vie dans ce mode Hard.' });
  return l;
}
function livesView(store, user) {
  const l = livesOf(store, user);
  const c = hardCfg(store);
  return { lives: l.lives, max: c.livesMax, lost: l.lost || [], lostToday: (l.lost || []).some((x) => x.day === today()), canHeal: l.lives < c.livesMax && !n(l.healed), healCost: c.livesHealEmber, ember: n(user.EmberStones), reward: c.livesBoosters };
}
function livesHeal(store, user) {
  const v = livesView(store, user);
  if (!v.canHeal) return fail('cannot_heal', 400, { lives: v });
  if (v.ember < v.healCost) return fail('no_stone', 400, { lives: v });
  const l = livesOf(store, user);
  l.lives += 1; l.healed = 1;
  user = store.update('Users', user.id, { HardLives: JSON.stringify(l), EmberStones: v.ember - v.healCost });
  return ok({ lives: livesView(store, user) });
}

// ------------------------------------------------------------------ serment du jour
export const OATHS = [
  { key: 'open', label: 'Ouvrir 5 boosters', type: 'boosterOpened', goal: 5, icon: '🎁' },
  { key: 'fish', label: 'Pêcher 8 fois', type: 'fish', goal: 8, icon: '🎣' },
  { key: 'dig', label: 'Creuser 25 cases', type: 'dig', goal: 25, icon: '⛏️' },
  { key: 'harvest', label: 'Récolter 3 fois au jardin', type: 'harvest', goal: 3, icon: '🌱' },
  { key: 'boss', label: 'Envoyer 3 cartes au boss', type: 'bossAttack', goal: 3, icon: '💀' },
  { key: 'chest', label: 'Ouvrir un coffre', type: 'chestOpened', goal: 1, icon: '🗝️' },
  { key: 'treasure', label: 'Dégager 4 trésors', type: 'treasure', goal: 4, icon: '💎' },
  { key: 'craft', label: 'Crafter une carte', type: 'craft', goal: 1, icon: '🔨' },
  { key: 'guess', label: 'Trouver une carte du jour', type: 'guess', goal: 1, icon: '🔍' }
];
function oathsOfDay(day = today()) {
  const h = hash('oath:' + day);
  const pool = [...OATHS];
  const out = [];
  for (let i = 0; i < 3; i++) out.push(pool.splice((h >>> (i * 5)) % pool.length, 1)[0]);
  return out;
}
function oathOf(user) { const o = parseJson(user.HardOath, null); return o && o.day === today() ? o : null; }
function oathView(store, user) {
  const c = hardCfg(store);
  const o = oathOf(user);
  const x = o && OATHS.find((y) => y.key === o.key);
  return { stake: c.oathStake, mult: c.oathMult, offers: oathsOfDay().map((y) => ({ key: y.key, label: y.label, icon: y.icon, goal: y.goal })), current: o && x ? { key: o.key, label: x.label, icon: x.icon, goal: x.goal, progress: Math.min(x.goal, n(o.progress)), stake: n(o.stake), claimed: !!o.claimed } : null };
}
function oathTake(store, user, key) {
  if (oathOf(user)) return fail('already_done', 400, { oath: oathView(store, user) });
  if (!oathsOfDay().some((y) => y.key === key)) return fail('unknown_oath');
  const stake = hardCfg(store).oathStake;
  if (n(user.StardustCount) < stake) return fail('not_enough_dust');
  user = store.update('Users', user.id, { StardustCount: n(user.StardustCount) - stake, HardOath: JSON.stringify({ day: today(), key, stake, progress: 0 }) });
  return ok({ oath: oathView(store, user), newStardust: user.StardustCount });
}
function oathClaim(store, user) {
  const o = oathOf(user);
  const x = o && OATHS.find((y) => y.key === o.key);
  if (!o || !x) return fail('no_oath');
  if (o.claimed) return fail('already_claimed', 400, { oath: oathView(store, user) });
  if (n(o.progress) < x.goal) return fail('goal_not_reached', 400, { oath: oathView(store, user) });
  const gain = Math.round(n(o.stake) * hardCfg(store).oathMult);
  user = store.update('Users', user.id, { StardustCount: n(user.StardustCount) + gain, HardOath: JSON.stringify({ ...o, claimed: true }) });
  featBump(store, user.id, 'oath');
  return ok({ gain, oath: oathView(store, store.get('Users', user.id)), newStardust: user.StardustCount });
}
// Abonne du bus d'activite : le serment avance.
export function onEvents(store, events) {
  if (!ruleOn(store, 'hard.oath')) return [];
  const notices = [];
  for (const e of events) {
    const user = store.get('Users', e.userId);
    const o = user && oathOf(user);
    const x = o && OATHS.find((y) => y.key === o.key);
    if (!x || o.claimed || x.type !== e.type || n(o.progress) >= x.goal) continue;
    const progress = Math.min(x.goal, n(o.progress) + (n(e.n) || 1));
    store.update('Users', user.id, { HardOath: JSON.stringify({ ...o, progress }) });
    if (progress >= x.goal) notices.push({ userId: user.id, kind: 'oath', icon: '📜', label: `Serment tenu : ${x.label}. Viens récupérer ta mise !` });
  }
  return notices;
}

// ------------------------------------------------------------------ booster de braise
function emberPackView(store, user) { const c = hardCfg(store); return { stones: c.emberPackStones, edition: c.emberPackEdition, ember: n(user.EmberStones), boosters: n(user.BoosterCount) }; }
function emberPack(store, user) {
  const c = hardCfg(store);
  if (n(user.BoosterCount) < 1) return fail('not_enough_boosters');
  if (n(user.EmberStones) < c.emberPackStones) return fail('no_stone');
  const ranks = rarities(store);
  const rare = ranks.findIndex((r) => r.Key === 'rare');
  const pool = ranks.slice(Math.max(0, rare));
  if (!pool.length) return fail('no_card');
  user = store.update('Users', user.id, { BoosterCount: n(user.BoosterCount) - 1, EmberStones: n(user.EmberStones) - c.emberPackStones });
  const batch = `ember-${user.id}-${Date.now()}`;
  const cards = [];
  for (let i = 0; i < 3; i++) {
    const r = weightedRarity(pool);
    const card = cardOfRarity(store, r);
    if (!card) continue;
    const p = newPull(store, user.id, card, { BatchId: batch, ...(Math.random() < c.emberPackEdition ? { Edition: 'ember' } : {}) });
    cards.push(openedCard(store, card, r, p));
  }
  return ok({ cards, emberPack: emberPackView(store, store.get('Users', user.id)), newBoosterCount: user.BoosterCount });
}

// ------------------------------------------------------------------ heure de la ruee
export function rushHourOf(day = today()) { return 12 + (hash('rush:' + day) % 10); }
function rushView(store, user) {
  const h = rushHourOf(), now_h = hourNow();
  const r = parseJson(user.HardRush, null);
  const used = r && r.day === today() ? n(r.n) : 0;
  const c = hardCfg(store);
  return { hour: h, active: now_h === h, soon: now_h === h - 1, over: now_h > h, used, max: c.rushMax };
}

// ------------------------------------------------------------------ monstre des profondeurs
function monsterOf(user) { const m = parseJson(user.HardMonster, null); return m && m.day === today() ? m : { day: today(), state: 'idle' }; }
function monsterView(store, user) { const c = hardCfg(store); const m = monsterOf(user); return { state: m.state, dist: n(m.dist), tension: Math.round(n(m.tension)), escape: c.monsterEscape, worms: c.monsterWorms, have: n(user.Worms), last: m.last || null, best: n(parseJson(user.HardFeats, {}).monsterBest) }; }
function monster(store, user, action) {
  const c = hardCfg(store);
  const m = monsterOf(user);
  const save = (fields = {}) => store.update('Users', user.id, { HardMonster: JSON.stringify(m), ...fields });
  if (action === 'monster-start') {
    if (m.state !== 'idle') return fail('already_done', 400, { monster: monsterView(store, user) });
    if (n(user.Worms) < c.monsterWorms) return fail('not_enough_worms');
    Object.assign(m, { state: 'run', dist: c.monsterStart, tension: 10 });
    user = save({ Worms: n(user.Worms) - c.monsterWorms });
    return ok({ monster: monsterView(store, user) });
  }
  if (m.state !== 'run') return fail('no_run', 400, { monster: monsterView(store, user) });
  if (action === 'monster-reel') {
    m.dist -= 1;
    m.tension += between(18, 40);
    if (m.tension >= 100) { m.state = 'lost'; m.last = { text: 'La ligne a cassé ! Le monstre repart dans les profondeurs.' }; return ok({ snapped: true, monster: monsterView(store, save()) }); }
    if (m.dist <= 0) {
      const kg = between(60, 320);
      const booster = Math.random() < c.monsterBoosterChance ? 1 : 0;
      m.state = 'won';
      m.last = { kg, dust: c.monsterDust, booster, ember: 1 };
      const f = parseJson(user.HardFeats, {});
      f.monster = n(f.monster) + 1; f.monsterBest = Math.max(n(f.monsterBest), kg);
      user = save({ StardustCount: n(user.StardustCount) + c.monsterDust, BoosterCount: n(user.BoosterCount) + booster, EmberStones: n(user.EmberStones) + 1, HardFeats: JSON.stringify(f) });
      if (kg >= 250) addFeed(store, { userId: user.id, kind: 'hard', icon: '🐙', text: `a remonté un monstre des profondeurs de ${kg} kg !` });
      return ok({ caught: m.last, monster: monsterView(store, user), newStardust: user.StardustCount });
    }
    return ok({ monster: monsterView(store, save()) });
  }
  // monster-slack : on donne du mou, il peut reprendre de la ligne.
  m.tension = Math.max(0, m.tension - between(25, 50));
  if (Math.random() < 0.35) m.dist += 1;
  if (m.dist >= c.monsterEscape) { m.state = 'lost'; m.last = { text: 'Il a pris trop de ligne : le monstre s’est échappé.' }; return ok({ escaped: true, monster: monsterView(store, save()) }); }
  return ok({ monster: monsterView(store, save()) });
}

// ------------------------------------------------------------------ nuisibles du jardin
const pestHour = (user) => 9 + (hash(`pest:${user.id}:${today()}`) % 11);
const PESTS = [{ icon: '🐛', label: 'une chenille' }, { icon: '🐌', label: 'une limace géante' }, { icon: '🦗', label: 'une sauterelle' }, { icon: '🐀', label: 'un mulot' }];
function pestOf(user) { const p = parseJson(user.HardPest, null); return p && p.day === today() ? p : { day: today() }; }
const PEST_WINDOW = 2 * 3600;
const parisClock = (t) => new Date(t * 1000).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' });
// Inoffensive pour les absents (2026-12-01) : la bestiole n'arrive qu'a la
// premiere visite du joueur apres son heure ; les 2 h comptent de la. Un joueur
// qui ne passe pas de la journee ne la voit jamais et ne perd rien.
// Non ecrasee a temps : elle mange le garde-manger (a la visite suivante).
export function pestResolve(store, user) {
  if (!ruleOn(store, 'hard.pests')) return null;
  const p = pestOf(user);
  if (p.squashed || p.eaten) return null;
  if (!p.at) {
    if (hourNow() < pestHour(user)) return null;
    p.at = now();
    store.update('Users', user.id, { HardPest: JSON.stringify(p) });
    const beast = PESTS[hash(`pestk:${user.id}:${today()}`) % PESTS.length];
    return { icon: beast.icon, text: `Un nuisible vient d’arriver au jardin : écrase ${beast.label} avant ${parisClock(p.at + PEST_WINDOW)} !` };
  }
  if (now() < p.at + PEST_WINDOW) return null;
  const c = hardCfg(store);
  const pantry = pantryOf(user);
  const eat = {};
  for (const k of ['veg', 'herb', 'berry', 'fruit']) { const x = Math.min(c.pestEat, n(pantry[k])); if (x) eat[k] = -x; }
  p.eaten = Object.fromEntries(Object.entries(eat).map(([k, v]) => [k, -v]));
  store.update('Users', user.id, { HardPest: JSON.stringify(p), ...pantryFields(user, eat) });
  const sum = Object.values(p.eaten).reduce((s, x) => s + x, 0);
  return { icon: '🐛', text: sum ? `Le nuisible du jardin n’a pas été écrasé à temps : ${sum} ingrédient${sum > 1 ? 's' : ''} mangé${sum > 1 ? 's' : ''}.` : 'Le nuisible est reparti du jardin… il n’a rien trouvé à manger.' };
}
function pestView(store, user) {
  const p = pestOf(user), h = pestHour(user);
  const beast = PESTS[hash(`pestk:${user.id}:${today()}`) % PESTS.length];
  const until = p.at ? p.at + PEST_WINDOW : 0;
  return { hour: h, until, untilLabel: until ? parisClock(until) : null, beast, here: !!p.at && !p.squashed && !p.eaten && now() < until, squashed: !!p.squashed, eaten: p.eaten || null, dust: hardCfg(store).pestDust };
}
function pestSquash(store, user) {
  const v = pestView(store, user);
  if (!v.here) return fail(v.squashed ? 'already_done' : 'no_pest', 400, { pests: v });
  const p = pestOf(user);
  p.squashed = true;
  const c = hardCfg(store);
  user = store.update('Users', user.id, { HardPest: JSON.stringify(p), StardustCount: n(user.StardustCount) + c.pestDust, ...pantryFields(user, { veg: 2, herb: 1 }) });
  featBump(store, user.id, 'pests');
  return ok({ pests: pestView(store, store.get('Users', user.id)), newStardust: user.StardustCount });
}

// ------------------------------------------------------------------ banquet et denrees perissables
const haveIng = (user, k) => (INGREDIENTS[k] && INGREDIENTS[k].field ? n(user[INGREDIENTS[k].field]) : n(pantryOf(user)[k]));
function banquetView(store, user) {
  const c = hardCfg(store);
  return { done: user.HardBanquetWeek === weekKey(), needs: Object.entries(c.banquet).map(([k, v]) => ({ key: k, n: v, have: haveIng(user, k), label: INGREDIENTS[k] ? INGREDIENTS[k].label : k, icon: INGREDIENTS[k] ? INGREDIENTS[k].icon : '' })), reward: c.banquetReward };
}
function banquetCook(store, user) {
  const v = banquetView(store, user);
  if (v.done) return fail('already_done', 400, { banquet: v });
  if (v.needs.some((x) => x.have < x.n)) return fail('missing_ingredients', 400, { banquet: v });
  const r = v.reward;
  user = store.update('Users', user.id, { ...pantryFields(user, Object.fromEntries(v.needs.map((x) => [x.key, -x.n]))), HardBanquetWeek: weekKey(), StardustCount: n(user.StardustCount) + n(r.dust), BoosterCount: n(user.BoosterCount) + n(r.boosters), EmberStones: n(user.EmberStones) + n(r.ember) });
  featBump(store, user.id, 'banquet');
  addFeed(store, { userId: user.id, kind: 'hard', icon: '🍗', text: 'a servi le banquet du survivant !' });
  return ok({ reward: r, banquet: banquetView(store, store.get('Users', user.id)), newStardust: user.StardustCount });
}
export function perishResolve(store, user) {
  if (!ruleOn(store, 'hard.perish') || user.HardPerishDay === today()) return null;
  const c = hardCfg(store);
  const pantry = pantryOf(user);
  const lost = {};
  for (const [k, v] of Object.entries(pantry)) if (v > c.perishCap) lost[k] = -Math.ceil((v - c.perishCap) * c.perishRate);
  store.update('Users', user.id, { HardPerishDay: today(), ...pantryFields(user, lost) });
  const sum = -Object.values(lost).reduce((s, x) => s + x, 0);
  return sum ? { icon: '🧂', text: `Denrées périssables : ${sum} ingrédient${sum > 1 ? 's' : ''} du garde-manger se sont abîmés (au-delà de ${c.perishCap} par sorte).` } : null;
}

// ------------------------------------------------------------------ arene des dinos
function arenaOf(user) { const a = parseJson(user.HardArena, null) || {}; return { day: a.day, done: a.day === today(), wins: n(a.wins), total: n(a.total), last: a.day === today() ? a.last || null : null }; }
const power = (m) => m.happy + m.alive * 5 + Math.random() * 40;
function arenaView(store, user) { const a = arenaOf(user); const m = dinoMood(user); return { ...a, alive: m.alive, happy: Math.round(m.happy), dust: hardCfg(store).arenaDust, loss: hardCfg(store).arenaLoss }; }
function arenaFight(store, user) {
  const a = arenaOf(user);
  if (a.done) return fail('already_done', 400, { arena: arenaView(store, user) });
  const me = dinoMood(user);
  if (!me.alive) return fail('no_dino');
  const foes = store.getAll('Users').filter((u) => u.id !== user.id && u.Pseudo && u.Dinos).map((u) => ({ u, m: dinoMood(u) })).filter((x) => x.m.alive);
  if (!foes.length) return fail('no_opponent');
  const foe = rnd(foes);
  const c = hardCfg(store);
  const win = power(me) >= power(foe.m);
  const fields = {};
  if (win) { fields.StardustCount = n(user.StardustCount) + c.arenaDust; fields.EmberStones = n(user.EmberStones) + 1; }
  else fields.StardustCount = Math.max(0, n(user.StardustCount) - c.arenaLoss);
  const last = { win, foe: foe.u.Pseudo, text: win ? `Tes dinos ont terrassé l’enclos de ${foe.u.Pseudo} ! +${c.arenaDust} ✨ et une pierre de braise.` : `L’enclos de ${foe.u.Pseudo} était plus coriace. Frais de soins : -${c.arenaLoss} ✨.` };
  user = store.update('Users', user.id, { ...fields, HardArena: JSON.stringify({ day: today(), wins: a.wins + (win ? 1 : 0), total: a.total + 1, last }) });
  if (win) featBump(store, user.id, 'arena');
  inbox(store, foe.u.id, '🏟️', win ? `${user.Pseudo} a défié tes dinos à l’arène… et gagné.` : `${user.Pseudo} a défié tes dinos à l’arène : ils ont tenu bon !`);
  return ok({ fight: last, arena: arenaView(store, store.get('Users', user.id)), newStardust: user.StardustCount });
}

// ------------------------------------------------------------------ sarcophage maudit
function sarcoView(store, user) { return { done: user.HardSarcoDay === today(), keys: n(user.KeyCount), chance: Math.round(hardCfg(store).sarcoTreasure * 100) }; }
function sarcoOpen(store, user) {
  if (user.HardSarcoDay === today()) return fail('already_done', 400, { sarcophagus: sarcoView(store, user) });
  if (n(user.KeyCount) < 1) return fail('no_key');
  const c = hardCfg(store);
  const fields = { KeyCount: n(user.KeyCount) - 1, HardSarcoDay: today() };
  if (Math.random() < c.sarcoTreasure) {
    const dust = between(80, 200);
    const pool = MINERALS.filter((m) => m.tier >= 2 && m.tier <= 4);
    const m = pool.length ? rnd(pool) : null;
    const ember = Math.random() < 0.25 ? 1 : 0;
    fields.StardustCount = n(user.StardustCount) + dust;
    fields.EmberStones = n(user.EmberStones) + ember;
    if (m) { const mins = { ...mineralsOf(user) }; mins[m.key] = n(mins[m.key]) + 1; fields.Minerals = JSON.stringify(mins); }
    user = store.update('Users', user.id, fields);
    featBump(store, user.id, 'sarco');
    return ok({ treasure: { dust, mineral: m ? m.name : null, ember }, sarcophagus: sarcoView(store, user), newStardust: user.StardustCount });
  }
  // Malediction : un doublon libre maudit 48 h (purification sur la page Collection), sinon des poussieres.
  const mine = store.rowsBy('Pulls', 'User', user.id);
  const count = new Map();
  mine.forEach((p) => count.set(refId(p.Card), (count.get(refId(p.Card)) || 0) + 1));
  const pool = mine.filter((p) => count.get(refId(p.Card)) > 1 && freeCopy(p) && p.SerialNumber !== 1);
  user = store.update('Users', user.id, fields);
  if (pool.length) {
    const p = rnd(pool);
    store.update('Pulls', p.id, { CursedUntil: now() + 48 * 3600 });
    return ok({ curse: { card: pullView(store, store.get('Pulls', p.id)) }, sarcophagus: sarcoView(store, user) });
  }
  const loss = Math.min(n(user.StardustCount), 60);
  user = store.update('Users', user.id, { StardustCount: n(user.StardustCount) - loss });
  return ok({ curse: { dust: loss }, sarcophagus: sarcoView(store, user), newStardust: user.StardustCount });
}

// ------------------------------------------------------------------ fournaise
function furnaceOf(user) { const f = parseJson(user.HardFurnace, null); return f && f.day === today() ? n(f.n) : 0; }
function furnaceView(store, user) { const c = hardCfg(store); return { used: furnaceOf(user), max: c.furnacePerDay, chance: Math.round(c.furnaceChance * 100) }; }
function furnace(store, user, pullId) {
  const c = hardCfg(store);
  const used = furnaceOf(user);
  if (used >= c.furnacePerDay) return fail('already_done', 400, { furnace: furnaceView(store, user) });
  const p = spareCopy(store, user, pullId);
  if (!p) return fail('not_a_spare');
  const card = store.get('Cards', refId(p.Card));
  const ranks = rarities(store);
  const i = ranks.findIndex((r) => r.id === refId(card && card.Rarity));
  if (i < 0 || i >= ranks.length - 1) return fail('max_rarity');
  const lost = pullView(store, p);
  store.delete('Pulls', p.id);
  user = store.update('Users', user.id, { HardFurnace: JSON.stringify({ day: today(), n: used + 1 }) });
  if (Math.random() >= c.furnaceChance) return ok({ burnt: true, lost, furnace: furnaceView(store, user) });
  const next = cardOfRarity(store, ranks[i + 1]);
  if (!next) return ok({ burnt: true, lost, furnace: furnaceView(store, user) });
  const np = newPull(store, user.id, next, { BatchId: `furnace-${user.id}-${Date.now()}` });
  featBump(store, user.id, 'furnace');
  return ok({ forged: pullView(store, np), lost, furnace: furnaceView(store, user) });
}

// ------------------------------------------------------------------ trempe
function temperView(store, user) { const c = hardCfg(store); return { done: user.HardTemperDay === today(), cost: c.temperDust, chance: Math.round(c.temperChance * 100), canAfford: (Number(user.StardustCount) || 0) >= c.temperDust }; }
function temper(store, user, pullId) {
  const v = temperView(store, user);
  if (v.done) return fail('already_done', 400, { temper: v });
  const p = ownPull(store, user, pullId);
  if (!p) return fail('not_found');
  if (p.Tempered) return fail('already_tempered');
  if (n(user.StardustCount) < v.cost) return fail('not_enough_dust');
  user = store.update('Users', user.id, { StardustCount: n(user.StardustCount) - v.cost, HardTemperDay: today() });
  const q = Math.max(0, QUALITY.indexOf(p.Quality || 'damaged'));
  const from = QUALITY[q];
  if (Math.random() < hardCfg(store).temperChance) {
    store.update('Pulls', p.id, { Quality: QUALITY[Math.min(3, q + 1)], Tempered: true });
    featBump(store, user.id, 'temper');
    return ok({ tempered: true, from, to: QUALITY[Math.min(3, q + 1)], card: pullView(store, store.get('Pulls', p.id)), temper: temperView(store, user), newStardust: user.StardustCount });
  }
  store.update('Pulls', p.id, { Quality: QUALITY[Math.max(0, q - 1)] });
  return ok({ cracked: true, from, to: QUALITY[Math.max(0, q - 1)], card: pullView(store, store.get('Pulls', p.id)), temper: temperView(store, user), newStardust: user.StardustCount });
}

// ------------------------------------------------------------------ garde de nuit, nuit des voleurs, piege (larcin : modefun.js)
function guardOf(user) { const g = parseJson(user.HardGuard, null); return g && n(g.until) > now() ? g : null; }
function guardView(store, user) {
  const g = guardOf(user);
  const raw = parseJson(user.HardGuard, null);
  const pets = Object.keys(PETS).filter((k) => petAdopted(store, user, k)).map((k) => ({ pet: k, label: PETS[k].label, icon: PETS[k].icon, away: !!onMission(user, k) }));
  return { guard: g ? { pet: g.pet, label: PETS[g.pet] ? PETS[g.pet].label : g.pet, icon: PETS[g.pet] ? PETS[g.pet].icon : '🐾', until: n(g.until) } : null, usedToday: !!(raw && raw.day === today()), pets, malus: Math.round(hardCfg(store).guardMalus * 100) };
}
function guardSet(store, user, pet) {
  const v = guardView(store, user);
  if (v.usedToday) return fail('already_done', 400, { guard: v });
  const x = v.pets.find((p) => p.pet === pet);
  if (!x) return fail('unknown_pet');
  if (x.away) return fail('pet_away');
  user = store.update('Users', user.id, { HardGuard: JSON.stringify({ pet, day: today(), until: now() + 24 * 3600 }) });
  return ok({ guard: guardView(store, user) });
}
export const thiefNightNow = (store) => ruleOn(store, 'hard.thiefNight') && (hourNow() >= 22 || hourNow() < 6);
// Ecart de reussite du larcin contre cette victime (garde de nuit, nuit des voleurs).
export function theftModifier(store, victim) {
  let k = 0;
  if (ruleOn(store, 'hard.guard') && guardOf(victim)) k -= hardCfg(store).guardMalus;
  if (thiefNightNow(store)) k += hardCfg(store).nightBonus;
  return k;
}
// Piege arme : le larcin echoue, le voleur paie l'amende. Renvoie l'amende ou null.
export function theftTrap(store, thief, victim) {
  if (!ruleOn(store, 'hard.trap') || !(n(victim.HardTrapUntil) > now())) return null;
  const fine = Math.min(n(thief.StardustCount), hardCfg(store).trapFine);
  store.update('Users', thief.id, { StardustCount: n(thief.StardustCount) - fine });
  store.update('Users', victim.id, { HardTrapUntil: 0, StardustCount: n(store.get('Users', victim.id).StardustCount) + fine });
  inbox(store, victim.id, '🪤', `${thief.Pseudo} est tombé dans ton piège à voleur : +${fine} ✨ d’amende. Réarme-le !`);
  featBump(store, victim.id, 'trapped');
  addFeed(store, { userId: victim.id, kind: 'theft', icon: '🪤', text: `a pris ${thief.Pseudo} la main dans le sac !` });
  return { fine };
}
// Larcin reussi : la nuit paie un peu plus, la victime perd une vie.
export function theftDone(store, thief, victim) {
  let bonus = 0;
  if (thiefNightNow(store)) { bonus = hardCfg(store).nightDust; const u = store.get('Users', thief.id); store.update('Users', thief.id, { StardustCount: n(u.StardustCount) + bonus }); }
  loseLife(store, victim.id, 'carte volée');
  return bonus;
}
function trapView(store, user) { const c = hardCfg(store); return { until: n(user.HardTrapUntil) > now() ? n(user.HardTrapUntil) : 0, cost: c.trapEmber, days: c.trapDays, fine: c.trapFine, ember: n(user.EmberStones) }; }
function trapArm(store, user) {
  const v = trapView(store, user);
  if (v.until) return fail('already_armed', 400, { trap: v });
  if (v.ember < v.cost) return fail('no_stone', 400, { trap: v });
  user = store.update('Users', user.id, { EmberStones: v.ember - v.cost, HardTrapUntil: now() + v.days * 86400 });
  return ok({ trap: trapView(store, user) });
}

// ------------------------------------------------------------------ contrebandier
const SMUGGLER = [
  { key: 'boosters3', label: '3 jetons booster', give: { BoosterCount: 3 }, price: { StardustCount: 420 } },
  { key: 'keys2', label: '2 clés', give: { KeyCount: 2 }, price: { EmberStones: 1 } },
  { key: 'ember', label: '1 pierre de braise', give: { EmberStones: 1 }, price: { StardustCount: 350 } },
  { key: 'bait', label: '4 appâts dorés', give: { GoldBait: 4 }, price: { StardustCount: 220 } },
  { key: 'worms', label: '1 jeton booster', give: { BoosterCount: 1 }, price: { Worms: 30 } },
  { key: 'keys1', label: '1 clé', give: { KeyCount: 1 }, price: { StardustCount: 160 } }
];
const PRICE_LABEL = { StardustCount: '✨', EmberStones: '🔥', Worms: '🪱' };
function smugglerOffers(day = today()) { const h = hash('smuggler:' + day); const pool = [...SMUGGLER]; return [0, 1, 2].map((i) => pool.splice((h >>> (i * 6)) % pool.length, 1)[0]); }
function smugglerView(store, user) {
  const s = parseJson(user.HardSmuggler, null);
  const bought = s && s.day === today() ? s.bought || [] : [];
  return { risk: Math.round(hardCfg(store).smugglerRisk * 100), offers: smugglerOffers().map((o) => ({ key: o.key, label: o.label, price: Object.entries(o.price).map(([f, v]) => ({ n: v, icon: PRICE_LABEL[f] || f })), bought: bought.includes(o.key), afford: Object.entries(o.price).every(([f, v]) => n(user[f]) >= v) })) };
}
function smugglerBuy(store, user, key) {
  const o = smugglerOffers().find((x) => x.key === key);
  if (!o) return fail('unknown_offer');
  const s = parseJson(user.HardSmuggler, null);
  const bought = s && s.day === today() ? s.bought || [] : [];
  if (bought.includes(key)) return fail('already_done', 400, { smuggler: smugglerView(store, user) });
  if (Object.entries(o.price).some(([f, v]) => n(user[f]) < v)) return fail('cannot_afford');
  const fields = { HardSmuggler: JSON.stringify({ day: today(), bought: [...bought, key] }) };
  for (const [f, v] of Object.entries(o.price)) fields[f] = n(user[f]) - v;
  const seized = Math.random() < hardCfg(store).smugglerRisk;
  if (!seized) for (const [f, v] of Object.entries(o.give)) fields[f] = n(fields[f] ?? user[f]) + v;
  user = store.update('Users', user.id, fields);
  return ok({ seized, label: o.label, smuggler: smugglerView(store, user), newStardust: user.StardustCount, newBoosterCount: user.BoosterCount });
}

// ------------------------------------------------------------------ rempart commun
const RAMPART = 'hard-rampart';
function rampartSettle(store, r) {
  const total = Object.values(r.contrib || {}).reduce((s, x) => s + n(x.points), 0);
  const c = hardCfg(store);
  if (total >= r.goal) {
    for (const uid of Object.keys(r.contrib || {})) {
      const u = store.get('Users', Number(uid));
      if (!u) continue;
      store.update('Users', u.id, { BoosterCount: n(u.BoosterCount) + c.rampartBoosters, EmberStones: n(u.EmberStones) + 1 });
      inbox(store, u.id, '🏰', `Le rempart a tenu face à la horde ! +${c.rampartBoosters} jetons booster et une pierre de braise.`);
      featBump(store, u.id, 'rampart');
    }
    return;
  }
  const from = parisEpoch(r.week, 0);
  for (const u of store.getAll('Users').filter((x) => x.Pseudo && n(x.LastSeenAt) >= from)) {
    const mine = r.contrib && r.contrib[u.id];
    if (mine) {
      const back = Math.floor(n(mine.dust) * 0.25);
      if (back) store.update('Users', u.id, { StardustCount: n(u.StardustCount) + back });
      inbox(store, u.id, '🏰', `La horde a franchi le rempart… Pour ta défense, ${back} ✨ te sont rendues.`);
    } else {
      const loss = Math.min(c.rampartLossMax, Math.floor(n(u.StardustCount) * c.rampartLoss));
      if (loss) store.update('Users', u.id, { StardustCount: n(u.StardustCount) - loss });
      inbox(store, u.id, '🏰', `La horde a franchi le rempart et pillé le village : -${loss} ✨. Viens défendre la semaine prochaine !`);
    }
  }
}
function rampartState(store, create) {
  let r = appGet(store, RAMPART, null);
  const week = weekKey();
  if (r && r.week !== week && !r.settled) { rampartSettle(store, r); r = { ...r, settled: true }; appSet(store, RAMPART, r); }
  if (create && (!r || r.week !== week)) {
    const c = hardCfg(store);
    r = { week, goal: Math.max(c.rampartMin, c.rampartPerPlayer * activeUsers(store).length), contrib: {}, settled: false };
    appSet(store, RAMPART, r);
  }
  return r && r.week === week ? r : null;
}
function rampartView(store, user) {
  const r = rampartState(store, true);
  const total = Object.values(r.contrib).reduce((s, x) => s + n(x.points), 0);
  const top = Object.entries(r.contrib).map(([uid, x]) => ({ pseudo: (store.get('Users', Number(uid)) || {}).Pseudo || '?', points: n(x.points) })).sort((a, b) => b.points - a.points).slice(0, 5);
  return { goal: r.goal, total, mine: n(r.contrib[user.id] && r.contrib[user.id].points), defenders: Object.keys(r.contrib).length, top, attackAt: parisEpoch(r.week, 0) + 7 * 86400, emberPoints: hardCfg(store).rampartEmber, ember: n(user.EmberStones), dust: n(user.StardustCount), reward: hardCfg(store).rampartBoosters };
}
function rampartGive(store, user, dust, ember) {
  const r = rampartState(store, true);
  dust = Math.max(0, Math.floor(Number(dust) || 0)); ember = Math.max(0, Math.floor(Number(ember) || 0));
  if (!dust && !ember) return fail('invalid_amount');
  if (n(user.StardustCount) < dust) return fail('not_enough_dust');
  if (n(user.EmberStones) < ember) return fail('no_stone');
  const points = dust + ember * hardCfg(store).rampartEmber;
  const x = r.contrib[user.id] || { points: 0, dust: 0 };
  r.contrib[user.id] = { points: x.points + points, dust: x.dust + dust };
  appSet(store, RAMPART, r);
  user = store.update('Users', user.id, { StardustCount: n(user.StardustCount) - dust, EmberStones: n(user.EmberStones) - ember });
  return ok({ points, rampart: rampartView(store, user), newStardust: user.StardustCount });
}

// ------------------------------------------------------------------ dernier debout
const LAST = 'hard-last';
// Eliminations des jours passes (mercredi -> dimanche) : le plus petit score du jour sort.
function lastProcess(store, l) {
  let changed = false;
  for (let i = 2; i <= 6; i++) {
    const d = addDays(l.week, i);
    if (d >= today() || (l.done || []).includes(d)) continue;
    l.done = [...(l.done || []), d];
    changed = true;
    const alive = Object.entries(l.players).filter(([, p]) => !p.out).map(([uid, p]) => ({ uid: Number(uid), at: n(p.at) }));
    if (alive.length < 2) continue;
    const from = parisEpoch(d, 0), to = parisEpoch(addDays(d, 1), 0);
    const scored = alive.map((p) => ({ ...p, score: scoreBetween(store, p.uid, from, to) })).sort((a, b) => a.score - b.score || b.at - a.at);
    const out = scored[0];
    l.players[out.uid].out = d;
    inbox(store, out.uid, '👑', `Dernier debout : éliminé (${out.score} point${out.score > 1 ? 's' : ''} le ${d.split('-').reverse().slice(0, 2).join('/')}).`);
  }
  return changed;
}
function lastSettle(store, l) {
  lastProcess(store, l);
  const alive = Object.entries(l.players).filter(([, p]) => !p.out).map(([uid]) => Number(uid));
  const count = Object.keys(l.players).length;
  if (count < 2) { for (const uid of Object.keys(l.players)) { const u = store.get('Users', Number(uid)); if (u) store.update('Users', u.id, { StardustCount: n(u.StardustCount) + n(l.entry) }); inbox(store, Number(uid), '👑', 'Dernier debout : pas assez de participants, ta mise est rendue.'); } return; }
  const share = Math.floor(n(l.pot) / Math.max(1, alive.length));
  for (const uid of alive) {
    const u = store.get('Users', uid);
    if (!u) continue;
    store.update('Users', uid, { StardustCount: n(u.StardustCount) + share, EmberStones: n(u.EmberStones) + 1 });
    featBump(store, uid, 'survivor');
    inbox(store, uid, '👑', `Dernier debout : tu as tenu jusqu’au bout ! +${share} ✨ et une pierre de braise.`);
    if (alive.length === 1) { grantCosmetic(store, uid, 'title-dernier-debout', { type: 'title', label: 'Dernier debout' }); addFeed(store, { userId: uid, kind: 'hard', icon: '👑', text: 'est le dernier debout du tournoi de la semaine !' }); }
  }
}
function lastState(store, create) {
  let l = appGet(store, LAST, null);
  const week = weekKey();
  if (l && l.week !== week && !l.settled) { lastSettle(store, l); l = { ...l, settled: true }; appSet(store, LAST, l); }
  if (create && (!l || l.week !== week)) { l = { week, players: {}, done: [], pot: 0, entry: hardCfg(store).lastEntry, settled: false }; appSet(store, LAST, l); }
  if (l && l.week === week && lastProcess(store, l)) appSet(store, LAST, l);
  return l && l.week === week ? l : null;
}
function lastView(store, user) {
  const l = lastState(store, true);
  const open = today() < addDays(l.week, 2);
  const players = Object.entries(l.players).map(([uid, p]) => ({ pseudo: (store.get('Users', Number(uid)) || {}).Pseudo || '?', out: p.out || null, me: Number(uid) === user.id }));
  const from = parisEpoch(today(), 0);
  return { open, entry: l.entry, pot: l.pot, joined: !!l.players[user.id], out: l.players[user.id] ? l.players[user.id].out || null : null, players, alive: players.filter((p) => !p.out).length, closesAt: parisEpoch(addDays(l.week, 2), 0), endsAt: parisEpoch(l.week, 0) + 7 * 86400, todayScore: l.players[user.id] ? scoreBetween(store, user.id, from, from + 86400) : 0, eliminating: !open };
}
function lastJoin(store, user) {
  const l = lastState(store, true);
  if (today() >= addDays(l.week, 2)) return fail('registration_closed');
  if (l.players[user.id]) return fail('already_joined');
  if (n(user.StardustCount) < l.entry) return fail('not_enough_dust');
  l.players[user.id] = { at: now(), out: null };
  l.pot = n(l.pot) + Math.round(l.entry * 1.5);
  appSet(store, LAST, l);
  user = store.update('Users', user.id, { StardustCount: n(user.StardustCount) - l.entry });
  return ok({ last: lastView(store, user), newStardust: user.StardustCount });
}

// ------------------------------------------------------------------ crochets
export function afterWorkflow({ store, path, request, response }) {
  const json = response && response.json;
  if (!json || typeof json !== 'object' || Array.isArray(json)) return;
  const body = request.body || {};
  const userId = Number(body.userId || (request.query || {}).userId);
  let user = userId ? store.get('Users', userId) : null;
  if (!user) return;
  if (path === 'open-pack' && !body.dryRun && Array.isArray(json.cards) && json.batchId) {
    // Heure de la ruee : une carte de plus par booster (meme rarete qu'une carte du booster).
    if (!ruleOn(store, 'hard.rush') || hourNow() !== rushHourOf()) return;
    const c = hardCfg(store);
    const r = parseJson(user.HardRush, null);
    let used = r && r.day === today() ? n(r.n) : 0;
    const packs = Math.max(1, Math.round(json.cards.length / 5));
    const add = [];
    for (let i = 0; i < packs && used < c.rushMax; i++) {
      const base = rnd(json.cards);
      const bc = base && store.get('Cards', base.cardId);
      const rarity = bc && store.get('Rarities', refId(bc.Rarity));
      if (!rarity || rarity.Key === 'unique') continue;
      const card = cardOfRarity(store, rarity);
      if (!card) continue;
      const p = newPull(store, user.id, card, { BatchId: json.batchId });
      add.push({ ...openedCard(store, card, rarity, p), rush: true });
      used += 1;
    }
    if (!add.length) return;
    store.update('Users', user.id, { HardRush: JSON.stringify({ day: today(), n: used }) });
    json.cards.push(...add);
    json.modeXNotes = [...(json.modeXNotes || []), { icon: '⏱️', text: `Heure de la ruée : ${add.length} carte${add.length > 1 ? 's' : ''} en plus !` }];
    return;
  }
  if (path === 'booster-status') {
    const notes = [];
    for (const f of [livesSettle, pestResolve, perishResolve]) { const x = f(store, store.get('Users', user.id)); if (x) notes.push(x); }
    try { rampartState(store, false); lastState(store, false); } catch (e) { /* sans consequence */ }
    if (notes.length) json.modeNotes = [...(json.modeNotes || []), ...notes];
  }
}

// ================================================================== route
function status(store, user) {
  const on = (k) => ruleOn(store, k);
  const out = { mode: modeKeyOf(store), ember: n(user.EmberStones) };
  const notes = [];
  for (const f of [livesSettle, pestResolve, perishResolve]) { const x = f(store, user); if (x) { notes.push(x); user = store.get('Users', user.id); } }
  if (notes.length) out.notes = notes;
  if (on('hard.lives')) { if (!livesRaw(user) || livesRaw(user).session !== sessionOf(store)) user = store.update('Users', user.id, { HardLives: JSON.stringify(livesOf(store, user)) }); out.lives = livesView(store, user); }
  if (on('hard.oath')) out.oath = oathView(store, user);
  if (on('hard.emberPack')) out.emberPack = emberPackView(store, user);
  if (on('hard.rush')) out.rush = rushView(store, user);
  if (on('hard.monster')) out.monster = monsterView(store, user);
  if (on('hard.pests')) out.pests = pestView(store, user);
  if (on('hard.banquet')) out.banquet = banquetView(store, user);
  if (on('hard.perish')) { const c = hardCfg(store); out.perish = { cap: c.perishCap, rate: Math.round(c.perishRate * 100) }; }
  if (on('hard.arena')) out.arena = arenaView(store, user);
  if (on('hard.sarcophagus')) out.sarcophagus = sarcoView(store, user);
  if (on('hard.ashTrail')) out.ashTrail = true;
  if (on('hard.furnace')) out.furnace = furnaceView(store, user);
  if (on('hard.temper')) out.temper = temperView(store, user);
  if (on('hard.guard')) out.guard = guardView(store, user);
  if (on('hard.smuggler')) out.smuggler = smugglerView(store, user);
  if (on('hard.rampart')) out.rampart = rampartView(store, user);
  if (on('hard.lastStanding')) out.last = lastView(store, user);
  if (on('hard.scars') || parseJson(user.HardFeats, null)) out.scars = scarsView(store, user);
  if (on('hard.thiefNight')) out.thiefNight = { active: thiefNightNow(store), bonus: Math.round(hardCfg(store).nightBonus * 100), dust: hardCfg(store).nightDust };
  if (on('hard.trap')) out.trap = trapView(store, user);
  return out;
}

const RULE_OF = {
  'lives-heal': 'hard.lives', 'oath-take': 'hard.oath', 'oath-claim': 'hard.oath', 'ember-pack': 'hard.emberPack',
  'monster-start': 'hard.monster', 'monster-reel': 'hard.monster', 'monster-slack': 'hard.monster', 'pest-squash': 'hard.pests',
  'banquet-cook': 'hard.banquet', 'arena-fight': 'hard.arena', 'sarco-open': 'hard.sarcophagus', 'furnace': 'hard.furnace', 'temper': 'hard.temper',
  'guard-set': 'hard.guard', 'smuggler-buy': 'hard.smuggler', 'rampart-give': 'hard.rampart', 'last-join': 'hard.lastStanding', 'scars-claim': 'hard.scars', 'trap-arm': 'hard.trap'
};
function handle({ store, body }) {
  const user = userById(store, body.userId);
  if (!user) return fail('unknown_user', 404);
  const action = body.action || 'status';
  if (action === 'status') return ok(status(store, user));
  const rule = RULE_OF[action];
  if (!rule) return fail('unknown_action');
  // Les titres du carnet se recuperent aussi apres le Hard.
  if (!ruleOn(store, rule) && action !== 'scars-claim') return fail('wrong_mode', 400, { rule });
  switch (action) {
    case 'lives-heal': return livesHeal(store, user);
    case 'oath-take': return oathTake(store, user, String(body.key || ''));
    case 'oath-claim': return oathClaim(store, user);
    case 'ember-pack': return emberPack(store, user);
    case 'monster-start': case 'monster-reel': case 'monster-slack': return monster(store, user, action);
    case 'pest-squash': return pestSquash(store, user);
    case 'banquet-cook': return banquetCook(store, user);
    case 'arena-fight': return arenaFight(store, user);
    case 'sarco-open': return sarcoOpen(store, user);
    case 'furnace': return furnace(store, user, body.pullId);
    case 'temper': return temper(store, user, body.pullId);
    case 'guard-set': return guardSet(store, user, String(body.pet || ''));
    case 'smuggler-buy': return smugglerBuy(store, user, String(body.key || ''));
    case 'rampart-give': return rampartGive(store, user, body.dust, body.ember);
    case 'last-join': return lastJoin(store, user);
    case 'scars-claim': return scarsClaim(store, user, body.i);
    case 'trap-arm': return trapArm(store, user);
    default: return fail('unknown_action');
  }
}

export const routes = { 'POST hard-plus': handle };

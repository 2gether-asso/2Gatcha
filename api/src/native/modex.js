// Exclusivites des modes Hard et Chaos (2026-11-29) : 10 par mode, chacune
// une regle de moderules.js (interrupteur dans Admin > Difficultes), pour le
// prochain changement mensuel (le mode gagnant les active, l'autre dort).
//
// HARD (le risque, la survie, la rivalite)
//  hard.descent   Descente sans retour : une fouille par jour, chaque palier
//                 plus bas grossit le butin, un eboulement fait tout perdre.
//  hard.mercenary Contrats de mercenaire : missions de 12 h des compagnons,
//                 butin x2, une pierre de braise, risque de blessure (companions.js).
//  hard.wager     Pari du survivant : miser 1 a HardWagerMax boosters sur son
//                 assiduite (un booster ouvert chaque jour) ; double si tenu.
//  hard.auction   Enchere a l'aveugle : une carte Braise arc-en-ciel parfaite
//                 par semaine, mises cachees en poussieres.
//  hard.raids     Raids sur l'enclos : un raptor attaque une fois par jour ;
//                 des dinos heureux et une mangeoire pleine le repoussent.
//  hard.rations   Rations de survie : protegent 24 h de l'usure et des
//                 maledictions (Users.HardShieldUntil ; le parapluie de la boutique ne protege que de l'usure).
//  hard.duel      Duel de la semaine : un adversaire de niveau proche, score =
//                 cartes obtenues dans la semaine (points selon la rarete).
//  hard.amulet    Amulette de braise : les pierres de braise s'y sertissent
//                 (5 au plus) ; chaque pierre = +1 % qu'une carte normale
//                 sorte en Holo, pour toujours (meme apres le Hard).
//  hard.track     Piste Survivant : 10 defis de la periode, recompenses.
//  hard.wanted    Avis de recherche : le 1er du classement Hard est recherche
//                 (+15 % au larcin contre lui, modefun.js) ; s'il tient la
//                 semaine sans etre vole : titre « Intouchable ».
// CHAOS (l'absurde, le collectif, les surprises)
//  chaos.swap          Roulette d'echange : un doublon mis en jeu, echange
//                      contre celui d'un autre joueur au hasard.
//  chaos.upsideDown    Monde a l'envers : un booster rare a ses raretes
//                      inversees (plafonnees a Legendaire).
//  chaos.jobSwap       Metiers echanges : deux compagnons echangent leur
//                      travail du jour ; trouvailles du lieu de l'autre.
//  chaos.chimera       Fusion chimere : deux doublons -> une chimere de galerie.
//  chaos.mutantEggs    Oeufs mutants : pondus pendant le Chaos, ils donnent des
//                      dinos glitches (dino.js).
//  chaos.absurdCooking Cuisine absurde : une marmite inconnue peut donner un
//                      Plat glitche, bonus fort au hasard (cooking.js).
//  chaos.clock         Horloge detraquee : chaque heure, le jardin et les oeufs
//                      vont x0,5, x1 ou x1,5 (garden.js, dino.js).
//  chaos.ghostCard     Carte fantome collective : une carte se devoile a mesure
//                      que le serveur ouvre des boosters ; tous les participants l'ont.
//  chaos.trap404       Page 404 piegee + code corrompu du jour dans le fil d'actu.
//  chaos.mutationVote  Mutation votee : la carte elue sort en edition Glitch le lendemain.
//   POST /webhook/mode-x { userId, action, ... } (status + une action par exclusivite)

import { refId, now, ok, fail, userById, parisDay, parseJson, cardSummary, firstAttachment, nextSerial, hash } from './common.js';
import { setting } from './settings.js';
import { ruleOn, modeKeyOf } from './moderules.js';
import { lastPreset } from './presets.js';
import { weekKey } from './levels.js';
import { parisEpoch } from './daily.js';
import { grantCosmetic } from './cosmetics.js';
import { addFeed } from './feed.js';
import { inbox } from './modefun.js';
import { MINERALS, mineralsOf } from './digdepth.js';
import { pantryFields, pantryOf } from './cooking.js';
import { rollFinds, PLACES } from './walk.js';
import { PETS } from './pets.js';
import { petAdopted } from './starter.js';
import { onMission } from './companion-core.js';
import { companionEvent } from './companions.js';
import { dinoMood } from './dino.js';
import { loseLife } from './hardplus.js';

export const schema = {
  Users: {
    HardDescent: { type: 'Text' }, HardWager: { type: 'Text' }, HardRaid: { type: 'Text' }, HardRationDay: { type: 'Text' },
    HardDuelWins: { type: 'Numeric' }, HardShieldUntil: { type: 'Numeric' }, EmberStones: { type: 'Numeric' }, EmberAmulet: { type: 'Numeric' }, HardTrack: { type: 'Text' },
    ChaosSwapDay: { type: 'Text' }, ChaosJobDay: { type: 'Text' }, Chimeras: { type: 'Text' }, ChaosTrap: { type: 'Text' }
  }
};

// ------------------------------------------------------------------ outils
const n = (v) => Number(v) || 0;
const today = () => parisDay(0);
const rnd = (list) => list[Math.floor(Math.random() * list.length)];
function appGet(store, key, def) { const r = store.tables.has('AppSettings') ? store.getAll('AppSettings').find((x) => x.Key === key) : null; return r ? parseJson(r.Value, def) : def; }
function appSet(store, key, value) {
  const r = store.getAll('AppSettings').find((x) => x.Key === key);
  if (r) store.update('AppSettings', r.id, { Value: JSON.stringify(value) }); else store.create('AppSettings', { Key: key, Value: JSON.stringify(value) });
}
// Periode du mode (debut = derniere application du preset), comme modefun.js.
function sessionOf(store, mode) { const last = lastPreset(store); return last && last.key === mode ? n(last.at) || 1 : 1; }
const weekStart = () => parisEpoch(weekKey(), 0);
const rarities = (store) => store.getAll('Rarities').filter((r) => r.Key !== 'unique' && n(r.Weight) > 0).sort((a, b) => n(a.SortOrder) - n(b.SortOrder));
const rarityOf = (store, card) => (card ? store.get('Rarities', refId(card.Rarity)) : null);
const playable = (store) => store.getAll('Cards').filter((c) => c.Active !== false && !c.IsPromo);
const rarityView = (r) => (r ? { id: r.id, name: r.Name, key: r.Key, colorHex: r.ColorHex, sortOrder: r.SortOrder || 0 } : null);
function cardsFrom(store, minKey) {
  const min = store.getAll('Rarities').find((r) => r.Key === minKey);
  return playable(store).filter((c) => { const r = rarityOf(store, c); return r && r.Key !== 'unique' && n(r.SortOrder) >= n(min && min.SortOrder); });
}
const pickBy = (list, seed) => (list.length ? list[hash(seed) % list.length] : null);
const cardLite = (store, id) => { const c = store.get('Cards', Number(id)); return c ? cardSummary(store, c) : null; };
// Exemplaire « libre » : ni edition, ni coffre, ni assure, ni etoile, ni instable.
const freeCopy = (p) => p && !p.Edition && !p.InVault && !p.VaultLocked && !p.Insured && !p.Starred && !p.Unstable && !n(p.CursedUntil);
const copiesOf = (store, userId, cardId) => store.rowsBy('Pulls', 'User', userId).filter((p) => refId(p.Card) === cardId);
const ownPull = (store, user, id) => { const p = store.get('Pulls', Number(id)); return p && refId(p.User) === user.id ? p : null; };
// Doublon echangeable / fusionnable : libre, et le joueur garde au moins un autre exemplaire.
const spareCopy = (store, user, id) => { const p = ownPull(store, user, id); return p && freeCopy(p) && copiesOf(store, user.id, refId(p.Card)).length >= 2 ? p : null; };
function pullCard(store, p) { const c = store.get('Cards', refId(p.Card)); return c ? { ...cardSummary(store, c), pullId: p.id, serialNumber: p.SerialNumber, finish: p.Finish || 'normal', quality: p.Quality || 'good', edition: p.Edition || null } : null; }
function newPull(store, userId, card, extra = {}) {
  const serial = nextSerial(store, card.id);
  const p = store.create('Pulls', { User: userId, Card: card.id, SerialNumber: serial, Finish: 'normal', Quality: 'good', ObtainedAt: now(), ...extra });
  if ('FirstObtainedBy' in card && !refId(card.FirstObtainedBy)) store.update('Cards', card.id, { FirstObtainedBy: userId });
  return p;
}
const isFav = (place, pet) => place.fav === pet || (place.also || []).includes(pet);
const favPlace = (pet) => PLACES.find((p) => !p.night && !p.rule && isFav(p, pet)) || PLACES.find((p) => !p.night && !p.rule);

// ================================================================== HARD
// ------------------------------------------------------------------ piste Survivant (compteurs partages)
const TRACK = [
  { key: 'depth6', label: 'Descendre au palier 6', c: 'depth', goal: 6, reward: { dust: 150 } },
  { key: 'open30', label: 'Ouvrir 30 boosters', c: 'opened', goal: 30, reward: { dust: 200 } },
  { key: 'raid2', label: 'Repousser 2 raids', c: 'raidWins', goal: 2, reward: { ember: 1 } },
  { key: 'ration2', label: 'Préparer 2 rations', c: 'rations', goal: 2, reward: { dust: 150 } },
  { key: 'duel1', label: 'Gagner un duel', c: 'duelWins', goal: 1, reward: { boosters: 1 } },
  { key: 'bid1', label: 'Miser à l’enchère', c: 'bids', goal: 1, reward: { dust: 100 } },
  { key: 'merc1', label: 'Ramener un mercenaire', c: 'merc', goal: 1, reward: { ember: 1 } },
  { key: 'depth10', label: 'Descendre au palier 10', c: 'depth', goal: 10, reward: { boosters: 2 } },
  { key: 'amulet2', label: 'Sertir 2 pierres de braise', c: 'amulet', goal: 2, reward: { dust: 300 } },
  { key: 'open100', label: 'Ouvrir 100 boosters', c: 'opened', goal: 100, reward: { boosters: 3, title: true } }
];
function trackOf(store, user) {
  const s = sessionOf(store, 'hard');
  const t = parseJson(user.HardTrack, null);
  return t && t.session === s ? t : { session: s, c: {}, claimed: [] };
}
// Compteur de la piste : add (somme) ou max (record), seulement pendant le Hard.
export function trackBump(store, userId, key, value, mode = 'add') {
  if (!ruleOn(store, 'hard.track')) return;
  const user = store.get('Users', userId);
  if (!user) return;
  const t = trackOf(store, user);
  t.c[key] = mode === 'max' ? Math.max(n(t.c[key]), value) : n(t.c[key]) + value;
  store.update('Users', userId, { HardTrack: JSON.stringify(t) });
}
function trackView(store, user) {
  const t = trackOf(store, user);
  return TRACK.map((x, i) => ({ i, label: x.label, goal: x.goal, progress: Math.min(x.goal, n(t.c[x.c])), claimed: t.claimed.includes(i), reward: x.reward }));
}
function grantReward(store, user, r, fields = {}) {
  if (r.dust) fields.StardustCount = n(fields.StardustCount ?? user.StardustCount) + r.dust;
  if (r.boosters) fields.BoosterCount = n(fields.BoosterCount ?? user.BoosterCount) + r.boosters;
  if (r.ember) fields.EmberStones = n(fields.EmberStones ?? user.EmberStones) + r.ember;
  return fields;
}
function trackClaim(store, user, i) {
  const x = TRACK[Number(i)];
  if (!x) return fail('unknown_step');
  const t = trackOf(store, user);
  if (t.claimed.includes(Number(i))) return fail('already_claimed', 400, { track: trackView(store, user) });
  if (n(t.c[x.c]) < x.goal) return fail('goal_not_reached', 400, { track: trackView(store, user) });
  t.claimed.push(Number(i));
  const fields = grantReward(store, user, x.reward, { HardTrack: JSON.stringify(t) });
  user = store.update('Users', user.id, fields);
  if (x.reward.title) {
    grantCosmetic(store, user.id, 'title-survivant-braise', { type: 'title', label: 'Survivant de braise' });
    grantCosmetic(store, user.id, 'frame-braise', { type: 'frame', label: 'Cadre de braise' });
  }
  return ok({ claimed: x.reward, track: trackView(store, user), newStardust: user.StardustCount });
}

// ------------------------------------------------------------------ descente sans retour
function descentOf(user) {
  const d = parseJson(user.HardDescent, null) || {};
  const day = today();
  const fresh = d.day !== day;
  return { day, depth: fresh ? 0 : n(d.depth), pot: fresh ? { dust: 0, minerals: {}, boosters: 0, ember: 0 } : d.pot || { dust: 0, minerals: {}, boosters: 0, ember: 0 }, state: fresh ? 'idle' : d.state || 'idle', best: n(d.best), week: d.week === weekKey() ? n(d.weekBest) : 0, last: fresh ? null : d.last || null };
}
const descentRisk = (store, depth) => Math.min(0.9, (setting(store, 'HardDescentRisk') + setting(store, 'HardDescentRiskStep') * depth) / 100);
function descentSave(store, user, d) {
  return store.update('Users', user.id, { HardDescent: JSON.stringify({ day: d.day, depth: d.depth, pot: d.pot, state: d.state, best: d.best, week: weekKey(), weekBest: d.week, last: d.last }) });
}
function descentView(store, user) {
  const d = descentOf(user);
  const board = store.getAll('Users').map((u) => { const x = parseJson(u.HardDescent, null); return x && x.week === weekKey() && n(x.weekBest) > 0 ? { pseudo: u.Pseudo, depth: n(x.weekBest) } : null; }).filter(Boolean).sort((a, b) => b.depth - a.depth).slice(0, 5);
  const mins = Object.entries(d.pot.minerals || {}).map(([k, v]) => { const m = MINERALS.find((x) => x.key === k); return { key: k, name: m ? m.name : k, n: v }; });
  return { state: d.state, depth: d.depth, risk: Math.round(descentRisk(store, d.depth) * 100), pot: { ...d.pot, minerals: mins }, best: d.best, weekBest: d.week, board, last: d.last };
}
function descent(store, user, action) {
  const d = descentOf(user);
  if (action === 'descent-start') {
    if (d.state !== 'idle') return fail('already_done', 400, { descent: descentView(store, user) });
    d.state = 'run';
    return ok({ descent: descentView(store, descentSave(store, user, d)) });
  }
  if (d.state !== 'run') return fail('no_run', 400, { descent: descentView(store, user) });
  if (action === 'descent-dig') {
    if (Math.random() < descentRisk(store, d.depth)) {
      d.state = 'done';
      d.last = { collapsed: true, depth: d.depth };
      d.pot = { dust: 0, minerals: {}, boosters: 0, ember: 0 };
      user = descentSave(store, user, d);
      loseLife(store, user.id, 'éboulement');
      return ok({ collapsed: true, descent: descentView(store, store.get('Users', user.id)) });
    }
    d.depth += 1;
    d.pot.dust += setting(store, 'HardDescentDust') * d.depth;
    if (d.depth >= 4 && Math.random() < 0.5) {
      const tier = Math.min(5, 1 + Math.floor(d.depth / 3));
      const pool = MINERALS.filter((m) => m.tier === tier);
      const m = pool.length ? rnd(pool) : null;
      if (m) d.pot.minerals[m.key] = n(d.pot.minerals[m.key]) + 1;
    }
    if (d.depth === 8 || d.depth === 12 || (d.depth > 12 && d.depth % 3 === 0)) d.pot.boosters += 1;
    if (d.depth === 6) d.pot.ember += 1;
    return ok({ dug: d.depth, descent: descentView(store, descentSave(store, user, d)) });
  }
  // descent-up : on encaisse.
  const mins = { ...mineralsOf(user) };
  for (const [k, v] of Object.entries(d.pot.minerals || {})) mins[k] = n(mins[k]) + v;
  const got = { ...d.pot };
  d.state = 'done';
  d.best = Math.max(d.best, d.depth);
  d.week = Math.max(d.week, d.depth);
  d.last = { collapsed: false, depth: d.depth, pot: got };
  d.pot = { dust: 0, minerals: {}, boosters: 0, ember: 0 };
  descentSave(store, user, d);
  user = store.update('Users', user.id, { StardustCount: n(user.StardustCount) + got.dust, BoosterCount: n(user.BoosterCount) + got.boosters, EmberStones: n(user.EmberStones) + got.ember, Minerals: JSON.stringify(mins) });
  trackBump(store, user.id, 'depth', d.depth, 'max');
  if (d.depth >= 10) addFeed(store, { userId: user.id, kind: 'hard', icon: '⛏️', text: `est remonté vivant du palier ${d.depth} de la descente sans retour !` });
  return ok({ cashed: got, descent: descentView(store, store.get('Users', user.id)), newStardust: user.StardustCount });
}

// ------------------------------------------------------------------ pari du survivant
function wagerOf(store, user) {
  const w = parseJson(user.HardWager, null);
  return w && w.session === sessionOf(store, 'hard') ? w : w && !w.paid && !w.busted ? w : null;
}
function daysBetween(from, to) { const out = []; let t = Date.parse(from + 'T12:00:00Z'); const end = Date.parse(to + 'T12:00:00Z'); while (t <= end) { out.push(new Date(t).toISOString().slice(0, 10)); t += 86400000; } return out; }
const yesterday = () => new Date(Date.parse(today() + 'T12:00:00Z') - 86400000).toISOString().slice(0, 10);
// Verifie le pari : jour manque = perdu ; fin du Hard = paye.
export function wagerSettle(store, user) {
  const w = parseJson(user.HardWager, null);
  if (!w || w.paid || w.busted) return null;
  const on = ruleOn(store, 'hard.wager') && w.session === sessionOf(store, 'hard');
  const last = on ? yesterday() : (() => { const lp = lastPreset(store); return lp && n(lp.at) ? new Date(n(lp.at) * 1000 - 86400000).toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' }) : yesterday(); })();
  const missing = last >= w.from ? daysBetween(w.from, last).filter((d) => !(w.days || []).includes(d)) : [];
  if (missing.length) {
    store.update('Users', user.id, { HardWager: JSON.stringify({ ...w, busted: true }) });
    return { icon: '🎲', text: `Pari du survivant perdu : aucun booster ouvert le ${missing[0].split('-').reverse().join('/')}. Mise de ${w.stake} booster${w.stake > 1 ? 's' : ''} perdue.` };
  }
  if (!on) {
    store.update('Users', user.id, { HardWager: JSON.stringify({ ...w, paid: true }), BoosterCount: n(user.BoosterCount) + w.stake * 2 });
    return { icon: '🎲', text: `Pari du survivant tenu : +${w.stake * 2} jetons booster !` };
  }
  return null;
}
function wagerView(store, user) {
  const w = wagerOf(store, user);
  const s = sessionOf(store, 'hard');
  return { max: setting(store, 'HardWagerMax'), canPledge: !w && s > 1 && now() - s < 72 * 3600, deadline: s + 72 * 3600, wager: w ? { stake: w.stake, from: w.from, days: (w.days || []).length, busted: !!w.busted, paid: !!w.paid, openedToday: (w.days || []).includes(today()) } : null };
}
function wagerPledge(store, user, stake) {
  const v = wagerView(store, user);
  if (!v.canPledge) return fail('cannot_pledge', 400, { wager: v });
  stake = Math.floor(Number(stake));
  if (!(stake >= 1 && stake <= v.max)) return fail('invalid_stake');
  if (n(user.BoosterCount) < stake) return fail('not_enough_boosters');
  user = store.update('Users', user.id, { BoosterCount: n(user.BoosterCount) - stake, HardWager: JSON.stringify({ session: sessionOf(store, 'hard'), stake, from: today(), days: [] }) });
  return ok({ wager: wagerView(store, user), newBoosterCount: user.BoosterCount });
}

// ------------------------------------------------------------------ enchere a l'aveugle
const AUCTION = 'hard-auction';
function auctionSettle(store, a) {
  const bids = Object.entries(a.bids || {}).map(([uid, x]) => ({ uid: Number(uid), amount: n(x.amount), at: n(x.at) })).sort((p, q) => q.amount - p.amount || p.at - q.at);
  const card = store.get('Cards', a.cardId);
  const win = bids[0];
  if (win && card) {
    newPull(store, win.uid, card, { Finish: 'rainbow', Quality: 'mint', Edition: 'ember', BatchId: `auction-${a.week}` });
    inbox(store, win.uid, '🔨', `Enchère à l’aveugle remportée pour ${win.amount} ✨ : ${card.Name} en Braise arc-en-ciel est dans ta collection !`);
    addFeed(store, { userId: win.uid, kind: 'hard', icon: '🔨', text: `remporte l’enchère à l’aveugle de la semaine : ${card.Name} !`, cardId: card.id });
  }
  for (const b of bids.slice(1)) {
    const u = store.get('Users', b.uid);
    if (u) store.update('Users', u.id, { StardustCount: n(u.StardustCount) + b.amount });
    inbox(store, b.uid, '🔨', `Enchère à l’aveugle perdue : tes ${b.amount} ✨ te sont rendues.`);
  }
}
function auctionState(store, create) {
  let a = appGet(store, AUCTION, null);
  const week = weekKey();
  if (a && a.week !== week && !a.settled) { auctionSettle(store, a); a = { ...a, settled: true }; appSet(store, AUCTION, a); }
  if (create && (!a || a.week !== week)) {
    const card = pickBy(cardsFrom(store, 'epique'), `auction:${week}`);
    if (!card) return null;
    a = { week, cardId: card.id, bids: {}, settled: false };
    appSet(store, AUCTION, a);
  }
  return a && a.week === week ? a : null;
}
function auctionView(store, user) {
  const a = auctionState(store, true);
  if (!a) return null;
  const mine = a.bids[user.id];
  return { card: cardLite(store, a.cardId), bidders: Object.keys(a.bids).length, mine: mine ? n(mine.amount) : 0, min: setting(store, 'HardAuctionMinBid'), endsAt: weekStart() + 7 * 86400 };
}
function auctionBid(store, user, amount) {
  const a = auctionState(store, true);
  if (!a) return fail('no_auction');
  amount = Math.floor(Number(amount));
  const prev = n(a.bids[user.id] && a.bids[user.id].amount);
  if (!(amount >= setting(store, 'HardAuctionMinBid')) || amount <= prev) return fail('bid_too_low', 400, { min: Math.max(setting(store, 'HardAuctionMinBid'), prev + 1) });
  if (n(user.StardustCount) < amount - prev) return fail('not_enough_dust');
  a.bids[user.id] = { amount, at: now() };
  appSet(store, AUCTION, a);
  user = store.update('Users', user.id, { StardustCount: n(user.StardustCount) - (amount - prev) });
  if (!prev) trackBump(store, user.id, 'bids', 1);
  return ok({ auction: auctionView(store, user), newStardust: user.StardustCount });
}

// ------------------------------------------------------------------ raids sur l'enclos
function raidOf(user) { const r = parseJson(user.HardRaid, null) || {}; return { day: r.day, done: r.day === today() && !!r.done, wins: n(r.wins), total: n(r.total), last: r.day === today() ? r.last || null : null }; }
const raidHour = (user) => 9 + (hash(`raid:${user.id}:${today()}`) % 13);
// Resout le raid du jour s'il est passe (a la visite des dinos ou de la page Mode).
export function raidResolve(store, user) {
  if (!ruleOn(store, 'hard.raids')) return null;
  const r = raidOf(user);
  if (r.done) return null;
  const h = Number(new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: 'numeric', hour12: false }).format(new Date()));
  if (h < raidHour(user)) return null;
  const mood = dinoMood(user);
  if (!mood.alive) return null;
  const chance = Math.min(0.95, 0.35 + 0.5 * (mood.happy / 100) + (mood.feeder ? 0.1 : 0));
  const win = Math.random() < chance;
  const fields = {};
  let text;
  if (win) {
    r.wins += 1;
    fields.EmberStones = n(user.EmberStones) + 1;
    text = `🦖 Un raptor a attaqué l’enclos… tes dinos l’ont repoussé ! +1 pierre de braise.`;
    if (r.wins === 3) { grantCosmetic(store, user.id, 'title-gardien-enclos', { type: 'title', label: 'Gardien de l’enclos' }); text += ' Titre « Gardien de l’enclos » !'; }
  } else {
    const food = { ...mood.food };
    const lost = {};
    const k = setting(store, 'HardRaidLoss');
    for (const key of Object.keys(food)) { const x = Math.floor(n(food[key]) * k); if (x > 0) { food[key] = n(food[key]) - x; lost[key] = x; } }
    fields.DinoFood = JSON.stringify(food);
    const sum = Object.values(lost).reduce((s, x) => s + x, 0);
    text = `🦖 Un raptor a pillé l’enclos${sum ? ` : ${sum} portions de nourriture volées` : ''}. Des dinos plus heureux et une mangeoire pleine le repoussent.`;
  }
  r.total += 1;
  fields.HardRaid = JSON.stringify({ day: today(), done: true, wins: r.wins, total: r.total, last: { win, text } });
  store.update('Users', user.id, fields);
  if (win) trackBump(store, user.id, 'raidWins', 1); else loseLife(store, user.id, 'raid perdu');
  return { win, text };
}
function raidView(store, user) { const r = raidOf(user); return { hour: raidHour(user), done: r.done, wins: r.wins, total: r.total, last: r.last }; }

// ------------------------------------------------------------------ rations de survie
const RATION = { veg: 2, herb: 1, mush: 1 };
function rationView(store, user) {
  const p = pantryOf(user);
  return { cooked: user.HardRationDay === today(), until: n(user.HardShieldUntil), needs: Object.entries(RATION).map(([k, v]) => ({ key: k, n: v, have: n(p[k]) })) };
}
function rationCook(store, user) {
  if (user.HardRationDay === today()) return fail('already_done', 400, { ration: rationView(store, user) });
  const p = pantryOf(user);
  if (Object.entries(RATION).some(([k, v]) => n(p[k]) < v)) return fail('missing_ingredients', 400, { ration: rationView(store, user) });
  const until = Math.min(now() + 48 * 3600, Math.max(now(), n(user.HardShieldUntil)) + 24 * 3600);
  user = store.update('Users', user.id, { ...pantryFields(user, Object.fromEntries(Object.entries(RATION).map(([k, v]) => [k, -v]))), HardShieldUntil: until, HardRationDay: today() });
  trackBump(store, user.id, 'rations', 1);
  return ok({ ration: rationView(store, user) });
}

// ------------------------------------------------------------------ duel de la semaine
const DUEL = 'hard-duel';
function duelScore(store, userId, from, to) {
  const ranks = rarities(store);
  return store.rowsBy('Pulls', 'User', userId).filter((p) => n(p.ObtainedAt) >= from && n(p.ObtainedAt) < to).reduce((s, p) => {
    const c = store.get('Cards', refId(p.Card));
    const i = ranks.findIndex((r) => r.id === refId(c && c.Rarity));
    return s + (i < 0 ? 0 : 2 ** i);
  }, 0);
}
function duelState(store, create) {
  let d = appGet(store, DUEL, null);
  const week = weekKey();
  if (d && d.week !== week && !d.settled) {
    // Fenetre de la semaine du duel (pas celle d'avant aujourd'hui).
    const from = parisEpoch(d.week, 0), to = from + 7 * 86400;
    for (const [a, b] of d.pairs || []) {
      const sa = duelScore(store, a, from, to), sb = duelScore(store, b, from, to);
      if (sa === sb) { [a, b].forEach((id) => inbox(store, id, '⚔️', `Duel de la semaine : égalité (${sa} points).`)); continue; }
      const [w, l] = sa > sb ? [a, b] : [b, a];
      const u = store.get('Users', w);
      if (u) store.update('Users', w, { BoosterCount: n(u.BoosterCount) + setting(store, 'HardDuelReward'), HardDuelWins: n(u.HardDuelWins) + 1, EmberStones: n(u.EmberStones) + 1 });
      const lu = store.get('Users', l);
      inbox(store, w, '⚔️', `Duel gagné contre ${lu ? lu.Pseudo : '?'} (${Math.max(sa, sb)} à ${Math.min(sa, sb)}) : +${setting(store, 'HardDuelReward')} jeton booster et une pierre de braise !`);
      inbox(store, l, '⚔️', `Duel perdu contre ${u ? u.Pseudo : '?'} (${Math.min(sa, sb)} à ${Math.max(sa, sb)}). Revanche cette semaine ?`);
      trackBump(store, w, 'duelWins', 1);
    }
    d = { ...d, settled: true };
    appSet(store, DUEL, d);
  }
  if (create && (!d || d.week !== week)) {
    const since = now() - 7 * 86400;
    const active = store.getAll('Users').filter((u) => u.Pseudo && n(u.LastSeenAt) >= since).sort((a, b) => n(b.XP) - n(a.XP) || a.id - b.id);
    const pairs = [];
    for (let i = 0; i + 1 < active.length; i += 2) pairs.push([active[i].id, active[i + 1].id]);
    d = { week, pairs, settled: false };
    appSet(store, DUEL, d);
  }
  return d && d.week === week ? d : null;
}
function duelView(store, user) {
  const d = duelState(store, true);
  const pair = d && (d.pairs || []).find((p) => p.includes(user.id));
  if (!pair) return { opponent: null, wins: n(user.HardDuelWins) };
  const other = store.get('Users', pair[0] === user.id ? pair[1] : pair[0]);
  const from = weekStart(), to = from + 7 * 86400;
  return { opponent: other ? other.Pseudo : '?', me: duelScore(store, user.id, from, to), them: other ? duelScore(store, other.id, from, to) : 0, endsAt: to, wins: n(user.HardDuelWins), points: rarities(store).map((r, i) => ({ name: r.Name, points: 2 ** i })) };
}

// ------------------------------------------------------------------ amulette de braise
export const amuletChance = (user) => Math.min(5, n(user && user.EmberAmulet)) / 100;
function amuletView(store, user) { return { stones: n(user.EmberStones), level: Math.min(5, n(user.EmberAmulet)), max: 5, chance: Math.round(amuletChance(user) * 100) }; }
function amuletSet(store, user) {
  if (n(user.EmberAmulet) >= 5) return fail('max_level', 400, { amulet: amuletView(store, user) });
  if (n(user.EmberStones) < 1) return fail('no_stone', 400, { amulet: amuletView(store, user) });
  user = store.update('Users', user.id, { EmberStones: n(user.EmberStones) - 1, EmberAmulet: n(user.EmberAmulet) + 1 });
  trackBump(store, user.id, 'amulet', 1);
  return ok({ amulet: amuletView(store, user) });
}
// Pierre de braise donnee par un autre module (contrat de mercenaire).
export function giveEmber(store, userId, k = 1) { const u = store.get('Users', userId); if (u) store.update('Users', userId, { EmberStones: n(u.EmberStones) + k }); }

// ------------------------------------------------------------------ avis de recherche
const WANTED = 'hard-wanted';
function wantedState(store) {
  let w = appGet(store, WANTED, null);
  const week = weekKey();
  if (w && w.week !== week) {
    if (w.userId && !w.robbed && !w.settled) {
      grantCosmetic(store, w.userId, 'title-intouchable', { type: 'title', label: 'Intouchable' });
      inbox(store, w.userId, '🎯', 'Recherché toute la semaine, jamais volé : titre « Intouchable » !');
    }
    w = null;
  }
  if (!w && ruleOn(store, 'hard.wanted')) {
    const s = n(store.getAll('Users').reduce((m, u) => Math.max(m, n(u.HardSession)), 0));
    const top = store.getAll('Users').filter((u) => n(u.HardSession) === s && n(u.HardScore) > 0).sort((a, b) => n(b.HardScore) - n(a.HardScore))[0];
    w = { week, userId: top ? top.id : null, robbed: false };
    appSet(store, WANTED, w);
  }
  return w;
}
// Larcin (modefun.js) : bonus contre le recherche, et vol reussi note.
export function wantedBonus(store, victimId) {
  if (!ruleOn(store, 'hard.wanted')) return 0;
  const w = wantedState(store);
  return w && w.userId === victimId && !w.robbed ? 0.15 : 0;
}
export function wantedRobbed(store, victimId) {
  const w = appGet(store, WANTED, null);
  if (w && w.userId === victimId && !w.robbed) { appSet(store, WANTED, { ...w, robbed: true }); addFeed(store, { userId: victimId, kind: 'theft', icon: '🎯', text: 'a été volé : il n’est plus recherché cette semaine.' }); }
}
function wantedView(store, user) {
  const w = wantedState(store);
  const u = w && w.userId ? store.get('Users', w.userId) : null;
  return { pseudo: u ? u.Pseudo : null, me: !!u && u.id === user.id, robbed: !!(w && w.robbed), bonus: 15 };
}

// ================================================================== CHAOS
// ------------------------------------------------------------------ roulette d'echange
const SWAP = 'chaos-swap';
function swapQueue(store) { const q = appGet(store, SWAP, { queue: [] }); return (q.queue || []).filter((e) => now() - n(e.at) < 3 * 86400); }
function swapView(store, user) {
  const q = swapQueue(store);
  const mine = q.find((e) => e.userId === user.id);
  const p = mine && store.get('Pulls', mine.pullId);
  return { usedToday: user.ChaosSwapDay === today(), waiting: q.length, mine: p ? pullCard(store, p) : null };
}
function swapPut(store, user, pullId) {
  if (user.ChaosSwapDay === today()) return fail('already_done', 400, { swap: swapView(store, user) });
  const p = spareCopy(store, user, pullId);
  if (!p) return fail('not_a_spare');
  let q = swapQueue(store).filter((e) => e.userId !== user.id);
  // Partenaire : une mise d'un autre joueur, toujours valide.
  const partners = q.filter((e) => { const x = store.get('Pulls', e.pullId); return x && refId(x.User) === e.userId && freeCopy(x) && refId(x.Card) !== refId(p.Card); });
  store.update('Users', user.id, { ChaosSwapDay: today() });
  if (!partners.length) {
    q.push({ userId: user.id, pullId: p.id, at: now() });
    appSet(store, SWAP, { queue: q });
    return ok({ queued: true, swap: swapView(store, store.get('Users', user.id)) });
  }
  const e = rnd(partners);
  const other = store.get('Pulls', e.pullId);
  store.update('Pulls', p.id, { User: e.userId });
  store.update('Pulls', other.id, { User: user.id });
  q = q.filter((x) => x !== e);
  appSet(store, SWAP, { queue: q });
  const gave = pullCard(store, store.get('Pulls', p.id)), got = pullCard(store, store.get('Pulls', other.id));
  inbox(store, e.userId, '🎰', `Roulette d’échange : ton doublon est parti chez ${user.Pseudo}, tu reçois ${gave ? gave.name : 'une carte'} !`);
  return ok({ swapped: true, got, gave, swap: swapView(store, store.get('Users', user.id)) });
}
function swapCancel(store, user) {
  const q = swapQueue(store);
  if (!q.some((e) => e.userId === user.id)) return fail('not_queued');
  appSet(store, SWAP, { queue: q.filter((e) => e.userId !== user.id) });
  return ok({ swap: swapView(store, user) });
}

// ------------------------------------------------------------------ metiers echanges
const WORKERS = ['milo', 'moka', 'noisette', 'pistache', 'poivre'];
function jobPair(store, user) {
  const pets = WORKERS.filter((p) => petAdopted(store, user, p));
  if (pets.length < 2) return null;
  const h = hash(`job:${user.id}:${today()}`);
  const a = pets[h % pets.length];
  const rest = pets.filter((p) => p !== a);
  return [a, rest[(h >>> 5) % rest.length]];
}
function jobView(store, user) {
  const pair = jobPair(store, user);
  if (!pair) return { pair: null };
  const [a, b] = pair;
  const pa = favPlace(a), pb = favPlace(b);
  return { pair: pair.map((p) => ({ pet: p, label: PETS[p].label, icon: PETS[p].icon, away: onMission(user, p) })), places: [pb && pb.label, pa && pa.label], claimed: user.ChaosJobDay === today() };
}
function jobClaim(store, user) {
  const pair = jobPair(store, user);
  if (!pair) return fail('need_two_companions');
  if (user.ChaosJobDay === today()) return fail('already_done', 400, { job: jobView(store, user) });
  if (pair.some((p) => onMission(user, p))) return fail('pet_on_mission', 400, { job: jobView(store, user) });
  let fields = { ChaosJobDay: today() };
  const items = [];
  for (const [pet, other] of [pair, [pair[1], pair[0]]]) {
    const place = favPlace(other);
    if (!place) continue;
    const r = rollFinds(store, { ...user, ...fields }, place, false);
    fields = { ...fields, ...r.fields };
    items.push(...r.items.map((it) => ({ ...it, pet })));
    const ev = companionEvent(store, { ...user, ...fields }, pet, { xp: 15, souvenirChance: 0.3, place: place.key });
    Object.assign(fields, ev.fields);
  }
  user = store.update('Users', user.id, fields);
  return ok({ items, job: jobView(store, user) });
}

// ------------------------------------------------------------------ fusion chimere
const chimerasOf = (user) => { const l = parseJson(user.Chimeras, []); return Array.isArray(l) ? l : []; };
function chimeraName(a, b) {
  const cut = (s, first) => { const w = String(s).split(/\s+/); if (w.length > 1) return first ? w.slice(0, Math.ceil(w.length / 2)).join(' ') : w.slice(Math.ceil(w.length / 2)).join(' '); const h = Math.ceil(s.length / 2); return first ? s.slice(0, h) : s.slice(h); };
  return `${cut(a, true)}${/\s/.test(a) || /\s/.test(b) ? ' ' : ''}${cut(b, false)}`.trim();
}
function chimeraView(store, user) {
  return { cost: setting(store, 'ChaosChimeraDust'), max: 12, list: chimerasOf(user).map((x) => ({ ...x, a: cardLite(store, x.a), b: cardLite(store, x.b) })) };
}
const FIN = ['normal', 'holo', 'gold', 'ghost', 'diamond', 'rainbow'];
function chimeraFuse(store, user, a, b) {
  const list = chimerasOf(user);
  if (list.length >= 12) return fail('max_chimeras');
  const pa = spareCopy(store, user, a), pb = spareCopy(store, user, b);
  if (!pa || !pb || pa.id === pb.id) return fail('not_a_spare');
  if (refId(pa.Card) === refId(pb.Card)) return fail('same_card');
  const cost = setting(store, 'ChaosChimeraDust');
  if (n(user.StardustCount) < cost) return fail('not_enough_dust');
  const ca = store.get('Cards', refId(pa.Card)), cb = store.get('Cards', refId(pb.Card));
  const finish = FIN[Math.max(FIN.indexOf(pa.Finish || 'normal'), FIN.indexOf(pb.Finish || 'normal'))] || 'normal';
  const chim = { id: Math.max(0, ...list.map((x) => n(x.id))) + 1, a: ca.id, b: cb.id, name: chimeraName(ca.Name, cb.Name), finish, at: now() };
  store.delete('Pulls', pa.id);
  store.delete('Pulls', pb.id);
  user = store.update('Users', user.id, { StardustCount: n(user.StardustCount) - cost, Chimeras: JSON.stringify([...list, chim]) });
  addFeed(store, { userId: user.id, kind: 'chaos', icon: '🧪', text: `a créé une chimère : ${chim.name} !` });
  return ok({ chimera: { ...chim, a: cardLite(store, ca.id), b: cardLite(store, cb.id) }, chimeras: chimeraView(store, user), newStardust: user.StardustCount });
}

// ------------------------------------------------------------------ horloge detraquee
const CLOCK = [0.5, 1, 1, 1.5];
// Facteur de l'heure en cours (1 hors Chaos) : jardin (garden.js), oeufs (dino.js).
export function clockFactor(store, t = Date.now()) {
  if (!ruleOn(store, 'chaos.clock')) return 1;
  const hourKey = new Date(t).toISOString().slice(0, 13);
  return CLOCK[hash(`clock:${hourKey}`) % CLOCK.length];
}
function clockView(store) {
  const t = Date.now();
  const next = Math.ceil(t / 3600000) * 3600000;
  return { factor: clockFactor(store, t), nextFactor: clockFactor(store, next + 1000), nextAt: Math.floor(next / 1000) };
}

// ------------------------------------------------------------------ carte fantome collective
const GHOST = 'chaos-ghost';
function ghostState(store, create) {
  let g = appGet(store, GHOST, null);
  const week = weekKey();
  if (create && (!g || g.week !== week)) {
    const card = pickBy(cardsFrom(store, 'rare'), `ghost:${week}`);
    if (!card) return null;
    g = { week, cardId: card.id, count: 0, contributors: {}, claimed: [] };
    appSet(store, GHOST, g);
  }
  return g && g.week === week ? g : null;
}
function ghostView(store, user) {
  const g = ghostState(store, true);
  if (!g) return null;
  const target = setting(store, 'ChaosGhostTarget');
  const reached = g.count >= target;
  return { count: g.count, target, pct: Math.min(100, Math.round((g.count / target) * 100)), mine: n(g.contributors[user.id]), contributors: Object.keys(g.contributors).length, reached, claimed: g.claimed.includes(user.id), card: reached ? cardLite(store, g.cardId) : { imageId: (cardLite(store, g.cardId) || {}).imageId, name: '???' } };
}
function ghostClaim(store, user) {
  const g = ghostState(store, true);
  if (!g) return fail('no_ghost');
  if (g.count < setting(store, 'ChaosGhostTarget')) return fail('goal_not_reached', 400, { ghost: ghostView(store, user) });
  if (!n(g.contributors[user.id])) return fail('not_contributor');
  if (g.claimed.includes(user.id)) return fail('already_claimed', 400, { ghost: ghostView(store, user) });
  const card = store.get('Cards', g.cardId);
  const p = newPull(store, user.id, card, { Finish: 'ghost', Edition: 'glitch', BatchId: `ghost-${g.week}` });
  g.claimed.push(user.id);
  appSet(store, GHOST, g);
  return ok({ card: pullCard(store, p), ghost: ghostView(store, user) });
}

// ------------------------------------------------------------------ page 404 piegee, code corrompu
const trapOf = (user) => { const t = parseJson(user.ChaosTrap, null) || {}; return t.day === today() ? t : { day: today() }; };
const codeOfDay = () => 'C0RR-' + (hash(`code:${today()}`) % 1679616).toString(36).toUpperCase().padStart(4, '0');
function postCode(store) {
  const day = appGet(store, 'chaos-code-day', null);
  if (day === today()) return;
  appSet(store, 'chaos-code-day', today());
  addFeed(store, { userId: null, kind: 'chaos', icon: '📡', text: `Transmission corrompue… ░▒▓ ${codeOfDay()} ▓▒░ (à saisir sur la page Mode)` });
}
function trapView(store, user) { const t = trapOf(user); return { found404: !!t.p404, codeUsed: !!t.code, dust: setting(store, 'ChaosTrapDust'), codeDust: setting(store, 'ChaosCodeDust') }; }
function trapClaim(store, user) {
  const t = trapOf(user);
  if (t.p404) return fail('already_claimed');
  const dust = setting(store, 'ChaosTrapDust');
  const booster = Math.random() < 0.15 ? 1 : 0;
  user = store.update('Users', user.id, { ChaosTrap: JSON.stringify({ ...t, p404: true }), StardustCount: n(user.StardustCount) + dust, BoosterCount: n(user.BoosterCount) + booster });
  return ok({ dust, booster, trap: trapView(store, user), newStardust: user.StardustCount });
}
function codeRedeem(store, user, code) {
  const t = trapOf(user);
  if (t.code) return fail('already_claimed');
  if (String(code || '').trim().toUpperCase() !== codeOfDay()) return fail('invalid_code');
  const dust = setting(store, 'ChaosCodeDust');
  user = store.update('Users', user.id, { ChaosTrap: JSON.stringify({ ...t, code: true }), StardustCount: n(user.StardustCount) + dust });
  return ok({ dust, trap: trapView(store, user), newStardust: user.StardustCount });
}

// ------------------------------------------------------------------ mutation votee
const MUT = 'chaos-mutation';
function mutationState(store) {
  let m = appGet(store, MUT, null);
  const day = today();
  if (!m || m.day !== day) {
    let current = m && m.current && m.current.day === day ? m.current : null;
    if (m && m.candidates && m.candidates.length && !current) {
      const counts = {};
      Object.values(m.votes || {}).forEach((c) => { counts[c] = n(counts[c]) + 1; });
      const win = [...m.candidates].sort((a, b) => n(counts[b]) - n(counts[a]))[0];
      current = { day, cardId: win };
    }
    const pool = playable(store);
    const cands = [];
    for (let i = 0; cands.length < 3 && i < 20 && pool.length; i++) { const c = pool[hash(`mut:${day}:${i}`) % pool.length]; if (!cands.includes(c.id)) cands.push(c.id); }
    m = { day, candidates: cands, votes: {}, current };
    appSet(store, MUT, m);
  }
  return m;
}
export function mutatedCardToday(store) {
  if (!ruleOn(store, 'chaos.mutationVote')) return null;
  const m = mutationState(store);
  return m.current && m.current.day === today() ? m.current.cardId : null;
}
function mutationView(store, user) {
  const m = mutationState(store);
  const counts = {};
  Object.values(m.votes || {}).forEach((c) => { counts[c] = n(counts[c]) + 1; });
  return { current: m.current ? cardLite(store, m.current.cardId) : null, candidates: m.candidates.map((id) => ({ ...cardLite(store, id), votes: n(counts[id]) })), mine: m.votes[user.id] || null };
}
function mutationVote(store, user, cardId) {
  const m = mutationState(store);
  if (!m.candidates.includes(Number(cardId))) return fail('unknown_card');
  m.votes[user.id] = Number(cardId);
  appSet(store, MUT, m);
  return ok({ mutation: mutationView(store, user) });
}

// ================================================================== crochets
// Ouverture de boosters : pari, piste, amulette, monde a l'envers, carte
// fantome, mutation. Visite : pari, duel, enchere, recherche, raid.
export function afterWorkflow({ store, path, request, response }) {
  if (response.status !== 200 || !response.json || typeof response.json !== 'object' || Array.isArray(response.json)) return;
  const json = response.json;
  const body = request.body || {};
  const userId = Number(body.userId || (request.query || {}).userId);
  let user = userId ? store.get('Users', userId) : null;
  if (!user) return;
  if (path === 'open-pack' && !body.dryRun && Array.isArray(json.cards) && json.batchId) {
    const packs = Math.max(1, Math.round(json.cards.length / 5));
    const notes = [];
    // Pari : le jour compte.
    const w = parseJson(user.HardWager, null);
    if (w && !w.paid && !w.busted && !(w.days || []).includes(today())) store.update('Users', user.id, { HardWager: JSON.stringify({ ...w, days: [...(w.days || []), today()] }) });
    trackBump(store, user.id, 'opened', packs);
    const pulls = store.rowsBy('Pulls', 'BatchId', json.batchId).filter((p) => p.BatchId === json.batchId && refId(p.User) === user.id);
    const pullOf = (c) => pulls.find((p) => refId(p.Card) === c.cardId && p.SerialNumber === c.serialNumber);
    // Amulette de braise (permanente).
    const ac = amuletChance(user);
    if (ac > 0) {
      for (const c of json.cards) {
        if ((c.finish || 'normal') !== 'normal' || Math.random() >= ac) continue;
        const p = pullOf(c);
        if (!p) continue;
        store.update('Pulls', p.id, { Finish: 'holo' });
        c.finish = 'holo';
        c.ember = true;
        notes.push({ icon: '🔥', text: `L’amulette de braise : ${c.name} sort en Holo !` });
      }
    }
    // Monde a l'envers : raretes inversees (plafond Legendaire).
    if (ruleOn(store, 'chaos.upsideDown') && Math.random() < setting(store, 'ChaosUpsideChance')) {
      const ranks = rarities(store);
      const cap = Math.max(0, ranks.findIndex((r) => r.Key === 'legendaire'));
      const cardsAll = playable(store);
      for (const c of json.cards) {
        const p = pullOf(c);
        if (!p || p.Edition) continue;
        const i = ranks.findIndex((r) => r.Key === (c.rarity && c.rarity.key));
        if (i < 0) continue;
        const j = Math.min(cap || ranks.length - 1, ranks.length - 1 - i);
        if (j === i) continue;
        const pool = cardsAll.filter((x) => refId(x.Rarity) === ranks[j].id);
        if (!pool.length) continue;
        const card = rnd(pool);
        const serial = nextSerial(store, card.id);
        store.update('Pulls', p.id, { Card: card.id, SerialNumber: serial });
        Object.assign(c, { cardId: card.id, name: card.Name, artist: card.Artist, description: card.Description || null, imageId: firstAttachment(card.Image), rarity: rarityView(ranks[j]), serialNumber: serial, upsideDown: true });
      }
      json.upsideDown = true;
      notes.push({ icon: '🙃', text: 'Booster à l’envers : les raretés se sont retournées !' });
    }
    // Mutation votee : la carte du jour sort en Glitch.
    const mut = mutatedCardToday(store);
    if (mut) {
      for (const c of json.cards) {
        if (c.cardId !== mut || c.edition) continue;
        const p = pullOf(c);
        if (!p || p.Edition) continue;
        store.update('Pulls', p.id, { Edition: 'glitch' });
        c.edition = 'glitch';
        notes.push({ icon: '🧬', text: `${c.name}, la carte mutée du jour, sort en édition Glitch !` });
      }
    }
    // Carte fantome : la jauge du serveur avance.
    if (ruleOn(store, 'chaos.ghostCard')) {
      const g = ghostState(store, true);
      if (g) { g.count += packs; g.contributors[user.id] = n(g.contributors[user.id]) + packs; appSet(store, GHOST, g); }
    }
    if (notes.length) json.modeXNotes = [...(json.modeXNotes || []), ...notes];
    return;
  }
  if (path === 'booster-status') {
    const notes = [];
    const w = wagerSettle(store, user);
    if (w) notes.push(w);
    // Passages hebdomadaires (reglement des semaines finies), une fois par visite.
    try { auctionState(store, false); duelState(store, false); if (appGet(store, WANTED, null)) wantedState(store); } catch (e) { /* sans consequence */ }
    const r = raidResolve(store, store.get('Users', user.id));
    if (r) notes.push({ icon: r.win ? '🦖' : '💥', text: r.text.replace(/^🦖 /, '') });
    if (notes.length) json.modeNotes = [...(json.modeNotes || []), ...notes];
  }
}
// Page des dinos : le raid du jour se resout a la visite.
export function afterNative({ store, path, request, response }) {
  if (path !== 'dino') return;
  const user = store.get('Users', Number((request.body || {}).userId));
  if (!user) return;
  const r = raidResolve(store, user);
  if (r) response.json.raid = r;
}

// ================================================================== route
function status(store, user) {
  const out = { mode: modeKeyOf(store) };
  const on = (k) => ruleOn(store, k);
  if (on('hard.descent')) out.descent = descentView(store, user);
  if (on('hard.mercenary')) out.mercenary = { hours: 12, injury: Math.round(setting(store, 'HardMercInjury') * 100) };
  if (on('hard.wager') || wagerOf(store, user)) out.wager = wagerView(store, user);
  if (on('hard.auction')) out.auction = auctionView(store, user);
  if (on('hard.raids')) { const r = raidResolve(store, user); if (r) user = store.get('Users', user.id); out.raids = { ...raidView(store, user), ...(r ? { now: r } : {}) }; }
  if (on('hard.rations')) out.ration = rationView(store, user);
  if (on('hard.duel')) out.duel = duelView(store, user);
  if (on('hard.amulet') || n(user.EmberStones) || n(user.EmberAmulet)) out.amulet = amuletView(store, user);
  if (on('hard.track')) out.track = trackView(store, user);
  if (on('hard.wanted')) out.wanted = wantedView(store, user);
  if (on('chaos.swap')) out.swap = swapView(store, user);
  if (on('chaos.upsideDown')) out.upsideDown = { chance: setting(store, 'ChaosUpsideChance') };
  if (on('chaos.jobSwap')) out.job = jobView(store, user);
  if (on('chaos.chimera') || chimerasOf(user).length) out.chimeras = chimeraView(store, user);
  if (on('chaos.mutantEggs')) out.mutantEggs = true;
  if (on('chaos.absurdCooking')) out.absurdCooking = true;
  if (on('chaos.clock')) out.clock = clockView(store);
  if (on('chaos.ghostCard')) out.ghost = ghostView(store, user);
  if (on('chaos.trap404')) { postCode(store); out.trap = trapView(store, user); }
  if (on('chaos.mutationVote')) out.mutation = mutationView(store, user);
  return out;
}

function handle({ store, body }) {
  const user = userById(store, body.userId);
  if (!user) return fail('unknown_user', 404);
  const action = body.action || 'status';
  if (action === 'status') return ok(status(store, user));
  const RULE_OF = {
    'descent-start': 'hard.descent', 'descent-dig': 'hard.descent', 'descent-up': 'hard.descent', 'wager-pledge': 'hard.wager', 'auction-bid': 'hard.auction',
    'ration-cook': 'hard.rations', 'amulet-set': 'hard.amulet', 'track-claim': 'hard.track',
    'swap-put': 'chaos.swap', 'swap-cancel': 'chaos.swap', 'job-claim': 'chaos.jobSwap', 'chimera-fuse': 'chaos.chimera', 'ghost-claim': 'chaos.ghostCard',
    'trap-claim': 'chaos.trap404', 'code-redeem': 'chaos.trap404', 'mutation-vote': 'chaos.mutationVote'
  };
  const rule = RULE_OF[action];
  if (!rule) return fail('unknown_action');
  // Encore utilisable apres le mode : annuler sa mise a la roulette.
  if (!ruleOn(store, rule) && action !== 'swap-cancel') return fail('wrong_mode', 400, { rule });
  switch (action) {
    case 'descent-start': case 'descent-dig': case 'descent-up': return descent(store, user, action);
    case 'wager-pledge': return wagerPledge(store, user, body.stake);
    case 'auction-bid': return auctionBid(store, user, body.amount);
    case 'ration-cook': return rationCook(store, user);
    case 'amulet-set': return amuletSet(store, user);
    case 'track-claim': return trackClaim(store, user, body.i);
    case 'swap-put': return swapPut(store, user, body.pullId);
    case 'swap-cancel': return swapCancel(store, user);
    case 'job-claim': return jobClaim(store, user);
    case 'chimera-fuse': return chimeraFuse(store, user, body.a, body.b);
    case 'ghost-claim': return ghostClaim(store, user);
    case 'trap-claim': return trapClaim(store, user);
    case 'code-redeem': return codeRedeem(store, user, body.code);
    case 'mutation-vote': return mutationVote(store, user, body.cardId);
    default: return fail('unknown_action');
  }
}

export const routes = { 'POST mode-x': handle };

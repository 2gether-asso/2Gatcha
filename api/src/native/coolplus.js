// Mode Cool, deuxieme vague (2027-01-01) : 19 exclusivites choisies par
// l'equipe, une regle de moderules.js chacune (interrupteur dans Admin >
// Difficultes), reglages dans le setting JSON « CoolPlus ». Aucune ne retire
// quoi que ce soit au joueur ; ce qui est commence (congelateur, soiree, pot
// de la serre, carte degelee) se recupere encore apres le mode. Affichage dans
// les pages du jeu (site/js/cool-plus.js).
//
//  cool.cozyPack        Booster douillet : le premier booster du jour avec des doublons
//                       les echange contre des cartes manquantes (pity.js).          (ouvrir)
//  cool.iceCard         Carte sous la glace : une carte manquante par semaine,
//                       degelee booster apres booster.                       (ouvrir)
//  cool.boosterWeather  Meteo des boosters : une extension sous la neige par
//                       jour, chance d'edition Givree en plus.               (ouvrir)
//  cool.freezer         Congelateur : 3 doublons, 3 jours, l'un devient Givre. (collection : qualite)
//  cool.wax             Cire de soin : un exemplaire gagne un cran par semaine. (collection : qualite)
//  cool.snowglobe       Boule a neige : une carte exposee sur le profil.     (profil)
//  cool.iceFishing      Peche sur glace : suivre une ombre, deviner ou elle
//                       remonte ; 5 poissons polaires.                       (jeux : peche)
//  cool.crystalCave     Grotte de cristal : 16 cases, 6 coups, jamais vide.  (jeux : fouille)
//  cool.mammoth         Mammouth congele : chaque case creusee a la fouille et
//                       un coup de chalumeau par jour degagent le fossile commun. (jeux : fouille)
//  cool.winterGreenhouse Serre d'hiver : un pot de fleurs de givre et deux
//                       recettes (cooking.js).                               (jeux : jardin)
//  cool.hotChocolate    Chocolat chaud : un bonus au choix par jour.         (jeux : cuisine)
//  cool.noFailCook      Cuisson sans echec : soupe du jour (cooking.js).     (jeux : cuisine)
//  cool.iceRink         Patinoire des dinos : une course par jour.           (jeux : dinos)
//  cool.nursery         Nurserie : couver l'oeuf d'un autre joueur.          (jeux : dinos)
//  cool.pajama          Soiree pyjama : les compagnons dorment ensemble.     (compagnons)
//  cool.knitwear        Pulls tricotes : pelotes et pulls a dessiner.        (compagnons)
//  cool.oneButton       Journee sans pression : tout recuperer d'un coup.    (accueil)
//  cool.fireside        Coin du feu : feu.html, diaporama et son.            (feu.html)
//  cool.aurora          Aurore boreale : certains soirs, ciel et cadeau.     (accueil)
//
//   POST /webhook/cool-plus { userId, action, ... } (status + une action par mecanique)

import { refId, now, ok, fail, userById, parisDay, parisHour, parseJson, cardSummary, nextSerial, hash } from './common.js';
import { ruleOn, ruleBlocked, coolCfg, auroraState } from './moderules.js';
import { weekKey } from './levels.js';
import { grantCosmetic } from './cosmetics.js';
import { addFeed } from './feed.js';
import { inbox } from './modefun.js';
import { MINERALS, mineralsOf } from './digdepth.js';
import { pantryFields, pantryOf, drinkFields, DRINK_EFFECTS } from './cooking.js';
import { PETS, loveFields } from './pets.js';
import { petAdopted } from './starter.js';
import { onMission } from './companion-core.js';
import { companionEvent } from './companions.js';
import { dinosOf, rinkRunner, rinkTreat } from './dino.js';
import { isTestUser } from './testuser.js';

export const schema = {
  Users: {
    CozyDay: { type: 'Text' }, IceCard: { type: 'Text' }, Freezer: { type: 'Text' }, CareWax: { type: 'Text' }, SnowGlobe: { type: 'Text' },
    IceFish: { type: 'Text' }, PolarBook: { type: 'Text' }, CrystalCave: { type: 'Text' }, TorchDay: { type: 'Text' }, WinterPot: { type: 'Text' },
    ChocoDay: { type: 'Text' }, RinkDay: { type: 'Text' }, RinkWins: { type: 'Numeric' }, NurseDay: { type: 'Text' }, Pajama: { type: 'Text' },
    Knit: { type: 'Text' }, AuroraDay: { type: 'Text' }
  }
};

// ------------------------------------------------------------------ outils
const n = (v) => Number(v) || 0;
const today = () => parisDay(0);
const rnd = (list) => list[Math.floor(Math.random() * list.length)];
const between = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
let fakeHour = null;
export function setHourForTests(h) { fakeHour = h; }
const hourNow = () => (fakeHour == null ? parisHour() : fakeHour);
function appGet(store, key, def) { const r = store.tables.has('AppSettings') ? store.getAll('AppSettings').find((x) => x.Key === key) : null; return r ? parseJson(r.Value, def) : def; }
function appSet(store, key, value) {
  const r = store.getAll('AppSettings').find((x) => x.Key === key);
  if (r) store.update('AppSettings', r.id, { Value: JSON.stringify(value) }); else store.create('AppSettings', { Key: key, Value: JSON.stringify(value) });
}
const QUALITY = ['damaged', 'worn', 'good', 'mint'];
const QUALITY_LABEL = { damaged: 'Usé', worn: 'Abîmé', good: 'Bon état', mint: 'Parfait état' };
const ownPull = (store, user, id) => { const p = store.get('Pulls', Number(id)); return p && refId(p.User) === user.id ? p : null; };
const freeCopy = (p) => p && !p.Edition && !p.InVault && !p.VaultLocked && !p.Insured && !p.Unstable && !n(p.CursedUntil);
const copiesOf = (store, userId, cardId) => store.rowsBy('Pulls', 'User', userId).filter((p) => refId(p.User) === userId && refId(p.Card) === cardId);
function pullView(store, p) { const c = p && store.get('Cards', refId(p.Card)); return c ? { ...cardSummary(store, c), pullId: p.id, serialNumber: p.SerialNumber, finish: p.Finish || 'normal', quality: p.Quality || 'good', edition: p.Edition || null } : null; }
const addDust = (user, k) => ({ StardustCount: n(user.StardustCount) + k });
const save = (store, user, fields) => store.update('Users', user.id, fields);

// ------------------------------------------------------------------ carte sous la glace
// Une carte manquante au plus par semaine ; un bloc pas encore degele reste
// (aucune perte), le suivant arrive la semaine d'apres.
function iceCardOf(store, user, create) {
  const cur = parseJson(user.IceCard, null);
  if (cur && !cur.done && store.get('Cards', n(cur.cardId))) return cur;
  if (cur && cur.done && cur.week === weekKey()) return cur;
  if (!create || !ruleOn(store, 'cool.iceCard')) return null;
  const owned = new Set(store.rowsBy('Pulls', 'User', user.id).filter((p) => refId(p.User) === user.id).map((p) => refId(p.Card)));
  const keys = coolCfg(store).iceRarities || ['rare', 'epique'];
  const rar = new Map(store.getAll('Rarities').map((r) => [r.id, r]));
  const open = new Set(store.getAll('Extensions').filter((e) => e.Active).map((e) => e.id));
  const missing = store.getAll('Cards').filter((c) => c.Active !== false && !c.IsPromo && open.has(refId(c.Extension)) && !owned.has(c.id) && keys.includes((rar.get(refId(c.Rarity)) || {}).Key));
  if (!missing.length) return null;
  // Poids des raretes du jeu : une epique reste plus rare qu'une rare.
  const weight = (c) => n((rar.get(refId(c.Rarity)) || {}).Weight) || 1;
  const byRarity = [...new Set(missing.map((c) => refId(c.Rarity)))].map((id) => missing.filter((c) => refId(c.Rarity) === id));
  let roll = Math.random() * byRarity.reduce((s, l) => s + weight(l[0]), 0);
  const pool = byRarity.find((l) => (roll -= weight(l[0])) <= 0) || byRarity[0];
  const ice = { week: weekKey(), cardId: rnd(pool).id, progress: 0, done: false };
  save(store, user, { IceCard: JSON.stringify(ice) });
  return ice;
}
function iceCardView(store, user) {
  const ice = iceCardOf(store, user, true);
  const goal = Math.max(1, n(coolCfg(store).iceBoosters));
  if (!ice) return { empty: true, goal };
  const card = cardSummary(store, store.get('Cards', n(ice.cardId)));
  const ready = !ice.done && n(ice.progress) >= goal;
  // Nom et rarete seulement quand la glace a fondu.
  return { goal, progress: Math.min(goal, n(ice.progress)), ready, done: !!ice.done, card: ready || ice.done ? card : { imageId: card.imageId } };
}
function iceCardClaim(store, user) {
  const v = iceCardView(store, user);
  if (!v.ready) return fail('not_ready', 400, { iceCard: v });
  user = store.get('Users', user.id);
  const ice = parseJson(user.IceCard, {});
  const card = store.get('Cards', n(ice.cardId));
  const pull = store.create('Pulls', { User: user.id, Card: card.id, SerialNumber: nextSerial(store, card.id), Finish: 'normal', Quality: 'mint', ObtainedAt: now(), BatchId: `ice-${user.id}-${ice.week}` });
  if ('FirstObtainedBy' in card && !refId(card.FirstObtainedBy)) store.update('Cards', card.id, { FirstObtainedBy: user.id });
  // La semaine du degel compte : le bloc suivant arrive lundi.
  save(store, user, { IceCard: JSON.stringify({ ...ice, week: weekKey(), done: true }) });
  return ok({ card: pullView(store, pull), toast: `🧊 La glace a fondu : ${card.Name} rejoint ta collection !` });
}

// ------------------------------------------------------------------ meteo des boosters
export function snowExtension(store, day = today()) {
  if (!ruleOn(store, 'cool.boosterWeather') || !store.tables.has('Extensions')) return null;
  const withCards = new Set(store.getAll('Cards').filter((c) => c.Active !== false && !c.IsPromo).map((c) => refId(c.Extension)));
  const list = store.getAll('Extensions').filter((e) => e.Active && withCards.has(e.id)).sort((a, b) => a.id - b.id);
  return list.length ? list[hash('snow:' + day) % list.length] : null;
}
export function afterWorkflow({ store, path, request, response }) {
  const json = response.json, body = request.body || {};
  if (response.status !== 200 || !json || typeof json !== 'object') return;
  if (path === 'public-profile') {
    const pseudo = String((request.query || {}).pseudo || json.pseudo || '').toLowerCase();
    const u = pseudo && store.getAll('Users').find((x) => String(x.Pseudo || '').toLowerCase() === pseudo);
    const g = u && globeView(store, u);
    if (g) json.snowGlobe = g;
    return;
  }
  if (path !== 'open-pack' || body.dryRun || !Array.isArray(json.cards) || !json.batchId) return;
  const ext = snowExtension(store);
  if (!ext) return;
  const userId = Number(body.userId), chance = n(coolCfg(store).snowChance);
  const pulls = store.rowsBy('Pulls', 'BatchId', json.batchId).filter((p) => p.BatchId === json.batchId && refId(p.User) === userId);
  let frozen = 0;
  for (const c of json.cards) {
    const p = pulls.find((x) => refId(x.Card) === c.cardId && x.SerialNumber === c.serialNumber);
    if (!p || p.Edition || refId((store.get('Cards', c.cardId) || {}).Extension) !== ext.id || Math.random() >= chance) continue;
    store.update('Pulls', p.id, { Edition: 'frost' });
    c.edition = 'frost';
    frozen++;
  }
  if (!frozen) return;
  json.editions = n(json.editions) + frozen;
  json.snowed = frozen;
  addFeed(store, { userId, kind: 'edition', icon: '❄️', text: `tire ${frozen > 1 ? frozen + ' cartes' : 'une carte'} en édition limitée Givrée sous la neige !` });
}

// ------------------------------------------------------------------ congelateur
function freezerView(store, user) {
  const f = parseJson(user.Freezer, null), c = coolCfg(store);
  const base = { slots: n(c.freezerSlots), days: n(c.freezerDays) };
  return f ? { ...base, until: n(f.until), ready: n(f.until) <= now(), cards: f.pulls.map((id) => pullView(store, ownPull(store, user, id))).filter(Boolean) } : base;
}
function freezerStart(store, user, ids) {
  if (parseJson(user.Freezer, null)) return fail('freezer_busy', 400, { freezer: freezerView(store, user) });
  const c = coolCfg(store);
  const list = [...new Set((Array.isArray(ids) ? ids : []).map(Number))];
  if (list.length !== n(c.freezerSlots)) return fail('pick_exactly', 400, { n: n(c.freezerSlots) });
  for (const id of list) {
    const p = ownPull(store, user, id);
    if (!p || !freeCopy(p) || copiesOf(store, user.id, refId(p.Card)).length < 2) return fail('not_a_spare');
  }
  user = save(store, user, { Freezer: JSON.stringify({ until: now() + Math.round(n(c.freezerDays) * 86400), pulls: list }) });
  return ok({ freezer: freezerView(store, user), toast: `🧊 Au frais ! L’un d’eux sera Givré dans ${n(c.freezerDays)} jours.` });
}
function freezerClaim(store, user) {
  const f = parseJson(user.Freezer, null);
  if (!f) return fail('not_ready');
  if (n(f.until) > now()) return fail('not_ready', 400, { freezer: freezerView(store, user) });
  const left = f.pulls.map((id) => ownPull(store, user, id)).filter((p) => p && !p.Edition);
  save(store, user, { Freezer: '' });
  if (!left.length) return ok({ toast: '🧊 Le congélateur est vide : ces exemplaires ne sont plus dans ta collection.', miss: true });
  const p = rnd(left);
  store.update('Pulls', p.id, { Edition: 'frost' });
  const v = pullView(store, store.get('Pulls', p.id));
  return ok({ card: v, toast: `❄️ ${v ? v.name : 'Ta carte'} ressort en édition Givrée !` });
}

// ------------------------------------------------------------------ cire de soin
// Un cran tous les waxDays jours, jusqu'a Parfait etat ; regle a la lecture.
function waxSettle(store, user) {
  const w = parseJson(user.CareWax, null);
  if (!w) return { user, note: null };
  const p = ownPull(store, user, w.pullId);
  if (!p || (p.Quality || 'damaged') === 'mint') return { user: save(store, user, { CareWax: '' }), note: null };
  const step = Math.max(3600, Math.round(n(coolCfg(store).waxDays) * 86400));
  const times = Math.floor((now() - n(w.at)) / step);
  if (times < 1) return { user, note: null };
  const q = Math.min(QUALITY.length - 1, QUALITY.indexOf(p.Quality || 'damaged') + times);
  store.update('Pulls', p.id, { Quality: QUALITY[q] });
  const done = q === QUALITY.length - 1;
  const card = store.get('Cards', refId(p.Card));
  user = save(store, user, { CareWax: done ? '' : JSON.stringify({ ...w, at: n(w.at) + times * step }) });
  return { user, note: { icon: '🕯️', text: `Cire de soin : ${card ? card.Name : 'ta carte'} passe en ${QUALITY_LABEL[QUALITY[q]]}${done ? '. Choisis-en une autre !' : '.'}` } };
}
function waxView(store, user) {
  const w = parseJson(user.CareWax, null), days = n(coolCfg(store).waxDays);
  const card = w && pullView(store, ownPull(store, user, w.pullId));
  return card ? { days, card, nextAt: n(w.at) + Math.round(days * 86400) } : { days };
}
function waxSet(store, user, pullId) {
  const p = ownPull(store, user, pullId);
  if (!p) return fail('copy_not_owned');
  if ((p.Quality || 'damaged') === 'mint') return fail('already_mint');
  const cur = parseJson(user.CareWax, null);
  if (cur && n(cur.pullId) === p.id) return fail('already_set');
  user = save(store, user, { CareWax: JSON.stringify({ pullId: p.id, at: now() }) });
  return ok({ wax: waxView(store, user), toast: '🕯️ Cire appliquée : premier cran dans une semaine.' });
}

// ------------------------------------------------------------------ boule a neige
export const GLOBE_DECORS = [
  { key: 'sapins', label: 'Sapins', icon: '🌲' }, { key: 'chalet', label: 'Chalet', icon: '🏡' }, { key: 'aurore', label: 'Aurore', icon: '🌌' },
  { key: 'banquise', label: 'Banquise', icon: '🐧' }, { key: 'nuit', label: 'Nuit étoilée', icon: '🌙' }
];
function globeView(store, user) {
  const g = parseJson(user.SnowGlobe, null);
  const p = g && ownPull(store, user, g.pullId);
  const card = p && pullView(store, p);
  return card ? { decor: g.decor, decorIcon: (GLOBE_DECORS.find((d) => d.key === g.decor) || GLOBE_DECORS[0]).icon, card } : null;
}
function globeSet(store, user, body) {
  if (body.pullId === 0 || body.pullId === '0') { save(store, user, { SnowGlobe: '' }); return ok({ toast: '🔮 La boule à neige est rangée.' }); }
  const p = ownPull(store, user, body.pullId);
  if (!p) return fail('copy_not_owned');
  const decor = GLOBE_DECORS.some((d) => d.key === body.decor) ? body.decor : GLOBE_DECORS[0].key;
  user = save(store, user, { SnowGlobe: JSON.stringify({ pullId: p.id, decor }) });
  return ok({ globe: globeView(store, user), toast: '🔮 Ta boule à neige est exposée sur ton profil !' });
}

// ------------------------------------------------------------------ peche sur glace
export const POLAR = [
  { key: 'capelan', label: 'Capelan argenté', icon: '🐟', dust: 8, weight: 40 },
  { key: 'omble', label: 'Omble des neiges', icon: '🐠', dust: 12, weight: 28 },
  { key: 'morue', label: 'Morue polaire', icon: '🐡', dust: 16, weight: 18 },
  { key: 'narval', label: 'Petit narval', icon: '🦄', dust: 30, weight: 10 },
  { key: 'givrefin', label: 'Givrefin royal', icon: '👑', dust: 60, weight: 4 }
];
const ICE_W = 4, ICE_H = 4;
const iceNeighbors = (c) => { const x = c % ICE_W, y = Math.floor(c / ICE_W); return [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]].filter(([a, b]) => a >= 0 && b >= 0 && a < ICE_W && b < ICE_H).map(([a, b]) => b * ICE_W + a); };
// L'ombre nage de case en case ; la derniere case (cachee) est souvent tout droit.
function icePath() {
  const path = [between(0, ICE_W * ICE_H - 1)];
  const step = (straight) => {
    const cur = path[path.length - 1], prev = path[path.length - 2];
    const around = iceNeighbors(cur).filter((c) => c !== prev);
    const ahead = prev == null ? null : around.find((c) => c - cur === cur - prev);
    return ahead != null && Math.random() < straight ? ahead : rnd(around);
  };
  for (let i = 0; i < 4; i++) path.push(step(0.5));
  return { path, hole: step(0.7) };
}
const iceFishOf = (user) => { const f = parseJson(user.IceFish, null); return f && f.day === today() ? f : null; };
function iceFishView(store, user) {
  const f = iceFishOf(user), rounds = n(coolCfg(store).iceFishRounds), book = parseJson(user.PolarBook, {});
  return {
    w: ICE_W, h: ICE_H, rounds, played: f ? f.log.length : 0, done: !!f && f.log.length >= rounds, path: f && f.cur ? f.cur.path : null, log: f ? f.log : [],
    book: POLAR.map((p) => ({ key: p.key, label: book[p.key] ? p.label : '???', icon: book[p.key] ? p.icon : '❔', n: n(book[p.key]) })), bookDone: !!book._done, bookDust: n(coolCfg(store).polarBookDust)
  };
}
function iceFishStart(store, user) {
  const rounds = n(coolCfg(store).iceFishRounds);
  const f = iceFishOf(user) || { day: today(), log: [], cur: null };
  if (f.log.length >= rounds) return fail('already_done', 400, { iceFish: iceFishView(store, user) });
  // Rappel du meme trou si la page a ete rechargee : pas de nouveau tirage.
  if (!f.cur) { f.cur = icePath(); user = save(store, user, { IceFish: JSON.stringify(f) }); }
  return ok({ iceFish: iceFishView(store, user) });
}
function iceFishThrow(store, user, cell) {
  const f = iceFishOf(user);
  if (!f || !f.cur) return fail('no_run', 400, { iceFish: iceFishView(store, user) });
  cell = Number(cell);
  if (!Number.isInteger(cell) || cell < 0 || cell >= ICE_W * ICE_H) return fail('invalid_tile');
  const hole = f.cur.hole;
  const near = cell === hole ? 2 : iceNeighbors(hole).includes(cell) ? 1 : 0;
  // Pile dessus : les gros ; a cote : les courants ; loin : un petit capelan.
  const pool = near === 2 ? POLAR.slice(1) : near === 1 ? POLAR.slice(0, 3) : POLAR.slice(0, 1);
  let r = Math.random() * pool.reduce((s, p) => s + p.weight, 0);
  const fish = pool.find((p) => (r -= p.weight) <= 0) || pool[0];
  const book = parseJson(user.PolarBook, {});
  const first = !book[fish.key];
  book[fish.key] = n(book[fish.key]) + 1;
  let dust = fish.dust, text = `${fish.icon} ${fish.label} : +${fish.dust} ✨ et un poisson pour Moka`;
  if (!book._done && POLAR.every((p) => book[p.key])) {
    book._done = now();
    dust += n(coolCfg(store).polarBookDust);
    grantCosmetic(store, user.id, 'title-banquise', { type: 'title', label: 'Seigneur de la banquise' });
    text += ` · carnet polaire complet : +${n(coolCfg(store).polarBookDust)} ✨ et un titre !`;
  }
  f.log.push({ key: fish.key, label: fish.label, icon: fish.icon, near, first });
  f.cur = null;
  user = save(store, user, { IceFish: JSON.stringify(f), PolarBook: JSON.stringify(book), CatFish: n(user.CatFish) + 1, ...addDust(user, dust) });
  return ok({ hole, near, fish: { label: fish.label, icon: fish.icon, first }, toast: text, iceFish: iceFishView(store, user) });
}

// ------------------------------------------------------------------ grotte de cristal
const CAVE_TILES = 16;
const caveOf = (user) => { const c = parseJson(user.CrystalCave, null); return c && c.day === today() ? c : { day: today(), open: {} }; };
function caveView(store, user) { const c = caveOf(user), hits = n(coolCfg(store).caveHits); return { tiles: CAVE_TILES, hits, left: Math.max(0, hits - Object.keys(c.open).length), open: c.open }; }
function caveHit(store, user, tile) {
  const c = caveOf(user), v = caveView(store, user);
  tile = Number(tile);
  if (!Number.isInteger(tile) || tile < 0 || tile >= CAVE_TILES) return fail('invalid_tile');
  if (c.open[tile]) return fail('already_dug', 400, { cave: v });
  if (!v.left) return fail('already_done', 400, { cave: v });
  const fields = {};
  let item;
  if (tile === hash(`geode:${user.id}:${today()}`) % CAVE_TILES) {
    fields.KeyCount = n(user.KeyCount) + 1;
    Object.assign(fields, addDust(user, 50));
    item = { icon: '💠', label: 'La géode du jour : une clé et 50 ✨' };
  } else {
    const r = Math.random();
    if (r < 0.4) { const k = between(6, 18); Object.assign(fields, addDust(user, k)); item = { icon: '✨', label: `${k} poussières` }; }
    else if (r < 0.75) {
      const tier = Math.random() < 0.6 ? 1 : Math.random() < 0.75 ? 2 : 3;
      const m = rnd(MINERALS.filter((x) => x.tier === tier)), bag = { ...mineralsOf(user) };
      bag[m.key] = n(bag[m.key]) + 1;
      fields.Minerals = JSON.stringify(bag);
      item = { icon: '🔮', label: m.name };
    } else if (r < 0.92) { const k = between(1, 3); fields.Worms = n(user.Worms) + k; item = { icon: '🪱', label: `${k} ver${k > 1 ? 's' : ''}` }; }
    else { fields.BoneCount = n(user.BoneCount) + 1; item = { icon: '🦴', label: 'un os' }; }
  }
  c.open[tile] = item;
  user = save(store, user, { ...fields, CrystalCave: JSON.stringify(c) });
  return ok({ found: item, toast: `${item.icon} ${item.label}`, cave: caveView(store, user) });
}

// ------------------------------------------------------------------ mammouth congele
const MAMMOTH = 'cool-mammoth';
const PARTS = [['Les défenses', 'les défenses sont dégagées'], ['Le crâne', 'le crâne est dégagé'], ['Les pattes', 'les pattes sont dégagées'], ['Le mammouth entier', 'tout est dégagé']];
function mammothState(store) {
  const m = appGet(store, MAMMOTH, null);
  if (m && m.week === weekKey()) return m;
  const c = coolCfg(store);
  const active = store.getAll('Users').filter((u) => u.Pseudo && n(u.LastSeenAt) >= now() - 7 * 86400).length;
  return { week: weekKey(), goal: Math.max(n(c.mammothMin), n(c.mammothPerPlayer) * active), total: 0, by: {}, parts: 0 };
}
function mammothAdd(store, userId, k) {
  if (!(k > 0) || isTestUser(store, userId)) return null;
  const m = mammothState(store), c = coolCfg(store);
  if (m.parts >= PARTS.length) return m;
  m.total = Math.min(m.goal, m.total + k);
  m.by[userId] = n(m.by[userId]) + k;
  // Chaque partie degagee recompense tous ceux qui ont aide cette semaine.
  while (m.parts < PARTS.length && m.total >= (m.goal * (m.parts + 1)) / PARTS.length) {
    m.parts++;
    const last = m.parts === PARTS.length;
    for (const id of Object.keys(m.by).map(Number)) {
      const u = store.get('Users', id);
      if (!u) continue;
      save(store, u, { ...addDust(u, n(c.mammothDust)), ...(last ? { DinoSkulls: n(u.DinoSkulls) + 1 } : {}) });
      if (last) grantCosmetic(store, id, 'title-mammouth', { type: 'title', label: 'Ami du mammouth' });
      inbox(store, id, '🦣', last ? `Le mammouth est libre ! +${n(c.mammothDust)} ✨, un crâne de dino et le titre « Ami du mammouth ».` : `Mammouth congelé : ${PARTS[m.parts - 1][1]}. +${n(c.mammothDust)} ✨`);
    }
    addFeed(store, { kind: 'mammoth', icon: '🦣', text: last ? 'Le mammouth congelé de la semaine est entièrement dégagé !' : `Mammouth congelé : ${PARTS[m.parts - 1][1]} !` });
  }
  appSet(store, MAMMOTH, m);
  return m;
}
function mammothView(store, user) {
  const m = mammothState(store), c = coolCfg(store);
  return { goal: m.goal, total: m.total, mine: n(m.by[user.id]), helpers: Object.keys(m.by).length, parts: PARTS.map(([label], i) => ({ label, done: i < m.parts })), dust: n(c.mammothDust), torch: user.TorchDay !== today() && m.parts < PARTS.length, torchPoints: n(c.torchPoints) };
}
function mammothTorch(store, user) {
  const v = mammothView(store, user);
  if (!v.torch) return fail('already_done', 400, { mammoth: v });
  save(store, user, { TorchDay: today() });
  mammothAdd(store, user.id, v.torchPoints);
  return ok({ mammoth: mammothView(store, store.get('Users', user.id)), toast: `🔥 La glace fond : +${v.torchPoints} points pour le mammouth !` });
}
// Bus d'activite : boosters (carte sous la glace) et cases creusees (mammouth).
export function onEvents(store, events) {
  const out = [];
  const count = (type) => events.filter((e) => e.type === type).reduce((m, e) => m.set(e.userId, n(m.get(e.userId)) + (n(e.n) || 1)), new Map());
  if (ruleOn(store, 'cool.iceCard')) {
    const goal = Math.max(1, n(coolCfg(store).iceBoosters));
    for (const [id, k] of count('boosterOpened')) {
      const user = store.get('Users', id);
      const ice = user && iceCardOf(store, user, true);
      if (!ice || ice.done || n(ice.progress) >= goal) continue;
      const progress = Math.min(goal, n(ice.progress) + k);
      store.update('Users', id, { IceCard: JSON.stringify({ ...ice, progress }) });
      if (progress >= goal) out.push({ userId: id, kind: 'ice', icon: '🧊', label: 'Ta carte sous la glace est dégelée : viens la prendre sur la page Ouvrir !' });
    }
  }
  if (ruleOn(store, 'cool.mammoth')) for (const [id, k] of count('dig')) mammothAdd(store, id, k);
  return out;
}

// ------------------------------------------------------------------ serre d'hiver
function potView(store, user) {
  const c = coolCfg(store), p = parseJson(user.WinterPot, null);
  const readyAt = p ? n(p.at) + Math.round(n(c.potHours) * 3600) : 0;
  return { planted: !!p, readyAt, ready: !!p && readyAt <= now(), cost: n(c.potCost), hours: n(c.potHours), flowers: n(pantryOf(user).frost) };
}
function potPlant(store, user) {
  const v = potView(store, user);
  if (v.planted) return fail('no_free_plot', 400, { pot: v });
  if (n(user.StardustCount) < v.cost) return fail('not_enough_dust');
  user = save(store, user, { WinterPot: JSON.stringify({ at: now() }), ...addDust(user, -v.cost) });
  return ok({ pot: potView(store, user), toast: '🪴 Les bulbes de givre sont au chaud dans la serre.' });
}
function potHarvest(store, user) {
  const v = potView(store, user);
  if (!v.ready) return fail('nothing_ready', 400, { pot: v });
  const k = between(2, 3);
  user = save(store, user, { WinterPot: '', ...pantryFields(user, { frost: k }) });
  return ok({ pot: potView(store, user), toast: `💠 ${k} fleurs de givre pour la cuisine !` });
}

// ------------------------------------------------------------------ chocolat chaud
function chocoView(store, user) { const c = coolCfg(store); return { done: user.ChocoDay === today(), hours: n(c.chocoHours), flowers: n(pantryOf(user).frost), choices: DRINK_EFFECTS(store) }; }
function choco(store, user, body) {
  if (user.ChocoDay === today()) return fail('already_done', 400, { choco: chocoView(store, user) });
  const frost = body.frost === true || body.frost === 'true';
  if (frost && n(pantryOf(user).frost) < 1) return fail('missing_ingredients');
  const hours = n(coolCfg(store).chocoHours) * (frost ? 2 : 1);
  const d = drinkFields(store, user, String(body.effect || ''), hours);
  if (d.error) return d.error;
  user = save(store, user, { ChocoDay: today(), ...d.fields, ...(frost ? pantryFields(user, { frost: -1 }) : {}) });
  return ok({ choco: chocoView(store, user), toast: `☕ Chocolat chaud : ${d.text} pendant ${hours} h.` });
}

// ------------------------------------------------------------------ patinoire des dinos
const RINK_BOTS = ['Glaçon', 'Flocon', 'Igloo', 'Moufle', 'Banquise'];
const RINK_TICKS = 8;
function rinkView(store, user) {
  const last = parseJson(user.RinkDay, null);
  return { done: !!last && last.day === today(), last: last && last.day === today() ? last.race : null, wins: n(user.RinkWins), prizes: coolCfg(store).rinkDust, dinos: dinosOf(user).map((d) => rinkRunner(user, d)).filter(Boolean) };
}
function rinkRace(store, user, dinoId) {
  const v = rinkView(store, user);
  if (v.done) return fail('already_done', 400, { rink: v });
  const mine = v.dinos.find((d) => d.id === Number(dinoId));
  if (!mine) return fail('no_dino', 400, { rink: v });
  // Adversaires : des dinos d'autres joueurs (ils n'en savent rien et ne perdent rien), sinon des dinos du village.
  const others = store.getAll('Users').filter((u) => u.id !== user.id && u.Pseudo && u.Dinos).map((u) => { const d = rnd(dinosOf(u).map((x) => rinkRunner(u, x)).filter(Boolean)); return d && { name: d.name, owner: u.Pseudo, speed: d.speed }; }).filter(Boolean);
  const field = [{ name: mine.name, owner: user.Pseudo, speed: mine.speed, mine: true }];
  while (field.length < 4 && others.length) field.push(others.splice(Math.floor(Math.random() * others.length), 1)[0]);
  const bots = [...RINK_BOTS];
  while (field.length < 4) field.push({ name: bots.splice(Math.floor(Math.random() * bots.length), 1)[0], owner: 'le village', speed: 1 });
  for (const r of field) { let x = 0; r.steps = Array.from({ length: RINK_TICKS }, () => (x += r.speed * (0.6 + Math.random() * 0.8))); }
  const best = Math.max(...field.map((r) => r.steps[RINK_TICKS - 1]));
  const order = [...field].sort((a, b) => b.steps[RINK_TICKS - 1] - a.steps[RINK_TICKS - 1]);
  const race = field.map((r) => ({ name: r.name, owner: r.owner, mine: !!r.mine, place: order.indexOf(r) + 1, steps: r.steps.map((x) => Math.round((x / best) * 100)) }));
  const place = race.find((r) => r.mine).place, dust = n((v.prizes || [])[place - 1]);
  const wins = v.wins + (place === 1 ? 1 : 0);
  user = save(store, user, { RinkDay: JSON.stringify({ day: today(), race }), RinkWins: wins, ...addDust(user, dust), ...rinkTreat(user, mine.id) });
  if (wins >= 5) grantCosmetic(store, user.id, 'title-patineur', { type: 'title', label: 'Étoile de la patinoire' });
  return ok({ raced: true, place, rink: rinkView(store, user), toast: `⛸️ ${mine.name} finit ${place === 1 ? '1er' : place + 'e'} : +${dust} ✨ et un dino ravi !` });
}

// ------------------------------------------------------------------ nurserie
const eggsOf = (u) => { const e = parseJson(u.DinoEggs, []); return Array.isArray(e) ? e : []; };
function nurseryView(store, user) {
  const t = now(), c = coolCfg(store);
  const eggs = store.getAll('Users').filter((u) => u.id !== user.id && u.Pseudo && u.DinoEggs).flatMap((u) => eggsOf(u).filter((e) => n(e.hatchAt) > t && n(e.warmed) < 3).map((e) => ({ userId: u.id, pseudo: u.Pseudo, egg: e.id, hatchAt: n(e.hatchAt), seen: n(u.LastSeenAt) })));
  return { done: user.NurseDay === today(), dust: n(c.nurseryDust), minutes: Math.round(n(c.nurseryHours) * 60), eggs: eggs.sort((a, b) => b.seen - a.seen).slice(0, 12).map(({ seen, ...e }) => e) };
}
function nurseryWarm(store, user, body) {
  if (user.NurseDay === today()) return fail('already_done', 400, { nursery: nurseryView(store, user) });
  const other = store.get('Users', Number(body.toUserId));
  const list = other && other.id !== user.id ? eggsOf(other) : [];
  const egg = list.find((e) => n(e.id) === Number(body.egg) && n(e.hatchAt) > now() && n(e.warmed) < 3);
  if (!egg) return fail('unknown_egg', 400, { nursery: nurseryView(store, user) });
  const c = coolCfg(store);
  store.update('Users', other.id, { DinoEggs: JSON.stringify(list.map((e) => (e === egg ? { ...e, hatchAt: Math.max(now(), n(e.hatchAt) - Math.round(n(c.nurseryHours) * 3600)), warmed: n(e.warmed) + 1 } : e))), ...addDust(other, n(c.nurseryDust)) });
  inbox(store, other.id, '🥚', `${user.Pseudo} a couvé ton œuf : il éclora plus tôt, et +${n(c.nurseryDust)} ✨ pour toi.`);
  user = save(store, user, { NurseDay: today(), ...addDust(user, n(c.nurseryDust)) });
  return ok({ nursery: nurseryView(store, user), toast: `🥚 L’œuf de ${other.Pseudo} est bien au chaud : +${n(c.nurseryDust)} ✨ pour vous deux.` });
}

// ------------------------------------------------------------------ soiree pyjama
const petsOf = (store, user) => Object.keys(PETS).filter((k) => petAdopted(store, user, k) && (k !== 'paprika' || n(user.ForbiddenUnlocked) > 0));
function pajamaView(store, user) {
  const c = coolCfg(store), p = parseJson(user.Pajama, null), h = hourNow();
  const night = h >= n(c.pajamaFrom) || h < 4;
  const running = !!p && !p.claimed;
  return { from: n(c.pajamaFrom), hours: n(c.pajamaHours), love: n(c.pajamaLove), running, until: running ? n(p.until) : 0, ready: running && n(p.until) <= now(), guests: (running ? p.pets : petsOf(store, user).filter((k) => !onMission(user, k))).filter((k) => PETS[k]).map((k) => ({ pet: k, label: PETS[k].label, icon: PETS[k].icon })), canStart: !running && night && !(p && n(p.until) > now() - 8 * 3600) };
}
function pajamaStart(store, user) {
  const v = pajamaView(store, user);
  if (!v.canStart) return fail(v.running ? 'already_done' : 'too_early', 400, { pajama: v });
  if (!v.guests.length) return fail('no_pet', 400, { pajama: v });
  user = save(store, user, { Pajama: JSON.stringify({ until: now() + Math.round(v.hours * 3600), pets: v.guests.map((g) => g.pet) }) });
  return ok({ pajama: pajamaView(store, user), toast: '🌙 Bonne nuit les compagnons ! Ils se réveilleront avec des souvenirs.' });
}
function pajamaClaim(store, user) {
  const v = pajamaView(store, user);
  if (!v.ready) return fail('not_ready', 400, { pajama: v });
  const p = parseJson(user.Pajama, {});
  const lucky = rnd(v.guests);
  let u = { ...user }, souvenir = null;
  const fields = { Pajama: JSON.stringify({ ...p, claimed: true }) };
  for (const g of v.guests) {
    const f = { PetLove: loveFields(store, u, g.pet, v.love) };
    const ev = companionEvent(store, { ...u, ...f }, g.pet, { xp: 15, souvenirChance: g === lucky ? 1 : 0 });
    Object.assign(f, ev.fields);
    if (ev.souvenir) souvenir = ev.souvenir;
    Object.assign(fields, f);
    u = { ...u, ...f };
  }
  user = save(store, user, fields);
  return ok({ pajama: pajamaView(store, user), toast: `☀️ Tout le monde est réveillé : +${v.love} d’affection${souvenir ? ` et un souvenir (${souvenir.icon} ${souvenir.label})` : ''} !` });
}

// ------------------------------------------------------------------ pulls tricotes
export const KNIT_COLORS = ['#ef4444', '#3b82f6', '#22c55e', '#f59e0b', '#a855f7', '#f8fafc'];
export const KNIT_PATTERNS = ['flocon', 'rayures', 'sapin', 'coeur'];
const knitOf = (user) => { const k = parseJson(user.Knit, null); return { wool: 0, day: '', sweaters: {}, ...(k && typeof k === 'object' ? k : {}) }; };
function knitView(store, user) {
  const k = knitOf(user), c = coolCfg(store);
  return { wool: n(k.wool), canGather: k.day !== today(), gather: n(c.woolPerDay), cost: n(c.sweaterWool), love: n(c.sweaterLove), colors: KNIT_COLORS, patterns: KNIT_PATTERNS, pets: petsOf(store, user).map((p) => ({ pet: p, label: PETS[p].label, icon: PETS[p].icon, sweater: k.sweaters[p] || null })) };
}
function knitGather(store, user) {
  const k = knitOf(user);
  if (k.day === today()) return fail('already_done', 400, { knit: knitView(store, user) });
  k.day = today();
  k.wool = n(k.wool) + n(coolCfg(store).woolPerDay);
  user = save(store, user, { Knit: JSON.stringify(k) });
  return ok({ knit: knitView(store, user), toast: `🧶 +${n(coolCfg(store).woolPerDay)} pelotes de laine.` });
}
function knitMake(store, user, body) {
  const v = knitView(store, user), k = knitOf(user);
  const pet = v.pets.find((p) => p.pet === String(body.pet || ''));
  if (!pet) return fail('unknown_pet');
  if (!KNIT_COLORS.includes(body.color) || !KNIT_PATTERNS.includes(body.pattern)) return fail('invalid_choice');
  if (v.wool < v.cost) return fail('not_enough_wool', 400, { knit: v });
  const first = !k.sweaters[pet.pet];
  k.wool = v.wool - v.cost;
  k.sweaters[pet.pet] = { c: body.color, p: body.pattern };
  // Affection au premier pull seulement ; en refaire un change juste le dessin.
  user = save(store, user, { Knit: JSON.stringify(k), ...(first ? { PetLove: loveFields(store, user, pet.pet, v.love) } : {}) });
  const all = knitView(store, user).pets;
  const full = all.length >= 5 && all.every((p) => p.sweater) && grantCosmetic(store, user.id, 'title-tricoteur', { type: 'title', label: 'Doigts de laine' });
  return ok({ knit: knitView(store, user), toast: `🧶 ${pet.label} adore son nouveau pull${first ? ` : +${v.love} d’affection` : ''} !${full ? ' Tout le monde est habillé : titre « Doigts de laine » !' : ''}` });
}

// ------------------------------------------------------------------ aurore boreale
function auroraView(store, user) { const a = auroraState(store); return a && { ...a, dust: n(coolCfg(store).auroraDust), claimed: user.AuroraDay === today() }; }
function auroraClaim(store, user) {
  const a = auroraView(store, user);
  if (!a.active) return fail('aurora_closed', 400, { aurora: a });
  if (a.claimed) return fail('already_claimed', 400, { aurora: a });
  save(store, user, { AuroraDay: today(), ...addDust(user, a.dust) });
  return ok({ toast: `🌌 Quelle lumière ! +${a.dust} ✨` });
}

// ================================================================== route
// Ce qui est pret a etre recupere sans choix a faire : centre des recompenses
// (shell.js), et donc bouton « Tout recuperer » de la Journee sans pression.
function readyActions(store, user, st) {
  const out = [];
  if (st.iceCard && st.iceCard.ready) out.push('icecard-claim');
  if (st.freezer && st.freezer.ready) out.push('freezer-claim');
  if (st.pajama && st.pajama.ready) out.push('pajama-claim');
  if (st.pot && st.pot.ready) out.push('pot-harvest');
  if (st.knit && st.knit.canGather) out.push('knit-gather');
  if (st.mammoth && st.mammoth.torch) out.push('mammoth-torch');
  if (st.aurora && st.aurora.active && !st.aurora.claimed) out.push('aurora-claim');
  return out;
}
function status(store, user) {
  // Jeu ferme dans ce mode (Admin > Économie) : rien a proposer non plus.
  const on = (k) => ruleOn(store, 'cool.' + k) && !ruleBlocked(store, 'cool.' + k);
  const out = {};
  const w = waxSettle(store, user);
  user = w.user;
  if (w.note) out.notes = [w.note];
  if (on('cozyPack')) out.cozyPack = { used: user.CozyDay === today() };
  const ice = parseJson(user.IceCard, null);
  if (on('iceCard') || (ice && !ice.done && n(ice.progress) >= n(coolCfg(store).iceBoosters))) { out.iceCard = iceCardView(store, user); user = store.get('Users', user.id); }
  const snow = snowExtension(store);
  if (snow) out.snow = { extensionId: snow.id, name: snow.Name, chance: Math.round(n(coolCfg(store).snowChance) * 100) };
  if (on('freezer') || parseJson(user.Freezer, null)) out.freezer = { ...freezerView(store, user), open: on('freezer') };
  if (on('wax') || parseJson(user.CareWax, null)) out.wax = { ...waxView(store, user), open: on('wax') };
  if (on('snowglobe')) out.snowglobe = { current: globeView(store, user), decors: GLOBE_DECORS };
  if (on('iceFishing')) out.iceFish = iceFishView(store, user);
  if (on('crystalCave')) out.cave = caveView(store, user);
  if (on('mammoth')) out.mammoth = mammothView(store, user);
  if (on('winterGreenhouse') || parseJson(user.WinterPot, null)) out.pot = { ...potView(store, user), open: on('winterGreenhouse') };
  if (on('noFailCook')) out.noFail = true;
  if (on('hotChocolate')) out.choco = chocoView(store, user);
  if (on('iceRink')) out.rink = rinkView(store, user);
  if (on('nursery')) out.nursery = nurseryView(store, user);
  const pj = parseJson(user.Pajama, null);
  if (on('pajama') || (pj && !pj.claimed)) out.pajama = { ...pajamaView(store, user), open: on('pajama') };
  if (on('knitwear')) out.knit = knitView(store, user);
  if (on('fireside')) out.fireside = true;
  const a = auroraView(store, user);
  if (a) out.aurora = a;
  out.ready = readyActions(store, user, out);
  if (on('oneButton')) out.oneButton = true;
  return out;
}
const ACTIONS = {
  'icecard-claim': [null, iceCardClaim], 'freezer-claim': [null, freezerClaim], 'pajama-claim': [null, pajamaClaim], 'pot-harvest': [null, potHarvest],
  'freezer-start': ['freezer', (s, u, b) => freezerStart(s, u, b.pullIds)], 'wax-set': ['wax', (s, u, b) => waxSet(s, u, b.pullId)], 'globe-set': ['snowglobe', globeSet],
  'icefish-start': ['iceFishing', iceFishStart], 'icefish-throw': ['iceFishing', (s, u, b) => iceFishThrow(s, u, b.cell)], 'cave-hit': ['crystalCave', (s, u, b) => caveHit(s, u, b.tile)],
  'mammoth-torch': ['mammoth', mammothTorch], 'pot-plant': ['winterGreenhouse', potPlant], 'choco': ['hotChocolate', choco], 'rink-race': ['iceRink', (s, u, b) => rinkRace(s, u, b.dino)],
  'nursery-warm': ['nursery', nurseryWarm], 'pajama-start': ['pajama', pajamaStart], 'knit-gather': ['knitwear', knitGather], 'knit-make': ['knitwear', knitMake], 'aurora-claim': ['aurora', auroraClaim]
};
function handle({ store, body }) {
  const user = userById(store, body.userId);
  if (!user) return fail('unknown_user', 404);
  const action = body.action || 'status';
  if (action === 'status') return ok(status(store, user));
  const a = Object.hasOwn(ACTIONS, action) ? ACTIONS[action] : null;
  if (!a) return fail('unknown_action');
  if (a[0] && (!ruleOn(store, 'cool.' + a[0]) || ruleBlocked(store, 'cool.' + a[0]))) return fail('wrong_mode', 400, { rule: 'cool.' + a[0] });
  return a[1](store, user, body);
}

export const routes = { 'POST cool-plus': handle };

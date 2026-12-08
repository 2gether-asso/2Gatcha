// Tests des exclusivites Hard et Chaos (2026-11-29, modex.js), du comptoir du
// pecheur (bait.js) et du distributeur a dinos « un peu de tout ».
// Base de selftest, aucun reseau.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Store } from '../src/store.js';
import { createNative } from '../src/native/index.js';
import { parisDay } from '../src/native/common.js';
import { applyPreset } from '../src/native/presets.js';
import { weekKey } from '../src/native/levels.js';
import { parisEpoch } from '../src/native/daily.js';
import * as modex from '../src/native/modex.js';
import { ruleOn } from '../src/native/moderules.js';
import { seedMult } from '../src/native/garden.js';
import { setTodayForTests } from '../src/native/advent.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = path.join(os.tmpdir(), `2gatcha-modes29-${process.pid}.sqlite`);
const clean = () => { for (const sfx of ['', '-wal', '-shm']) fs.rmSync(tmp + sfx, { force: true }); };
clean();
execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(here, 'selftest.js')], { env: { ...process.env, KEEP_DB: tmp }, stdio: 'ignore' });

const store = new Store(tmp, { lenient: true });
const native = createNative({ store, withLock: (fn) => fn() });
const post = (p, body) => { native.beforeRequest(body, {}, p); const r = native.run('POST', p, { body, query: {} }); native.endRequest(); return r; };
const call = (body) => post('mode-x', body).json;
const t = () => Math.floor(Date.now() / 1000);
const mk = (pseudo, extra = {}) => store.create('Users', { Pseudo: pseudo, DiscordId: 'd' + pseudo, BoosterCount: 10, StardustCount: 5000, XP: 100, LastSeenAt: t(), ...extra });
const me = mk('Hardi');
const rival = mk('Rival', { XP: 90 });
const get = (u) => store.get('Users', u.id);
const cards = store.getAll('Cards').filter((c) => c.Active !== false && !c.IsPromo);
const pull = (u, card, extra = {}) => store.create('Pulls', { User: u.id, Card: card.id, SerialNumber: Math.floor(Math.random() * 1e6), Finish: 'normal', Quality: 'good', ObtainedAt: t(), ...extra });
const realRandom = Math.random;
const withRandom = (v, fn) => { Math.random = () => v; try { return fn(); } finally { Math.random = realRandom; } };

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(' ok  ' + name); } catch (e) { console.log('FAIL ' + name + '\n     ' + (e.stack || e.message).split('\n').slice(0, 8).join('\n     ')); process.exitCode = 1; }
}

// ================================================================== HARD
applyPreset(store, 'hard', 'test');
// Session commencee il y a une heure (pari possible).
const lp = store.getAll('AppSettings').find((r) => r.Key === 'last-preset' || (r.Value || '').includes('"key":"hard"'));
if (lp) store.update('AppSettings', lp.id, { Value: JSON.stringify({ key: 'hard', at: t() - 3600, by: 'test' }) });

await test('hard : les 10 regles jouent, pas celles du Chaos', () => {
  for (const k of ['hard.descent', 'hard.mercenary', 'hard.wager', 'hard.auction', 'hard.raids', 'hard.rations', 'hard.duel', 'hard.amulet', 'hard.track', 'hard.wanted']) assert.ok(ruleOn(store, k), k);
  assert.ok(!ruleOn(store, 'chaos.swap'));
  assert.equal(call({ userId: me.id, action: 'swap-put', pullId: 1 }).error, 'wrong_mode');
  const st = call({ userId: me.id, action: 'status' });
  assert.ok(st.descent && st.wager && st.auction && st.duel && st.track && st.amulet, Object.keys(st).join(','));
});

await test('descente : creuser, remonter, une fois par jour ; eboulement = tout perdu', () => {
  assert.equal(call({ userId: me.id, action: 'descent-start' }).descent.state, 'run');
  for (let i = 0; i < 6; i++) withRandom(0.99, () => call({ userId: me.id, action: 'descent-dig' }));
  const before = get(me);
  const r = call({ userId: me.id, action: 'descent-up' });
  assert.ok(r.cashed.dust > 0 && r.cashed.ember === 1, JSON.stringify(r.cashed));
  assert.equal(Number(get(me).EmberStones), Number(before.EmberStones || 0) + 1);
  assert.equal(r.descent.best, 6);
  assert.equal(call({ userId: me.id, action: 'descent-start' }).error, 'already_done');
  // Eboulement (jour suivant simule).
  store.update('Users', me.id, { HardDescent: JSON.stringify({ day: '2000-01-01', best: 6 }) });
  call({ userId: me.id, action: 'descent-start' });
  withRandom(0.99, () => call({ userId: me.id, action: 'descent-dig' }));
  const c = withRandom(0, () => call({ userId: me.id, action: 'descent-dig' }));
  assert.ok(c.collapsed && c.descent.state === 'done' && c.descent.pot.dust === 0);
});

await test('pari du survivant : mise, jour ouvert, perdu si un jour manque, paye a la fin', () => {
  const r = call({ userId: me.id, action: 'wager-pledge', stake: 3 });
  assert.equal(r.wager.wager.stake, 3);
  assert.equal(Number(get(me).BoosterCount), 7);
  const pack = { status: 200, json: { cards: [{ cardId: cards[0].id, serialNumber: 1, name: 'x', finish: 'holo', rarity: { key: 'commune' } }], batchId: 'b-w' } };
  modex.afterWorkflow({ store, path: 'open-pack', request: { body: { userId: me.id } }, response: pack });
  assert.ok(JSON.parse(get(me).HardWager).days.includes(parisDay(0)));
  // Un jour manque avant aujourd'hui : perdu.
  const w = JSON.parse(get(me).HardWager);
  store.update('Users', me.id, { HardWager: JSON.stringify({ ...w, from: '2000-01-01' }) });
  assert.match(modex.wagerSettle(store, get(me)).text, /perdu/);
  // Tenu jusqu'a la fin du Hard : paye x2.
  store.update('Users', rival.id, { HardWager: JSON.stringify({ session: 1, stake: 2, from: parisDay(0), days: [parisDay(0)] }) });
  applyPreset(store, 'medium', 'test');
  const b = Number(get(rival).BoosterCount);
  assert.match(modex.wagerSettle(store, get(rival)).text, /tenu/);
  assert.equal(Number(get(rival).BoosterCount), b + 4);
  applyPreset(store, 'hard', 'test');
});

await test('enchere a l aveugle : mises cachees, gagnant = carte Braise, perdant rembourse', () => {
  const a = call({ userId: me.id, action: 'status' }).auction;
  assert.ok(a.card && a.min === 200);
  assert.equal(call({ userId: me.id, action: 'auction-bid', amount: 100 }).error, 'bid_too_low');
  call({ userId: me.id, action: 'auction-bid', amount: 300 });
  call({ userId: rival.id, action: 'auction-bid', amount: 250 });
  const r = call({ userId: me.id, action: 'auction-bid', amount: 400 });
  assert.equal(r.auction.mine, 400);
  assert.equal(r.auction.bidders, 2);
  const rivalDust = Number(get(rival).StardustCount);
  // Semaine finie.
  const row = store.getAll('AppSettings').find((x) => x.Key === 'hard-auction');
  store.update('AppSettings', row.id, { Value: JSON.stringify({ ...JSON.parse(row.Value), week: '2000-01-03' }) });
  call({ userId: me.id, action: 'status' });
  const won = store.getAll('Pulls').find((p) => p.BatchId === 'auction-2000-01-03');
  assert.ok(won && Number(won.User) === me.id && won.Edition === 'ember' && won.Finish === 'rainbow');
  assert.ok(Number(get(rival).StardustCount) >= rivalDust + 250, 'perdant rembourse');
});

await test('rations : protegent 24 h (parapluie), une par jour', () => {
  store.update('Users', me.id, { Pantry: JSON.stringify({ veg: 5, herb: 2, mush: 2 }), HardShieldUntil: 0, HardRationDay: '' });
  const r = call({ userId: me.id, action: 'ration-cook' });
  assert.ok(r.ration.until > t() + 23 * 3600);
  assert.equal(call({ userId: me.id, action: 'ration-cook' }).error, 'already_done');
});

await test('duel : paires de niveau proche, score = cartes de la semaine, vainqueur paye', () => {
  pull(me, cards.find((c) => c.Rarity) || cards[0]);
  const d = call({ userId: me.id, action: 'status' }).duel;
  assert.ok(d.opponent, JSON.stringify(d));
  assert.ok(d.me > 0);
  const row = store.getAll('AppSettings').find((x) => x.Key === 'hard-duel');
  const v = JSON.parse(row.Value);
  const pair = v.pairs.find((p) => p.includes(me.id));
  // Semaine passee : les cartes d'aujourd'hui comptent pour la semaine « finie » simulee.
  store.update('AppSettings', row.id, { Value: JSON.stringify({ ...v, week: '2000-01-03', pairs: [pair] }) });
  pull(me, cards[0], { ObtainedAt: parisEpoch('2000-01-03', 12) });
  const boosters = Number(get(me).BoosterCount);
  modex.afterWorkflow({ store, path: 'booster-status', request: { body: {}, query: { userId: me.id } }, response: { status: 200, json: {} } });
  assert.ok(JSON.parse(store.getAll('AppSettings').find((x) => x.Key === 'hard-duel').Value).settled, 'semaine reglee');
  assert.equal(Number(get(me).BoosterCount), boosters + 1, 'vainqueur paye');
  assert.ok(Number(get(me).HardDuelWins) >= 1);
});

await test('amulette : pierre sertie, cartes normales parfois en Holo (permanent)', () => {
  store.update('Users', me.id, { EmberStones: 2, EmberAmulet: 0 });
  assert.equal(call({ userId: me.id, action: 'amulet-set' }).amulet.level, 1);
  const p = pull(me, cards[0], { BatchId: 'b-am' });
  const json = { cards: [{ cardId: cards[0].id, serialNumber: p.SerialNumber, name: cards[0].Name, finish: 'normal', rarity: { key: 'commune' } }], batchId: 'b-am' };
  applyPreset(store, 'medium', 'test');
  withRandom(0.001, () => modex.afterWorkflow({ store, path: 'open-pack', request: { body: { userId: me.id } }, response: { status: 200, json } }));
  assert.equal(json.cards[0].finish, 'holo');
  assert.equal(store.get('Pulls', p.id).Finish, 'holo');
  applyPreset(store, 'hard', 'test');
});

await test('piste Survivant : defi atteint = recompense, une seule fois', () => {
  const tr = call({ userId: me.id, action: 'status' }).track;
  assert.equal(tr.length, 10);
  modex.trackBump(store, me.id, 'depth', 6, 'max');
  const d = Number(get(me).StardustCount);
  const r = call({ userId: me.id, action: 'track-claim', i: 0 });
  assert.equal(r.claimed.dust, 150);
  assert.equal(Number(get(me).StardustCount), d + 150);
  assert.equal(call({ userId: me.id, action: 'track-claim', i: 0 }).error, 'already_claimed');
  assert.equal(call({ userId: me.id, action: 'track-claim', i: 1 }).error, 'goal_not_reached');
});

await test('avis de recherche : +15 % contre le premier du classement, perdu une fois vole', () => {
  store.update('Users', rival.id, { HardSession: 999999, HardScore: 500 });
  const row = store.getAll('AppSettings').find((x) => x.Key === 'hard-wanted');
  if (row) store.delete('AppSettings', row.id);
  assert.equal(modex.wantedBonus(store, rival.id), 0.15);
  assert.equal(modex.wantedBonus(store, me.id), 0);
  modex.wantedRobbed(store, rival.id);
  assert.equal(modex.wantedBonus(store, rival.id), 0);
});

await test('mercenaire : 12 h proposees en Hard (niveau 10), refusees hors Hard', () => {
  const st = post('companions', { userId: me.id, action: 'status' }).json;
  if (st.enabled === false) return;
  assert.ok(st.hours.includes(12) && st.mercenary, JSON.stringify(st.hours));
  // Depart d'un contrat (niveau 10 force).
  const c = JSON.parse(get(me).Companions || '{}');
  const pet = st.pets && st.pets[0] && st.pets[0].pet;
  if (pet && st.places && st.places.length) {
    const xp = { ...(c.xp || {}) }; xp[pet] = 1e6;
    store.update('Users', me.id, { Companions: JSON.stringify({ ...c, xp }) });
    const r = post('companions', { userId: me.id, action: 'mission', pet, hours: 12, place: st.places.find((p) => !p.night).key }).json;
    if (!r.error) assert.equal(r.departed.hours, 12);
    else assert.ok(['level_too_low', 'pet_not_adopted', 'not_adopted'].includes(r.error), r.error);
  }
  applyPreset(store, 'medium', 'test');
  assert.ok(!post('companions', { userId: me.id, action: 'status' }).json.hours.includes(12));
  applyPreset(store, 'hard', 'test');
});

await test('raids : resolus apres l heure, victoire = pierre de braise', () => {
  store.update('Users', me.id, { Dinos: JSON.stringify([{ id: 1, name: 'Rex', species: 'trex', food: 100, happy: 100, at: t() }]), HardRaid: '', EmberStones: 0 });
  const r = withRandom(0.0001, () => modex.raidResolve(store, get(me)));
  const h = Number(new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: 'numeric', hour12: false }).format(new Date()));
  if (h < 9) return; // trop tot dans la journee pour un raid
  if (!r) return; // l'heure du raptor n'est pas encore passee aujourd'hui
  assert.ok(r.win);
  assert.equal(Number(get(me).EmberStones), 1);
  assert.equal(modex.raidResolve(store, get(me)), null, 'un raid par jour');
});

// ================================================================== CHAOS
await test('chaos : les regles changent avec le mode', () => {
  applyPreset(store, 'chaos', 'test');
  assert.ok(ruleOn(store, 'chaos.swap') && !ruleOn(store, 'hard.descent'));
  assert.equal(call({ userId: me.id, action: 'descent-start' }).error, 'wrong_mode');
  const st = call({ userId: me.id, action: 'status' });
  assert.ok(st.swap && st.ghost && st.mutation && st.clock && st.trap, Object.keys(st).join(','));
  assert.ok(st.amulet, 'amulette visible (deja sertie)');
});

await test('roulette d echange : mise en attente puis echange avec le joueur suivant', () => {
  const [c1, c2] = [cards[0], cards[1]];
  const a1 = pull(me, c1), a2 = pull(me, c1);
  const b1 = pull(rival, c2), b2 = pull(rival, c2);
  const r1 = call({ userId: me.id, action: 'swap-put', pullId: a2.id });
  assert.ok(r1.queued);
  assert.equal(call({ userId: me.id, action: 'swap-put', pullId: a1.id }).error, 'already_done');
  const r2 = call({ userId: rival.id, action: 'swap-put', pullId: b2.id });
  assert.ok(r2.swapped, JSON.stringify(r2));
  assert.equal(Number(store.get('Pulls', a2.id).User), rival.id);
  assert.equal(Number(store.get('Pulls', b2.id).User), me.id);
  void b1;
});

await test('monde a l envers : les communes remontent (plafond Legendaire)', () => {
  const commune = cards.find((c) => store.get('Rarities', Number(c.Rarity))?.Key === 'commune');
  const p = pull(me, commune, { BatchId: 'b-up' });
  const json = { cards: [{ cardId: commune.id, serialNumber: p.SerialNumber, name: commune.Name, finish: 'normal', rarity: { key: 'commune' } }], batchId: 'b-up' };
  withRandom(0.001, () => modex.afterWorkflow({ store, path: 'open-pack', request: { body: { userId: me.id } }, response: { status: 200, json } }));
  assert.ok(json.upsideDown);
  assert.notEqual(json.cards[0].rarity.key, 'commune');
});

await test('chimere : deux doublons differents fusionnes, galerie', () => {
  const [c1, c2] = [cards[2], cards[3]];
  pull(me, c1); const x = pull(me, c1); pull(me, c2); const y = pull(me, c2);
  const r = call({ userId: me.id, action: 'chimera-fuse', a: x.id, b: y.id });
  assert.ok(r.chimera && r.chimera.name, JSON.stringify(r));
  assert.ok(!store.get('Pulls', x.id) && !store.get('Pulls', y.id));
  assert.equal(r.chimeras.list.length, 1);
  const lone = pull(me, cards[4]);
  assert.equal(call({ userId: me.id, action: 'chimera-fuse', a: lone.id, b: y.id }).error, 'not_a_spare');
});

await test('metiers echanges : deux compagnons, une fois par jour', () => {
  // Le test mercenaire (plus haut) laisse un compagnon en mission de 12 h :
  // tout le monde rentre, sinon job-claim refuse (pet_on_mission).
  const comp = JSON.parse(get(me).Companions || '{}');
  store.update('Users', me.id, { PetsAdopted: JSON.stringify({ milo: 1, moka: 1 }), ChaosJobDay: '', Companions: JSON.stringify({ ...comp, mission: {} }) });
  const r = call({ userId: me.id, action: 'job-claim' });
  assert.ok(r.items.length >= 2, JSON.stringify(r).slice(0, 200));
  assert.equal(call({ userId: me.id, action: 'job-claim' }).error, 'already_done');
});

await test('horloge detraquee : facteur 0,5 / 1 / 1,5, applique a la plantation', () => {
  const f = modex.clockFactor(store);
  assert.ok([0.5, 1, 1.5].includes(f));
  assert.equal(seedMult({ clock: 0.5 }) * 2, seedMult({}));
  applyPreset(store, 'medium', 'test');
  assert.equal(modex.clockFactor(store), 1);
  applyPreset(store, 'chaos', 'test');
});

await test('carte fantome : jauge du serveur, carte Glitch pour les participants', () => {
  const json = { cards: Array.from({ length: 5 }, () => ({ cardId: cards[0].id, serialNumber: -1, finish: 'holo', rarity: { key: 'commune' } })), batchId: 'b-g' };
  modex.afterWorkflow({ store, path: 'open-pack', request: { body: { userId: me.id } }, response: { status: 200, json } });
  const g = call({ userId: me.id, action: 'status' }).ghost;
  assert.ok(g.mine >= 1);
  assert.equal(call({ userId: me.id, action: 'ghost-claim' }).error, 'goal_not_reached');
  const row = store.getAll('AppSettings').find((x) => x.Key === 'chaos-ghost');
  store.update('AppSettings', row.id, { Value: JSON.stringify({ ...JSON.parse(row.Value), count: 100000 }) });
  const r = call({ userId: me.id, action: 'ghost-claim' });
  assert.equal(r.card.edition, 'glitch');
  assert.equal(call({ userId: rival.id, action: 'ghost-claim' }).error, 'not_contributor');
});

await test('transmissions corrompues : code du jour dans le fil, 404 une fois par jour', () => {
  call({ userId: me.id, action: 'status' });
  const feed = store.getAll('ServerFeed').find((f) => /C0RR-/.test(f.Text || ''));
  assert.ok(feed, 'code poste dans le fil');
  const code = feed.Text.match(/C0RR-[0-9A-Z]{4}/)[0];
  assert.equal(call({ userId: me.id, action: 'code-redeem', code: 'C0RR-XXXX' }).error, 'invalid_code');
  assert.equal(call({ userId: me.id, action: 'code-redeem', code: code.toLowerCase() }).dust, 120);
  assert.equal(call({ userId: me.id, action: 'code-redeem', code }).error, 'already_claimed');
  assert.equal(call({ userId: me.id, action: 'trap-claim' }).dust, 80);
  assert.equal(call({ userId: me.id, action: 'trap-claim' }).error, 'already_claimed');
});

await test('mutation votee : vote, carte elue le lendemain en Glitch a l ouverture', () => {
  const m = call({ userId: me.id, action: 'status' }).mutation;
  assert.equal(m.candidates.length, 3);
  const pick = m.candidates[1].cardId;
  call({ userId: me.id, action: 'mutation-vote', cardId: pick });
  // Lendemain simule.
  const row = store.getAll('AppSettings').find((x) => x.Key === 'chaos-mutation');
  store.update('AppSettings', row.id, { Value: JSON.stringify({ ...JSON.parse(row.Value), day: '2000-01-01' }) });
  assert.equal(modex.mutatedCardToday(store), pick);
  const card = store.get('Cards', pick);
  const p = pull(me, card, { BatchId: 'b-mut' });
  const json = { cards: [{ cardId: pick, serialNumber: p.SerialNumber, name: card.Name, finish: 'holo', rarity: { key: 'commune' } }], batchId: 'b-mut' };
  // Hasard fixe : pas de booster a l'envers qui changerait la carte.
  withRandom(0.99, () => modex.afterWorkflow({ store, path: 'open-pack', request: { body: { userId: me.id } }, response: { status: 200, json } }));
  assert.equal(store.get('Pulls', p.id).Edition, 'glitch');
});

await test('cuisine absurde : une marmite inconnue donne un plat glitche (qualite parfaite)', () => {
  store.update('Users', me.id, { Pantry: JSON.stringify({ veg: 5, berry: 5 }), Dishes: '[]' });
  const r = withRandom(0.1, () => post('cook', { userId: me.id, action: 'cook', pot: { veg: 1, berry: 1 } }).json);
  if (r.error) assert.fail(JSON.stringify(r).slice(0, 200));
  assert.equal(r.cooked.key, 'glitche', JSON.stringify(r.cooked));
  assert.ok(r.cooked.glitched);
  const dishes = JSON.parse(get(me).Dishes || '[]');
  assert.ok(dishes.some((d) => d.key === 'glitche' && d.q === 3) || r.eaten, JSON.stringify(dishes));
});

await test('oeufs mutants et cuisine absurde : actifs en Chaos', () => {
  const st = call({ userId: me.id, action: 'status' });
  assert.ok(st.mutantEggs && st.absurdCooking);
});

// ================================================================== tous modes
await test('comptoir du pecheur : vers -> engrais / poisson, appats -> cle (plafond semaine)', () => {
  store.update('Users', me.id, { Worms: 25, GoldBait: 40, DinoPoop: 0, CatFish: 0, KeyCount: 0, BaitWeek: '' });
  const s = post('bait-exchange', { userId: me.id, action: 'status' }).json;
  assert.equal(s.offers.find((o) => o.key === 'compost').max, 2);
  assert.equal(post('bait-exchange', { userId: me.id, action: 'compost', n: 2 }).json.exchanged.n, 2);
  assert.equal(Number(get(me).Worms), 5);
  assert.equal(Number(get(me).DinoPoop), 2);
  assert.equal(post('bait-exchange', { userId: me.id, action: 'catfish' }).json.error, 'not_enough_worms');
  assert.equal(post('bait-exchange', { userId: me.id, action: 'key', n: 5 }).json.exchanged.n, 5);
  assert.equal(post('bait-exchange', { userId: me.id, action: 'key' }).json.error, 'weekly_cap');
  assert.equal(Number(get(me).GoldBait), 25);
  assert.equal(post('bait-exchange', { userId: me.id, action: 'booster', n: 2 }).json.exchanged.n, 2);
});

await test('distributeur « un peu de tout » : chaque nourriture a tour de role', () => {
  store.update('Users', me.id, { Dinos: JSON.stringify([{ id: 1, name: 'Rex', species: 'trex', food: 100, happy: 100, at: t() }]), DinoFood: JSON.stringify({ fish: 50, shrimp: 50, seaweed: 50 }), Worms: 40, DinoFeeder: JSON.stringify({ level: 1, stock: {} }) });
  const r = post('dino', { userId: me.id, action: 'feederFill' }).json;
  assert.ok(r.feederFilled > 0, JSON.stringify(r).slice(0, 200));
  const f = JSON.parse(get(me).DinoFeeder).stock;
  const kinds = ['fish', 'shrimp', 'seaweed', 'worm'].filter((k) => Number(f[k]) > 0);
  assert.ok(kinds.length >= 3, JSON.stringify(f));
});

await test('calendrier de l Avent : case du jour, rattrapage paye, pas d avance, 24 cases = bonus', () => {
  const adv = (body) => post('advent', { userId: me.id, ...body }).json;
  setTodayForTests(() => '2026-11-30');
  assert.equal(adv({ action: 'status' }).enabled, false);
  assert.equal(adv({ action: 'open' }).error, 'advent_closed');
  setTodayForTests(() => '2026-12-06');
  store.update('Users', me.id, { Advent: '', StardustCount: 10000, BoosterCount: 0 });
  const st = adv({ action: 'status' });
  assert.ok(st.enabled && st.canToday && st.today === 6);
  assert.equal(st.boxes[5].state, 'today');
  assert.ok(!st.boxes[6].items, 'contenu jamais devoile a l avance');
  const r = adv({ action: 'open' });
  assert.equal(r.opened.day, 6);
  assert.equal(Number(get(me).BoosterCount), 1, 'Saint-Nicolas : 1 booster');
  assert.equal(adv({ action: 'open' }).error, 'already_done');
  assert.equal(adv({ action: 'open', day: 7 }).error, 'not_yet');
  const dust = Number(get(me).StardustCount);
  const c = adv({ action: 'open', day: 1 });
  assert.ok(c.opened.catchup);
  assert.ok(Number(get(me).StardustCount) < dust + 50, 'rattrapage paye');
  // Le 24 : on rattrape tout, la 24e case donne le bonus.
  setTodayForTests(() => '2026-12-24');
  store.update('Users', me.id, { StardustCount: 1e6 });
  let last;
  for (let d = 1; d <= 24; d++) { const x = adv({ action: 'open', day: d }); if (!x.error) last = x; }
  assert.ok(last.completeBonus, 'bonus des 24 cases');
  assert.ok(store.getAll('Pulls').some((p) => Number(p.User) === me.id && p.Edition === 'snow'), 'cartes enneigees');
  assert.equal(adv({ action: 'status' }).count, 24);
  setTodayForTests(null);
});

store.db.close();
clean();
console.log(`\n${passed} tests des exclusivites Hard / Chaos ok`);

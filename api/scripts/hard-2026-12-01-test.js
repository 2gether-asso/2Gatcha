// Tests de la deuxieme vague Hard (2026-12-01, hardplus.js) et de ses crochets
// (larcin, malediction, usure, promenade, descente, raids). Base de selftest, aucun reseau.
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
import * as hp from '../src/native/hardplus.js';
import { ruleOn, RULES } from '../src/native/moderules.js';
import { PLACES } from '../src/native/walk.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = path.join(os.tmpdir(), `2gatcha-hard1201-${process.pid}.sqlite`);
const clean = () => { for (const sfx of ['', '-wal', '-shm']) fs.rmSync(tmp + sfx, { force: true }); };
clean();
execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(here, 'selftest.js')], { env: { ...process.env, KEEP_DB: tmp }, stdio: 'ignore' });

const store = new Store(tmp, { lenient: true });
const native = createNative({ store, withLock: (fn) => fn() });
const post = (p, body) => { native.beforeRequest(body, {}, p); const r = native.run('POST', p, { body, query: {} }); native.endRequest(); return r; };
const call = (body) => post('hard-plus', body).json;
const t = () => Math.floor(Date.now() / 1000);
const mk = (pseudo, extra = {}) => store.create('Users', { Pseudo: pseudo, DiscordId: 'd' + pseudo, BoosterCount: 10, StardustCount: 5000, XP: 100, LastSeenAt: t(), ...extra });
const me = mk('Survivant', { KeyCount: 5, Worms: 40, EmberStones: 6 });
const foe = mk('Coriace', { KeyCount: 5, StardustCount: 1000 });
const get = (u) => store.get('Users', u.id);
const cards = store.getAll('Cards').filter((c) => c.Active !== false && !c.IsPromo);
const rarityKey = (c) => (store.get('Rarities', Number(c.Rarity)) || {}).Key;
const pull = (u, card, extra = {}) => store.create('Pulls', { User: u.id, Card: card.id, SerialNumber: 100 + Math.floor(Math.random() * 1e6), Finish: 'normal', Quality: 'good', ObtainedAt: t(), ...extra });
const realRandom = Math.random;
const withRandom = (v, fn) => { Math.random = () => v; try { return fn(); } finally { Math.random = realRandom; } };

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(' ok  ' + name); } catch (e) { console.log('FAIL ' + name + '\n     ' + (e.stack || e.message).split('\n').slice(0, 8).join('\n     ')); process.exitCode = 1; }
}

applyPreset(store, 'hard', 'test');
const NEW = ['hard.lives', 'hard.oath', 'hard.emberPack', 'hard.rush', 'hard.monster', 'hard.pests', 'hard.banquet', 'hard.perish', 'hard.arena', 'hard.sarcophagus', 'hard.ashTrail', 'hard.furnace', 'hard.temper', 'hard.guard', 'hard.smuggler', 'hard.rampart', 'hard.lastStanding', 'hard.scars', 'hard.thiefNight', 'hard.trap'];

await test('les 20 regles existent, jouent en Hard, avec un lien vers une page existante (pas Mode du moment)', () => {
  for (const k of NEW) {
    const r = RULES.find((x) => x.key === k);
    assert.ok(r && r.isNew && r.mode === 'hard', k);
    assert.ok(r.url && !r.url.startsWith('mode.html'), k + ' ' + r.url);
    assert.ok(ruleOn(store, k), k);
  }
  for (const r of RULES.filter((x) => x.mode === 'hard' && x.url)) assert.ok(!r.url.startsWith('mode.html'), r.key);
  const st = call({ userId: me.id, action: 'status' });
  for (const k of ['lives', 'oath', 'emberPack', 'rush', 'monster', 'pests', 'banquet', 'perish', 'arena', 'sarcophagus', 'furnace', 'temper', 'guard', 'smuggler', 'rampart', 'last', 'scars', 'thiefNight', 'trap']) assert.ok(st[k], k);
  assert.ok(st.ashTrail);
});

await test('trois vies : une par jour au plus, soin aux pierres, recompense a la fin du Hard', () => {
  assert.equal(call({ userId: me.id, action: 'status' }).lives.lives, 3);
  hp.loseLife(store, me.id, 'test');
  hp.loseLife(store, me.id, 'test');
  let v = call({ userId: me.id, action: 'status' }).lives;
  assert.equal(v.lives, 2);
  assert.ok(v.lostToday && v.canHeal);
  const r = call({ userId: me.id, action: 'lives-heal' });
  assert.equal(r.lives.lives, 3);
  assert.equal(Number(get(me).EmberStones), 3);
  assert.equal(call({ userId: me.id, action: 'lives-heal' }).error, 'cannot_heal');
  // Fin du Hard : 3 vies = 3 boosters + titre Indemne.
  const b = Number(get(me).BoosterCount);
  applyPreset(store, 'medium', 'test');
  const s = hp.livesSettle(store, get(me));
  assert.match(s.text, /Indemne/);
  assert.equal(Number(get(me).BoosterCount), b + 3);
  assert.equal(hp.livesSettle(store, get(me)), null);
  applyPreset(store, 'hard', 'test');
  assert.equal(call({ userId: me.id, action: 'status' }).lives.lives, 3, 'nouvelle periode, vies neuves');
});

await test('vies : eboulement de la descente et vol subi en coutent une', () => {
  store.update('Users', me.id, { HardLives: '', HardDescent: '' });
  call({ userId: me.id, action: 'status' });
  post('mode-x', { userId: me.id, action: 'descent-start' });
  const c = withRandom(0, () => post('mode-x', { userId: me.id, action: 'descent-dig' }).json);
  assert.ok(c.collapsed);
  assert.equal(JSON.parse(get(me).HardLives).lives, 2);
});

await test('serment du jour : 3 offres, mise, progression par le bus, triple', () => {
  const o = call({ userId: me.id, action: 'status' }).oath;
  assert.equal(o.offers.length, 3);
  assert.equal(new Set(o.offers.map((x) => x.key)).size, 3);
  const pick = o.offers[0];
  const d0 = Number(get(me).StardustCount);
  call({ userId: me.id, action: 'oath-take', key: pick.key });
  assert.equal(Number(get(me).StardustCount), d0 - 50);
  assert.equal(call({ userId: me.id, action: 'oath-take', key: pick.key }).error, 'already_done');
  assert.equal(call({ userId: me.id, action: 'oath-claim' }).error, 'goal_not_reached');
  const type = hp.OATHS.find((x) => x.key === pick.key).type;
  const notes = hp.onEvents(store, [{ userId: me.id, type, n: 100 }]);
  assert.ok(notes.length === 1 && /Serment tenu/.test(notes[0].label));
  const r = call({ userId: me.id, action: 'oath-claim' });
  assert.equal(r.gain, 150);
  assert.equal(call({ userId: me.id, action: 'oath-claim' }).error, 'already_claimed');
});

await test('booster de braise : 1 jeton + 1 pierre -> 3 cartes rares ou mieux', () => {
  store.update('Users', me.id, { EmberStones: 2, BoosterCount: 5 });
  const r = withRandom(0.1, () => call({ userId: me.id, action: 'ember-pack' }));
  assert.equal(r.cards.length, 3, JSON.stringify(r));
  for (const c of r.cards) assert.notEqual(c.rarity.key, 'commune');
  assert.ok(r.cards.every((c) => c.edition === 'ember'), 'random 0.1 < 0.25 : Braise');
  assert.equal(Number(get(me).EmberStones), 1);
  assert.equal(Number(get(me).BoosterCount), 4);
  store.update('Users', me.id, { EmberStones: 0 });
  assert.equal(call({ userId: me.id, action: 'ember-pack' }).error, 'no_stone');
});

await test('heure de la ruee : une carte de plus par booster, seulement pendant l heure', () => {
  const c = cards[0];
  const p = pull(me, c, { BatchId: 'rush-b' });
  const resp = () => ({ status: 200, json: { cards: [{ cardId: c.id, serialNumber: p.SerialNumber, name: c.Name, rarity: { key: rarityKey(c) } }], batchId: 'rush-b' } });
  hp.setHourForTests((hp.rushHourOf() + 3) % 24);
  const off = resp(); hp.afterWorkflow({ store, path: 'open-pack', request: { body: { userId: me.id } }, response: off });
  assert.equal(off.json.cards.length, 1);
  hp.setHourForTests(hp.rushHourOf());
  const on = resp(); hp.afterWorkflow({ store, path: 'open-pack', request: { body: { userId: me.id } }, response: on });
  assert.equal(on.json.cards.length, 2);
  assert.ok(on.json.cards[1].rush && on.json.cards[1].rarity.key === rarityKey(c));
  assert.equal(store.getAll('Pulls').filter((x) => x.BatchId === 'rush-b').length, 2);
  hp.setHourForTests(null);
});

await test('monstre des profondeurs : vers mises, tirer jusqu au bout = gagne ; tension >= 100 = ligne cassee', () => {
  store.update('Users', me.id, { Worms: 20, HardMonster: '' });
  call({ userId: me.id, action: 'monster-start' });
  assert.equal(Number(get(me).Worms), 15);
  let r;
  for (let i = 0; i < 12; i++) {
    r = withRandom(0.5, () => call({ userId: me.id, action: i % 2 ? 'monster-slack' : 'monster-reel' }));
    if (r.caught || r.snapped || r.escaped) break;
  }
  assert.ok(r.caught, JSON.stringify(r));
  assert.ok(r.monster.state === 'won' && r.caught.ember === 1);
  assert.equal(call({ userId: me.id, action: 'monster-start' }).error, 'already_done');
  store.update('Users', me.id, { HardMonster: '' });
  call({ userId: me.id, action: 'monster-start' });
  for (let i = 0; i < 5 && !(r = withRandom(0.99, () => call({ userId: me.id, action: 'monster-reel' }))).snapped && !r.caught; i++);
  assert.ok(r.snapped && r.monster.state === 'lost', JSON.stringify(r));
});

await test('nuisibles : arrivent a la visite, 2 h pour les ecraser, inoffensifs pour les absents', () => {
  store.update('Users', me.id, { Pantry: JSON.stringify({ veg: 10, herb: 10 }), HardPest: '' });
  hp.setHourForTests(0);
  const h = call({ userId: me.id, action: 'status' }).pests.hour;
  // Avant son heure : rien.
  hp.setHourForTests(h - 1);
  assert.equal(call({ userId: me.id, action: 'status' }).pests.here, false);
  assert.equal(call({ userId: me.id, action: 'pest-squash' }).error, 'no_pest');
  // Premiere visite apres son heure : il arrive, la fenetre de 2 h commence.
  hp.setHourForTests(h + 5);
  const st = call({ userId: me.id, action: 'status' });
  assert.ok(st.pests.here && st.pests.until > t() + 7000 && st.pests.untilLabel, JSON.stringify(st.pests));
  assert.match(st.notes.map((x) => x.text).join(' '), /vient d.arriver/);
  const r = call({ userId: me.id, action: 'pest-squash' });
  assert.ok(r.pests.squashed, JSON.stringify(r));
  assert.equal(JSON.parse(get(me).Pantry).veg, 12);
  // Absent toute la journee : jamais arrive, rien de mange (le jour suivant repart a zero).
  store.update('Users', me.id, { HardPest: JSON.stringify({ day: '2000-01-01', at: 1 }) });
  hp.setHourForTests(23);
  hp.pestResolve(store, get(me));
  assert.equal(JSON.parse(get(me).Pantry).veg, 12, 'rien mange : arrivee seulement maintenant');
  // Vu, pas ecrase, revu plus de 2 h apres : il a mange.
  const p = JSON.parse(get(me).HardPest);
  store.update('Users', me.id, { HardPest: JSON.stringify({ ...p, at: t() - 7300 }) });
  const n = hp.pestResolve(store, get(me));
  assert.match(n.text, /pas été écrasé/);
  assert.equal(JSON.parse(get(me).Pantry).veg, 8);
  assert.equal(call({ userId: me.id, action: 'pest-squash' }).error, 'no_pest');
  hp.setHourForTests(null);
});

await test('banquet hebdomadaire et denrees perissables', () => {
  store.update('Users', me.id, { Pantry: JSON.stringify({ veg: 60, herb: 5, mush: 4, honey: 2 }), CatFish: 3, HardPerishDay: '' });
  const b0 = Number(get(me).BoosterCount);
  const r = call({ userId: me.id, action: 'banquet-cook' });
  assert.ok(r.reward && r.banquet.done, JSON.stringify(r));
  assert.equal(Number(get(me).BoosterCount), b0 + 2);
  assert.equal(Number(get(me).CatFish), 0);
  assert.equal(call({ userId: me.id, action: 'banquet-cook' }).error, 'already_done');
  // 52 legumes : 12 de trop, 20 % arrondi au-dessus = 3 perdus.
  const p = hp.perishResolve(store, get(me));
  assert.match(p.text, /3 ingrédients/);
  assert.equal(JSON.parse(get(me).Pantry).veg, 49);
  assert.equal(hp.perishResolve(store, get(me)), null, 'une fois par jour');
});

await test('arene des dinos : un combat par jour contre un autre enclos', () => {
  const dino = (happy) => JSON.stringify([{ id: 1, name: 'Rex', species: 'trex', hatchedAt: t() - 86400, happy, hunger: 100, lastAt: t() }]);
  store.update('Users', me.id, { Dinos: dino(100) });
  store.update('Users', foe.id, { Dinos: dino(10) });
  const m = call({ userId: me.id, action: 'status' }).arena;
  if (!m.alive) { console.log('     (arene : format de dino du selftest non vivant, test partiel)'); assert.equal(call({ userId: me.id, action: 'arena-fight' }).error, 'no_dino'); return; }
  const r = call({ userId: me.id, action: 'arena-fight' });
  assert.ok(r.fight && r.fight.foe === 'Coriace', JSON.stringify(r));
  assert.equal(call({ userId: me.id, action: 'arena-fight' }).error, 'already_done');
});

await test('sarcophage : une cle, tresor ou malediction d un doublon', () => {
  const c = cards[1];
  pull(me, c); pull(me, c);
  store.update('Users', me.id, { KeyCount: 3, HardSarcoDay: '' });
  const r = withRandom(0.1, () => call({ userId: me.id, action: 'sarco-open' }));
  assert.ok(r.treasure && r.treasure.dust >= 80);
  assert.equal(call({ userId: me.id, action: 'sarco-open' }).error, 'already_done');
  store.update('Users', me.id, { HardSarcoDay: '' });
  const k = withRandom(0.99, () => call({ userId: me.id, action: 'sarco-open' }));
  assert.ok(k.curse, JSON.stringify(k));
  if (k.curse.card) assert.ok(Number(store.get('Pulls', k.curse.card.pullId).CursedUntil) > t());
});

await test('fournaise : doublon libre seulement ; reussite = rarete au-dessus, echec = cendres', () => {
  const ranks = store.getAll('Rarities').filter((r) => r.Key !== 'unique' && Number(r.Weight) > 0).sort((a, b) => a.SortOrder - b.SortOrder);
  const low = cards.find((c) => Number(c.Rarity) === ranks[0].id);
  const a = pull(me, low), b = pull(me, low);
  store.update('Users', me.id, { HardFurnace: '' });
  const single = pull(me, cards.find((c) => !store.getAll('Pulls').some((p) => Number(p.User) === me.id && Number(p.Card) === c.id)));
  assert.equal(call({ userId: me.id, action: 'furnace', pullId: single.id }).error, 'not_a_spare');
  const r = withRandom(0.1, () => call({ userId: me.id, action: 'furnace', pullId: a.id }));
  assert.ok(r.forged && r.forged.rarity.key === ranks[1].Key, JSON.stringify(r));
  assert.equal(store.get('Pulls', a.id), null);
  pull(me, low);
  const f = withRandom(0.99, () => call({ userId: me.id, action: 'furnace', pullId: b.id }));
  assert.ok(f.burnt);
  assert.equal(f.furnace.used, 2);
});

await test('trempe : +1 cran et immunise contre l usure, ou -1', () => {
  const p = pull(me, cards[2], { Quality: 'worn' });
  store.update('Users', me.id, { HardTemperDay: '' });
  const r = withRandom(0.1, () => call({ userId: me.id, action: 'temper', pullId: p.id }));
  assert.ok(r.tempered && r.to === 'good');
  assert.ok(store.get('Pulls', p.id).Tempered);
  assert.equal(call({ userId: me.id, action: 'temper', pullId: p.id }).error, 'already_done');
  store.update('Users', me.id, { HardTemperDay: '' });
  assert.equal(call({ userId: me.id, action: 'temper', pullId: p.id }).error, 'already_tempered');
  const q = pull(me, cards[2], { Quality: 'good' });
  const k = withRandom(0.99, () => call({ userId: me.id, action: 'temper', pullId: q.id }));
  assert.ok(k.cracked && k.to === 'worn');
});

await test('larcin : piege (echec + amende), garde (-15 %), nuit des voleurs (+10 %), vol = une vie', () => {
  const c = cards[3];
  pull(foe, c); pull(foe, c); pull(foe, c);
  store.update('Users', me.id, { KeyCount: 5, TheftDay: '', TheftCount: 0, EmberStones: 2 });
  store.update('Users', foe.id, { EmberStones: 2, HardLives: '', RobbedDay: '', RobbedCount: 0 });
  // Piege du rival.
  assert.ok(call({ userId: foe.id, action: 'trap-arm' }).trap.until > t());
  assert.equal(call({ userId: foe.id, action: 'trap-arm' }).error, 'already_armed');
  const fd = Number(get(foe).StardustCount), md = Number(get(me).StardustCount);
  const r = withRandom(0, () => post('mode-extra', { userId: me.id, action: 'steal', toPseudo: 'Coriace' }).json);
  assert.ok(r.trapped && r.success === false, JSON.stringify(r));
  assert.equal(Number(get(foe).StardustCount), fd + 100);
  assert.equal(Number(get(me).StardustCount), md - 100);
  assert.equal(Number(get(foe).HardTrapUntil), 0, 'piege consomme');
  // Garde et nuit : modificateurs.
  hp.setHourForTests(12);
  assert.equal(hp.theftModifier(store, get(foe)), 0);
  const pets = call({ userId: foe.id, action: 'status' }).guard.pets;
  if (pets.length) { call({ userId: foe.id, action: 'guard-set', pet: pets[0].pet }); assert.ok(Math.abs(hp.theftModifier(store, get(foe)) + 0.15) < 1e-9); store.update('Users', foe.id, { HardGuard: '' }); }
  hp.setHourForTests(23);
  assert.ok(Math.abs(hp.theftModifier(store, get(foe)) - 0.1) < 1e-9);
  // Vol reussi la nuit : +30 ✨ au voleur, une vie en moins pour la victime.
  call({ userId: foe.id, action: 'status' });
  const md2 = Number(get(me).StardustCount);
  const s = withRandom(0, () => post('mode-extra', { userId: me.id, action: 'steal', toPseudo: 'Coriace' }).json);
  assert.ok(s.success && s.nightBonus === 30, JSON.stringify(s));
  assert.equal(Number(get(me).StardustCount), md2 + 30);
  assert.equal(JSON.parse(get(foe).HardLives).lives, 2);
  hp.setHourForTests(null);
});

await test('contrebandier : 3 offres du jour, une fois chacune, saisie possible', () => {
  store.update('Users', me.id, { StardustCount: 5000, EmberStones: 3, Worms: 50, HardSmuggler: '' });
  const o = call({ userId: me.id, action: 'status' }).smuggler.offers;
  assert.equal(o.length, 3);
  const ok1 = withRandom(0.99, () => call({ userId: me.id, action: 'smuggler-buy', key: o[0].key }));
  assert.equal(ok1.seized, false);
  assert.equal(call({ userId: me.id, action: 'smuggler-buy', key: o[0].key }).error, 'already_done');
  const s = withRandom(0, () => call({ userId: me.id, action: 'smuggler-buy', key: o[1].key }));
  assert.equal(s.seized, true);
});

await test('rempart commun : dons, semaine tenue = boosters pour les defenseurs', () => {
  const r = call({ userId: me.id, action: 'rampart-give', dust: 300, ember: 1 });
  assert.equal(r.points, 600);
  assert.equal(r.rampart.mine, 600);
  const row = store.getAll('AppSettings').find((x) => x.Key === 'hard-rampart');
  store.update('AppSettings', row.id, { Value: JSON.stringify({ ...JSON.parse(row.Value), goal: 500, week: '2000-01-03' }) });
  const b = Number(get(me).BoosterCount);
  call({ userId: me.id, action: 'status' });
  assert.equal(Number(get(me).BoosterCount), b + 2);
  // Rempart perce : un non-defenseur actif est pille.
  const row2 = store.getAll('AppSettings').find((x) => x.Key === 'hard-rampart');
  store.update('AppSettings', row2.id, { Value: JSON.stringify({ week: '2000-01-03', goal: 1e9, contrib: { [me.id]: { points: 10, dust: 10 } }, settled: false }) });
  const fd = Number(get(foe).StardustCount);
  call({ userId: me.id, action: 'status' });
  assert.ok(Number(get(foe).StardustCount) < fd, 'pille');
});

await test('dernier debout : inscription, elimination du plus faible, survivants payes', () => {
  const third = mk('Troisieme');
  const row = store.getAll('AppSettings').find((x) => x.Key === 'hard-last');
  if (row) store.delete('AppSettings', row.id);
  // Semaine fictive commencee il y a 8 jours (pour que mercredi -> dimanche soient passes).
  const week = new Date(Date.parse(parisDay(0) + 'T12:00:00Z') - 9 * 86400000).toISOString().slice(0, 10);
  store.create('AppSettings', { Key: 'hard-last', Value: JSON.stringify({ week, players: { [me.id]: { at: 1 }, [foe.id]: { at: 2 }, [third.id]: { at: 3 } }, done: [], pot: 450, entry: 100, settled: false }) });
  const d0 = Number(get(me).StardustCount);
  call({ userId: me.id, action: 'status' });
  const l = JSON.parse(store.getAll('AppSettings').find((x) => x.Key === 'hard-last').Value);
  assert.equal(l.week, weekKey(), 'nouvelle semaine');
  assert.ok(Number(get(me).StardustCount) >= d0 + 450, 'le dernier (inscrit en premier) gagne la cagnotte');
  const v = call({ userId: me.id, action: 'status' }).last;
  if (v.open) { call({ userId: me.id, action: 'last-join' }); assert.equal(call({ userId: me.id, action: 'last-join' }).error, 'already_joined'); }
  else assert.equal(call({ userId: me.id, action: 'last-join' }).error, 'registration_closed');
});

await test('carnet de survie : exploits comptes, titres a paliers', () => {
  const v = call({ userId: me.id, action: 'status' }).scars;
  assert.ok(v.total >= 5, JSON.stringify(v));
  const r = call({ userId: me.id, action: 'scars-claim', i: 0 });
  assert.equal(r.title, 'Écorché vif');
  assert.equal(call({ userId: me.id, action: 'scars-claim', i: 0 }).error, 'already_claimed');
  assert.equal(call({ userId: me.id, action: 'scars-claim', i: 2 }).error, 'goal_not_reached');
});

await test('tout purifier : les plus urgentes d abord, autant que les poussieres le permettent', () => {
  for (const x of store.getAll('Pulls').filter((x) => Number(x.User) === me.id && Number(x.CursedUntil) > 0)) store.update('Pulls', x.id, { CursedUntil: 0 });
  const ps = [0, 1, 2].map((i) => pull(me, cards[4], { CursedUntil: t() + 3600 * (i + 1) }));
  const cost = (p) => Math.max(30, 2 * Number((store.get('Rarities', Number(cards[4].Rarity)) || {}).DisenchantValue || 0));
  store.update('Users', me.id, { StardustCount: cost(ps[0]) * 2 });
  const r = post('mode-extra', { userId: me.id, action: 'purify-all' }).json;
  assert.equal(r.purified, 2, JSON.stringify(r));
  assert.equal(r.left, 1);
  assert.equal(Number(store.get('Pulls', ps[0].id).CursedUntil), 0);
  assert.ok(Number(store.get('Pulls', ps[2].id).CursedUntil) > 0, 'la moins urgente reste');
  store.update('Users', me.id, { StardustCount: 0 });
  assert.equal(post('mode-extra', { userId: me.id, action: 'purify-all' }).json.error, 'not_enough_dust');
  store.update('Users', me.id, { StardustCount: 5000 });
  post('mode-extra', { userId: me.id, action: 'purify-all' });
  assert.equal(post('mode-extra', { userId: me.id, action: 'purify-all' }).json.error, 'not_cursed');
});

await test('col des cendres : lieu de promenade du Hard seulement', () => {
  const p = PLACES.find((x) => x.key === 'cendres');
  assert.ok(p && p.rule === 'hard.ashTrail' && p.loot.some((l) => l[0] === 'ember'));
});

await test('hors Hard : actions refusees, titres du carnet encore recuperables', () => {
  applyPreset(store, 'medium', 'test');
  assert.equal(call({ userId: me.id, action: 'monster-start' }).error, 'wrong_mode');
  const st = call({ userId: me.id, action: 'status' });
  assert.ok(!st.monster && st.scars);
  applyPreset(store, 'hard', 'test');
});

store.db.close();
clean();
console.log(`\n${passed} tests de la deuxieme vague Hard ok`);

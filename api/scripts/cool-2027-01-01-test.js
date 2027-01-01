// Tests de la deuxieme vague Cool (2027-01-01, coolplus.js) et de ses crochets
// (pity, cuisine, dinos). Base de selftest, aucun reseau.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Store } from '../src/store.js';
import { createNative } from '../src/native/index.js';
import { parisDay, parisHour, parseJson } from '../src/native/common.js';
import { applyPreset } from '../src/native/presets.js';
import { setSettings } from '../src/native/settings.js';
import { weekKey } from '../src/native/levels.js';
import * as cp from '../src/native/coolplus.js';
import { ruleOn, RULES, publicRules, ruleConflicts, MODES } from '../src/native/moderules.js';
import { PETS } from '../src/native/pets.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = path.join(os.tmpdir(), `2gatcha-cool0101-${process.pid}.sqlite`);
const clean = () => { for (const sfx of ['', '-wal', '-shm']) fs.rmSync(tmp + sfx, { force: true }); };
clean();
execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(here, 'selftest.js')], { env: { ...process.env, KEEP_DB: tmp }, stdio: 'ignore' });

const store = new Store(tmp, { lenient: true });
const native = createNative({ store, withLock: (fn) => fn() });
const post = (p, body) => { native.beforeRequest(body, {}, p); const r = native.run('POST', p, { body, query: {} }); native.endRequest(); return r; };
const t = () => Math.floor(Date.now() / 1000);
const mk = (pseudo, extra = {}) => store.create('Users', { Pseudo: pseudo, DiscordId: 'd' + pseudo, BoosterCount: 10, StardustCount: 5000, XP: 200000, LastSeenAt: t(), ...extra });
const me = mk('Frileux', { Worms: 40 });
const pal = mk('Copain', { StardustCount: 0 });
const call = (action, params = {}, u = me) => post('cool-plus', { userId: u.id, action, ...params }).json;
const get = (u) => store.get('Users', u.id);
const num = (v) => Number(v) || 0;
const ref = (v) => Number(Array.isArray(v) ? v[1] : v) || 0;
const rarKey = (c) => (store.get('Rarities', ref(c.Rarity)) || {}).Key;
const realRandom = Math.random;
const withRandom = (v, fn) => { Math.random = typeof v === 'function' ? v : () => v; try { return fn(); } finally { Math.random = realRandom; } };
let serial = 5000;
const pull = (u, card, extra = {}) => store.create('Pulls', { User: u.id, Card: card.id, SerialNumber: ++serial, Finish: 'normal', Quality: 'good', ObtainedAt: t(), ...extra });

// Une extension bien remplie : 4 communes et 3 rares.
const rar = (k) => store.getAll('Rarities').find((r) => r.Key === k);
const ext = store.create('Extensions', { Name: 'Banquise', Key: 'banquise-test', Active: true });
const mkCard = (name, key) => store.create('Cards', { Name: name, Extension: ext.id, Rarity: rar(key).id, Active: true });
const commons = ['C1', 'C2', 'C3', 'C4'].map((n) => mkCard(n, 'commune'));
const rares = ['R1', 'R2', 'R3'].map((n) => mkCard(n, 'rare'));
function openPack(u, list, batch) {
  const json = { batchId: batch, booster: { extensionId: ext.id }, cards: [] };
  for (const c of list) {
    const p = pull(u, c, { BatchId: batch });
    const r = store.get('Rarities', ref(c.Rarity));
    json.cards.push({ cardId: c.id, name: c.Name, serialNumber: p.SerialNumber, finish: 'normal', rarity: { id: r.id, key: r.Key, sortOrder: r.SortOrder || 0 } });
  }
  return { status: 200, json };
}

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(' ok  ' + name); } catch (e) { console.log('FAIL ' + name + '\n     ' + (e.stack || e.message).split('\n').slice(0, 8).join('\n     ')); process.exitCode = 1; }
}

const NEW = ['cozyPack', 'iceCard', 'boosterWeather', 'freezer', 'wax', 'snowglobe', 'iceFishing', 'crystalCave', 'mammoth', 'winterGreenhouse', 'hotChocolate', 'noFailCook', 'iceRink', 'nursery', 'pajama', 'knitwear', 'oneButton', 'fireside', 'aurora'];

await test('hors du Cool : rien ne joue, les actions sont refusees', () => {
  applyPreset(store, 'medium', 'test');
  for (const k of NEW) assert.ok(!ruleOn(store, 'cool.' + k), k);
  assert.deepEqual(call('status').ready, []);
  for (const a of ['cave-hit', 'choco', 'rink-race', 'freezer-start', 'icefish-start', 'knit-gather']) assert.equal(call(a).error, 'wrong_mode', a);
  assert.equal(call('constructor').error, 'unknown_action');
});

await test('les 19 regles jouent en Cool, avec un lien vers une page existante', () => {
  applyPreset(store, 'cool', 'test');
  for (const k of NEW) {
    const r = RULES.find((x) => x.key === 'cool.' + k);
    assert.ok(r && r.isNew && r.mode === 'cool', k);
    assert.ok(r.url && fs.existsSync(path.join(here, '../../site', r.url.split('#')[0])), k + ' ' + r.url);
    assert.ok(ruleOn(store, 'cool.' + k), k);
  }
  const st = call('status');
  for (const k of ['cozyPack', 'iceCard', 'snow', 'freezer', 'wax', 'snowglobe', 'iceFish', 'cave', 'mammoth', 'pot', 'choco', 'rink', 'nursery', 'pajama', 'knit', 'fireside', 'aurora', 'oneButton']) assert.ok(st[k], k);
});

await test('par defaut, aucune regle d’aucun mode n’a besoin d’un jeu ferme ; sinon l’admin est prevenu et peut ouvrir', () => {
  for (const m of MODES) assert.deepEqual(ruleConflicts(store, m), [], m);
  const admin = '785223211730075709';
  const feat = (body) => post('admin-mode-features', { discordId: admin, ...body }).json;
  assert.ok(feat({ action: 'set', matrix: { fishing: ['cool', 'hard'] } }).features);
  setSettings(store, { CookEnabled: false });
  const rules = post('admin-mode-rules', { discordId: admin, action: 'status' }).json;
  const c = rules.modes.find((m) => m.key === 'cool').conflicts;
  assert.deepEqual(c.map((x) => x.need).sort(), ['CookEnabled', 'fishing']);
  assert.ok(!publicRules(store).on.includes('cool.iceFishing') && !call('status').iceFish && !call('status').choco);
  assert.equal(call('icefish-start').error, 'wrong_mode');
  const after = post('admin-mode-rules', { discordId: admin, action: 'open-needs', mode: 'cool' }).json;
  assert.deepEqual(after.modes.find((m) => m.key === 'cool').conflicts, []);
  assert.ok(after.modes.find((m) => m.key === 'hard').conflicts.some((x) => x.need === 'fishing'), 'les autres modes ne bougent pas');
  assert.ok(call('status').iceFish && call('status').choco);
  feat({ action: 'reset' });
});

await test('booster douillet : doublons remplaces par des manquantes de meme rarete, une fois par jour', () => {
  pull(me, commons[0]); pull(me, rares[0]);
  const a = openPack(me, [commons[1], commons[2]], 'cozy-0');
  native.afterWorkflow('open-pack', { body: { userId: me.id, extensionId: ext.id } }, a);
  assert.ok(!a.json.cozy && get(me).CozyDay !== parisDay(0), 'sans doublon, rien n’est consomme');
  const r = openPack(me, [commons[0], rares[0], rares[1], rares[1]], 'cozy-1');
  native.afterWorkflow('open-pack', { body: { userId: me.id, extensionId: ext.id } }, r);
  assert.equal(r.json.cozy, 2, 'C1 -> C4, R1 -> R3 ; plus rien pour le 2e R2');
  const ids = r.json.cards.map((c) => c.cardId);
  assert.ok(ids.includes(commons[3].id) && ids.includes(rares[2].id));
  for (const c of r.json.cards) assert.ok(store.getAll('Pulls').some((p) => p.BatchId === 'cozy-1' && ref(p.Card) === c.cardId && p.SerialNumber === c.serialNumber));
  const other = openPack(me, [commons[0]], 'cozy-2');
  native.afterWorkflow('open-pack', { body: { userId: me.id, extensionId: ext.id } }, other);
  assert.ok(!other.json.cozy);
});

await test('carte sous la glace : cachee, avance avec les boosters, puis recue une seule fois', () => {
  const v = call('status').iceCard;
  assert.ok(v.card && !v.card.name && !v.ready, 'nom cache');
  const id = JSON.parse(get(me).IceCard).cardId;
  assert.ok(['rare', 'epique'].includes(rarKey(store.get('Cards', id))));
  assert.equal(call('icecard-claim').error, 'not_ready');
  const before = JSON.parse(get(me).IceCard).progress;
  const out = cp.onEvents(store, [{ userId: me.id, type: 'boosterOpened', n: 3 }]);
  assert.equal(JSON.parse(get(me).IceCard).progress, before + 3);
  assert.equal(out.length, 0);
  assert.equal(cp.onEvents(store, [{ userId: me.id, type: 'boosterOpened', n: 40 }]).length, 1);
  const r = call('icecard-claim');
  assert.equal(r.card.cardId, id);
  assert.equal(call('icecard-claim').error, 'not_ready');
  const again = call('status').iceCard;
  assert.ok(again.done, 'pas de deuxieme bloc la meme semaine');
  store.update('Users', me.id, { IceCard: JSON.stringify({ ...JSON.parse(get(me).IceCard), week: '2026-01' }) });
  const next = call('status').iceCard;
  assert.ok(next.empty || (!next.done && next.progress === 0));
});

await test('meteo : la meme extension toute la journee, edition Givree en plus sur ses cartes seulement', () => {
  const snow = cp.snowExtension(store);
  assert.equal(cp.snowExtension(store).id, snow.id);
  const card = store.getAll('Cards').find((c) => c.Active !== false && !c.IsPromo && ref(c.Extension) === snow.id);
  const off = store.getAll('Cards').find((c) => c.Active !== false && !c.IsPromo && ref(c.Extension) !== snow.id);
  const r = openPack(me, [card, ...(off ? [off] : [])], 'snow-1');
  withRandom(0, () => cp.afterWorkflow({ store, path: 'open-pack', request: { body: { userId: me.id } }, response: r }));
  assert.equal(r.json.snowed, 1);
  assert.equal(r.json.cards[0].edition, 'frost');
  const none = openPack(me, [card], 'snow-2');
  withRandom(0.9, () => cp.afterWorkflow({ store, path: 'open-pack', request: { body: { userId: me.id } }, response: none }));
  assert.ok(!none.json.snowed);
});

await test('congelateur : 3 doublons, rien de perdu, un exemplaire Givre, meme apres le mode', () => {
  const u = mk('Glacier');
  const keep = pull(u, commons[0]), spare = [pull(u, commons[0]), pull(u, commons[0])], solo = pull(u, commons[1]);
  const ids = [keep, ...spare].map((p) => p.id);
  assert.equal(call('freezer-start', { pullIds: ids.slice(0, 2) }, u).error, 'pick_exactly');
  assert.equal(call('freezer-start', { pullIds: [ids[0], ids[0], ids[1]] }, u).error, 'pick_exactly');
  assert.equal(call('freezer-start', { pullIds: [solo.id, ids[0], ids[1]] }, u).error, 'not_a_spare');
  assert.ok(call('freezer-start', { pullIds: ids }, u).freezer.until > t());
  assert.equal(call('freezer-start', { pullIds: ids }, u).error, 'freezer_busy');
  assert.equal(call('freezer-claim', {}, u).error, 'not_ready');
  store.update('Users', u.id, { Freezer: JSON.stringify({ until: t() - 1, pulls: ids }) });
  applyPreset(store, 'medium', 'test');
  assert.ok(call('status', {}, u).ready.includes('freezer-claim'));
  assert.equal(call('freezer-claim', {}, u).card.edition, 'frost');
  applyPreset(store, 'cool', 'test');
  assert.equal(ids.filter((id) => store.get('Pulls', id).Edition === 'frost').length, 1);
  assert.equal(call('freezer-claim', {}, u).error, 'not_ready');
});

await test('cire : un cran par semaine, rattrape, s’arrete au parfait etat', () => {
  const p = pull(me, commons[2], { Quality: 'damaged' });
  const other = pull(pal, commons[2], { Quality: 'damaged' });
  assert.equal(call('wax-set', { pullId: other.id }).error, 'copy_not_owned');
  assert.ok(call('wax-set', { pullId: p.id }).wax.card);
  assert.equal(call('wax-set', { pullId: p.id }).error, 'already_set');
  const back = (d) => store.update('Users', me.id, { CareWax: JSON.stringify({ pullId: p.id, at: t() - d * 86400 }) });
  back(6.9); call('status'); assert.equal(store.get('Pulls', p.id).Quality, 'damaged');
  back(7.1); assert.ok(call('status').notes.length); assert.equal(store.get('Pulls', p.id).Quality, 'worn');
  back(30); call('status'); assert.equal(store.get('Pulls', p.id).Quality, 'mint');
  assert.ok(!call('status').wax.card);
});

await test('boule a neige : sur le profil public, disparait si la carte n’est plus la', () => {
  const p = pull(me, rares[0]);
  assert.equal(call('globe-set', { pullId: p.id, decor: 'chalet' }).globe.decor, 'chalet');
  const see = () => { const r = { status: 200, json: { pseudo: 'Frileux' } }; cp.afterWorkflow({ store, path: 'public-profile', request: { query: { pseudo: 'Frileux' } }, response: r }); return r.json.snowGlobe; };
  assert.equal(see().card.cardId, rares[0].id);
  store.update('Pulls', p.id, { User: pal.id });
  assert.ok(!see());
});

await test('peche sur glace : le trou n’est pas envoye, pas de nouveau tirage, 3 essais par jour', () => {
  const s = call('icefish-start').iceFish;
  assert.equal(s.path.length, 5);
  assert.ok(!JSON.stringify(s).includes('hole'));
  assert.deepEqual(call('icefish-start').iceFish.path, s.path);
  const d = num(get(me).StardustCount), hole = JSON.parse(get(me).IceFish).cur.hole;
  const r = call('icefish-throw', { cell: hole });
  assert.equal(r.near, 2);
  assert.ok(num(get(me).StardustCount) > d);
  assert.equal(call('icefish-throw', { cell: 1 }).error, 'no_run');
  for (let i = 0; i < 2; i++) { call('icefish-start'); assert.ok(call('icefish-throw', { cell: 0 }).fish, 'jamais vide'); }
  assert.equal(call('icefish-start').error, 'already_done');
  store.update('Users', me.id, { IceFish: '', PolarBook: JSON.stringify({ capelan: 1, omble: 1, morue: 1, narval: 1 }) });
  call('icefish-start');
  const h2 = JSON.parse(get(me).IceFish).cur.hole;
  assert.match(withRandom(0.9999, () => call('icefish-throw', { cell: h2 })).toast, /carnet polaire complet/);
});

await test('grotte : 6 coups, chaque case donne, une seule fois', () => {
  for (let i = 0; i < 6; i++) assert.ok(call('cave-hit', { tile: i }).found, String(i));
  assert.equal(call('cave-hit', { tile: 0 }).error, 'already_dug');
  assert.equal(call('cave-hit', { tile: 9 }).error, 'already_done');
  assert.equal(call('cave-hit', { tile: 99 }).error, 'invalid_tile');
});

await test('mammouth : cases creusees et chalumeau, chaque partie paie ceux qui ont aide', () => {
  const v = call('mammoth-torch').mammoth;
  assert.equal(v.mine, 10);
  assert.equal(call('mammoth-torch').error, 'already_done');
  const d = num(get(me).StardustCount), p = num(get(pal).StardustCount), skulls = num(get(me).DinoSkulls);
  cp.onEvents(store, [{ userId: me.id, type: 'dig', n: v.goal }]);
  const done = call('status').mammoth;
  assert.ok(done.parts.every((x) => x.done) && done.total === done.goal);
  assert.equal(num(get(me).StardustCount), d + 4 * done.dust);
  assert.equal(num(get(me).DinoSkulls), skulls + 1);
  assert.equal(num(get(pal).StardustCount), p, 'pas de recompense sans aider');
  cp.onEvents(store, [{ userId: me.id, type: 'dig', n: 500 }]);
  assert.equal(num(get(me).StardustCount), d + 4 * done.dust, 'une seule fois');
});

await test('serre, recettes de givre et chocolat chaud', () => {
  assert.ok(call('pot-plant').pot.planted);
  assert.equal(call('pot-plant').error, 'no_free_plot');
  assert.equal(call('pot-harvest').error, 'nothing_ready');
  store.update('Users', me.id, { WinterPot: JSON.stringify({ at: t() - 13 * 3600 }) });
  const fl = call('pot-harvest').pot.flowers;
  assert.ok(fl >= 2);
  const cook = post('cook', { userId: me.id, action: 'status' }).json;
  assert.ok(cook.recipes.some((r) => r.key === 'sorbet-givre') && cook.ingredients.some((i) => i.key === 'frost' && i.n === fl));
  assert.ok(!cook.orders.list.some((o) => ['sorbet-givre', 'veloute-neiges'].includes(o.recipe.key)));
  assert.equal(call('choco', { effect: 'casino' }).error, 'invalid_choice');
  const r = call('choco', { effect: 'fish', frost: true });
  assert.ok(r.choco.done && r.choco.flowers === fl - 1);
  const until = JSON.parse(get(me).Buffs).fish;
  assert.ok(until > t() + 7100 && until < t() + 7300);
  assert.equal(call('choco', { effect: 'fish' }).error, 'already_done');
});

await test('cuisson sans echec : le plat rate garde l’effet de sa recette, le melange inconnu aussi sert', () => {
  store.update('Users', me.id, { Pantry: JSON.stringify({ veg: 20, herb: 20, berry: 20, frost: 9, mush: 9 }), Dishes: '[]' });
  const s = post('cook', { userId: me.id, action: 'start', recipe: 'sorbet-givre' }).json;
  const sess = JSON.parse(get(me).CookSession);
  store.update('Users', me.id, { CookSession: JSON.stringify({ ...sess, at: Date.now() - sess.total - 50 }) });
  const r = post('cook', { userId: me.id, action: 'finish', id: sess.id, ms: sess.total + 50 }).json;
  assert.ok(r.cooked.soup && r.cooked.effect === 'pets' && r.cooked.q === 1, JSON.stringify(r.cooked || r.error || s.error));
  const dish = r.dishes.find((d) => d.key === 'soupe-du-jour');
  assert.match(dish.label, /Sorbet/);
  const e = post('cook', { userId: me.id, action: 'eat', dishId: dish.id }).json;
  assert.equal(e.eaten.effect, 'pets');
  const odd = post('cook', { userId: me.id, action: 'cook', pot: { mush: 1, frost: 3 } }).json;
  assert.ok(odd.cooked.soup, JSON.stringify(odd.cooked || odd.error));
  // Plat de givre garde apres la fin du mode : il garde son effet.
  store.update('Users', me.id, { Dishes: JSON.stringify([{ id: 'z1', key: 'sorbet-givre', q: 2, at: t() }, { id: 'z2', key: 'soupe-du-jour', q: 1, at: t(), of: 'sorbet-givre' }]) });
  applyPreset(store, 'medium', 'test');
  const v = post('cook', { userId: me.id, action: 'status' }).json;
  assert.ok(!v.recipes.some((x) => x.key === 'sorbet-givre'));
  assert.match(v.dishes.find((d) => d.id === 'z1').label, /Sorbet/);
  assert.equal(post('cook', { userId: me.id, action: 'eat', dishId: 'z2' }).json.eaten.effect, 'pets');
  applyPreset(store, 'cool', 'test');
});

await test('patinoire : une course par jour, tout le monde gagne, le dino est plus heureux', () => {
  assert.equal(call('rink-race', { dino: 1 }).error, 'no_dino');
  store.update('Users', me.id, { Dinos: JSON.stringify([{ id: 1, name: 'Rex', species: 'trex', hue: 10, xp: 50, food: 50, happy: 50, at: t(), bornAt: t() }, { id: 2, name: 'Os', species: 'trex', hue: 1, xp: 5, deadAt: t() - 9, at: t() }]) });
  const v = call('status').rink;
  assert.deepEqual(v.dinos.map((d) => d.id), [1], 'les dinos morts ne courent pas');
  const d = num(get(me).StardustCount);
  const r = call('rink-race', { dino: 1 });
  assert.equal(r.rink.last.length, 4);
  assert.deepEqual(r.rink.last.map((x) => x.place).sort(), [1, 2, 3, 4]);
  assert.equal(num(get(me).StardustCount), d + [40, 30, 25, 20][r.place - 1]);
  const dinos = JSON.parse(get(me).Dinos);
  assert.ok(dinos[0].happy >= 59 && dinos[1].deadAt);
  assert.equal(call('rink-race', { dino: 1 }).error, 'already_done');
});

await test('nurserie : l’œuf avance, les deux sont recompenses, une fois par jour', () => {
  const at = t() + 10 * 3600;
  store.update('Users', pal.id, { DinoEggs: JSON.stringify([{ id: 7, laidAt: t(), hatchAt: at }]) });
  store.update('Users', me.id, { DinoEggs: JSON.stringify([{ id: 3, laidAt: t(), hatchAt: at }]) });
  const list = call('status').nursery.eggs;
  assert.ok(list.some((e) => e.userId === pal.id) && !list.some((e) => e.userId === me.id));
  assert.equal(call('nursery-warm', { toUserId: me.id, egg: 3 }).error, 'unknown_egg');
  const a = num(get(me).StardustCount), b = num(get(pal).StardustCount);
  call('nursery-warm', { toUserId: pal.id, egg: 7 });
  assert.equal(JSON.parse(get(pal).DinoEggs)[0].hatchAt, at - 7200);
  assert.equal(num(get(me).StardustCount), a + 20);
  assert.equal(num(get(pal).StardustCount), b + 20);
  assert.equal(call('nursery-warm', { toUserId: pal.id, egg: 7 }).error, 'already_done');
});

await test('soiree pyjama : le soir seulement, affection et un souvenir au reveil', () => {
  cp.setHourForTests(12);
  assert.equal(call('pajama-start').error, 'too_early');
  cp.setHourForTests(21);
  const v = call('pajama-start').pajama;
  assert.ok(v.running && v.guests.length);
  assert.equal(call('pajama-claim').error, 'not_ready');
  store.update('Users', me.id, { Pajama: JSON.stringify({ ...JSON.parse(get(me).Pajama), until: t() - 1 }), PetLove: '' });
  const r = call('pajama-claim');
  assert.match(r.toast, /souvenir/);
  const love = JSON.parse(get(me).PetLove);
  for (const g of v.guests) assert.ok(love[g.pet] && love[g.pet].v >= 5, g.pet);
  assert.equal(call('pajama-claim').error, 'not_ready');
  assert.equal(call('pajama-start').error, 'too_early', 'une seule soiree par nuit');
  cp.setHourForTests(null);
});

await test('pulls : laine du jour, un pull coute 6 pelotes, affection au premier seulement', () => {
  assert.equal(call('knit-gather').knit.wool, 3);
  assert.equal(call('knit-gather').error, 'already_done');
  const pet = call('status').knit.pets[0].pet;
  const args = { pet, color: cp.KNIT_COLORS[0], pattern: 'flocon' };
  assert.equal(call('knit-make', args).error, 'not_enough_wool');
  store.update('Users', me.id, { Knit: JSON.stringify({ wool: 12, day: parisDay(0), sweaters: {} }), PetLove: '' });
  assert.equal(call('knit-make', { ...args, color: '"><script>' }).error, 'invalid_choice');
  call('knit-make', args);
  const love = JSON.parse(get(me).PetLove)[pet].v;
  const k = call('knit-make', { ...args, pattern: 'sapin' }).knit;
  assert.equal(k.wool, 0);
  assert.equal(k.pets[0].sweater.p, 'sapin');
  assert.ok(Math.abs(JSON.parse(get(me).PetLove)[pet].v - love) < 0.5);
  assert.ok(PETS[pet]);
});

await test('aurore et bouton unique : tout ce qui est pret, une seule fois', () => {
  setSettings(store, { CoolPlus: { auroraEvery: 1, auroraHour: parisHour(), auroraHours: 1, auroraDust: 60 } });
  assert.ok(publicRules(store).aurora.active);
  store.update('Users', me.id, { Knit: '', WinterPot: JSON.stringify({ at: t() - 20 * 3600 }) });
  assert.deepEqual(call('status').ready.sort(), ['aurora-claim', 'knit-gather', 'pot-harvest']);
  for (const a of call('status').ready) assert.ok(call(a).toast, a);
  assert.deepEqual(call('status').ready, []);
  assert.equal(call('aurora-claim').error, 'already_claimed');
  setSettings(store, { CoolPlus: { auroraEvery: 1, auroraHour: (parisHour() + 2) % 24, auroraHours: 1 } });
  store.update('Users', me.id, { AuroraDay: '' });
  assert.equal(call('aurora-claim').error, 'aurora_closed');
});

console.log(`\n${passed} tests reussis`);
store.db.close();
clean();

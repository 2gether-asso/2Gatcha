// Tests du lot « GlitchTip » (2026-11-29) : chaudron 4/5/6 sortes (#116),
// jardin qui se recale sur une parcelle deja semee (#115), oeuf donne a la
// cuisine (#109), tout le monde en promenade (#114).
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

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = path.join(os.tmpdir(), `2gatcha-avis29-${process.pid}.sqlite`);
const clean = () => { for (const sfx of ['', '-wal', '-shm']) fs.rmSync(tmp + sfx, { force: true }); };
clean();
execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(here, 'selftest.js')], { env: { ...process.env, KEEP_DB: tmp }, stdio: 'ignore' });

const store = new Store(tmp, { lenient: true });
const native = createNative({ store, withLock: (fn) => fn() });
const post = (p, body) => { native.beforeRequest(body, {}, p); const r = native.run('POST', p, { body, query: {} }); native.endRequest(); return r; };
const t = () => Math.floor(Date.now() / 1000);
const user = store.create('Users', { Pseudo: 'Avis29', DiscordId: '991129', BoosterCount: 0, StardustCount: 5000, XP: 0 });
const me = () => store.get('Users', user.id);

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(' ok  ' + name); } catch (e) { console.log('FAIL ' + name + '\n     ' + (e.stack || e.message).split('\n').slice(0, 8).join('\n     ')); process.exitCode = 1; }
}

await test('cuisine : le chaudron donne 4, 5 puis 6 sortes a la marmite', () => {
  const kinds = (lv) => {
    store.update('Users', user.id, { CookTools: JSON.stringify(lv ? { cauldron: lv } : {}) });
    return post('cook', { userId: user.id, action: 'status' }).json.potKinds;
  };
  assert.equal(kinds(0), 3);
  assert.equal(kinds(1), 4);
  assert.equal(kinds(2), 5);
  assert.equal(kinds(3), 6);
  // 6 sortes refusees seulement au-dela du plafond.
  store.update('Users', user.id, { CookTools: JSON.stringify({ cauldron: 2 }) });
  const pot = { veg: 1, herb: 1, berry: 1, mush: 1, honey: 1, fish: 1 };
  const r = post('cook', { userId: user.id, action: 'cook', pot });
  assert.equal(r.json.error, 'pot_too_many');
  assert.equal(r.json.max, 5);
});

await test('jardin : planter sur une parcelle deja occupee renvoie le jardin a jour', () => {
  const st = post('garden', { userId: user.id, action: 'status' }).json;
  const full = st.plots.map(() => ({ seed: 'mix', plantedAt: t(), fert: false }));
  store.update('Users', user.id, { GardenPlots: JSON.stringify(full) });
  const r = post('garden', { userId: user.id, action: 'plant', plot: 0, seed: 'mix' });
  assert.equal(r.json.error, 'no_free_plot');
  assert.ok(Array.isArray(r.json.plots), 'etat du jardin joint');
});

await test('dinos : un oeuf part a la cuisine (oeufs au garde-manger + poussieres)', () => {
  store.update('Users', user.id, { DinoEggs: JSON.stringify([{ id: 1, laidAt: t() - 10, hatchAt: t() - 5, parents: ['A', 'B'], genes: {} }]), StardustCount: 1000, Pantry: '{}' });
  const st = post('dino', { userId: user.id, action: 'status' }).json;
  assert.deepEqual(st.eggKitchen, { eggs: 3, dust: 50 });
  const r = post('dino', { userId: user.id, action: 'eggKitchen', egg: 1 }).json;
  assert.ok(r.eggKitchen, JSON.stringify(r).slice(0, 200));
  assert.equal(r.eggs.length, 0);
  assert.equal(Number(me().StardustCount), 1050);
  assert.equal(JSON.parse(me().Pantry).egg, 3);
  assert.equal(post('dino', { userId: user.id, action: 'eggKitchen', egg: 1 }).json.error, 'unknown_egg');
});

await test('promenade : tout le monde part en un clic, une seule fois par jour', () => {
  store.update('Users', user.id, { PetsAdopted: JSON.stringify({ milo: 1, moka: 1, noisette: 1 }), WalkDay: '' });
  const st = post('walk', { userId: user.id, action: 'status' }).json;
  const free = st.pets.filter((p) => !p.walked && !p.away).length;
  assert.ok(free >= 2, 'au moins deux compagnons libres');
  const r = post('walk', { userId: user.id, action: 'goAll' }).json;
  assert.equal(r.walks.length, free, JSON.stringify(r).slice(0, 300));
  assert.ok(r.walks.every((w) => w.items.length >= 1 && w.place), 'trouvailles et lieu pour chacun');
  const done = JSON.parse(me().WalkDay);
  assert.equal(done.day, parisDay(0));
  assert.equal(Object.keys(done.done).length, free);
  assert.equal(r.left, 0);
  assert.equal(post('walk', { userId: user.id, action: 'goAll' }).json.error, 'nobody_to_walk');
});

await test('promenade groupee : le lieu choisi pour chacun est respecte', () => {
  store.update('Users', user.id, { WalkDay: '' });
  const st = post('walk', { userId: user.id, action: 'status' }).json;
  assert.ok(st.pets.every((p) => p.suggest), 'un lieu propose pour chacun');
  const r = post('walk', { userId: user.id, action: 'goAll', places: { milo: 'prairie', moka: 'ruines', noisette: 'nulle-part' } }).json;
  const by = Object.fromEntries(r.walks.map((w) => [w.pet, w.place]));
  assert.equal(by.milo, 'prairie');
  assert.equal(by.moka, 'ruines');
  assert.ok(by.noisette && by.noisette !== 'nulle-part', 'lieu inconnu : choix automatique');
});

await test('dinos : offrir un oeuf a un joueur qui a de la place, 1 par jour', () => {
  const friend = store.create('Users', { Pseudo: 'Ami29', DiscordId: '991130', StardustCount: 0, DinoSkulls: 1, DinoEggs: '[]' });
  const full = store.create('Users', { Pseudo: 'Plein29', DiscordId: '991131', StardustCount: 0, DinoSkulls: 1, DinoEggs: JSON.stringify([{ id: 1 }, { id: 2 }, { id: 3 }]) });
  store.update('Users', user.id, { DinoEggGiftDay: '', DinoEggs: JSON.stringify([{ id: 4, laidAt: t() - 10, hatchAt: t() + 3600, parents: ['A', 'B'], genes: { species: 'trex' } }, { id: 5, laidAt: t(), hatchAt: t() + 3600, parents: [], genes: {} }]) });
  const targets = post('dino', { userId: user.id, action: 'eggTargets' }).json.targets.map((x) => x.userId);
  assert.ok(targets.includes(friend.id) && !targets.includes(full.id) && !targets.includes(user.id), JSON.stringify(targets));
  assert.equal(post('dino', { userId: user.id, action: 'giftEgg', egg: 4, toUserId: full.id }).json.error, 'egg_target_full');
  const r = post('dino', { userId: user.id, action: 'giftEgg', egg: 4, toUserId: friend.id }).json;
  assert.equal(r.eggGift.to, 'Ami29');
  assert.equal(r.eggs.length, 1);
  assert.equal(r.eggGiftsLeft, 0);
  const theirs = JSON.parse(store.get('Users', friend.id).DinoEggs);
  assert.equal(theirs.length, 1);
  assert.equal(theirs[0].from, 'Avis29');
  assert.deepEqual(theirs[0].genes, { species: 'trex' });
  assert.equal(post('dino', { userId: user.id, action: 'giftEgg', egg: 5, toUserId: friend.id }).json.error, 'daily_limit');
});

await test('refus attendus : l etat a jour est joint (dinos)', () => {
  const r = post('dino', { userId: user.id, action: 'collect' }).json;
  if (r.error === 'nothing_to_collect') assert.ok(Array.isArray(r.eggs), 'etat des dinos joint');
});

store.db.close();
clean();
console.log(`\n${passed} tests du lot GlitchTip 2026-11-29 ok`);

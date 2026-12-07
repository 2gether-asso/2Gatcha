// Tests du lot « GlitchTip » (2026-12-07) : fonctionnalite fermee signalee a
// la lecture (#117 #147), joueur sans session refuse avant le workflow (#173),
// echanges de mineraux en lot (#170), trempe hors de prix signalee (#156),
// gatchapon a 25 pieces (#138).
// Base de selftest, aucun reseau.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Store } from '../src/store.js';
import { createNative } from '../src/native/index.js';
import { applyPreset } from '../src/native/presets.js';
import { _reset as resetFeatures } from '../src/native/features.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = path.join(os.tmpdir(), `2gatcha-avis1207-${process.pid}.sqlite`);
const clean = () => { for (const sfx of ['', '-wal', '-shm']) fs.rmSync(tmp + sfx, { force: true }); };
clean();
execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(here, 'selftest.js')], { env: { ...process.env, KEEP_DB: tmp }, stdio: 'ignore' });

const store = new Store(tmp, { lenient: true });
const native = createNative({ store, withLock: (fn) => fn() });
const post = (p, body) => { native.beforeRequest(body, {}, p); const r = native.run('POST', p, { body, query: {} }); native.endRequest(); return r; };
const user = store.create('Users', { Pseudo: 'Avis1207', DiscordId: '991207', BoosterCount: 0, StardustCount: 5000, XP: 0 });
const me = () => store.get('Users', user.id);

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(' ok  ' + name); } catch (e) { console.log('FAIL ' + name + '\n     ' + (e.stack || e.message).split('\n').slice(0, 8).join('\n     ')); process.exitCode = 1; }
}

await test('fonctionnalite fermee : la lecture le dit, l ecriture reste refusee', () => {
  applyPreset(store, 'hard', 'test');
  const row = store.getAll('AppSettings').find((r) => r.Key === 'modeFeatures');
  const value = JSON.stringify({ dailyBox: ['hard'], dailyDice: ['hard'] });
  if (row) store.update('AppSettings', row.id, { Value: value }); else store.create('AppSettings', { Key: 'modeFeatures', Value: value });
  resetFeatures();
  const st = post('daily-box', { userId: user.id, action: 'status' });
  assert.equal(st.status, 200);
  assert.equal(st.json.featureClosed && st.json.featureClosed.feature, 'dailyBox');
  assert.match(st.json.featureClosed.message, /Fermé en mode/);
  const open = post('daily-box', { userId: user.id, action: 'open' });
  assert.equal(open.status, 403);
  // Une route ouverte ne porte rien.
  const dig = post('minerals', { userId: user.id, action: 'status' });
  assert.equal(dig.json.featureClosed, undefined);
  applyPreset(store, 'medium', 'test');
  resetFeatures();
  assert.equal(post('daily-box', { userId: user.id, action: 'status' }).json.featureClosed, undefined);
});

await test('workflow : userId vide ou inconnu refuse avant de tourner (#173)', () => {
  assert.equal(native.beforeWorkflow('quests', { body: { userId: null, action: 'status' } }).status, 401);
  assert.equal(native.beforeWorkflow('quests', { body: { userId: 0 } }).json.error, 'auth_required');
  assert.equal(native.beforeWorkflow('quests', { body: { userId: 987654 } }).json.error, 'unknown_user');
  // Joueur connu : rien a redire ; admin (discordId) : pas concerne.
  assert.equal(native.beforeWorkflow('quests', { body: { userId: user.id, action: 'status' } }), null);
  assert.equal(native.beforeWorkflow('quests', { body: { userId: null, discordId: '1' } }), null);
});

await test('mineraux : un echange fait plusieurs fois d un coup (#170)', () => {
  store.update('Users', user.id, { Minerals: JSON.stringify({ agathe: 30 }), Worms: 0 });
  const r = post('minerals', { userId: user.id, action: 'trade', index: 0, times: 4 });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.times, 4);
  assert.equal(Number(me().Worms), 20);
  assert.equal(JSON.parse(me().Minerals).agathe, 6);
  // Pas assez pour 2 de plus : rien n'est pris.
  const ko = post('minerals', { userId: user.id, action: 'trade', index: 0, times: 2 });
  assert.equal(ko.json.error, 'not_enough_minerals');
  assert.equal(JSON.parse(me().Minerals).agathe, 6);
});

await test('trempe : la vue dit si le joueur peut payer (#156)', () => {
  applyPreset(store, 'hard', 'test');
  resetFeatures();
  store.update('Users', user.id, { StardustCount: 0 });
  const st = post('hard-plus', { userId: user.id, action: 'status' }).json;
  if (st.temper) assert.equal(st.temper.canAfford, false);
  store.update('Users', user.id, { StardustCount: 100000 });
  const st2 = post('hard-plus', { userId: user.id, action: 'status' }).json;
  if (st2.temper) assert.equal(st2.temper.canAfford, true);
  applyPreset(store, 'medium', 'test');
  resetFeatures();
});

await test('gatchapon : 25 pieces glissees d un coup (#138)', () => {
  store.update('Users', user.id, { ChestCount: 30 });
  const r = post('chests', { userId: user.id, action: 'spin', count: 30 });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.drawn.length, 25);
  assert.equal(Number(me().ChestCount), 5);
});

store.db.close();
clean();
console.log(`
${passed} tests du lot GlitchTip 2026-12-07 ok`);

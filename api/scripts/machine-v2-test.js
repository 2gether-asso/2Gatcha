// Tests de la salle des machines V2 (2026-12-09, machine-daily.js) : usure et
// gestes, pannes (3 jeux), vapeur, compresseur, moteur commun, plans perdus,
// compagnon mecanicien, bonus de vote. Base de selftest, aucun reseau.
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
import * as md from '../src/native/machine-daily.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = path.join(os.tmpdir(), `2gatcha-machine-v2-${process.pid}.sqlite`);
const clean = () => { for (const sfx of ['', '-wal', '-shm']) fs.rmSync(tmp + sfx, { force: true }); };
clean();
execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(here, 'selftest.js')], { env: { ...process.env, KEEP_DB: tmp }, stdio: 'ignore' });

const store = new Store(tmp, { lenient: true });
const native = createNative({ store, withLock: (fn) => fn() });
const post = (p, body) => { native.beforeRequest(body, {}, p); const r = native.run('POST', p, { body, query: {} }); native.endRequest(); return r; };
const room = (u, action = 'status', extra = {}) => post('machine-room', { userId: u.id, action, ...extra }).json;
const t = () => Math.floor(Date.now() / 1000);
const mk = (pseudo, extra = {}) => store.create('Users', { Pseudo: pseudo, DiscordId: 'd' + pseudo, BoosterCount: 10, StardustCount: 5000, Worms: 200, GoldBait: 20, SpareParts: 10, KeyCount: 5, XP: 100, LastSeenAt: t(), ...extra });
const get = (u) => store.get('Users', u.id);
const stateOf = (u) => JSON.parse(get(u).MachineDaily);
const setState = (u, f) => { const s = stateOf(u); f(s); store.update('Users', u.id, { MachineDaily: JSON.stringify(s) }); };
const realRandom = Math.random;
const withRandom = (v, fn) => { Math.random = () => v; try { return fn(); } finally { Math.random = realRandom; } };
const solve = (b) => {
  if (b.kind === 'leak') return b.puzzle.seq;
  if (b.kind === 'short') return b.puzzle.ends;
  const [a, c, d] = b.puzzle.valves;
  for (let i = 0; i <= 20; i++) for (let j = 0; j <= 20; j++) for (let k = 0; k <= 20; k++) if (b.puzzle.start - i * a - j * c - k * d === b.puzzle.target) return [i, j, k];
  return null;
};
const wrong = (b) => (b.kind === 'heat' ? [0, 0, 0] : b.kind === 'leak' ? b.puzzle.seq.map((x) => (x + 1) % 4) : [...b.puzzle.ends].reverse());

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(' ok ', name); } catch (e) { console.error('FAIL', name); console.error(e); process.exitCode = 1; }
}

applyPreset(store, 'medium', 'test');
const me = mk('Mecano');

await test('statut : la salle du jour (4 machines, pannes, vapeur, moteur)', () => {
  const st = room(me);
  assert.ok(st.daily && st.daily.enabled);
  assert.equal(st.daily.machines.length, 4);
  assert.ok(st.daily.breakdowns.length >= 1 && st.daily.breakdowns.length <= 3);
  assert.equal(st.daily.avg, 75);
  assert.ok(st.daily.compressor.length >= 4);
  assert.equal(st.daily.blueprints.length, 3);
  assert.ok(st.stages, 'le parcours mensuel reste là');
});

await test('gestes : un par machine et par jour, payés, état rendu', () => {
  const dust = get(me).StardustCount;
  let st = room(me, 'tend', { machine: 'boiler' });
  assert.deepEqual(st.tended, ['boiler']);
  assert.equal(get(me).StardustCount, dust - 20);
  assert.equal(st.daily.machines.find((m) => m.key === 'boiler').cond, 100);
  assert.equal(room(me, 'tend', { machine: 'boiler' }).error, 'already_tended');
  st = room(me, 'tendAll');
  assert.deepEqual(st.tended.sort(), ['calibrator', 'gears', 'generator']);
  assert.ok(st.daily.machines.every((m) => m.tended));
  assert.ok(st.daily.engine.mine >= 12, 'points du moteur commun');
});

await test('pannes : bonne réponse réparée, mauvaise réponse décompte les essais', () => {
  const st = room(me);
  const [b, ...rest] = st.daily.breakdowns;
  const parts = get(me).SpareParts;
  const r = withRandom(0, () => room(me, 'repair', { id: b.id, answer: solve(b) }));
  assert.equal(r.repaired.id, b.id);
  assert.equal(get(me).SpareParts, parts + 1, 'pièce détachée (chance 0)');
  assert.equal(r.daily.breakdowns.find((x) => x.id === b.id).state, 'fixed');
  assert.equal(room(me, 'repair', { id: b.id, answer: solve(b) }).error, 'already_repaired');
  if (rest.length) {
    const x = rest[0];
    const w = room(me, 'repair', { id: x.id, answer: wrong(x) });
    assert.equal(w.wrong.triesLeft, 2);
  }
});

await test('les trois jeux se résolvent (fuite, câbles, surchauffe)', () => {
  const day = parisDay(0);
  for (let uid = 1; uid < 60; uid++) {
    for (const b of md.breakdownsFor(store, uid, day)) {
      const ans = solve({ ...b, puzzle: b.kind === 'short' ? { ...b.puzzle, ends: b.puzzle.perm } : b.puzzle });
      assert.ok(ans, 'solution trouvée pour ' + b.kind);
    }
  }
});

await test('Hard : panne ratée 3 fois = machine abîmée', () => {
  applyPreset(store, 'hard', 'test');
  const u = mk('Dur');
  const b = room(u).daily.breakdowns[0];
  const before = room(u).daily.machines.find((m) => m.key === b.machine).cond;
  room(u, 'repair', { id: b.id, answer: wrong(b) });
  room(u, 'repair', { id: b.id, answer: wrong(b) });
  const r = room(u, 'repair', { id: b.id, answer: wrong(b) });
  assert.ok(r.wrong.failed);
  assert.equal(r.wrong.penalty, 10);
  assert.ok(r.daily.machines.find((m) => m.key === b.machine).cond <= before - 9);
  applyPreset(store, 'medium', 'test');
});

await test('usure et relevé du soir : jours passés, état noté, vapeur produite', () => {
  const u = mk('Absent');
  room(u);
  setState(u, (s) => { s.last -= 3 * 86400; s.steam = 0; s.bd = null; });
  const st = room(u);
  assert.ok(st.daily.avg < 75 && st.daily.avg > 30, 'usure sur 3 jours : ' + st.daily.avg);
  assert.ok(st.daily.steam.n > 0, 'vapeur produite');
  // Début de mois : une partie des relevés est déjà classée dans le mois passé (s.prev).
  const after = stateOf(u);
  assert.ok(Object.keys(after.days).length + ((after.prev && after.prev.n) || 0) >= 2, 'relevés du soir');
});

await test('compresseur : vapeur et cours du jour, limite par jour, alambic', () => {
  setState(me, (s) => { s.steam = 100; });
  const st = room(me);
  const r = st.daily.compressor.find((x) => x.key === 'worms-bait');
  const bait = get(me).GoldBait, worms = get(me).Worms;
  const out = room(me, 'compress', { recipe: 'worms-bait' });
  assert.equal(get(me).GoldBait, bait + 1);
  assert.equal(get(me).Worms, worms - r.from[0].need);
  assert.equal(out.daily.steam.n, 100 - r.steam);
  room(me, 'compress', { recipe: 'worms-bait' });
  room(me, 'compress', { recipe: 'worms-bait' });
  assert.equal(room(me, 'compress', { recipe: 'worms-bait' }).error, 'daily_limit');
  assert.equal(room(me, 'compress', { recipe: 'dust-worms' }).error, 'recipe_locked');
  setState(me, (s) => { s.steam = 0; });
  assert.equal(room(me, 'compress', { recipe: 'dust-key' }).error, 'not_enough_steam');
});

await test('moteur commun : prime de la veille, une fois', () => {
  const yday = parisDay(-1);
  const row = store.getAll('AppSettings').find((r) => r.Key === 'machineEngine');
  const e = JSON.parse(row.Value);
  e.prev = { day: yday, pts: 300, players: 2 };
  store.update('AppSettings', row.id, { Value: JSON.stringify(e) });
  const st = room(me);
  assert.equal(st.daily.engine.yesterday.tiers, 2);
  assert.ok(st.daily.engine.yesterday.claimable);
  const dust = get(me).StardustCount, worms = get(me).Worms;
  const r = room(me, 'claimEngine');
  assert.ok(r.engineReward);
  const bonus = (r.notices || []).reduce((a, n) => a + (Number((/\+(\d+) ✨/.exec(n.label) || [])[1]) || 0), 0); // succes secret eventuel
  assert.equal(get(me).StardustCount, dust + 80 + bonus);
  assert.equal(get(me).Worms, worms + 10);
  assert.equal(room(me, 'claimEngine').error, 'already_claimed');
});

await test('plans perdus : trouvés en jouant (plafond du jour), turbine construite pour tous', () => {
  const n0 = stateOf(me).plans || 0;
  const notices = withRandom(0, () => md.onEvents(store, [{ userId: me.id, type: 'dig', n: 1 }, { userId: me.id, type: 'fish', n: 2 }, { userId: me.id, type: 'tablet', n: 1 }, { userId: me.id, type: 'dig', n: 1 }]));
  assert.equal(notices.length, 3, 'perDay = 3');
  assert.equal(stateOf(me).plans, n0 + 3);
  setState(me, (s) => { s.plans = 6; s.steam = 150; });
  let r = room(me, 'contribute', { blueprint: 'turbine' });
  assert.deepEqual([r.contributed.plans, r.contributed.steam], [6, 150]);
  assert.ok(!r.built);
  setState(me, (s) => { s.steam = 150; });
  r = room(me, 'contribute', { blueprint: 'turbine' });
  assert.equal(r.built, 'la turbine');
  assert.ok(r.daily.blueprints.find((b) => b.key === 'turbine').built);
  assert.ok(md.isBuilt(store, 'turbine'));
  assert.equal(room(me, 'contribute', { blueprint: 'turbine' }).error, 'already_built');
});

await test('compagnon mécanicien : une panne réparée seul par jour, XP', () => {
  const u = mk('Maitre');
  const st = room(u);
  const milo = st.daily.pet.choices.find((p) => p.key === 'milo');
  assert.ok(milo, 'Milo proposé (compte ancien)');
  const r = room(u, 'assign', { pet: 'milo' });
  assert.equal(r.assigned, 'milo');
  assert.ok(r.daily.pet.fixedToday);
  assert.equal(r.daily.breakdowns.filter((b) => b.state === 'pet').length, 1);
  assert.ok(JSON.parse(get(u).Companions).xp.milo > 0, 'XP de Milo');
  assert.equal(room(u, 'assign', { pet: 'dragon' }).error, 'pet_unavailable');
});

await test('vote : une salle bien entretenue compte une voix de plus', () => {
  const m = parisDay(0).slice(0, 7);
  const u = mk('Soigneux', { MachineMonth: m, MachineStage: 5, MachineVote: 'chill' });
  room(u);
  setState(u, (s) => { s.month = m; s.days = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [String(i + 1).padStart(2, '0'), 90])); });
  const st = room(u);
  assert.ok(st.daily.care.bonus);
  assert.equal(st.votes.chill, 2);
  setState(u, (s) => { s.days = { '01': 40 }; });
  assert.equal(room(u).votes.chill, 1);
});

await test('coupé dans l’admin : plus de salle au quotidien', () => {
  const r = post('admin-settings', { discordId: '785223211730075709', action: 'set', values: { MachineDailyEnabled: false } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(room(me).daily.enabled, false);
  assert.equal(room(me, 'tendAll').error, 'machine_daily_closed');
});

store.db.close();
clean();
console.log(`\n${passed} tests de la salle des machines V2 passés.`);

// Tests du lot « performances » (2026-12-08) : tout noeud Code des workflows
// compile (admin-gift plantait : « items » redeclare), lectures de Pulls sans
// copie (readOnly) identiques et gelees, ouverture en lot, don admin d'une
// carte, connexion Discord sans code refusee proprement.
// Lance le vrai serveur HTTP sur une base de selftest, aucun reseau externe.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Store } from '../src/store.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const wfDir = path.join(here, '..', 'workflows');
const tmp = path.join(os.tmpdir(), `2gatcha-perf1208-${process.pid}.sqlite`);
const clean = () => { for (const sfx of ['', '-wal', '-shm']) fs.rmSync(tmp + sfx, { force: true }); };
clean();
execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(here, 'selftest.js')], { env: { ...process.env, KEEP_DB: tmp }, stdio: 'ignore' });

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(' ok  ' + name); } catch (e) { console.log('FAIL ' + name + '\n     ' + (e.stack || e.message).split('\n').slice(0, 8).join('\n     ')); process.exitCode = 1; }
}
const workflows = fs.readdirSync(wfDir).filter((f) => f.endsWith('.json')).map((f) => ({ f, w: JSON.parse(fs.readFileSync(path.join(wfDir, f), 'utf8')) }));

await test('chaque noeud Code des workflows compile (memes parametres que le runtime)', () => {
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  const broken = [];
  for (const { f, w } of workflows) for (const n of w.nodes) {
    if (n.type !== 'n8n-nodes-base.code') continue;
    try { new AsyncFunction('$', '$input', '$json', 'items', 'Buffer', n.parameters.jsCode); } catch (e) { broken.push(`${f} / ${n.name} : ${e.message}`); }
  }
  assert.deepEqual(broken, []);
});

await test('readOnly : seulement sur des lectures completes de table', () => {
  for (const { f, w } of workflows) for (const n of w.nodes) {
    const p = n.parameters || {};
    if (p.readOnly === undefined) continue;
    assert.equal(p.readOnly, true, f + ' / ' + n.name);
    assert.equal(n.type, 'n8n-nodes-base.grist', f + ' / ' + n.name);
    assert.equal(p.operation || 'getAll', 'getAll', f + ' / ' + n.name);
    assert.ok(!p.rowsBy && !p.rowHint, f + ' / ' + n.name);
  }
});

await test('store : rowsBy / peekBy / peekAll donnent les memes lignes que getAll', () => {
  const store = new Store(tmp);
  const all = store.getAll('Pulls');
  assert.ok(all.length > 0);
  const uid = Number(Array.isArray(all[0].User) ? all[0].User[1] : all[0].User);
  const want = all.filter((p) => (Array.isArray(p.User) ? p.User[1] : p.User) === uid).map((p) => p.id);
  assert.deepEqual(store.rowsBy('Pulls', 'User', uid).map((p) => p.id), want);
  assert.deepEqual(store.peekBy('Pulls', 'User', uid).map((p) => p.id), want);
  assert.deepEqual(store.peekAll('Pulls').map((p) => p.id), all.map((p) => p.id));
  assert.ok(Object.isFrozen(store.peekAll('Pulls')[0]), 'lignes du cache gelees');
  assert.ok(!Object.isFrozen(store.rowsBy('Pulls', 'User', uid)[0]), 'rowsBy rend des copies');
  store.db.close();
});

const PORT = 19000 + (process.pid % 1000);
const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(here, '..', 'src', 'server.js')], {
  env: { ...process.env, PORT: String(PORT), DB_PATH: tmp, AUTH_MODE: 'off', ADMIN_TOKEN: 'test', LOG_REQUESTS: '0', SENTRY_DSN: '' },
  stdio: ['ignore', 'pipe', 'pipe']
});
await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('serveur pas demarre')), 15000);
  server.stdout.on('data', (d) => { if (String(d).includes('sur le port')) { clearTimeout(timer); resolve(); } });
  server.on('exit', (c) => reject(new Error('serveur arrete : ' + c)));
});
const base = `http://localhost:${PORT}/webhook/`;
const post = async (p, body) => { const r = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json() }; };
const get = async (p, q = {}) => { const r = await fetch(base + p + '?' + new URLSearchParams(q)); return { status: r.status, json: await r.json() }; };

try {
  const users = (await get('users')).json.users || [];
  const uid = String(users[0].userId);
  const ADMIN = '785223211730075709';

  await test('connexion Discord sans code : 400 invalid_code, sans appel a Discord', async () => {
    const r = await post('discord-login', {});
    assert.equal(r.status, 400);
    assert.equal(r.json.error, 'invalid_code');
  });

  await test('don admin : boosters puis cartes (le noeud Compute Gift plantait)', async () => {
    const b = await post('admin-gift', { discordId: ADMIN, targetUserId: Number(uid), giftType: 'booster', quantity: 3 });
    assert.equal(b.status, 200, JSON.stringify(b.json));
    assert.equal(b.json.gifted, true);
    const cardId = (await get('cards')).json.cards?.[0]?.id || 1;
    const c = await post('admin-gift', { discordId: ADMIN, targetUserId: Number(uid), giftType: 'card', cardId, quantity: 2, finish: 'holo' });
    assert.equal(c.status, 200, JSON.stringify(c.json));
    assert.equal(c.json.quantity, 2);
  });

  await test('ouverture en lot (Get All Pulls readOnly) : numeros de serie jamais en double', async () => {
    await post('admin-gift', { discordId: ADMIN, targetUserId: Number(uid), giftType: 'booster', quantity: 6 });
    const r = await post('batch-write', { path: 'open-pack', calls: Array.from({ length: 5 }, () => ({ userId: uid, extensionId: 1 })) });
    assert.equal(r.status, 200);
    const ok = r.json.results.filter((x) => x.status === 200);
    assert.ok(ok.length >= 1, JSON.stringify(r.json.results.map((x) => x.json && x.json.error)));
    const seen = new Set();
    for (const x of ok) for (const c of x.json.cards) {
      const k = c.cardId + '#' + c.serialNumber;
      assert.ok(!seen.has(k), 'serie en double ' + k);
      seen.add(k);
    }
  });

  await test('image refusee dans un lot de lectures (pas d appel reseau)', async () => {
    const r = await post('batch', { calls: [{ path: 'image', method: 'GET', query: { id: '1' } }] });
    assert.equal(r.json.results[0].status, 400);
    assert.equal(r.json.results[0].json.error, 'not_batchable');
  });

  await test('lectures de workflows readOnly : reponses normales', async () => {
    for (const p of ['recent-pulls', 'leaderboard']) {
      const r = await get(p, { userId: uid });
      assert.equal(r.status, 200, p + ' ' + JSON.stringify(r.json).slice(0, 200));
    }
    const log = await get('pull-log', { userId: uid });
    assert.equal(log.status, 200, JSON.stringify(log.json).slice(0, 200));
  });
} finally {
  server.kill();
  await new Promise((r) => server.on('exit', r));
  clean();
}
console.log(`${passed} tests du lot performances 2026-12-08 ok`);

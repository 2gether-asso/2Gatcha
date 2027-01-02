// Tests du lot « GlitchTip » (2027-01-02) : colis de retour ferme (#221 #250),
// tempetes de jour seulement (#228), annonces Discord aux limites (#227).
// Base de selftest, aucun reseau (fetch remplace).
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
import { stormOf } from '../src/native/moderules.js';
import { cleanEmbed, cleanPayload, discordFetch, postEmbed } from '../src/native/discord.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = path.join(os.tmpdir(), `2gatcha-avis0102-${process.pid}.sqlite`);
const clean = () => { for (const sfx of ['', '-wal', '-shm']) fs.rmSync(tmp + sfx, { force: true }); };
clean();
execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(here, 'selftest.js')], { env: { ...process.env, KEEP_DB: tmp }, stdio: 'ignore' });
const store = new Store(tmp, { lenient: true });
const native = createNative({ store, withLock: (fn) => fn() });
const get = (p, query) => { const r = native.run('GET', p, { body: {}, query }); native.endRequest(); return r; };
const user = store.create('Users', { Pseudo: 'Avis0102', DiscordId: '990102', BoosterCount: 0, StardustCount: 0, XP: 0 });
const HOOK = 'https://discord.com/api/webhooks/1/abc';

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(' ok  ' + name); } catch (e) { console.log('FAIL ' + name + '\n     ' + (e.stack || e.message).split('\n').slice(0, 8).join('\n     ')); process.exitCode = 1; }
}
const matrix = (v) => {
  const row = store.getAll('AppSettings').find((r) => r.Key === 'modeFeatures');
  if (row) store.update('AppSettings', row.id, { Value: JSON.stringify(v) }); else store.create('AppSettings', { Key: 'modeFeatures', Value: JSON.stringify(v) });
  resetFeatures();
};

await test('colis de retour : muet quand il est ferme, garde pour plus tard', () => {
  applyPreset(store, 'cool', 'test');
  store.update('Users', user.id, { ReturnPending: JSON.stringify({ since: Math.floor(Date.now() / 1000) - 20 * 86400, days: 20 }) });
  matrix({ welcomeBack: ['cool'] });
  const shut = get('today', { userId: user.id });
  assert.equal(shut.status, 200, JSON.stringify(shut.json));
  assert.equal(shut.json.welcome.pending, false);
  assert.ok(store.get('Users', user.id).ReturnPending);
  matrix({ welcomeBack: [] });
  assert.equal(get('today', { userId: user.id }).json.welcome.pending, true);
});

await test('tempetes : toujours entre 9 h et 21 h', () => {
  let n = 0;
  for (let i = 0; i < 1500; i++) {
    const s = stormOf(new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10));
    if (!s) continue;
    n++;
    assert.ok(s.from >= 9 && s.to <= 21, JSON.stringify(s));
  }
  assert.ok(n > 500);
});

await test('embeds Discord : titre, couleur et images ramenes aux limites', () => {
  const e = cleanEmbed({ title: '🔥 ' + 'Nom de carte, '.repeat(40), description: 'x'.repeat(5000), color: NaN, image: { url: 'null' } });
  assert.ok(e.title.length <= 256 && e.title.endsWith('…'));
  assert.ok(e.description.length <= 4000);
  assert.ok(!('color' in e) && !('image' in e));
  assert.ok(cleanEmbed({ title: '🔥'.repeat(300) }).title.length <= 256);
  const ok = { title: 'A', description: 'B', color: 0x8b5cf6, image: { url: 'attachment://annonce.png' } };
  assert.deepEqual(cleanEmbed(ok), ok);
  assert.equal(cleanPayload({ content: 'a', embeds: [{ color: 1 }] }).embeds.length, 0);
});

await test('embed refuse (400) : l annonce repart en texte', async () => {
  const sent = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, o) => { const b = JSON.parse(o.body); sent.push(b); return new Response(b.embeds ? '{"embeds": ["0"]}' : '', { status: b.embeds ? 400 : 200 }); };
  try {
    const r = await discordFetch(HOOK, { method: 'POST', body: JSON.stringify({ content: 'Salut', embeds: [{ title: 'Carte', description: 'Rare' }], allowed_mentions: { parse: [] } }) }, store);
    assert.equal(r.status, 200);
    assert.equal(sent.length, 2);
    assert.equal(sent[1].content, 'Salut\n**Carte**\nRare');
    assert.ok(!sent[1].embeds);
    assert.deepEqual(sent[1].allowed_mentions, { parse: [] });
    postEmbed(store, { title: 'Seul' }, { url: HOOK });
    await new Promise((x) => setTimeout(x, 50));
    assert.equal(sent.at(-1).content, '**Seul**');
  } finally { globalThis.fetch = real; }
});

console.log(`${passed} tests passes.`);
store.db.close();
clean();

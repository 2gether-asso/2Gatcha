// Tests de la Bibliotheque d'Aventures (2026-12-18, adventures.js + moteur
// site/js/adventure-engine.js) : teaser avant l'ouverture, avant-premiere
// admin, decks (possession, exemplaires, taille), deck de pret, combat rejoue
// par le serveur (victoire, defaite, journal truque), chapitres en ordre,
// carte promo de fin de livre (une seule fois), stats reglees par un admin,
// moteur deterministe. Base de selftest, aucun reseau.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Store } from '../src/store.js';
import { createNative } from '../src/native/index.js';
import { Engine, bossSetup, loanSetupDeck } from '../src/native/adventures.js';
import { DEFAULT_BOOKS } from '../src/native/adventure-data.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = path.join(os.tmpdir(), `2gatcha-adventures-${process.pid}.sqlite`);
const clean = () => { for (const sfx of ['', '-wal', '-shm']) fs.rmSync(tmp + sfx, { force: true }); };
clean();
execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(here, 'selftest.js')], { env: { ...process.env, KEEP_DB: tmp }, stdio: 'ignore' });

const store = new Store(tmp, { lenient: true });
// Plus de cartes que la base de selftest (12), comme en production.
for (let i = 0; i < 36; i++) store.create('Cards', { Name: `Extra ${i}`, Artist: i % 5 ? 'Artiste' : 'Autre', Rarity: 1 + (i % 4), Extension: 1, Active: true, IsPromo: false });
const native = createNative({ store, withLock: (fn) => fn() });
const post = (p, body) => { native.beforeRequest(body, {}, p); const r = native.run('POST', p, { body, query: {} }); native.endRequest(); return r; };
const adv = (u, action = 'status', extra = {}) => post('adventures', { userId: u.id, action, ...extra });
const admin = (action, extra = {}) => post('admin-adventures', { discordId: '785223211730075709', action, ...extra });
const setSetting = (values) => { const r = post('admin-settings', { discordId: '785223211730075709', action: 'set', values }); assert.equal(r.status, 200, JSON.stringify(r.json)); };
const t = () => Math.floor(Date.now() / 1000);
const mk = (pseudo, extra = {}) => store.create('Users', { Pseudo: pseudo, DiscordId: 'd' + pseudo, BoosterCount: 1, StardustCount: 100, XP: 100, LastSeenAt: t(), ...extra });
const give = (u, cardId, n = 1) => { for (let i = 0; i < n; i++) store.create('Pulls', { User: u.id, Card: cardId, ObtainedAt: t(), SerialNumber: 1000 + Math.floor(Math.random() * 1e6), Finish: 'normal', Quality: 'good', BatchId: 'test' }); };
const rarityOf = (id) => store.get('Rarities', Array.isArray(store.get('Cards', id).Rarity) ? store.get('Cards', id).Rarity[1] : store.get('Cards', id).Rarity).Key;

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(' ok ', name); } catch (e) { console.error('FAIL', name); console.error(e); process.exitCode = 1; }
}

// Joueur glouton (meme logique que l'IA) : pour gagner des combats dans les tests et mesurer l'equilibre.
function greedy(st) {
  const p = st.sides.p;
  if (p.board.length < st.rules.boardMax) {
    const c = p.hand.map((x) => ({ x, d: st.defs[x.key] })).filter((o) => o.d.cost <= p.energy).sort((a, b) => b.d.cost - a.d.cost)[0];
    if (c) return { t: 'play', uid: c.x.uid };
  }
  if (Engine.canPower(st, 'p')) {
    const ch = Engine.powerTargets(st, 'p');
    if (!ch) return { t: 'power' };
    const one = ch.find((u) => u !== 'hero' && (Engine.findUnit(st, u) || {}).def === 1 && !(Engine.findUnit(st, u) || {}).shield);
    return { t: 'power', target: one || (ch.includes('hero') ? 'hero' : ch[0]) };
  }
  const ready = p.board.filter((u) => Engine.canAttack(st, u));
  if (!ready.length) return { t: 'end' };
  const u = ready[0];
  const legal = Engine.attackTargets(st, u);
  const atk = Engine.atkOf(st, u);
  const total = ready.reduce((s, x) => s + Engine.atkOf(st, x), 0);
  if (legal.includes('hero') && total >= st.sides.b.hp) return { t: 'attack', uid: u.uid, target: 'hero' };
  const units = legal.filter((x) => x !== 'hero').map((x) => Engine.findUnit(st, x));
  const good = units.filter((x) => !x.shield && atk >= x.def && Engine.atkOf(st, x) < u.def).sort((a, b) => (b.atk + b.def) - (a.atk + a.def));
  if (good.length) return { t: 'attack', uid: u.uid, target: good[0].uid };
  if (legal.includes('hero')) return { t: 'attack', uid: u.uid, target: 'hero' };
  return { t: 'attack', uid: u.uid, target: units.sort((a, b) => a.def - b.def)[0].uid };
}
function play(setup) {
  const st = Engine.createGame(JSON.parse(JSON.stringify(setup)));
  const actions = [];
  for (let g = 0; g < 3000 && !st.over; g++) {
    if (st.active === 'b') { Engine.runAI(st); continue; }
    const a = greedy(st);
    const r = Engine.apply(st, a);
    assert.ok(r.ok, `action refusée ${r.error} ${JSON.stringify(a)}`);
    actions.push(a);
  }
  return { st, actions };
}
// Lance des combats jusqu'a une victoire (au plus n essais).
function winChapter(u, chapterId, deckId, n = 60) {
  for (let i = 0; i < n; i++) {
    const s = adv(u, 'start', { bookId: 'book_iris_01', chapterId, deckId });
    assert.equal(s.status, 200, JSON.stringify(s.json));
    const { st, actions } = play(s.json.battle.setup);
    const f = adv(u, 'finish', { battleId: s.json.battle.id, actions });
    assert.equal(f.status, 200, JSON.stringify(f.json));
    assert.equal(f.json.result, st.winner === 'p' ? 'win' : 'loss');
    if (f.json.result === 'win') return f.json;
  }
  throw new Error('aucune victoire en ' + n + ' combats contre ' + chapterId);
}

const player = mk('Lecteur');
const boss = store.getAll('Users').find((u) => u.DiscordId === '785223211730075709');
const future = new Date(Date.now() + 10 * 86400 * 1000).toISOString();

await test('démarrage : extension Aventures inactive et carte promo de fin de livre', () => {
  const ext = store.getAll('Extensions').find((e) => e.Key === 'aventures');
  assert.ok(ext && ext.Active === false);
  const promo = store.getAll('Cards').find((c) => c.Name === 'Dossier I.R.I.S');
  assert.ok(promo && promo.IsPromo, 'carte promo créée');
  assert.ok(JSON.parse(promo.CombatStats).def >= 1);
  native.beforeRequest({}, {}, 'x'); createNative({ store, withLock: (fn) => fn() }); native.endRequest();
  assert.equal(store.getAll('Cards').filter((c) => c.Name === 'Dossier I.R.I.S').length, 1, 'pas de doublon au redémarrage');
});

await test('avant l’ouverture : teaser et compte à rebours, actions refusées', () => {
  setSetting({ AdventureSchedule: { launchAt: future, early: false } });
  const st = adv(player).json;
  assert.equal(st.open, false);
  assert.ok(st.launchAt > Date.now() && Math.abs(st.serverNow - Date.now()) < 5000);
  assert.equal(st.teaser.books, 1);
  assert.ok(st.teaser.title.includes('I.R.I.S') && st.teaser.title.includes('█'), st.teaser.title);
  assert.equal(st.books, undefined, 'pas de contenu avant l’ouverture');
  assert.equal(adv(player, 'cards').json.error, 'adventures_not_open');
  assert.equal(adv(boss).json.open, false, 'early coupé : même les admins attendent');
});

await test('avant-première : les admins jouent avant l’ouverture (early)', () => {
  setSetting({ AdventureSchedule: { launchAt: future, early: true } });
  const st = adv(boss).json;
  assert.equal(st.open, true);
  assert.equal(st.preview, true);
  assert.equal(adv(player).json.open, false);
});

await test('après l’ouverture : la bibliothèque et ses chapitres dans l’ordre', () => {
  setSetting({ AdventureSchedule: { launchAt: '2020-01-01T00:00:00+01:00', early: true } });
  const st = adv(player).json;
  assert.equal(st.open, true);
  assert.equal(st.preview, false);
  const book = st.books[0];
  assert.equal(book.id, 'book_iris_01');
  assert.deepEqual(book.chapters.map((c) => c.state), ['available', 'locked', 'locked']);
  assert.deepEqual(book.chapters.map((c) => c.bossHp), [20, 25, 30]);
  assert.ok(book.chapters.every((c) => c.power && c.power.name && c.power.cost === 2));
  assert.equal(book.bonus.tag, 'iris');
  assert.ok(book.reward && book.reward.name === 'Dossier I.R.I.S' && !book.reward.claimed);
  assert.equal(book.done, 0);
  assert.deepEqual(JSON.parse(store.get('Users', player.id).AdventureProgress).unlocked, ['book_iris_01'], 'unlockedAdventures enregistré');
});

await test('deck de prêt : seulement sans assez de cartes', () => {
  const r = adv(player, 'cards').json;
  assert.equal(r.canLoan, true);
  assert.ok(r.loan.length >= 12 && r.loan.length <= 15, 'deck de prêt de 12 à 15 cartes');
  const ids = r.loan.map((c) => c.id);
  assert.ok(ids.every((id) => ['commune', 'rare'].includes(rarityOf(id))));
  assert.equal(adv(player, 'start', { bookId: 'book_iris_01', chapterId: 'ch_2', deckId: 'loan' }).json.error, 'chapter_locked');
  assert.equal(adv(player, 'start', { bookId: 'book_iris_01', chapterId: 'ch_1', deckId: 'nope' }).json.error, 'unknown_deck');
});

await test('decks : possession, exemplaires, légendaires, taille', () => {
  const extra = store.getAll('Cards').filter((c) => c.Name.startsWith('Extra'));
  const commons = extra.filter((c) => ['commune', 'rare', 'epique'].includes(rarityOf(c.id))).slice(0, 8);
  const legend = extra.find((c) => rarityOf(c.id) === 'legendaire');
  commons.forEach((c) => give(player, c.id, 2));
  give(player, legend.id, 2);
  const save = (cards, name = 'Test') => adv(player, 'saveDeck', { deck: { name, cards } }).json;
  assert.equal(save([...commons.slice(0, 5), ...commons.slice(0, 5)].map((c) => c.id).slice(0, 11)).error, 'deck_too_small');
  assert.equal(save([extra[30].id, ...commons.slice(0, 6).flatMap((c) => [c.id, c.id])]).error, extra[30].id === legend.id ? 'deck_too_many_copies' : 'card_not_owned');
  assert.equal(save([commons[0].id, commons[0].id, commons[0].id, ...commons.slice(1, 6).flatMap((c) => [c.id, c.id])]).error, 'not_enough_copies');
  give(player, commons[0].id, 1);
  assert.equal(save([commons[0].id, commons[0].id, commons[0].id, ...commons.slice(1, 6).flatMap((c) => [c.id, c.id])]).error, 'deck_too_many_copies');
  assert.equal(save([legend.id, legend.id, ...commons.slice(0, 6).flatMap((c) => [c.id, c.id])]).error, 'deck_too_many_copies');
  const okDeck = save([legend.id, ...commons.slice(0, 7).flatMap((c) => [c.id, c.id])], 'Mon deck');
  assert.ok(okDeck.deckId, JSON.stringify(okDeck));
  assert.equal(okDeck.decks.length, 1);
  assert.equal(adv(player, 'cards').json.canLoan, false, 'plus de prêt avec un deck possible');
  assert.equal(adv(player, 'start', { bookId: 'book_iris_01', chapterId: 'ch_1', deckId: 'loan' }).json.error, 'loan_unavailable');
});

await test('combat : journal truqué refusé (compté comme défaite)', () => {
  const deckId = adv(player).json.decks[0].id;
  const s = adv(player, 'start', { bookId: 'book_iris_01', chapterId: 'ch_1', deckId }).json;
  assert.ok(s.battle && s.battle.setup.seed > 0);
  assert.equal(s.battle.setup.boss.hp, 20);
  assert.equal(s.battle.setup.player.hp, 25);
  const st = Engine.createGame(JSON.parse(JSON.stringify(s.battle.setup)));
  const ready = st.sides.p.hand[0];
  const f = adv(player, 'finish', { battleId: s.battle.id, actions: [{ t: 'attack', uid: ready.uid, target: 'hero' }] }).json;
  assert.equal(f.error, 'replay_invalid');
  const bp = JSON.parse(store.get('Users', player.id).AdventureProgress).books.book_iris_01;
  assert.equal(bp.losses.ch_1, 1);
  assert.equal(adv(player, 'finish', { battleId: s.battle.id, actions: [] }).json.error, 'no_battle', 'combat déjà clos');
});

await test('combat : abandon et défaite comptés, pas de chapitre validé', () => {
  const deckId = adv(player).json.decks[0].id;
  const s = adv(player, 'start', { bookId: 'book_iris_01', chapterId: 'ch_1', deckId }).json;
  assert.equal(adv(player, 'resume').json.battle.id, s.battle.id, 'reprise après rechargement');
  const f = adv(player, 'finish', { battleId: s.battle.id, actions: [{ t: 'end' }, { t: 'end' }] }).json;
  assert.equal(f.result, 'abandon');
  assert.equal(f.firstClear, false);
  const s2 = adv(player, 'start', { bookId: 'book_iris_01', chapterId: 'ch_1', deckId }).json;
  assert.equal(adv(player, 'abandon', { battleId: s2.battle.id }).json.abandoned, true);
  assert.equal(adv(player).json.books[0].chapters[0].state, 'available');
  assert.equal(adv(player).json.books[0].chapters[0].losses, 3);
});

await test('combat : victoire rejouée par le serveur, chapitres débloqués, promo une seule fois', () => {
  const deckId = adv(player).json.decks[0].id;
  const before = store.peekBy('Pulls', 'User', player.id).length;
  const w1 = winChapter(player, 'ch_1', deckId);
  assert.equal(w1.firstClear, true);
  assert.equal(w1.reward, null);
  assert.equal(w1.book.chapters[1].state, 'available');
  winChapter(player, 'ch_2', deckId);
  const w3 = winChapter(player, 'ch_3', deckId, 150);
  assert.ok(w3.reward && w3.reward.name === 'Dossier I.R.I.S', JSON.stringify(w3));
  assert.equal(w3.book.reward.claimed, true);
  assert.equal(w3.book.done, 3);
  const promo = store.getAll('Cards').find((c) => c.Name === 'Dossier I.R.I.S');
  const mine = () => store.peekBy('Pulls', 'User', player.id).filter((p) => (Array.isArray(p.Card) ? p.Card[1] : p.Card) === promo.id).length;
  assert.equal(mine(), 1);
  const again = winChapter(player, 'ch_3', deckId, 150);
  assert.equal(again.firstClear, false);
  assert.equal(again.reward, null);
  assert.equal(mine(), 1, 'la promo n’est donnée qu’une fois');
  assert.equal(store.peekBy('Pulls', 'User', player.id).length, before + 1);
});

await test('admin : stats de combat d’une carte réglées puis remises en automatique', () => {
  const list = admin('cards').json;
  const c = list.cards.find((x) => x.name === 'Carte 4');
  assert.equal(c.custom, false);
  assert.deepEqual(c.stats, c.auto);
  const set = admin('setCard', { cardId: c.id, stats: { cost: 9, atk: 20, def: 0, passive: { id: 'taunt' }, active: { id: 'deal_dmg', value: 9, trigger: 'nope' } }, tags: 'IRIS, tech' }).json.card;
  assert.equal(set.custom, true);
  assert.deepEqual([set.stats.cost, set.stats.atk, set.stats.def], [8, 12, 1], 'bornes du cahier des charges');
  assert.deepEqual(set.stats.active, { id: 'deal_dmg', value: 4, trigger: 'on_play' });
  assert.deepEqual(set.tags, ['iris', 'tech']);
  const back = admin('setCard', { cardId: c.id, stats: null }).json.card;
  assert.equal(back.custom, false);
  assert.equal(post('admin-adventures', { discordId: '42', action: 'cards' }).status, 403);
  const ov = admin('overview').json;
  assert.equal(ov.books[0].finished, 1);
  assert.ok(ov.books[0].chapters[2].beaten >= 1);
});

await test('bonus du livre : +1 DEF aux cartes du joueur portant le tag iris', () => {
  const setup = { seed: 7, bonus: { tag: 'iris', stat: 'def', value: 1 }, player: { deck: Array.from({ length: 12 }, (_, i) => ({ key: 'k' + (i % 2), name: 'X', tags: i % 2 ? ['iris'] : [], combatStats: { cost: 0, atk: 1, def: 2 } })) }, boss: { name: 'B', hp: 20, deck: [{ key: 'z', name: 'Z', combatStats: { cost: 9, atk: 1, def: 1 } }] } };
  const st = Engine.createGame(setup);
  for (const c of st.sides.p.hand.slice()) Engine.apply(st, { t: 'play', uid: c.uid });
  for (const u of st.sides.p.board) assert.equal(u.def, u.tags.includes('iris') ? 3 : 2);
});

await test('moteur : effets du catalogue (bouclier, riposte, rempart, discrétion, siphon, gel)', () => {
  const card = (key, s) => ({ key, name: key, combatStats: s });
  const base = (pDeck, bDeck) => ({ seed: 3, rules: { startHand: 3 }, player: { deck: pDeck }, boss: { name: 'B', hp: 20, deck: bDeck } });
  const st = Engine.createGame(base(Array(12).fill(card('a', { cost: 1, atk: 3, def: 3, passive: { id: 'lifesteal' } })), [...Array(6).fill(card('t', { cost: 1, atk: 1, def: 4, passives: [{ id: 'taunt' }, { id: 'thorns', value: 2 }, { id: 'shield', value: 1 }] })), ...Array(6).fill(card('s', { cost: 1, atk: 1, def: 1, passive: { id: 'stealth' } }))]));
  Engine.apply(st, { t: 'play', uid: st.sides.p.hand[0].uid });
  Engine.apply(st, { t: 'end' });
  Engine.runAI(st);
  const t = st.sides.b.board.find((u) => u.key === 't');
  assert.ok(t, 'le boss a posé son rempart');
  const a = st.sides.p.board[0];
  assert.deepEqual(Engine.attackTargets(st, a), [t.uid], 'rempart obligatoire, discrétion invisible');
  st.sides.p.hp = 10;
  Engine.apply(st, { t: 'attack', uid: a.uid, target: t.uid });
  assert.equal(t.shield, 0); assert.equal(t.def, 4, 'bouclier : aucun dégât');
  assert.equal(st.sides.p.board.length, 0, 'riposte : 1 + 2 dégâts, l’attaquant (3 DEF) meurt');
  assert.equal(st.sides.p.hp, 10, 'siphon : rien soigné quand le bouclier absorbe');
  const fz = Engine.createGame(base(Array(12).fill(card('f', { cost: 0, atk: 1, def: 5, active: { id: 'freeze', value: 1, trigger: 'on_play' } })), Array(12).fill(card('m', { cost: 0, atk: 2, def: 5 }))));
  Engine.apply(fz, { t: 'end' });
  Engine.runAI(fz);
  Engine.apply(fz, { t: 'play', uid: fz.sides.p.hand[0].uid });
  assert.ok(fz.sides.b.board.some((u) => u.frozen === 1));
  const frozen = fz.sides.b.board.find((u) => u.frozen === 1);
  Engine.apply(fz, { t: 'end' });
  assert.equal(Engine.canAttack(fz, frozen), false, 'gelée pendant le tour du boss');
});

await test('moteur : rejouer donne exactement la même partie (400 graines)', () => {
  const rar = ['commune', 'rare', 'epique', 'legendaire'];
  const mkDeck = (base) => Array.from({ length: 14 }, (_, i) => ({ key: 'c:' + (base + (i >> 1)), name: 'C', artist: i % 3 ? 'A' : 'B', rarity: rar[(i >> 1) % 4], combatStats: Engine.autoStats({ id: base + (i >> 1), rarity: rar[(i >> 1) % 4] }) }));
  for (let seed = 1; seed <= 400; seed++) {
    const setup = { seed, player: { deck: mkDeck(seed * 7), power: DEFAULT_BOOKS[0].playerPower }, boss: { name: 'B', hp: 25, deck: mkDeck(seed * 13 + 999), power: DEFAULT_BOOKS[0].chapters[2].bossPower, dialogues: DEFAULT_BOOKS[0].chapters[2].dialogues } };
    const { st, actions } = play(setup);
    assert.ok(st.over, 'partie terminée');
    const rp = Engine.replay(setup, actions);
    assert.equal(rp.error, null);
    assert.equal(JSON.stringify(rp.state.sides), JSON.stringify(st.sides), 'graine ' + seed);
  }
});

await test('équilibre : le deck de prêt peut battre les 3 boss (joueur glouton)', () => {
  const book = DEFAULT_BOOKS[0];
  const report = [];
  for (const chapter of book.chapters) {
    const ch = chapter.id;
    let wins = 0, rounds = 0;
    const N = 300;
    for (let seed = 1; seed <= N; seed++) {
      const setup = { seed, bonus: { tag: book.bonusTag, ...book.bonusEffect }, player: { hp: 25, deck: loanSetupDeck(store), power: book.playerPower }, boss: bossSetup(store, chapter) };
      const { st } = play(setup);
      if (st.winner === 'p') wins++;
      rounds += st.round;
    }
    report.push(`${ch} ${Math.round((wins / N) * 100)} % (${(rounds / N).toFixed(1)} tours)`);
    assert.ok(wins > 0, 'au moins une victoire contre ' + ch);
  }
  console.log('     deck de prêt, joueur glouton :', report.join(' · '));
});

await test('éditeur admin : livre en brouillon, cartes de boss, règles, image, carte promo, simulation', () => {
  const r0 = admin('saveRules', { rules: { playerHp: 30, loanDeck: '1, 2, 99999' }, schedule: { launchAt: '2020-01-01T00:00:00+01:00', early: true }, enabled: true });
  assert.equal(r0.status, 200, JSON.stringify(r0.json));
  assert.equal(r0.json.rules.playerHp, 30);
  assert.deepEqual(r0.json.rules.loanDeck, [1, 2], 'ids inconnus retirés du deck de prêt');
  assert.equal(admin('saveRules', { schedule: { launchAt: 'pas une date' } }).status, 400);
  admin('saveRules', { rules: { playerHp: 25, loanDeck: [] } });

  const c = admin('content').json;
  assert.ok(c.books.length >= 1 && c.bossCards.adv_iris_trainee && c.rewards.some((r) => r.key === 'promo_iris_001'));
  // Nouvelle carte de boss, puis un livre brouillon qui l'utilise.
  const bc = admin('saveBossCards', { cards: { ...c.bossCards, adv_test_golem: { name: 'Golem', glyph: '🗿', rarity: 'rare', tags: 'Test, pierre', cost: 3, atk: 9, def: 40, passives: [{ id: 'taunt' }], actives: [{ id: 'summon_token', value: 1, trigger: 'on_death', token: { name: 'Caillou', atk: 1, def: 1 } }] } } });
  assert.equal(bc.status, 200, JSON.stringify(bc.json));
  const golem = bc.json.bossCards.adv_test_golem;
  assert.equal(golem.def, 15, 'bornes appliquées');
  assert.deepEqual(golem.tags, ['test', 'pierre']);
  assert.equal(admin('saveBossCards', { cards: { 'Mauvais Id': { name: 'x', def: 1 } } }).status, 400);

  const up = admin('upload', { data: Buffer.from('RIFF0000WEBPVP8 fake').toString('base64'), mime: 'image/webp', fileName: 'golem.webp' });
  assert.equal(up.status, 200, JSON.stringify(up.json));
  assert.equal(admin('upload', { data: 'AAAA', mime: 'text/html' }).status, 400);

  const rw = admin('saveReward', { name: 'Trophée du Golem', description: 'test', rarity: 'legendaire', tags: 'pierre', imageId: up.json.imageId });
  assert.equal(rw.status, 200, JSON.stringify(rw.json));
  const promo = store.get('Cards', rw.json.cardId);
  assert.equal(promo.IsPromo, true);
  assert.equal(promo.Image[1], up.json.imageId);

  const draft = {
    id: 'livre_test', title: 'Le Golem', theme: 'grimoire', glyph: '🗿', hidden: true, coverImage: String(up.json.imageId), rewardCardId: String(rw.json.cardId), bonusTag: 'pierre', bonusEffect: { stat: 'atk', value: 9 },
    playerPower: { name: 'Pic', cost: 1, effect: 'deal_dmg', value: 1, target: 'choose' },
    chapters: [{ id: 'ch_1', title: 'La carrière', bossName: 'Golem', bossHp: 22, bossPower: { name: 'Éboulis', cost: 2, options: [{ effect: 'deal_dmg', value: 1, if: 'hurt' }, { effect: 'draw_card', value: 1 }] }, dialogues: { intro: 'Grr' }, deck: [...Array(6).fill('adv_test_golem'), ...Array(6).fill('adv_iris_trainee'), 'card:1', 'card:2'] }]
  };
  // Erreurs lisibles : carte inconnue, condition inconnue, id en double.
  const bad = admin('saveBooks', { books: [...c.books, { ...draft, chapters: [{ ...draft.chapters[0], deck: ['adv_nope'], bossPower: { name: 'x', options: [{ effect: 'deal_dmg', if: 'lune' }] } }] }, { ...draft }] });
  assert.equal(bad.status, 400);
  const msgs = bad.json.errors.join(' | ');
  assert.match(msgs, /carte inconnue/); assert.match(msgs, /condition/); assert.match(msgs, /déjà utilisé/);

  const saved = admin('saveBooks', { books: [...c.books, draft] });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  const sb = saved.json.books.find((b) => b.id === 'livre_test');
  assert.equal(sb.coverImage, up.json.imageId, 'id d’image gardé en nombre');
  assert.equal(sb.bonusEffect.value, 5, 'bonus borné');

  // Brouillon : invisible pour un joueur, visible et jouable pour un admin.
  const reader = mk('lecteur');
  const chief = mk('chef', { DiscordId: '785223211730075709' });
  assert.ok(!adv(reader).json.books.some((b) => b.id === 'livre_test'));
  assert.equal(adv(reader, 'start', { bookId: 'livre_test', chapterId: 'ch_1', deckId: 'loan' }).status, 404);
  const seen = adv(chief).json.books.find((b) => b.id === 'livre_test');
  assert.ok(seen && seen.hidden && seen.open);
  assert.equal(seen.reward.cardId, rw.json.cardId);
  const st = adv(chief, 'start', { bookId: 'livre_test', chapterId: 'ch_1', deckId: 'loan' });
  assert.equal(st.status, 200, JSON.stringify(st.json));
  assert.equal(st.json.battle.setup.boss.deck.length, 14);
  adv(chief, 'abandon', { battleId: st.json.battle.id });

  // Une carte de boss encore dans un deck ne peut pas etre supprimee.
  const { adv_test_golem: _g, ...rest } = admin('content').json.bossCards;
  const del = admin('saveBossCards', { cards: rest });
  assert.equal(del.status, 400);
  assert.match(del.json.errors.join(' '), /Golem/);

  // Simulation sur le brouillon (sans l'enregistrer).
  const sim = admin('simulate', { book: { ...draft, chapters: [{ ...draft.chapters[0], bossHp: 1 }] }, chapterIndex: 0, games: 20 });
  assert.equal(sim.status, 200, JSON.stringify(sim.json));
  assert.equal(sim.json.games, 20);
  assert.ok(sim.json.rate > 0.5, 'un boss à 1 PV se bat facilement');
  assert.equal(post('admin-adventures', { discordId: 'intrus', action: 'content' }).status, 403);

  // Nettoyage : le livre test disparait, les autres restent.
  assert.equal(admin('saveBooks', { books: c.books }).status, 200);
});

store.db.close();
clean();
console.log(`${passed} tests adventures OK`);

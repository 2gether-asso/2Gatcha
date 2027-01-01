// Bibliotheque d'Aventures (2026-12-18) : mode Histoire PvE au tour par tour
// (cahier des charges « Extension Bibliothèque d'Aventures »). Page
// site/bibliotheque.html (js/adventures.js, js/adventure-battle.js).
//
//   POST /webhook/adventures { userId, action, ... }
//     status                      -> teaser (avant l'ouverture) ou bibliotheque
//     cards                       -> cartes possedees avec leurs stats de combat, deck de pret
//     saveDeck { deck: { id?, name, cards: [cardId] } } / deleteDeck { deckId }
//     start { bookId, chapterId, deckId | 'loan' } -> { battle: { id, setup } }
//     finish { battleId, actions: [...] } -> resultat (victoire verifiee en rejouant)
//     abandon { battleId }
//   POST /webhook/admin-adventures { discordId, action, ... }
//     overview | cards | setCard | resetPlayer
//     content                     -> livres, cartes des boss, regles, ouverture, cartes promo (editeur)
//     saveBooks { books } / saveBossCards { cards } / saveRules { rules, schedule, enabled }
//     upload { data (base64), mime, fileName } -> { imageId } (couverture, portrait, illustration)
//     saveReward { cardId?, name, description, rarity, tags, imageId } -> carte promo (extension Aventures)
//     simulate { book, chapterIndex, games } -> taux de victoire d'un joueur automatique (deck de pret)
//
// - Le combat se joue dans le navigateur avec le moteur pur
//   site/js/adventure-engine.js. Le serveur tire la graine et fige le setup
//   (decks, boss, regles) au depart ; a la fin, il rejoue le journal des
//   actions du joueur avec ce meme moteur : une victoire n'est comptee que si
//   la partie rejouee est gagnee.
// - Stats de combat d'une carte : Cards.CombatStats (JSON reglee par un admin)
//   sinon deduites de la rarete (AdvEngine.autoStats). Tags : Cards.CombatTags.
// - Recompense de fin de livre : carte promo de l'extension « Aventures »
//   (inactive, jamais dans les boosters), creee au demarrage (REWARD_CARDS).
// - Avant AdventureSchedule.launchAt : teaser seulement (admins et compte test
//   en avant-premiere si early).

import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { refId, now, ok, fail, userById, parseJson, isAdmin, nextSerial, firstAttachment } from './common.js';
import { setting, rawSetting, setSettings } from './settings.js';
import { isTestUser } from './testuser.js';
import { addFeed } from './feed.js';
import { REWARD_CARDS } from './adventure-data.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const Engine = createRequire(import.meta.url)(path.resolve(here, '../../../site/js/adventure-engine.js'));
export { Engine };

export const schema = {
  Users: { AdventureProgress: { type: 'Text' }, AdventureDecks: { type: 'Text' }, AdventureBattle: { type: 'Text' } },
  Cards: { CombatStats: { type: 'Text' }, CombatTags: { type: 'Text' } }
};

const EXT_KEY = 'aventures';
const REWARD_MAP_KEY = 'adventureRewardCards';
const MAX_ACTIONS = 3000;
const RARE_LIMIT = new Set(['legendaire', 'unique', 'mythique', 'promo']);

// ------------------------------------------------------------------ reglages
export function rulesOf(store) {
  const r = { ...Engine.RULES, ...(setting(store, 'AdventureRules') || {}) };
  return r;
}
const engineRules = (r) => ({ playerHp: r.playerHp, startHand: r.startHand, handMax: r.handMax, energyMax: r.energyMax, boardMax: r.boardMax, maxRounds: r.maxRounds, fatigue: r.fatigue !== false });
function scheduleOf(store) {
  const s = setting(store, 'AdventureSchedule') || {};
  const at = Date.parse(String(s.launchAt || ''));
  return { launchAt: Number.isFinite(at) ? at : 0, early: s.early !== false };
}
const booksOf = (store) => (Array.isArray(setting(store, 'AdventureBooks')) ? setting(store, 'AdventureBooks') : []);
const advCardsOf = (store) => setting(store, 'AdventureCards') || {};
// Livre « masque » (en cours d'ecriture dans l'admin) : seulement les admins et le compte test.
const visibleBooks = (store, user) => booksOf(store).filter((b) => !b.hidden || privileged(store, user));
const privileged = (store, user) => !!user && (isAdmin(user.DiscordId) || isTestUser(store, user.id));
// La bibliotheque est-elle ouverte pour ce joueur ? 'open' | 'early' | false
function openFor(store, user, t = Date.now()) {
  const s = scheduleOf(store);
  if (t >= s.launchAt) return 'open';
  return s.early && privileged(store, user) ? 'early' : false;
}
function bookOpen(store, user, book, t = Date.now()) {
  const at = Date.parse(String(book.unlockDate || ''));
  if (!Number.isFinite(at) || t >= at) return true;
  return scheduleOf(store).early && privileged(store, user);
}

// ------------------------------------------------------------------ cartes
function rarityMap(store) { return new Map(store.getAll('Rarities').map((r) => [r.id, r.Key || 'commune'])); }
export const tagsOf = (card) => String((card && card.CombatTags) || '').split(/[,;\s]+/).map((t) => t.toLowerCase().trim()).filter(Boolean).slice(0, 8);
// Stats de combat d'une carte de la communaute : reglees par un admin, sinon automatiques.
export function statsOf(card, rarityKey) {
  const custom = parseJson(card.CombatStats, null);
  if (custom && typeof custom === 'object' && custom.def != null) return { stats: custom, custom: true };
  return { stats: Engine.autoStats({ id: card.id, rarity: rarityKey }), custom: false };
}
function cardDef(store, card, rmap) {
  const rarity = (rmap || rarityMap(store)).get(refId(card.Rarity)) || 'commune';
  const { stats } = statsOf(card, rarity);
  return { key: 'card:' + card.id, id: card.id, name: card.Name, artist: card.Artist || null, rarity, imageId: firstAttachment(card.Image), tags: tagsOf(card), combatStats: stats, promo: !!card.IsPromo };
}
function advDef(store, key, catalog) {
  const c = (catalog || advCardsOf(store))[key];
  if (!c) return null;
  let imageId = Number(c.imageId) || null;
  if (!imageId && c.imageCardId) { const src = store.get('Cards', Number(c.imageCardId)); imageId = src ? firstAttachment(src.Image) : null; }
  return { key, name: c.name, artist: c.artist || null, rarity: c.rarity || 'commune', glyph: c.glyph || '❔', imageId, tags: c.tags || [], combatStats: c, exclusive: true };
}
// Carte d'un deck de boss : id de AdventureCards, "card:ID" ou un nombre.
function deckEntry(store, id, catalog, rmap) {
  const s = String(id);
  const m = /^(?:card:)?(\d+)$/.exec(s);
  if (m) { const card = store.get('Cards', Number(m[1])); return card ? cardDef(store, card, rmap) : null; }
  return advDef(store, s, catalog);
}
// Exemplaires possedes par carte (toutes finitions, coffre compris).
function ownedCounts(store, userId) {
  const m = new Map();
  for (const p of store.peekBy('Pulls', 'User', userId)) { if (refId(p.User) !== userId) continue; const k = refId(p.Card); m.set(k, (m.get(k) || 0) + 1); }
  return m;
}
const copyLimit = (rules, def) => (RARE_LIMIT.has(def.rarity) || def.promo ? rules.maxCopiesRare : rules.maxCopies);
// Cartes jouables du joueur : une ligne par carte, owned = exemplaires utilisables dans un deck.
function playableCards(store, userId, rules) {
  const rmap = rarityMap(store);
  const counts = ownedCounts(store, userId);
  const out = [];
  for (const [cardId, n] of counts) {
    const card = store.get('Cards', cardId);
    if (!card) continue;
    const def = cardDef(store, card, rmap);
    out.push({ ...def, owned: n, usable: Math.min(n, copyLimit(rules, def)) });
  }
  return out;
}
// Deck de pret : AdventureRules.loanDeck, sinon 7 communes / rares x2 (courbe de couts).
function loanDeck(store, rules) {
  const rmap = rarityMap(store);
  const ids = Array.isArray(rules.loanDeck) ? rules.loanDeck.map(Number).filter(Boolean) : [];
  if (ids.length >= rules.deckMin) {
    const defs = ids.map((id) => store.get('Cards', id)).filter(Boolean).map((c) => cardDef(store, c, rmap));
    if (defs.length >= rules.deckMin) return defs.slice(0, rules.deckMax);
  }
  const pool = store.getAll('Cards').filter((c) => !c.IsPromo && c.Active !== false && ['commune', 'rare'].includes(rmap.get(refId(c.Rarity))))
    .map((c) => cardDef(store, c, rmap));
  const want = [1, 1, 2, 2, 3, 3, 4];
  const used = new Set();
  const picks = [];
  for (const cost of want) {
    const cands = pool.filter((d) => !used.has(d.key)).sort((a, b) => Math.abs(a.combatStats.cost - cost) - Math.abs(b.combatStats.cost - cost) || Engine.hash('loan' + a.id) - Engine.hash('loan' + b.id));
    if (!cands.length) break;
    used.add(cands[0].key); picks.push(cands[0], cands[0]);
  }
  return picks;
}
const deckSize = (cards) => cards.reduce((t, c) => t + c.usable, 0);
const canLoan = (store, userId, rules) => deckSize(playableCards(store, userId, rules)) < rules.deckMin;

// ------------------------------------------------------------------ progression
function progressOf(user) {
  const p = parseJson(user && user.AdventureProgress, {}) || {};
  return { books: p.books && typeof p.books === 'object' ? p.books : {}, unlocked: Array.isArray(p.unlocked) ? p.unlocked : [] };
}
function bookProgress(p, bookId) {
  const b = p.books[bookId] || {};
  return { completedChapters: Array.isArray(b.completedChapters) ? b.completedChapters : [], rewardClaimed: !!b.rewardClaimed, wins: b.wins || {}, losses: b.losses || {}, best: b.best || {} };
}
const decksOf = (user) => { const d = parseJson(user && user.AdventureDecks, []); return Array.isArray(d) ? d : []; };
function chapterState(book, bp, i) {
  const ch = book.chapters[i];
  if (bp.completedChapters.includes(ch.id)) return 'beaten';
  if (i === 0 || bp.completedChapters.includes(book.chapters[i - 1].id)) return 'available';
  return 'locked';
}

// Carte promo d'un livre : id de carte, ou cle de REWARD_CARDS creee au demarrage.
function rewardCard(store, book) {
  const raw = book && book.rewardCardId;
  if (raw == null || raw === '') return null;
  if (/^\d+$/.test(String(raw))) return store.get('Cards', Number(raw));
  const map = appGet(store, REWARD_MAP_KEY) || {};
  return map[raw] ? store.get('Cards', Number(map[raw])) : null;
}
function appGet(store, key) {
  if (!store.tables.has('AppSettings')) return null;
  const row = store.getAll('AppSettings').find((r) => r.Key === key);
  return row ? parseJson(row.Value, null) : null;
}
function appSet(store, key, value) {
  const row = store.getAll('AppSettings').find((r) => r.Key === key);
  if (row) store.update('AppSettings', row.id, { Value: JSON.stringify(value) }); else store.create('AppSettings', { Key: key, Value: JSON.stringify(value) });
}

// ------------------------------------------------------------------ demarrage
// Extension « Aventures » (inactive) et cartes promo des livres.
export function init({ store }) {
  if (!store.tables.has('Cards') || !store.tables.has('Extensions') || !store.tables.has('Rarities') || !store.tables.has('AppSettings')) return;
  const extCols = store.table('Extensions').columns;
  let ext = store.getAll('Extensions').find((e) => e.Key === EXT_KEY);
  if (!ext) {
    const exts = store.getAll('Extensions');
    ext = store.create('Extensions', Object.fromEntries(Object.entries({ Name: 'Aventures', Key: EXT_KEY, Active: false, SortOrder: Math.max(0, ...exts.map((e) => Number(e.SortOrder) || 0)) + 1 }).filter(([k]) => extCols[k])));
  }
  const map = appGet(store, REWARD_MAP_KEY) || {};
  const rar = store.getAll('Rarities');
  const cols = store.table('Cards').columns;
  let changed = false;
  for (const [key, c] of Object.entries(REWARD_CARDS)) {
    if (map[key] && store.get('Cards', Number(map[key]))) continue;
    const r = rar.find((x) => x.Key === c.rarity) || rar.slice().sort((a, b) => (b.SortOrder || 0) - (a.SortOrder || 0)).find((x) => x.Key !== 'unique') || rar[0];
    const fields = { Name: c.name, Artist: '2Gatcha', Description: c.description, Rarity: r ? r.id : null, Extension: ext.id, IsPromo: true, Active: true, CombatStats: JSON.stringify(c.combatStats), CombatTags: (c.tags || []).join(', ') };
    const row = store.create('Cards', Object.fromEntries(Object.entries(fields).filter(([k]) => cols[k])));
    map[key] = row.id;
    changed = true;
  }
  if (changed) appSet(store, REWARD_MAP_KEY, map);
}

// ------------------------------------------------------------------ vues
function teaserTitle(title) {
  return String(title || '').split(/(\s+)/).map((w) => (/\./.test(w) || w.length <= 3 || /^\s+$/.test(w) ? w : w[0] + '█'.repeat(w.length - 1))).join('');
}
function powerView(p) {
  if (!p) return null;
  const n = Engine.normPower(p);
  return n ? { name: n.name, cost: n.cost, desc: p.desc || n.options.map((o) => Engine.describeEffect({ effect: o.id, value: o.value, token: o.token })).join(' ou '), target: n.target } : null;
}
function bookView(store, user, book, p, t) {
  const bp = bookProgress(p, book.id);
  const open = bookOpen(store, user, book, t);
  const card = rewardCard(store, book);
  const chapters = (book.chapters || []).map((ch, i) => ({
    id: ch.id, title: ch.title || ch.bossName, bossName: ch.bossName, bossGlyph: ch.bossGlyph || '👤', bossPortrait: ch.bossPortrait || '', bossDesc: ch.bossDesc || '',
    bossHp: Number(ch.bossHp) || 25, power: powerView(ch.bossPower), state: open ? chapterState(book, bp, i) : 'locked',
    wins: Number(bp.wins[ch.id]) || 0, losses: Number(bp.losses[ch.id]) || 0, best: bp.best[ch.id] || null, intro: ch.dialogues && ch.dialogues.intro ? ch.dialogues.intro : ''
  }));
  return {
    id: book.id, title: book.title, subtitle: book.subtitle || '', desc: book.desc || '', theme: book.theme || 'default', glyph: book.glyph || '📕', coverImage: book.coverImage || '',
    stamp: book.stamp != null ? String(book.stamp) : (book.theme === 'iris' ? 'Confidentiel' : ''), accent: /^#[0-9a-f]{6}$/i.test(String(book.accent || '')) ? book.accent : '',
    open, hidden: !!book.hidden, unlockAt: Date.parse(String(book.unlockDate || '')) || null,
    bonus: book.bonusTag ? { tag: String(book.bonusTag), stat: (book.bonusEffect && book.bonusEffect.stat) === 'atk' ? 'atk' : 'def', value: Number(book.bonusEffect && book.bonusEffect.value) || 0 } : null,
    playerPower: powerView(book.playerPower),
    done: chapters.filter((c) => c.state === 'beaten').length, total: chapters.length, chapters,
    reward: card ? { cardId: card.id, name: card.Name, imageId: firstAttachment(card.Image), claimed: bp.rewardClaimed } : null
  };
}
function status(store, user) {
  const t = Date.now();
  const sch = scheduleOf(store);
  const enabled = setting(store, 'AdventuresEnabled');
  const open = enabled ? openFor(store, user, t) : false;
  const base = { enabled, open: !!open, preview: open === 'early', launchAt: sch.launchAt, serverNow: t };
  const books = visibleBooks(store, user);
  if (!open) return { ...base, teaser: { books: books.length, title: books[0] ? teaserTitle(books[0].title) : '', glyph: books[0] ? books[0].glyph || '📕' : '📕' } };
  const p = progressOf(user);
  const unlocked = books.filter((b) => bookOpen(store, user, b, t)).map((b) => b.id);
  if (open === 'open' && unlocked.some((id) => !p.unlocked.includes(id))) {
    p.unlocked = [...new Set([...p.unlocked, ...unlocked])];
    store.update('Users', user.id, { AdventureProgress: JSON.stringify(p) });
  }
  const rules = rulesOf(store);
  const battle = parseJson(user.AdventureBattle, null);
  return {
    ...base,
    rules: { deckMin: rules.deckMin, deckMax: rules.deckMax, maxCopies: rules.maxCopies, maxCopiesRare: rules.maxCopiesRare, playerHp: rules.playerHp, maxDecks: rules.maxDecks || 6 },
    books: books.map((b) => bookView(store, user, b, p, t)),
    decks: decksOf(user),
    battle: battle && battle.id ? { id: battle.id, bookId: battle.bookId, chapterId: battle.chapterId, startedAt: battle.startedAt } : null
  };
}

// ------------------------------------------------------------------ actions du joueur
function validateDeck(store, user, ids, rules) {
  if (!Array.isArray(ids) || ids.some((x) => !Number.isInteger(Number(x)) || Number(x) <= 0)) return { error: 'deck_invalid' };
  const list = ids.map(Number);
  const cards = new Map(playableCards(store, user.id, rules).map((c) => [c.id, c]));
  const need = {};
  for (const id of list) need[id] = (need[id] || 0) + 1;
  for (const [id, n] of Object.entries(need)) {
    const c = cards.get(Number(id));
    if (!c) return { error: 'card_not_owned', cardId: Number(id) };
    if (n > c.owned) return { error: 'not_enough_copies', cardId: Number(id) };
  }
  const err = Engine.deckError(list.map(String), (k) => { const c = cards.get(Number(k)); return c && c.promo ? 'promo' : c ? c.rarity : 'commune'; }, rules);
  if (err) return { error: err };
  return { defs: list.map((id) => cards.get(id)) };
}
function saveDeck(store, user, body) {
  const rules = rulesOf(store);
  const d = body.deck || {};
  const name = String(d.name || 'Mon deck').trim().slice(0, 40) || 'Mon deck';
  const v = validateDeck(store, user, d.cards, rules);
  if (v.error) return fail(v.error, 400, v.cardId ? { cardId: v.cardId } : {});
  const decks = decksOf(user);
  const id = d.id && decks.some((x) => x.id === d.id) ? String(d.id) : crypto.randomBytes(5).toString('hex');
  const entry = { id, name, cards: d.cards.map(Number), updatedAt: now() };
  const i = decks.findIndex((x) => x.id === id);
  if (i >= 0) decks[i] = entry;
  else { if (decks.length >= (Number(rules.maxDecks) || 6)) return fail('too_many_decks', 400, { max: Number(rules.maxDecks) || 6 }); decks.push(entry); }
  store.update('Users', user.id, { AdventureDecks: JSON.stringify(decks) });
  return ok({ decks, deckId: id });
}
function deleteDeck(store, user, body) {
  const decks = decksOf(user).filter((x) => x.id !== String(body.deckId || ''));
  store.update('Users', user.id, { AdventureDecks: JSON.stringify(decks) });
  return ok({ decks });
}
function findChapter(store, user, bookId, chapterId) {
  const book = visibleBooks(store, user).find((b) => b.id === bookId);
  if (!book) return { error: fail('unknown_book', 404) };
  if (!bookOpen(store, user, book)) return { error: fail('book_locked', 403) };
  const i = (book.chapters || []).findIndex((c) => c.id === chapterId);
  if (i < 0) return { error: fail('unknown_chapter', 404) };
  const bp = bookProgress(progressOf(user), book.id);
  if (chapterState(book, bp, i) === 'locked') return { error: fail('chapter_locked', 403) };
  return { book, chapter: book.chapters[i], index: i };
}
function start(store, user, body) {
  const rules = rulesOf(store);
  const found = findChapter(store, user, String(body.bookId || ''), String(body.chapterId || ''));
  if (found.error) return found.error;
  const { book, chapter } = found;
  let deck;
  if (body.deckId === 'loan') {
    if (!canLoan(store, user.id, rules)) return fail('loan_unavailable', 400);
    deck = loanDeck(store, rules);
    if (deck.length < rules.deckMin) return fail('loan_unavailable', 400);
  } else {
    const saved = decksOf(user).find((x) => x.id === String(body.deckId || ''));
    if (!saved) return fail('unknown_deck', 404);
    const v = validateDeck(store, user, saved.cards, rules);
    if (v.error) return fail(v.error, 400, v.cardId ? { cardId: v.cardId } : {});
    deck = v.defs;
  }
  const boss = bossSetup(store, chapter);
  if (!boss.deck.length) return fail('boss_deck_empty', 500);
  const setup = {
    seed: crypto.randomInt(1, 0xffffffff),
    rules: engineRules(rules),
    bonus: book.bonusTag ? { tag: book.bonusTag, stat: (book.bonusEffect && book.bonusEffect.stat) || 'def', value: Number(book.bonusEffect && book.bonusEffect.value) || 0 } : null,
    player: { name: user.Pseudo || 'Toi', hp: rules.playerHp, deck: deck.map(strip), power: book.playerPower || null },
    boss
  };
  const battle = { id: crypto.randomBytes(6).toString('hex'), bookId: book.id, chapterId: chapter.id, deckId: String(body.deckId), setup, startedAt: now() };
  store.update('Users', user.id, { AdventureBattle: JSON.stringify(battle) });
  return ok({ battle: { id: battle.id, bookId: battle.bookId, chapterId: battle.chapterId, setup } });
}
const strip = (d) => ({ key: d.key, name: d.name, artist: d.artist, rarity: d.promo ? 'promo' : d.rarity, imageId: d.imageId || null, glyph: d.glyph || null, tags: d.tags, combatStats: d.combatStats });
// Camp du boss d'un chapitre (setup du moteur).
export function bossSetup(store, chapter, catalogOverride) {
  const catalog = catalogOverride || advCardsOf(store);
  const rmap = rarityMap(store);
  const deck = (chapter.deck || []).map((id) => deckEntry(store, id, catalog, rmap)).filter(Boolean).map(strip);
  return { name: chapter.bossName, glyph: chapter.bossGlyph || '👤', portrait: chapter.bossPortrait || '', hp: Number(chapter.bossHp) || 25, deck, power: chapter.bossPower || null, dialogues: chapter.dialogues || {} };
}
export const loanSetupDeck = (store) => loanDeck(store, rulesOf(store)).map(strip);
// Reprise d'un combat en cours (rechargement de la page) : le setup du serveur.
function resume(store, user) {
  const b = parseJson(user.AdventureBattle, null);
  if (!b || !b.id) return fail('no_battle', 404);
  return ok({ battle: { id: b.id, bookId: b.bookId, chapterId: b.chapterId, setup: b.setup } });
}
function record(store, user, battle, won, rounds) {
  const p = progressOf(user);
  const bp = bookProgress(p, battle.bookId);
  const ch = battle.chapterId;
  const firstClear = won && !bp.completedChapters.includes(ch);
  if (won) {
    bp.wins[ch] = (Number(bp.wins[ch]) || 0) + 1;
    if (firstClear) bp.completedChapters.push(ch);
    if (!bp.best[ch] || rounds < bp.best[ch]) bp.best[ch] = rounds;
  } else bp.losses[ch] = (Number(bp.losses[ch]) || 0) + 1;
  p.books[battle.bookId] = bp;
  let reward = null;
  const book = booksOf(store).find((b) => b.id === battle.bookId);
  if (won && book && !bp.rewardClaimed && (book.chapters || []).every((c) => bp.completedChapters.includes(c.id))) {
    bp.rewardClaimed = true;
    const card = rewardCard(store, book);
    if (card) {
      const serial = nextSerial(store, card.id);
      store.create('Pulls', { User: user.id, Card: card.id, ObtainedAt: now(), BatchId: `adventure-${book.id}-${user.id}`, SerialNumber: serial, Finish: 'normal', Quality: 'mint' });
      if (!refId(card.FirstObtainedBy)) store.update('Cards', card.id, { FirstObtainedBy: user.id, FirstObtainedAt: now() });
      reward = { cardId: card.id, name: card.Name, imageId: firstAttachment(card.Image), serialNumber: serial };
    }
    addFeed(store, { userId: user.id, kind: 'adventure', icon: '📚', text: `referme le livre « ${book.title} » de la Bibliothèque d’Aventures !`, cardId: card ? card.id : null });
  } else if (firstClear && book) {
    const chapter = (book.chapters || []).find((c) => c.id === ch);
    addFeed(store, { userId: user.id, kind: 'adventure', icon: '⚔️', text: `bat ${chapter ? chapter.bossName : 'un boss'} dans « ${book.title} ».` });
  }
  store.update('Users', user.id, { AdventureProgress: JSON.stringify(p), AdventureBattle: '' });
  return { firstClear, reward };
}
function finish(store, user, body) {
  const battle = parseJson(user.AdventureBattle, null);
  if (!battle || !battle.id || battle.id !== String(body.battleId || '')) return fail('no_battle', 404);
  const actions = Array.isArray(body.actions) ? body.actions.slice(0, MAX_ACTIONS) : [];
  const res = Engine.replay(battle.setup, actions);
  if (res.error) {
    // Journal refuse (combat modifie ou version differente du moteur) : defaite.
    record(store, user, battle, false, res.state.round);
    return fail('replay_invalid', 400, { at: res.at, reason: res.error });
  }
  const st = res.state;
  const won = st.over && st.winner === 'p';
  const out = record(store, user, battle, won, st.round);
  const fresh = store.get('Users', user.id);
  const book = booksOf(store).find((b) => b.id === battle.bookId);
  return ok({ result: won ? 'win' : st.over ? 'loss' : 'abandon', rounds: st.round, hp: Math.max(0, st.sides.p.hp), ...out, book: book ? bookView(store, fresh, book, progressOf(fresh), Date.now()) : null });
}
function abandon(store, user, body) {
  const battle = parseJson(user.AdventureBattle, null);
  if (!battle || !battle.id) return ok({ abandoned: false });
  if (body.battleId && battle.id !== String(body.battleId)) return fail('no_battle', 404);
  record(store, user, battle, false, 0);
  return ok({ abandoned: true });
}

function handle({ store, body }) {
  const user = userById(store, body.userId);
  if (!user) return fail('unknown_user', 404);
  const action = String(body.action || 'status');
  if (action === 'status') return ok(status(store, user));
  if (!setting(store, 'AdventuresEnabled')) return fail('adventures_closed', 403);
  if (!openFor(store, user)) return fail('adventures_not_open', 403, { launchAt: scheduleOf(store).launchAt });
  const rules = rulesOf(store);
  switch (action) {
    case 'cards': {
      const cards = playableCards(store, user.id, rules).sort((a, b) => a.combatStats.cost - b.combatStats.cost || String(a.name).localeCompare(String(b.name)));
      const loan = canLoan(store, user.id, rules);
      return ok({ cards, canLoan: loan, loan: loan ? loanDeck(store, rules) : [], rules: { deckMin: rules.deckMin, deckMax: rules.deckMax, maxCopies: rules.maxCopies, maxCopiesRare: rules.maxCopiesRare, maxDecks: Number(rules.maxDecks) || 6 }, decks: decksOf(user) });
    }
    case 'saveDeck': return saveDeck(store, user, body);
    case 'deleteDeck': return deleteDeck(store, user, body);
    case 'start': return start(store, user, body);
    case 'resume': return resume(store, user);
    case 'finish': return finish(store, user, body);
    case 'abandon': return abandon(store, user, body);
    default: return fail('unknown_action');
  }
}

// ------------------------------------------------------------------ admin
function adminHandle({ store, body }) {
  if (!isAdmin(body.discordId)) return fail('forbidden', 403);
  const action = String(body.action || 'overview');
  const rmap = rarityMap(store);
  if (action === 'overview') {
    const books = booksOf(store);
    const players = store.getAll('Users').filter((u) => u.AdventureProgress);
    const sch = scheduleOf(store);
    return ok({
      launchAt: sch.launchAt, early: sch.early, enabled: setting(store, 'AdventuresEnabled'), players: players.length,
      books: books.map((b) => {
        const card = rewardCard(store, b);
        return {
          id: b.id, title: b.title, reward: card ? { cardId: card.id, name: card.Name } : null,
          finished: players.filter((u) => bookProgress(progressOf(u), b.id).rewardClaimed).length,
          chapters: (b.chapters || []).map((c) => {
            let beaten = 0, wins = 0, losses = 0;
            for (const u of players) { const bp = bookProgress(progressOf(u), b.id); if (bp.completedChapters.includes(c.id)) beaten++; wins += Number(bp.wins[c.id]) || 0; losses += Number(bp.losses[c.id]) || 0; }
            return { id: c.id, title: c.title || c.bossName, bossName: c.bossName, beaten, wins, losses };
          })
        };
      })
    });
  }
  if (action === 'cards') {
    const cards = store.getAll('Cards').map((c) => {
      const rarity = rmap.get(refId(c.Rarity)) || 'commune';
      const s = statsOf(c, rarity);
      return { id: c.id, name: c.Name, artist: c.Artist || null, rarity, promo: !!c.IsPromo, imageId: firstAttachment(c.Image), tags: tagsOf(c), stats: s.stats, auto: Engine.autoStats({ id: c.id, rarity }), custom: s.custom };
    });
    return ok({ cards, passives: Object.keys(Engine.PASSIVES), actives: Object.keys(Engine.ACTIVES), triggers: Engine.TRIGGERS });
  }
  if (action === 'setCard') {
    const card = store.get('Cards', Number(body.cardId));
    if (!card) return fail('unknown_card', 404);
    const fields = {};
    if ('stats' in body) {
      if (body.stats == null) fields.CombatStats = '';
      else {
        const n = Engine.normCard({ key: 'x', combatStats: body.stats });
        const out = { cost: n.cost, atk: n.atk, def: n.def };
        if (n.passives[0]) out.passive = n.passives[0];
        if (n.actives[0]) out.active = n.actives[0];
        if (n.passives.length > 1) out.passives = n.passives.slice(1);
        if (n.actives.length > 1) out.actives = n.actives.slice(1);
        fields.CombatStats = JSON.stringify(out);
      }
    }
    if ('tags' in body) fields.CombatTags = (Array.isArray(body.tags) ? body.tags : String(body.tags || '').split(',')).map((t) => String(t).toLowerCase().trim()).filter(Boolean).slice(0, 8).join(', ');
    const row = store.update('Cards', card.id, fields);
    const rarity = rmap.get(refId(row.Rarity)) || 'commune';
    const s = statsOf(row, rarity);
    return ok({ card: { id: row.id, tags: tagsOf(row), stats: s.stats, custom: s.custom } });
  }
  if (action === 'content') return ok(contentView(store));
  if (action === 'saveBooks') {
    const books = Array.isArray(body.books) ? body.books.map(cleanBook) : null;
    if (!books) return fail('invalid_books', 400);
    const errors = bookErrors(store, books, advCardsOf(store));
    if (errors.length) return fail('invalid_settings', 400, { errors });
    const errs = setSettings(store, { AdventureBooks: books });
    if (errs.length) return fail('invalid_settings', 400, { errors: errs });
    return ok(contentView(store));
  }
  if (action === 'saveBossCards') {
    const cards = body.cards && typeof body.cards === 'object' && !Array.isArray(body.cards) ? body.cards : null;
    if (!cards) return fail('invalid_cards', 400);
    const clean = {};
    const errors = [];
    for (const [key, c] of Object.entries(cards)) {
      if (!/^[a-z0-9_]{2,40}$/.test(key)) { errors.push(`Identifiant de carte invalide : « ${key} » (lettres minuscules, chiffres et _ , 2 à 40 caractères).`); continue; }
      if (!c || !String(c.name || '').trim()) { errors.push(`La carte ${key} n’a pas de nom.`); continue; }
      clean[key] = cleanBossCard(c);
    }
    // Une carte encore utilisee dans un deck de boss ne peut pas disparaitre.
    for (const b of booksOf(store)) for (const ch of b.chapters || []) for (const id of ch.deck || []) {
      const k = String(id);
      if (!/^(?:card:)?\d+$/.test(k) && !clean[k]) errors.push(`« ${k} » est encore dans le deck de ${ch.bossName} (${b.title}) : retire-la du deck d’abord.`);
    }
    if (errors.length) return fail('invalid_settings', 400, { errors: [...new Set(errors)] });
    const errs = setSettings(store, { AdventureCards: clean });
    if (errs.length) return fail('invalid_settings', 400, { errors: errs });
    return ok(contentView(store));
  }
  if (action === 'saveRules') {
    const values = {};
    if (body.rules && typeof body.rules === 'object') {
      const r = { ...rawSetting(store, 'AdventureRules') };
      for (const k of ['playerHp', 'startHand', 'handMax', 'energyMax', 'boardMax', 'deckMin', 'deckMax', 'maxCopies', 'maxCopiesRare', 'maxRounds', 'maxDecks']) if (body.rules[k] != null && body.rules[k] !== '') r[k] = Math.round(Number(body.rules[k]));
      if ('fatigue' in body.rules) r.fatigue = !!body.rules.fatigue;
      if ('loanDeck' in body.rules) r.loanDeck = (Array.isArray(body.rules.loanDeck) ? body.rules.loanDeck : String(body.rules.loanDeck || '').split(/[,;\s]+/)).map(Number).filter((n) => n > 0 && store.get('Cards', n)).slice(0, 30);
      values.AdventureRules = r;
    }
    if (body.schedule && typeof body.schedule === 'object') values.AdventureSchedule = { launchAt: String(body.schedule.launchAt || ''), early: body.schedule.early !== false };
    if ('enabled' in body) values.AdventuresEnabled = !!body.enabled;
    const errs = setSettings(store, values);
    if (errs.length) return fail('invalid_settings', 400, { errors: errs });
    return ok(contentView(store));
  }
  if (action === 'upload') {
    const mime = String(body.mime || '');
    if (!IMAGE_MIMES.has(mime)) return fail('invalid_image', 400);
    const data = Buffer.from(String(body.data || ''), 'base64');
    if (!data.length || data.length > 3 * 1024 * 1024) return fail('invalid_image', 400);
    const id = store.nextAttachmentId();
    store.putAttachment(id, String(body.fileName || 'aventure.webp').slice(0, 120), mime, data);
    const media = appGet(store, MEDIA_KEY) || [];
    appSet(store, MEDIA_KEY, [...media, id].slice(-500));
    return ok({ imageId: id });
  }
  if (action === 'saveReward') {
    const name = String(body.name || '').trim().slice(0, 80);
    if (!name) return fail('invalid_reward', 400, { errors: ['La carte promo a besoin d’un nom.'] });
    const ext = store.getAll('Extensions').find((e) => e.Key === EXT_KEY);
    if (!ext) return fail('no_extension', 500);
    const rar = store.getAll('Rarities');
    const r = rar.find((x) => x.Key === body.rarity) || rar.find((x) => x.Key === 'legendaire') || rar[0];
    const cols = store.table('Cards').columns;
    const fields = { Name: name, Description: String(body.description || '').slice(0, 400), Rarity: r ? r.id : null, Extension: ext.id, IsPromo: true, Active: true };
    if ('tags' in body) fields.CombatTags = (Array.isArray(body.tags) ? body.tags : String(body.tags || '').split(',')).map((t) => String(t).toLowerCase().trim()).filter(Boolean).slice(0, 8).join(', ');
    if (Number(body.imageId) > 0) fields.Image = ['L', Number(body.imageId)];
    const keep = Object.fromEntries(Object.entries(fields).filter(([k]) => cols[k]));
    let row;
    if (body.cardId) {
      const card = store.get('Cards', Number(body.cardId));
      if (!card || refId(card.Extension) !== ext.id) return fail('unknown_card', 404);
      row = store.update('Cards', card.id, keep);
    } else {
      row = store.create('Cards', { Artist: '2Gatcha', CombatStats: JSON.stringify({ cost: 4, atk: 3, def: 5 }), ...keep });
    }
    return ok({ cardId: row.id, ...contentView(store) });
  }
  if (action === 'simulate') {
    const book = cleanBook(body.book || {});
    const chapter = (book.chapters || [])[Number(body.chapterIndex) || 0];
    if (!chapter) return fail('unknown_chapter', 404);
    const catalog = body.bossCards && typeof body.bossCards === 'object' ? Object.fromEntries(Object.entries(body.bossCards).map(([k, c]) => [k, cleanBossCard(c)])) : null;
    const boss = bossSetup(store, chapter, catalog);
    if (!boss.deck.length) return fail('boss_deck_empty', 400, { errors: ['Le deck du boss est vide (ou ses cartes sont introuvables).'] });
    const rules = rulesOf(store);
    const setup = {
      seed: 7, rules: engineRules(rules),
      bonus: book.bonusTag ? { tag: book.bonusTag, stat: (book.bonusEffect && book.bonusEffect.stat) || 'def', value: Number(book.bonusEffect && book.bonusEffect.value) || 0 } : null,
      player: { name: 'Bot', hp: rules.playerHp, deck: loanDeck(store, rules).map(strip), power: book.playerPower || null },
      boss
    };
    const t0 = Date.now();
    const res = Engine.simulate(setup, Math.min(300, Number(body.games) || 150));
    return ok({ ...res, ms: Date.now() - t0, bossDeck: boss.deck.length });
  }
  if (action === 'resetPlayer') {
    const u = store.get('Users', Number(body.userId));
    if (!u) return fail('unknown_user', 404);
    // La carte promo deja recue reste acquise : pas de seconde carte en refaisant le livre.
    const old = progressOf(u);
    const books = Object.fromEntries(Object.entries(old.books).filter(([, b]) => b && b.rewardClaimed).map(([id]) => [id, { completedChapters: [], rewardClaimed: true }]));
    store.update('Users', u.id, { AdventureProgress: JSON.stringify({ books, unlocked: old.unlocked }), AdventureBattle: '' });
    return ok({ reset: true });
  }
  return fail('unknown_action');
}

// ------------------------------------------------------------------ editeur (admin)
const IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const MEDIA_KEY = 'adventureMedia';
const str = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const intIn = (v, a, b, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(a, Math.min(b, n)) : d; };
const imageRef = (v) => (/^\d+$/.test(String(v || '').trim()) ? Number(v) : str(v, 400));
function cleanEffect(e, withTrigger) {
  if (!e || !e.id) return null;
  const out = { id: String(e.id) };
  if (e.value != null && e.value !== '') out.value = Number(e.value);
  if (withTrigger) out.trigger = String(e.trigger || 'on_play');
  if (e.token && out.id === 'summon_token') out.token = cleanToken(e.token);
  return out;
}
function cleanToken(t) {
  const out = { name: str(t.name, 40) || 'Jeton', atk: intIn(t.atk, 0, 12, 1), def: intIn(t.def, 1, 15, 1), glyph: str(t.glyph, 8) || '🎖️' };
  if (t.passive && t.passive.id) out.passive = cleanEffect(t.passive, false);
  return out;
}
function cleanPower(p, player) {
  if (!p || typeof p !== 'object') return null;
  const opt = (o) => {
    const x = { effect: String(o.effect || o.id || '') };
    if (o.value != null && o.value !== '') x.value = Number(o.value);
    if (o.token && x.effect === 'summon_token') x.token = cleanToken(o.token);
    if (o.if) x.if = String(o.if);
    return x;
  };
  const base = { name: str(p.name, 40) || 'Pouvoir', cost: intIn(p.cost, 0, 8, 2), desc: str(p.desc, 200) };
  if (player || !Array.isArray(p.options)) {
    const o = opt(p);
    if (!o.effect) return null;
    delete o.if;
    return { ...base, ...o, ...(p.target === 'choose' ? { target: 'choose' } : {}) };
  }
  const options = p.options.map(opt).filter((o) => o.effect).slice(0, 4);
  return options.length ? { ...base, options } : null;
}
function cleanBook(b) {
  const ch = (c) => ({
    id: str(c.id, 40), title: str(c.title, 80), bossName: str(c.bossName, 60), bossGlyph: str(c.bossGlyph, 8) || '👤', bossPortrait: imageRef(c.bossPortrait), bossDesc: str(c.bossDesc, 400),
    bossHp: intIn(c.bossHp, 1, 99, 25), bossPower: cleanPower(c.bossPower, false),
    dialogues: Object.fromEntries(['intro', 'halfHp', 'victory', 'defeat'].map((k) => [k, str(c.dialogues && c.dialogues[k], 300)])),
    deck: (Array.isArray(c.deck) ? c.deck : []).map((x) => String(x).trim()).filter(Boolean).slice(0, 30)
  });
  const out = {
    id: str(b.id, 40), title: str(b.title, 80), subtitle: str(b.subtitle, 80), desc: str(b.desc, 600), theme: str(b.theme, 20) || 'default', glyph: str(b.glyph, 8) || '📕',
    stamp: b.stamp == null ? undefined : str(b.stamp, 24), accent: /^#[0-9a-f]{6}$/i.test(String(b.accent || '')) ? b.accent : '',
    unlockDate: str(b.unlockDate, 40), coverImage: imageRef(b.coverImage),
    bonusTag: str(b.bonusTag, 24).toLowerCase(), bonusEffect: { stat: b.bonusEffect && b.bonusEffect.stat === 'atk' ? 'atk' : 'def', value: intIn(b.bonusEffect && b.bonusEffect.value, 0, 5, 1) },
    rewardCardId: str(b.rewardCardId, 40), playerPower: cleanPower(b.playerPower, true),
    hidden: !!b.hidden,
    chapters: (Array.isArray(b.chapters) ? b.chapters : []).map(ch).slice(0, 20)
  };
  if (out.stamp === undefined) delete out.stamp;
  return out;
}
function cleanBossCard(c) {
  const out = { name: str(c.name, 60), glyph: str(c.glyph, 8) || '❔', rarity: str(c.rarity, 20) || 'commune', tags: (Array.isArray(c.tags) ? c.tags : String(c.tags || '').split(',')).map((t) => String(t).toLowerCase().trim()).filter(Boolean).slice(0, 8),
    cost: intIn(c.cost, 0, 8, 1), atk: intIn(c.atk, 0, 12, 1), def: intIn(c.def, 1, 15, 1) };
  if (c.artist) out.artist = str(c.artist, 60);
  if (Number(c.imageId) > 0) out.imageId = Number(c.imageId);
  if (Number(c.imageCardId) > 0) out.imageCardId = Number(c.imageCardId);
  const ps = [...(Array.isArray(c.passives) ? c.passives : []), ...(c.passive ? [c.passive] : [])].map((e) => cleanEffect(e, false)).filter(Boolean).slice(0, 3);
  const as = [...(Array.isArray(c.actives) ? c.actives : []), ...(c.active ? [c.active] : [])].map((e) => cleanEffect(e, true)).filter(Boolean).slice(0, 3);
  if (ps.length) out.passives = ps;
  if (as.length) out.actives = as;
  return out;
}
const COND = /^(hand_lt_\d+|board_lt_\d+|enemy_units_gte_\d+|enemy_effects|hurt)$/;
// Erreurs bloquantes d'une liste de livres (en plus de la validation du reglage).
function bookErrors(store, books, catalog) {
  const errors = [];
  const ids = new Set();
  for (const b of books) {
    const name = b.title || b.id || 'livre sans titre';
    if (!/^[a-z0-9_]{2,40}$/.test(b.id)) errors.push(`${name} : identifiant invalide (lettres minuscules, chiffres et _).`);
    if (ids.has(b.id)) errors.push(`${name} : identifiant déjà utilisé par un autre livre.`);
    ids.add(b.id);
    if (!b.title) errors.push(`${b.id} : il manque le titre.`);
    if (b.unlockDate && !Number.isFinite(Date.parse(b.unlockDate))) errors.push(`${name} : date de sortie illisible.`);
    if (b.rewardCardId && !rewardCard(store, b)) errors.push(`${name} : carte promo introuvable (${b.rewardCardId}).`);
    if (b.playerPower && !Engine.normPower(b.playerPower)) errors.push(`${name} : pouvoir du joueur sans effet connu.`);
    if (!b.chapters.length) errors.push(`${name} : il faut au moins un chapitre.`);
    const cids = new Set();
    b.chapters.forEach((c, i) => {
      const where = `${name}, chapitre ${i + 1}`;
      if (!/^[a-z0-9_]{1,40}$/.test(c.id)) errors.push(`${where} : identifiant invalide.`);
      if (cids.has(c.id)) errors.push(`${where} : identifiant déjà utilisé dans ce livre.`);
      cids.add(c.id);
      if (!c.bossName) errors.push(`${where} : il manque le nom du boss.`);
      if (!c.deck.length) errors.push(`${where} : le deck du boss est vide.`);
      for (const id of new Set(c.deck)) {
        const m = /^(?:card:)?(\d+)$/.exec(id);
        if (m ? !store.get('Cards', Number(m[1])) : !catalog[id]) errors.push(`${where} : carte inconnue dans le deck (${id}).`);
      }
      if (c.bossPower) {
        if (!Engine.normPower(c.bossPower)) errors.push(`${where} : pouvoir du boss sans effet connu.`);
        for (const o of c.bossPower.options || []) if (o.if && !COND.test(o.if)) errors.push(`${where} : condition de pouvoir inconnue (${o.if}).`);
      }
    });
  }
  return errors;
}
function contentView(store) {
  const ext = store.getAll('Extensions').find((e) => e.Key === EXT_KEY);
  const rmap = rarityMap(store);
  const rewardMap = appGet(store, REWARD_MAP_KEY) || {};
  const rewards = store.getAll('Cards').filter((c) => (ext && refId(c.Extension) === ext.id) || c.IsPromo).map((c) => ({
    id: c.id, name: c.Name, description: c.Description || '', rarity: rmap.get(refId(c.Rarity)) || 'commune', imageId: firstAttachment(c.Image), tags: tagsOf(c),
    adventure: !!(ext && refId(c.Extension) === ext.id), key: Object.keys(rewardMap).find((k) => Number(rewardMap[k]) === c.id) || null
  }));
  return {
    books: rawSetting(store, 'AdventureBooks'), bossCards: rawSetting(store, 'AdventureCards'), rules: { ...Engine.RULES, ...rawSetting(store, 'AdventureRules') },
    schedule: rawSetting(store, 'AdventureSchedule'), enabled: rawSetting(store, 'AdventuresEnabled'), rewards, rewardMap,
    rarities: store.getAll('Rarities').slice().sort((a, b) => (a.SortOrder || 0) - (b.SortOrder || 0)).map((r) => ({ key: r.Key, name: r.Name || r.Key }))
  };
}

export const routes = { 'POST adventures': handle, 'POST admin-adventures': adminHandle };

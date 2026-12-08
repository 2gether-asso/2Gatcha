// Outils partages par les fonctionnalites natives de l'API (api/src/native).
//
// Les fonctionnalites natives (2026-10-04) sont ecrites directement en JS
// contre le Store, au lieu de workflows JSON : plus simples a ecrire et
// a tester. Elles gardent les memes conventions que les workflows : memes
// adresses /webhook/<chemin>, memes formats de donnees (Ref entier, ["L", ...]),
// meme verrou global (aucune ecriture concurrente), memes erreurs { error }.

export const refId = (v) => (Array.isArray(v) ? v[1] : v);
export const now = () => Math.floor(Date.now() / 1000);

// Date du jour a Paris (AAAA-MM-JJ), comme LastWheelSpinDate / GuessDate.
// Formateurs crees une seule fois (2026-12-08) : en construire un a chaque
// appel coutait plus que le calcul lui-meme (appele des centaines de fois
// par lot de lectures).
const PARIS_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' });
const PARIS_HOUR = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', hour12: false });
export function parisDay(offsetDays = 0, at = Date.now()) {
  return PARIS_DAY.format(new Date(at + offsetDays * 86400000));
}
export function parisHour(at = Date.now()) {
  return Number(PARIS_HOUR.format(new Date(at)));
}

export function levelForXp(xp) {
  return Math.floor((25 + Math.sqrt(625 + 100 * (xp || 0))) / 50);
}

// Colonne texte JSON -> valeur (def si vide ou illisible).
export function parseJson(v, def) {
  try { const x = JSON.parse(v || ''); return x == null ? def : x; } catch (e) { return def; }
}
export const ok = (json) => ({ status: 200, json });
export const fail = (error, status = 400, extra = {}) => ({ status, json: { error, ...extra } });

// Ligne unique de Config (parametres globaux), {} si absente.
export function configRow(store) {
  return store.tables.has('Config') ? (store.getAll('Config')[0] || {}) : {};
}

// Meme liste que les workflows admin (adminDiscordIds) et site/js/config.js.
// Surchargeable par ADMIN_DISCORD_IDS="id1,id2".
export const ADMIN_IDS = (process.env.ADMIN_DISCORD_IDS || '785223211730075709,184008667690041345').split(',').map((s) => s.trim()).filter(Boolean);
export const isAdmin = (discordId) => ADMIN_IDS.includes(String(discordId || ''));

export function userById(store, userId) {
  const id = Number(userId);
  return id ? store.get('Users', id) : null;
}

// Exemplaires d'un joueur. withVault : y compris ceux ranges au coffre-fort.
export function userPulls(store, userId, { withVault = true } = {}) {
  const id = Number(userId);
  // Index par joueur (2026-11-07) : plus de copie de toute la table.
  return store.rowsBy('Pulls', 'User', id).filter((p) => withVault || !p.InVault);
}

export function firstAttachment(v) {
  if (!Array.isArray(v) || !v.length) return null;
  const ids = v[0] === 'L' ? v.slice(1) : v;
  return ids.length ? ids[0] : null;
}

// Migrations idempotentes : creent les tables / colonnes manquantes au
// demarrage (plus besoin de les creer a la main avant un deploiement).
export function ensureSchema(store, spec) {
  const created = [];
  for (const [table, columns] of Object.entries(spec)) {
    if (!store.tables.has(table)) {
      store.createTable(table, columns);
      created.push(table);
      continue;
    }
    for (const [col, def] of Object.entries(columns)) {
      if (!store.table(table).columns[col]) { store.addColumn(table, col, def.type); created.push(`${table}.${col}`); }
    }
  }
  return created;
}

// Carte simplifiee pour les reponses (meme forme que les workflows).
// Plus petit numero de serie libre d'une carte (2026-10-18 : avant, recopie
// dans 7 modules qui creent des exemplaires).
export function nextSerial(store, cardId) {
  const used = new Set(store.rowsBy('Pulls', 'Card', cardId).filter((p) => refId(p.Card) === cardId).map((p) => p.SerialNumber));
  let n = 1;
  while (used.has(n)) n++;
  return n;
}

// Hash FNV-1a 32 bits d'une chaine (tirages deterministes par jour/joueur).
export function hash(s) { let h = 2166136261; for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

// Fin (dimanche 23:59:59, Paris) de la semaine qui commence le lundi `week` (AAAA-MM-JJ).
export const weekEndsAt = (week) => Math.floor(new Date(week + 'T00:00:00+02:00').getTime() / 1000) + 7 * 86400 - 1;

export function cardSummary(store, card) {
  const rarity = card.Rarity ? store.get('Rarities', refId(card.Rarity)) : null;
  return {
    cardId: card.id,
    name: card.Name,
    imageId: firstAttachment(card.Image),
    rarity: rarity ? { id: rarity.id, key: rarity.Key, name: rarity.Name, colorHex: rarity.ColorHex, sortOrder: rarity.SortOrder || 0 } : null
  };
}

// Liste tiree une fois pour une periode puis figee (AppSettings), pour
// qu'elle ne change pas en cours de route quand le contexte bouge (boss
// vaincu, mode change...). compute() -> tableau de cles.
export function frozenPick(store, key, period, compute) {
  if (!store || !store.tables.has('AppSettings')) return compute();
  const row = store.getAll('AppSettings').find((r) => r.Key === key);
  let saved = null;
  try { saved = row ? JSON.parse(row.Value) : null; } catch (e) { saved = null; }
  if (saved && saved.period === period && Array.isArray(saved.keys)) return saved.keys;
  const keys = compute();
  const value = JSON.stringify({ period, keys });
  if (row) store.update('AppSettings', row.id, { Value: value }); else store.create('AppSettings', { Key: key, Value: value });
  return keys;
}

// Saisons mensuelles : chaque mois (fuseau Paris), un pass de paliers repart
// de zero. L'XP de saison = XP gagnee depuis le debut du mois (instantane de
// Users.XP pris a la premiere action du joueur dans le mois, avant celle-ci).
// Chaque palier a sa recompense ; le dernier donne en plus la carte
// exclusive de la saison si l'admin l'a choisie (carte promo conseillee,
// pour qu'elle ne sorte pas des boosters).
// Coffre de saison (2026-10-09) : il se remplit avec l'XP de saison
// (poussieres, boosters, cles, plafonnes) et s'ouvre une fois la saison
// terminee (action 'claimChest', saison precedente).
//   POST /webhook/season        { userId, action: 'status' | 'claim' | 'claimChest' }
//   POST /webhook/admin-season  { discordId, action: 'get' | 'setCard', season?, cardId? }

import { refId, now, ok, fail, userById, isAdmin, firstAttachment, cardSummary, parisDay } from './common.js';
import { uniqueRarity } from './unique.js';
import { grantCosmetic } from './cosmetics.js';
import { setting, seasonRewardFor } from './settings.js';

export const schema = {
  SeasonProgress: {
    BonusClaimed: { type: 'Numeric' }, BonusXP: { type: 'Numeric' }, ChestClaimed: { type: 'Bool' }, User: { type: 'Ref:Users' }, Season: { type: 'Text' }, StartXP: { type: 'Numeric' }, ClaimedTier: { type: 'Numeric' } },
  SeasonCards: { Season: { type: 'Text' }, Card: { type: 'Ref:Cards' } }
};

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

const SEASON_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit' });
export function seasonId(at = Date.now()) {
  return SEASON_FMT.format(new Date(at));
}
function seasonLabel(id) {
  const [y, m] = id.split('-').map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}
// Fin de saison : 1er du mois suivant, minuit heure de Paris (epoch secondes).
export function seasonEnd(id) {
  const [y, m] = id.split('-').map(Number);
  const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
  // Minuit Paris = 22h ou 23h UTC la veille : on cherche l'heure UTC exacte.
  for (const h of [22, 23, 0, 1]) {
    const t = Date.UTC(ny, nm - 1, h >= 22 ? 0 : 1, h);
    if (new Date(t).toLocaleString('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', hour12: false }) === '00' && seasonId(t) === `${ny}-${String(nm).padStart(2, '0')}`) return Math.floor(t / 1000);
  }
  return Math.floor(Date.UTC(ny, nm - 1, 1) / 1000);
}

function progressRow(store, userId, season) {
  return store.getAll('SeasonProgress').find((r) => refId(r.User) === Number(userId) && r.Season === season) || null;
}

// Appele AVANT chaque action d'un joueur : prend l'instantane d'XP du mois.
export function ensureProgress(store, userId) {
  if (!setting(store, 'SeasonEnabled')) return;
  const season = seasonId();
  if (progressRow(store, userId, season)) return;
  const user = store.get('Users', Number(userId));
  if (!user) return;
  store.create('SeasonProgress', { User: user.id, Season: season, StartXP: Number(user.XP) || 0, ClaimedTier: 0 });
}

function seasonCard(store, season) {
  const row = store.getAll('SeasonCards').find((r) => r.Season === season);
  const card = row && refId(row.Card) ? store.get('Cards', refId(row.Card)) : null;
  return card ? cardSummary(store, card) : null;
}

// Rythme du pass (2026-11-01) : un stock de boosters ouvert d'un coup finissait le
// pass en une heure. L'XP de JEU compte au plus SeasonXpPerDay par jour ecoule du
// mois ; le surplus reste en reserve et se libere les jours suivants (rattrapage).
// Pass V2 (2026-11-15) : les missions du jour (seasonquests.js, BonusXP) s'ajoutent
// hors plafond, elles sont deja limitees a 3 par jour. 120 + 240 = 360 XP par jour
// au plus, 100 paliers de 100 XP : 28 jours pour finir. 0 = pas de limite.
export function seasonAllowance(store, day = parisDay(0)) {
  const perDay = setting(store, 'SeasonXpPerDay');
  return perDay > 0 ? perDay * Number(day.slice(8, 10)) : Infinity;
}

// Contenu du coffre pour une XP de saison donnee.
function chestContents(store, xp) {
  const x = Math.max(0, Number(xp) || 0);
  return {
    dust: Math.min(setting(store, 'SeasonChestMaxDust'), Math.floor(x * setting(store, 'SeasonChestDustPerXp'))),
    boosters: Math.min(setting(store, 'SeasonChestMaxBoosters'), Math.floor(x / Math.max(1, setting(store, 'SeasonChestXpPerBooster')))),
    keys: Math.min(2, Math.floor(x / Math.max(1, 2 * setting(store, 'SeasonChestXpPerBooster'))))
  };
}

// XP de saison en plus, sans toucher a l'XP du compte (defis de saison).
export function addSeasonXp(store, userId, n) {
  ensureProgress(store, userId);
  const row = progressRow(store, userId, seasonId());
  if (!row) return 0;
  store.update('SeasonProgress', row.id, { BonusXP: (Number(row.BonusXP) || 0) + n });
  return n;
}

export function previousSeason(id = seasonId()) {
  const [y, m] = id.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

function chestOf(store, user, season, row) {
  const xpNow = row ? Math.max(0, (Number(user.XP) || 0) - (Number(row.StartXP) || 0) + (Number(row.BonusXP) || 0)) : 0;
  const prevId = previousSeason(season);
  const prev = progressRow(store, user.id, prevId);
  let previous = null;
  if (prev && row) {
    const xp = Math.max(0, (Number(row.StartXP) || 0) - (Number(prev.StartXP) || 0) + (Number(prev.BonusXP) || 0));
    const c = chestContents(store, xp);
    if (xp > 0) previous = { season: prevId, label: seasonLabel(prevId), xp, contents: c, claimed: !!prev.ChestClaimed, claimable: !prev.ChestClaimed && (c.dust + c.boosters + c.keys) > 0 };
  }
  return { current: { xp: xpNow, contents: chestContents(store, xpNow), opensAt: seasonEnd(season) }, previous };
}

// Mois de bascule vers le pass V2 (balance.js migrateSeasonV2) : la saison deja
// commencee finit avec l'ancien pass (parametres gardes dans la trace).
function legacyOf(store, season) {
  const row = store.tables.has('AppSettings') ? store.getAll('AppSettings').find((r) => r.Key === 'season-v2-2026-11-15') : null;
  if (!row) return null;
  try { const v = JSON.parse(row.Value); return v && v.legacy && v.legacy.season === season ? v.legacy : null; } catch (e) { return null; }
}

function statusOf(store, user) {
  const season = seasonId();
  const enabled = !!setting(store, 'SeasonEnabled');
  const legacy = legacyOf(store, season);
  const tiersCount = legacy ? legacy.tiers : setting(store, 'SeasonTiers');
  const perTier = legacy ? legacy.perTier : setting(store, 'SeasonXpPerTier');
  const rewards = legacy ? legacy.rewards : setting(store, 'SeasonRewards');
  const row = progressRow(store, user.id, season);
  // XP de saison = XP de jeu du mois (plafonnee par jour, reserve au-dela) + XP des
  // missions du jour (seasonquests.js, hors plafond). Ancien pass : le plafond
  // porte sur le total (missions comprises), comme avant.
  const game = row ? Math.max(0, (Number(user.XP) || 0) - (Number(row.StartXP) || 0)) : 0;
  const missions = row ? Math.max(0, Number(row.BonusXP) || 0) : 0;
  const earned = game + missions;
  const day = Number(parisDay(0).slice(8, 10));
  const xp = legacy ? Math.min(earned, legacy.perDay > 0 ? legacy.perDay * day : Infinity) : Math.min(game, seasonAllowance(store)) + missions;
  const gameXp = Math.max(0, xp - missions);
  const claimed = row ? Number(row.ClaimedTier) || 0 : 0;
  // Un palier deja recupere reste acquis, meme si la reserve ne le couvre pas encore.
  const reached = Math.max(Math.min(claimed, tiersCount), Math.min(tiersCount, Math.floor(xp / perTier)));
  const card = seasonCard(store, season);
  // Paliers bonus (2026-10-05) : au-dela du dernier palier, chaque tranche de
  // SeasonXpPerTier XP rapporte SeasonBonusTierDust poussieres.
  const bonusReached = xp > tiersCount * perTier ? Math.floor((xp - tiersCount * perTier) / perTier) : 0;
  const bonusClaimed = row ? Number(row.BonusClaimed) || 0 : 0;
  const bonus = { reached: bonusReached, claimed: bonusClaimed, dustPerTier: setting(store, 'SeasonBonusTierDust'), nextXp: (tiersCount + bonusReached + 1) * perTier, title: `Champion de saison ${seasonLabel(season)}` };
  const tiers = Array.from({ length: tiersCount }, (_, i) => ({
    tier: i + 1,
    xp: (i + 1) * perTier,
    reward: (Array.isArray(rewards) && rewards[i]) || (legacy ? {} : seasonRewardFor(i + 1)),
    card: i === tiersCount - 1 && card ? card : null,
    reached: i + 1 <= reached,
    claimed: i + 1 <= claimed
  }));
  // Bonus de fin de saison : compte a part (le site l'affiche comme tel) et
  // jamais propose quand il est regle a 0 poussiere (2026-10-07).
  const bonusClaimable = bonus.dustPerTier > 0 ? Math.max(0, bonusReached - bonusClaimed) : 0;
  bonus.claimable = bonusClaimable;
  const tierClaimable = Math.max(0, reached - claimed);
  const chest = chestOf(store, user, season, row);
  return { enabled, season, chest, label: seasonLabel(season), endsAt: seasonEnd(season), xp, gameXp, missionXp: missions, xpReserve: earned - xp, xpPerDay: legacy ? legacy.perDay : setting(store, 'SeasonXpPerDay'), xpPerTier: perTier,
    // Rythme vise : XP de jeu + missions du jour par jour, et le jour ou le pass peut etre fini.
    pace: legacy
      ? { perDay: legacy.perDay, total: tiersCount * perTier, day, legacy: true }
      : { perDay: setting(store, 'SeasonXpPerDay') + 3 * setting(store, 'SeasonQuestXp') + setting(store, 'SeasonQuestAllXp'), total: tiersCount * perTier, day }, reached, claimed, tierClaimable, claimable: tierClaimable + bonusClaimable, complete: reached === tiersCount, tiers, card, bonus };
}

function grant(store, user, reward) {
  return store.update('Users', user.id, {
    StardustCount: (Number(user.StardustCount) || 0) + (Number(reward.dust) || 0),
    BoosterCount: (Number(user.BoosterCount) || 0) + (Number(reward.boosters) || 0),
    ChestCount: (Number(user.ChestCount) || 0) + (Number(reward.chests) || 0),
    KeyCount: (Number(user.KeyCount) || 0) + (Number(reward.keys) || 0)
  });
}

function giveCard(store, user, cardId, season) {
  const used = new Set(store.rowsBy('Pulls', 'Card', cardId).filter((p) => refId(p.Card) === cardId).map((p) => p.SerialNumber));
  let serial = 1;
  while (used.has(serial)) serial++;
  store.create('Pulls', { User: user.id, Card: cardId, ObtainedAt: now(), BatchId: `season-${season}-${user.id}`, SerialNumber: serial, Finish: 'normal', Quality: 'mint' });
  return serial;
}

function handleSeason({ store, body }) {
  let user = userById(store, body.userId);
  if (!user) return fail('unknown_user', 404);
  ensureProgress(store, user.id);
  const st = statusOf(store, user);
  if (body.action === 'claimChest') {
    const p = st.chest.previous;
    if (!p || !p.claimable) return fail('nothing_to_claim', 400, st);
    const prev = progressRow(store, user.id, p.season);
    store.update('SeasonProgress', prev.id, { ChestClaimed: true });
    user = grant(store, user, p.contents);
    return ok({ chestOpened: true, reward: p.contents, newStardust: user.StardustCount, newBoosterCount: user.BoosterCount, ...statusOf(store, user) });
  }
  if (body.action !== 'claim') return ok(st);
  if (!st.enabled) return fail('season_disabled');
  if (!st.claimable) return fail('nothing_to_claim', 400, st);
  const row = progressRow(store, user.id, st.season);
  const total = { dust: 0, boosters: 0, chests: 0, keys: 0 };
  let card = null;
  for (const t of st.tiers.slice(st.claimed, st.reached)) {
    for (const k of Object.keys(total)) total[k] += Number(t.reward[k]) || 0;
    if (t.card) card = { ...t.card, serialNumber: giveCard(store, user, t.card.cardId, st.season) };
  }
  // Dernier palier : titre exclusif de la saison.
  let title = null;
  if (st.reached === st.tiers.length && st.claimed < st.tiers.length && grantCosmetic(store, user.id, `season-${st.season}`, { type: 'title', label: st.bonus.title })) title = st.bonus.title;
  const bonusTiers = Math.max(0, st.bonus.reached - st.bonus.claimed);
  total.dust += bonusTiers * st.bonus.dustPerTier;
  user = grant(store, user, total);
  store.update('SeasonProgress', row.id, { ClaimedTier: st.reached, BonusClaimed: st.bonus.reached });
  return ok({ claimedTiers: st.reached - st.claimed, bonusTiers, title, reward: total, card, newStardust: user.StardustCount, newBoosterCount: user.BoosterCount, ...statusOf(store, user) });
}

function handleAdmin({ store, body }) {
  if (!isAdmin(body.discordId)) return fail('forbidden', 403);
  if (body.action === 'setCard') {
    const season = /^\d{4}-\d{2}$/.test(body.season || '') ? body.season : seasonId();
    const cardId = Number(body.cardId) || 0;
    if (cardId && !store.get('Cards', cardId)) return fail('card_not_found');
    // Les cartes Unique ne s'obtiennent qu'au coffre-fort perso.
    const picked = cardId ? store.get('Cards', cardId) : null;
    const unique = uniqueRarity(store);
    if (picked && unique && refId(picked.Rarity) === unique.id) return fail('unique_card_not_allowed');
    const row = store.getAll('SeasonCards').find((r) => r.Season === season);
    if (row) store.update('SeasonCards', row.id, { Card: cardId });
    else store.create('SeasonCards', { Season: season, Card: cardId });
  }
  const current = seasonId();
  const next = seasonId((seasonEnd(current) + 3600) * 1000);
  return ok({
    seasons: [current, next].map((s) => ({ season: s, label: seasonLabel(s), card: seasonCard(store, s) })),
    participants: store.getAll('SeasonProgress').filter((r) => r.Season === current).length
  });
}

export const routes = {
  'POST season': handleSeason,
  'POST admin-season': handleAdmin
};

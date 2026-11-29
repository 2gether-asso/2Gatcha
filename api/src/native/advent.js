// Calendrier de l'Avent (2026-11-29) : du 1er au 24 decembre (heure de
// Paris), une case par jour. La case du jour s'ouvre gratuitement ; une case
// passee manquee se rattrape contre AdventCatchupDust poussieres (x indice des
// prix) jusqu'au 31 decembre. Recompenses : reglage AdventRewards (24 cases),
// bonus du calendrier complet : AdventCompleteReward. Tous les modes.
//   POST /webhook/advent { userId, action: 'status' | 'open', day? }
// Users.Advent = { year, opened: { jour: date d'ouverture }, complete }

import { ok, fail, userById, now, parisDay, parseJson, refId, nextSerial, cardSummary } from './common.js';
import { setting } from './settings.js';
import { price as indexed } from './inflation.js';
import { grantCosmetic } from './cosmetics.js';
import { addFeed } from './feed.js';

export const schema = { Users: { Advent: { type: 'Text' } } };

const n = (v) => Number(v) || 0;
const DAYS = 24;
// Jour de Paris (remplacable par les tests).
let todayOf = () => parisDay(0);
export const setTodayForTests = (fn) => { todayOf = fn || (() => parisDay(0)); };
function calendarDay() {
  const [y, m, d] = todayOf().split('-').map(Number);
  return { year: y, month: m, day: d, inDecember: m === 12 };
}
const LUTIN = [
  'Le lutin a glissé ça sous la porte.', 'Ça sent le pain d’épice par ici.', 'Le traîneau est en révision, mais voilà quand même.', 'Un flocon est tombé dans la case.',
  'Le lutin a mangé un chocolat. Juste un.', 'Saint-Nicolas est passé avant toi !', 'Les rennes s’entraînent sur le toit.', 'Une chaussette pendait à la cheminée…',
  'Le lutin a trébuché dans les guirlandes.', 'Une carte toute givrée !', 'Il fait froid dehors, chaud dans la case.', 'Mi-parcours : le lutin danse.',
  'Encore un peu de neige fraîche.', 'Le lutin a perdu son bonnet. Pas grave.', 'La moitié du sapin est décorée.', 'Encore une carte givrée !',
  'Un ruban, deux rubans, trois rubans…', 'Les cadeaux s’empilent au pied du sapin.', 'Le lutin fait des heures sup.', 'Plus que quelques jours…',
  'Une carte rare, emballée avec soin.', 'Le traîneau est prêt !', 'C’est la veille de la veille !', 'Joyeux réveillon, de la part de tout le village !'
];

function stateOf(user, year) { const a = parseJson(user.Advent, null); return a && a.year === year ? { opened: a.opened || {}, complete: !!a.complete } : { opened: {}, complete: false }; }
const rewardsOf = (store) => { const r = setting(store, 'AdventRewards'); return Array.isArray(r) ? r : []; };
function describe(r) {
  if (!r) return [];
  return [
    r.dust && { icon: '✨', label: `${r.dust} poussières` }, r.boosters && { icon: '🎴', label: `${r.boosters} jeton${r.boosters > 1 ? 's' : ''} booster` },
    r.worms && { icon: '🪱', label: `${r.worms} vers` }, r.bait && { icon: '🪝', label: `${r.bait} appât${r.bait > 1 ? 's' : ''} doré${r.bait > 1 ? 's' : ''}` },
    r.keys && { icon: '🔑', label: `${r.keys} clé${r.keys > 1 ? 's' : ''}` }, r.parts && { icon: '🔩', label: `${r.parts} pièce${r.parts > 1 ? 's' : ''} détachée${r.parts > 1 ? 's' : ''}` },
    r.card && { icon: '🎄', label: `une carte ${{ rare: 'rare', epique: 'épique', legendaire: 'légendaire', mythique: 'mythique' }[r.card] || r.card} enneigée` },
    r.cosmetic && { icon: r.cosmetic.type === 'frame' ? '🖼️' : '🏷️', label: `${r.cosmetic.type === 'frame' ? 'cadre' : 'titre'} « ${r.cosmetic.label} »` }
  ].filter(Boolean);
}
// Donne une recompense : champs a ecrire, carte creee, cosmetique.
function grant(store, user, r, fields) {
  const add = (f, k) => { if (k) fields[f] = n(fields[f] ?? user[f]) + n(k); };
  add('StardustCount', r.dust ? indexed(store, r.dust) : 0);
  add('BoosterCount', r.boosters); add('Worms', r.worms); add('GoldBait', r.bait); add('KeyCount', r.keys); add('SpareParts', r.parts);
  let card = null;
  if (r.card) {
    const rar = store.getAll('Rarities').find((x) => x.Key === r.card);
    const pool = rar ? store.getAll('Cards').filter((c) => c.Active !== false && !c.IsPromo && refId(c.Rarity) === rar.id) : [];
    if (pool.length) {
      const c = pool[Math.floor(Math.random() * pool.length)];
      const p = store.create('Pulls', { User: user.id, Card: c.id, SerialNumber: nextSerial(store, c.id), Finish: 'normal', Quality: 'good', Edition: 'snow', ObtainedAt: now(), BatchId: `advent-${user.id}-${now()}` });
      card = { ...cardSummary(store, c), serialNumber: p.SerialNumber, edition: 'snow' };
    }
  }
  if (r.cosmetic && r.cosmetic.key) grantCosmetic(store, user.id, r.cosmetic.key, { type: r.cosmetic.type || 'title', label: r.cosmetic.label || r.cosmetic.key });
  return card;
}

function view(store, user) {
  const c = calendarDay();
  const s = stateOf(user, c.year);
  const rewards = rewardsOf(store);
  const today = c.inDecember ? c.day : 0;
  const open = !!setting(store, 'AdventEnabled') && c.inDecember;
  return {
    enabled: open, year: c.year, today, catchupUntil: 31, catchupDust: indexed(store, setting(store, 'AdventCatchupDust')),
    boxes: Array.from({ length: DAYS }, (_, i) => {
      const d = i + 1;
      const opened = !!s.opened[d];
      // Le contenu ne se devoile qu'une fois la case ouverte (jamais a l'avance).
      return { day: d, opened, state: opened ? 'opened' : d === today ? 'today' : d < today ? 'missed' : 'locked', ...(opened ? { items: describe(rewards[i]), line: LUTIN[i] || '' } : {}) };
    }),
    count: Object.keys(s.opened).length, complete: s.complete, completeReward: describe(setting(store, 'AdventCompleteReward')),
    canToday: open && today >= 1 && today <= DAYS && !s.opened[today]
  };
}

function handle({ store, body }) {
  let user = userById(store, body.userId);
  if (!user) return fail('unknown_user', 404);
  const action = body.action || 'status';
  if (action === 'status') return ok(view(store, user));
  if (action !== 'open') return fail('unknown_action');
  const c = calendarDay();
  if (!setting(store, 'AdventEnabled') || !c.inDecember) return fail('advent_closed', 400, view(store, user));
  const d = body.day == null ? c.day : Math.floor(Number(body.day));
  if (!(d >= 1 && d <= DAYS)) return fail('unknown_day', 400, view(store, user));
  if (d > c.day) return fail('not_yet', 400, view(store, user));
  const s = stateOf(user, c.year);
  if (s.opened[d]) return fail('already_done', 400, view(store, user));
  const fields = {};
  const catchup = d < c.day;
  if (catchup) {
    const cost = indexed(store, setting(store, 'AdventCatchupDust'));
    if (n(user.StardustCount) < cost) return fail('not_enough_dust', 400, { cost, ...view(store, user) });
    fields.StardustCount = n(user.StardustCount) - cost;
  }
  const r = rewardsOf(store)[d - 1] || {};
  const card = grant(store, user, r, fields);
  s.opened[d] = todayOf();
  let bonus = null;
  if (!s.complete && Object.keys(s.opened).length >= DAYS) {
    s.complete = true;
    const cr = setting(store, 'AdventCompleteReward') || {};
    bonus = { items: describe(cr), card: grant(store, user, cr, fields) };
    addFeed(store, { userId: user.id, kind: 'event', icon: '🎄', text: 'a ouvert les 24 cases du calendrier de l’Avent !' });
  }
  fields.Advent = JSON.stringify({ year: c.year, opened: s.opened, complete: s.complete });
  user = store.update('Users', user.id, fields);
  return ok({ ...view(store, user), opened: { day: d, catchup, items: describe(r), line: LUTIN[d - 1] || '', card }, ...(bonus ? { completeBonus: bonus } : {}), newStardust: user.StardustCount, newBoosterCount: user.BoosterCount });
}

export const routes = { 'POST advent': handle };

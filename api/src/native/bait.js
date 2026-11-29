// Comptoir du pecheur (2026-11-29) : les vers de terre et les appats dores
// s'accumulaient sans usage. Echanges (tous les modes, reglables) :
//  - compost : BaitCompostWorms vers -> 1 engrais du jardin (Users.DinoPoop) ;
//  - catfish : BaitCatFishWorms vers -> 1 poisson pour Moka (Users.CatFish) ;
//  - key     : BaitKeyGold appats dores -> 1 cle (Users.KeyCount), BaitKeysPerWeek par semaine ;
//  - booster : BaitBoosterGold appats dores -> 1 jeton booster, BaitBoostersPerWeek par semaine.
//   POST /webhook/bait-exchange { userId, action: 'status' | 'compost' | 'catfish' | 'key' | 'booster', n? }

import { ok, fail, userById, parseJson } from './common.js';
import { setting } from './settings.js';
import { weekKey } from './levels.js';

export const schema = { Users: { BaitWeek: { type: 'Text' } } };

const n = (v) => Number(v) || 0;
const OFFERS = {
  compost: { from: 'Worms', cost: 'BaitCompostWorms', to: 'DinoPoop', label: 'engrais du jardin', icon: '💩' },
  catfish: { from: 'Worms', cost: 'BaitCatFishWorms', to: 'CatFish', label: 'poisson pour Moka', icon: '🐟' },
  key: { from: 'GoldBait', cost: 'BaitKeyGold', to: 'KeyCount', label: 'clé', icon: '🔑', cap: 'BaitKeysPerWeek' },
  booster: { from: 'GoldBait', cost: 'BaitBoosterGold', to: 'BoosterCount', label: 'jeton booster', icon: '🎴', cap: 'BaitBoostersPerWeek' }
};
const weekOf = (user) => { const w = parseJson(user.BaitWeek, null); return w && w.week === weekKey() ? w : { week: weekKey() }; };

function view(store, user) {
  const w = weekOf(user);
  return {
    worms: n(user.Worms), goldBait: n(user.GoldBait),
    offers: Object.entries(OFFERS).map(([key, o]) => {
      const cost = setting(store, o.cost);
      const left = o.cap ? Math.max(0, setting(store, o.cap) - n(w[key])) : null;
      const can = Math.floor(n(user[o.from]) / Math.max(1, cost));
      return { key, label: o.label, icon: o.icon, from: o.from === 'Worms' ? 'worm' : 'bait', cost, left, max: left == null ? can : Math.min(can, left) };
    })
  };
}

function handle({ store, body }) {
  let user = userById(store, body.userId);
  if (!user) return fail('unknown_user', 404);
  const action = body.action || 'status';
  if (action === 'status') return ok(view(store, user));
  const o = OFFERS[action];
  if (!o) return fail('unknown_action');
  const cost = Math.max(1, setting(store, o.cost));
  const w = weekOf(user);
  const left = o.cap ? Math.max(0, setting(store, o.cap) - n(w[action])) : Infinity;
  const count = Math.max(1, Math.min(500, Math.floor(Number(body.n) || 1)));
  if (count > left) return fail('weekly_cap', 400, view(store, user));
  if (n(user[o.from]) < cost * count) return fail(o.from === 'Worms' ? 'not_enough_worms' : 'not_enough_bait', 400, view(store, user));
  const fields = { [o.from]: n(user[o.from]) - cost * count, [o.to]: n(user[o.to]) + count };
  if (o.cap) fields.BaitWeek = JSON.stringify({ ...w, [action]: n(w[action]) + count });
  user = store.update('Users', user.id, fields);
  return ok({ ...view(store, user), exchanged: { key: action, n: count, label: o.label, icon: o.icon }, newBoosterCount: user.BoosterCount });
}

export const routes = { 'POST bait-exchange': handle };

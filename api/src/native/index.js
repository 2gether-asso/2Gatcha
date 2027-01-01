// Fonctionnalites natives de l'API (2026-10-04), a cote des workflows (api/workflows) :
//   sets.js     recompense de set complet + sets sur le profil public
//   collection-v2.js pages d'album recompensees + ordre de la vitrine (2026-11-07)
//   admin-v2.js tableau de bord de l'admin + planificateur semi-automatique (2026-11-07)
//   matches.js  correspondances d'echange (doublons x wishlists)
//   streak.js   serie de connexion (7 jours)
//   events.js   week-ends evenement (bonus apres les workflows existants)
//   boss.js     classement du boss + bonus du coup final
//   economy.js  tableau de bord de l'economie (admin)
//   push.js     notifications push
//   chests.js   coffres (achat, coffres/clefs de niveau, ouverture)
//   settings.js reglages du jeu modifiables depuis l'admin
//   auth.js     jeton signe a la connexion + limite de debit
//   seasons.js  saisons mensuelles (pass de paliers, carte exclusive)
//   fishing.js  jeu de peche
//   personal-vault.js coffre-fort perso (lignes de finitions, pieces detachees)
//   levels.js   niveaux de peche et de fouille
//   unique.js   rarete Unique (seulement en completant une ligne du coffre-fort perso)
//   activity.js bus d'activite (defis, objectif commun, succes caches)
//   challenges.js defis de la semaine + objectif commun
//   achievements.js succes caches + collections thematiques
//   cosmetics.js boutique de titres, cadres, couleurs
//   rules.js    taxe d'echange, prix de l'os, marche noir auto, relances
//   social.js   fiche carte, alertes de liste de souhaits, mur de profil
//   garden.js   jardin (appats dores pour la peche)
//   community-dig.js grande fouille commune de la semaine
//   simulator.js simulateur d'ouverture de boosters (admins, sans ecriture)
//   duplicates.js poussiere passive sur les doublons a l'ouverture des boosters
//   talents.js  arbre de talents (1 point par niveau de compte)
//   feed.js     fil du serveur en direct
//   progression.js maitrise des extensions, rangs, constellations, cartes etoile, paliers de succes
//   daily.js    boite et de du jour, action du jour, heures de chance, retour, missions du soir
//   market.js   contrats, encheres, cours du decraft, assurance, boutique de boosters
//   boosts.js   bonus personnels appliques apres les workflows
//   insights.js que faire maintenant, statistiques perso, carte de joueur
//   shop.js     boutique d'objets et de bonus (poussieres)
//   artists.js  artistes a l'honneur (fiche, reseaux, cartes de chacun)
//   cooking.js  cuisine du village (plats a bonus temporaires)
//   walk.js     promenade quotidienne des compagnons
//   feedback.js avis des joueurs envoyes a GlitchTip (niveau Information)
//   adventures.js Bibliotheque d'Aventures (combats PvE au tour par tour, 2026-12-18)
// Chaque module expose `routes` ({ 'METHODE chemin': handler }) et, au
// besoin, `schema` (tables/colonnes creees au demarrage) et `afterWorkflow`.
// Un handler recoit { store, body, query } et renvoie { status, json }.

import { ensureSchema, levelForXp } from './common.js';
import { workflowSchemaSpec } from './workflow-schema.js';
import * as sets from './sets.js';
import * as collectionV2 from './collection-v2.js';
import * as adminV2 from './admin-v2.js';
import * as matches from './matches.js';
import * as streak from './streak.js';
import * as events from './events.js';
import * as boss from './boss.js';
import * as economy from './economy.js';
import * as push from './push.js';
import * as chests from './chests.js';
import * as duplicates from './duplicates.js';
import * as settings from './settings.js';
import * as auth from './auth.js';
import * as discordProfile from './discord-profile.js';
import * as seasons from './seasons.js';
import * as fishing from './fishing.js';
import * as unique from './unique.js';
import * as personalVault from './personal-vault.js';
import * as levels from './levels.js';
import * as skills from './skills.js';
import * as activity from './activity.js';
import * as challenges from './challenges.js';
import * as achievements from './achievements.js';
import * as cosmetics from './cosmetics.js';
import * as rules from './rules.js';
import * as social from './social.js';
import * as garden from './garden.js';
import * as communityDig from './community-dig.js';
import * as simulator from './simulator.js';
import * as talents from './talents.js';
import * as feed from './feed.js';
import * as progression from './progression.js';
import * as daily from './daily.js';
import * as market from './market.js';
import * as boosts from './boosts.js';
import * as insights from './insights.js';
import * as shop from './shop.js';
import * as inflation from './inflation.js';
import * as pity from './pity.js';
import * as balance from './balance.js';
import * as upgrades from './upgrades.js';
import * as ledger from './ledger.js';
import * as presets from './presets.js';
import * as comfort from './comfort.js';
import * as rendezvous from './rendezvous.js';
import * as modeperks from './modeperks.js';
import * as machine from './machine.js';
import * as machineDaily from './machine-daily.js';
import * as features from './features.js';
import * as modeextras from './modeextras.js';
import * as seasonal from './seasonal.js';
import * as editions from './editions.js';
import * as phantom from './phantom.js';
import * as lottery from './lottery.js';
import * as wanted from './wanted.js';
import * as halloffame from './halloffame.js';
import * as feedback from './feedback.js';
import * as teams from './teams.js';
import * as duo from './duo.js';
import * as bingo from './bingo.js';
import * as cards from './cards.js';
import * as dino from './dino.js';
import * as metiers from './metiers.js';
import * as companions from './companions.js';
import * as discoveries from './discoveries.js';
import * as moderules from './moderules.js';
import * as chaosvote from './chaosvote.js';
import * as modefun from './modefun.js';
import * as vacation from './vacation.js';
import * as health from './health.js';
import { notify as liveNotify } from '../live.js';
import * as draft from './draft.js';
import * as skytree from './skytree.js';
import * as aquarium from './aquarium.js';
import * as cat from './cat.js';
import * as digdepth from './digdepth.js';
import * as guildworks from './guildworks.js';
import * as visuals from './visuals.js';
import * as guildchest from './guildchest.js';
import * as guessgame from './guessgame.js';
import * as expedition2 from './expedition2.js';
import * as testaccount from './testaccount.js';
import * as starter from './starter.js';
import * as museum from './museum.js';
import * as seasonquests from './seasonquests.js';
import * as story from './story.js';
import * as surprise from './surprise.js';
import * as patchnotes from './patchnotes.js';
import * as timers from './timers.js';
import * as forbidden from './forbidden.js';
import * as slots from './slots.js';
import * as stones from './stones.js';
import * as secrets from './secrets.js';
import * as forbiddenRep from './forbidden-rep.js';
import * as forbiddenTourney from './forbidden-tourney.js';
import * as forbiddenSeals from './forbidden-seals.js';
import * as ripen from './ripen.js';
import * as pets from './pets.js';
import * as archeo from './archeo.js';
import * as casino from './casino.js';
import * as rewards from './rewards.js';
import * as playeradmin from './playeradmin.js';
import * as discord from './discord.js';
import * as explorer from './explorer.js';
import * as audit from './audit.js';
import * as artists from './artists.js';
import * as cooking from './cooking.js';
import * as walk from './walk.js';
import * as legacy from './legacy.js';
import * as modex from './modex.js';
import * as hardplus from './hardplus.js';
import * as coolplus from './coolplus.js';
import * as bait from './bait.js';
import * as advent from './advent.js';
import * as adventures from './adventures.js';
import { isTestUser } from './testuser.js';
import { currentContext } from './context.js';
import * as treasure from './treasure.js';
import * as accountPrestige from './account-prestige.js';
import { setting } from './settings.js';

const MODULES = [settings, auth, discordProfile, pity, sets, collectionV2, adminV2, matches, streak, events, boss, economy, push, chests, duplicates, seasons, fishing, unique, personalVault, levels, skills,
  challenges, achievements, cosmetics, rules, social, garden, communityDig, simulator,
  talents, feed, progression, daily, market, boosts, insights, shop, inflation, treasure, accountPrestige, balance, upgrades, ledger, presets, comfort, rendezvous, modeperks, machine, machineDaily, features, modeextras, seasonal, editions, modefun, vacation, health, moderules, chaosvote, draft, skytree, aquarium, cat, digdepth, guildworks, visuals, guildchest, guessgame, expedition2, testaccount, starter, museum, seasonquests, story, surprise, patchnotes, timers, ripen, phantom, lottery, wanted, halloffame, teams, duo, bingo, cards, dino, discoveries, forbidden, slots, stones, secrets, forbiddenRep, forbiddenTourney, forbiddenSeals, pets, archeo, casino, rewards, playeradmin, discord, explorer, audit, artists, cooking, walk, feedback, legacy, metiers, companions, modex, hardplus, coolplus, bait, advent, adventures];
// Abonnes du bus d'activite (voir activity.js).
const SUBSCRIBERS = [challenges, achievements, progression, daily, comfort, modeperks, modeextras, seasonal, phantom, teams, bingo, cards, modefun, vacation, starter, seasonquests, story, cooking, metiers, hardplus, coolplus, machineDaily];
// La page Admin > Difficultes affiche aussi les fonctionnalites fermees par mode.
moderules.useFeatures(features);
// XP doublee pendant l'action du jour (daily.js).
const XP_FIELDS = ['XP', 'FishingXP', 'DigXP', 'ExpeditionXP', 'GardenXP'];

export function createNative({ store, withLock, captureError = () => {}, workflowsDir = null }) {
  const routes = new Map();
  for (const m of MODULES) for (const [k, h] of Object.entries(m.routes || {})) routes.set(k, h);

  // Tables / colonnes manquantes creees une fois pour toutes.
  const spec = {};
  for (const m of MODULES) for (const [t, cols] of Object.entries(m.schema || {})) spec[t] = { ...(spec[t] || {}), ...cols };
  const created = ensureSchema(store, spec);
  if (created.length) console.log('Schema complete :', created.join(', '));
  // Colonnes ecrites par les workflows mais absentes de la base.
  const missing = ensureSchema(store, workflowSchemaSpec(store, workflowsDir));
  if (missing.length) console.log('Colonnes des workflows creees :', missing.join(', '));
  currentContext().source = 'démarrage';
  currentContext().actor = 'serveur';
  auth.init({ store });
  unique.init({ store });
  fishing.init({ store });
  digdepth.init({ store });
  balance.init({ store });
  ledger.init({ store });
  starter.init({ store });
  presets.init({ store });
  secrets.init({ store });
  garden.init({ store });
  archeo.init({ store });
  cosmetics.init({ store });
  adventures.init({ store });
  Object.assign(currentContext(), { source: null, actor: null });

  // Contexte de la requete en cours (propre a chaque requete, voir
  // context.js) : source du journal de l'economie et annonces a renvoyer au
  // joueur (defis accomplis, succes debloques...).
  // Journal de l'economie : toute variation de boosters / poussieres / vers
  // d'un joueur, quel que soit le module ou le workflow qui l'ecrit.
  const rawUpdate = store.update.bind(store);
  // Mises a jour en direct (live.js) : une ligne qui designe un autre joueur que celui de
  // la requete (don, echange, cadeau, carte offerte) previent ce joueur.
  const rawCreate = store.create.bind(store);
  store.create = (name, fields) => {
    const row = rawCreate(name, fields);
    try {
      const cols = store.table(name).columns, me = currentContext().userId;
      for (const [k, v] of Object.entries(fields || {})) if (String((cols[k] || {}).type) === 'Ref:Users') { const uid = Array.isArray(v) ? v[1] : Number(v); if (uid && uid !== me) liveNotify(uid); }
    } catch (e) { /* sans consequence */ }
    return row;
  };
  store.update = (name, id, fields) => {
    if (name === 'Users' && Number(id) !== currentContext().userId) liveNotify(id);
    if (name !== 'Users' || !fields) return rawUpdate(name, id, fields);
    const xpWrite = XP_FIELDS.some((f) => f in fields);
    if (!xpWrite && !('BoosterCount' in fields || 'StardustCount' in fields || 'Worms' in fields)) return rawUpdate(name, id, fields);
    // Outils du compte test admin (testaccount.js) : ecriture brute, sans
    // bonus d'XP, journal, statistiques de l'economie ni succes.
    if (currentContext().source === 'admin-test-account') return rawUpdate(name, id, fields);
    const before = store.get('Users', id);
    // Solde de depart de la requete (bonus d'evenement sur le gain net, events.js).
    if (before && currentContext().source) {
      const c = currentContext();
      c.balances = c.balances || {};
      if (!c.balances[id]) c.balances[id] = { dust: Number(before.StardustCount) || 0, worms: Number(before.Worms) || 0 };
    }
    // XP doublee : action du jour (daily.js) et potion de savoir (shop.js).
    const boosted = xpWrite && before && (Number(before.XpBoostUntil) || 0) > Math.floor(Date.now() / 1000);
    const ctx = currentContext();
    const house = xpWrite && before && ctx.source && daily.isHouseSource(ctx.source);
    // Evenement surprise « Double XP » (surprise.js) et bonus permanent du prestige (account-prestige.js).
    const surge = xpWrite && before ? surprise.surpriseXpMult(store) : 1;
    const stars = xpWrite && before ? Math.min(10, accountPrestige.prestigeStars(store, before)) : 0;
    const prestigeMult = 1 + (stars * setting(store, 'AccountPrestigeXpPct')) / 100;
    // Plat du savoir (cooking.js, effet « xp »).
    const cookMult = xpWrite && before ? cooking.xpMult(store, before) : 1;
    if (house || boosted || surge > 1 || prestigeMult > 1 || cookMult > 1) {
      try {
        fields = { ...fields };
        const mult = (house ? setting(store, 'HouseXpMultiplier') : 1) * (boosted ? 2 : 1) * surge * prestigeMult * cookMult;
        for (const f of XP_FIELDS) {
          if (!(f in fields)) continue;
          const delta = (Number(fields[f]) || 0) - (Number(before[f]) || 0);
          if (delta <= 0) continue;
          fields[f] = (Number(before[f]) || 0) + Math.round(delta * mult);
          // Niveaux de compte franchis en plus grace au bonus : +1 booster chacun (comme les workflows).
          if (f === 'XP') {
            const extra = levelForXp(fields.XP) - levelForXp((Number(before.XP) || 0) + delta);
            if (extra > 0) fields.BoosterCount = (Number('BoosterCount' in fields ? fields.BoosterCount : before.BoosterCount) || 0) + extra;
          }
        }
      } catch (e) { console.error(e); captureError(e, { hook: 'house-xp' }); }
    }
    if ('StardustCount' in fields && before) {
      const dustLedger = insights.ledgerFields(before, fields, ctx.source);
      if (dustLedger) fields = { ...fields, DustLedger: dustLedger };
    }
    const row = rawUpdate(name, id, fields);
    if (!('BoosterCount' in fields || 'StardustCount' in fields || 'Worms' in fields)) return row;
    try {
      // Compte test admin : hors des statistiques de l'economie (inflation, journal).
      if (!isTestUser(store, id)) {
        economy.record(store, ctx.source || 'inconnu', before, row);
        ledger.log(store, ctx, before, row);
      }
      if ('StardustCount' in fields) ctx.notices.push(...achievements.onBalance(store, row));
    } catch (e) { console.error(e); captureError(e, { hook: 'ledger' }); }
    return row;
  };
  // Historique de chaque exemplaire (cards.js) : creations, echanges, changements.
  cards.installHistory(store, captureError);
  // Evenements d'une action -> abonnes ; annonces du joueur dans la reponse.
  const observe = (path, body, response) => {
    const ctx = currentContext();
    try { events.applyEventBonus(store, path, ctx, response); } catch (e) { console.error(e); captureError(e, { hook: 'event-bonus' }); }
    try {
      const events = activity.eventsFrom(store, path, body, response);
      // Compte test admin : pas de points d'equipe.
      const subs = isTestUser(store, ctx.userId) ? SUBSCRIBERS.filter((m) => m !== teams) : SUBSCRIBERS;
      ctx.notices.push(...activity.dispatch(store, subs, events));
    } catch (e) { console.error(e); captureError(e, { hook: 'activity:' + path }); }
    // Premiere fois qu'une ressource est obtenue (discoveries.js).
    if (ctx.userId && response && response.status === 200 && response.json && typeof response.json === 'object' && !Array.isArray(response.json)) {
      try { const found = discoveries.check(store, ctx.userId); if (found) response.json.discoveries = found; } catch (e) { console.error(e); captureError(e, { hook: 'discoveries' }); }
      // Deblocages et adoptions des nouveaux comptes : meme cinematique (starter.js).
      try { const opened = starter.checkUnlocks(store, ctx.userId); if (opened) response.json.discoveries = [...(response.json.discoveries || []), ...opened]; } catch (e) { console.error(e); captureError(e, { hook: 'unlocks' }); }
      // Musee : mineraux et objets eus au moins une fois (museum.js).
      try { museum.note(store, ctx.userId); } catch (e) { console.error(e); captureError(e, { hook: 'museum' }); }
    }
    try { const won = lottery.winNotice(store, ctx.userId); if (won) ctx.notices.push(won); } catch (e) { console.error(e); captureError(e, { hook: 'lottery-notice' }); }
    const mine = ctx.notices.filter((n) => n && n.userId === ctx.userId);
    if (mine.length && response && response.json && typeof response.json === 'object' && !Array.isArray(response.json)) {
      response.json.notices = [...(response.json.notices || []), ...mine.map(({ kind, icon, label }) => ({ kind, icon, label }))];
    }
    ctx.notices = [];
  };

  return {
    has: (method, path) => routes.has(`${method} ${path}`),
    // Compte test admin retire des listes vues par les autres (pas pour un admin).
    scrub(json, body = {}, query = {}) {
      if (body.discordId || query.discordId) return json;
      try { return testaccount.scrub(store, json, body.userId || query.userId); } catch (e) { console.error(e); captureError(e, { hook: 'scrub' }); return json; }
    },
    // Authentification + limite de debit, avant toute execution. null = OK,
    // sinon { status, json, headers? } a renvoyer tel quel.
    gate({ token, ip, body = {}, query = {}, isWrite = false, rate = true }) {
      const denied = auth.authorize({ token, body, query });
      if (denied) return denied;
      const t = auth.verifyToken(token);
      // Compte supprime avec une session encore ouverte (GlitchTip #73-#75,
      // userId 12) : jeton refuse, le site deconnecte au lieu de faire
      // planter les workflows sur un utilisateur introuvable.
      if (t && t.u != null && t.u !== '' && !store.get('Users', Number(t.u))) return { status: 401, json: { error: 'auth_invalid' } };
      if (!rate) return null;
      return auth.rateLimit(store, t ? 'u:' + t.u : 'ip:' + (ip || '?'), isWrite);
    },
    // Avant chaque action d'un joueur (sous le verrou) : instantane de saison.
    beforeRequest(body = {}, query = {}, path = null) {
      const ctx = currentContext();
      ctx.source = path || 'requête';
      ctx.action = String(body.action || query.action || '');
      ctx.userId = Number(body.userId || query.userId) || 0;
      // Qui declenche : un admin (discordId) ou le joueur de la session.
      ctx.actor = body.discordId ? 'admin:' + body.discordId : ctx.userId ? 'joueur:' + ctx.userId : 'anonyme';
      ctx.detail = ledger.summarizeBody(body);
      ctx.notices = [];
      for (const m of [unique, rules, fishing, market, inflation, modeextras, modeperks, machine, seasonal, lottery, teams, modefun, vacation]) {
        try { m.beforeRequest({ store }); } catch (e) { console.error(e); captureError(e, { hook: 'beforeRequest' }); }
      }
      const userId = Number(body.userId || query.userId) || 0;
      if (userId) {
        try { seasons.ensureProgress(store, userId); } catch (e) { console.error(e); captureError(e, { hook: 'season' }); }
        try { daily.touch(store, userId); } catch (e) { console.error(e); captureError(e, { hook: 'touch' }); }
        try { timers.anchorEnergy(store, userId); } catch (e) { console.error(e); captureError(e, { hook: 'energy' }); }
      }
      // Gains poses avant l'action (tirage de la loterie, bonus de retour...) :
      // pas de bonus d'evenement dessus (events.applyEventBonus).
      ctx.balances = null;
    },
    // Regles verifiees avant un workflow : null = OK, sinon la reponse.
    beforeWorkflow(path, request) {
      // Joueur absent ou inconnu (session perdue cote site : userId null) :
      // refus propre au lieu d'un workflow qui plante sur la ligne Users 0
      // (GlitchTip #173 / #174, quests). Seulement quand le corps nomme un
      // userId et qu'aucun admin n'agit.
      const b = request && request.body;
      if (b && typeof b === 'object' && 'userId' in b && !b.discordId) {
        const uid = Number(b.userId) || 0;
        if (!uid) return { status: 401, json: { error: 'auth_required' } };
        if (!store.get('Users', uid)) return { status: 404, json: { error: 'unknown_user' } };
      }
      // Connexion Discord sans code OAuth (robot, page de retour ouverte a la
      // main) : refus propre avant l'appel a Discord, au lieu d'un 500
      // (2026-12-08).
      if (path === 'discord-login' && !String((b && b.code) || '').trim()) return { status: 400, json: { error: 'invalid_code' } };
      for (const m of [testaccount, secrets, forbidden, rewards, collectionV2, features, starter, ripen, digdepth, modeperks, pity, balance, comfort, rules, levels, expedition2, market, modefun, pets]) {
        try {
          const denied = m.beforeWorkflow({ store, path, request });
          if (denied) { market.restoreHidden(store, request); return denied; }
        } catch (e) { console.error(e); captureError(e, { hook: 'beforeWorkflow' }); }
      }
      return null;
    },
    // Remet en place les exemplaires assures si le workflow a echoue.
    restore(request) { try { market.restoreHidden(store, request); } catch (e) { console.error(e); captureError(e, { hook: 'restore' }); } },
    // Fin de la requete : le journal n'attribue plus rien a cette source.
    endRequest() { Object.assign(currentContext(), { source: null, action: null, userId: 0, actor: null, detail: null, notices: [], balances: null }); },
    // A appeler sous le verrou.
    run(method, path, { body = {}, query = {} } = {}) {
      // Fonctionnalite fermee dans le mode en cours (features.js) : ecriture refusee.
      const closed = features.gate(store, method, path, body);
      if (closed) return closed;
      if (method === 'POST') { const iso = testaccount.denied(store, path, body) || starter.gate(store, method, path, body); if (iso) return iso; }
      // Ecritures de l'equipe : journal avec annulation (audit.js).
      const response = audit.wrap(store, path, body, () => routes.get(`${method} ${path}`)({ store, body, query }));
      // Bonus apres une route native (2026-11-16 : talents et ameliorations du jardin, de l'archeologie, de la cuisine).
      if (method === 'POST' && response && response.status === 200 && response.json && typeof response.json === 'object') {
        for (const m of MODULES) {
          if (!m.afterNative) continue;
          try { m.afterNative({ store, path, request: { body, query }, response }); } catch (e) { console.error(e); captureError(e, { hook: 'native:' + path }); }
        }
      }
      if (method === 'POST') observe(path, body, response);
      if (response && response.status === 200 && response.json && typeof response.json === 'object' && !Array.isArray(response.json)) {
        try { const off = features.closedInfo(store, path); if (off) response.json.featureClosed = off; } catch (e) { captureError(e, { hook: 'featureClosed' }); }
      }
      discord.attachPending(response);
      return response;
    },
    // Bonus appliques apres un workflow (sous le verrou).
    afterWorkflow(path, request, response) {
      // Exemplaires assures remis en place avant tout le reste (market.js).
      try { market.restoreHidden(store, request); } catch (e) { console.error(e); captureError(e, { hook: 'restore' }); }
      for (const m of MODULES) {
        if (!m.afterWorkflow) continue;
        try { m.afterWorkflow({ store, path, request, response }); } catch (e) { console.error(e); captureError(e, { hook: path }); }
      }
      observe(path, request.body || {}, response);
      discord.attachPending(response);
    },
    async start() {
      // Photo et nom Discord relus en arriere-plan (discord-profile.js).
      discordProfile.startRefresh({ store, withLock, captureError, workflowsDir });
      // Planificateur de l'admin (admin-v2.js) : une passe par minute, avant les notifications push
      // (qui s'arretent la si les cles VAPID manquent).
      const plan = async () => { try { await withLock(() => adminV2.tick(store)); } catch (e) { console.error(e); captureError(e, { job: 'planner' }); } };
      setInterval(plan, 60 * 1000).unref();
      setTimeout(plan, 8000).unref();
      // Heritage des comptes supprimes hors de Tout voir (legacy.js) : une passe par heure.
      const heritage = async () => { try { await withLock(() => legacy.sweep(store)); } catch (e) { console.error(e); captureError(e, { job: 'legacy' }); } };
      setInterval(heritage, 3600 * 1000).unref();
      setTimeout(heritage, 20000).unref();
      // Distributeurs de l'enclos (dino.js) : repas servis meme sans visite, toutes les 10 min.
      const feeders = async () => { try { await withLock(() => dino.feederSweep(store)); } catch (e) { console.error(e); captureError(e, { job: 'dino-feeder' }); } };
      setInterval(feeders, 600 * 1000).unref();
      setTimeout(feeders, 30000).unref();
      if (!(await push.init({ store }))) return;
      // Planificateur des notifications : une passe par minute.
      const tick = async () => {
        try {
          const jobs = await withLock(() => push.collect({ store }));
          if (!jobs.length) return;
          const expired = await push.send(jobs);
          if (expired.length) await withLock(() => expired.forEach((id) => store.delete('PushSubscriptions', id)));
        } catch (e) { console.error(e); captureError(e, { job: 'push' }); }
      };
      setInterval(tick, 60 * 1000).unref();
      setTimeout(tick, 5000).unref();
    }
  };
}

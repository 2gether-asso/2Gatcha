// API 2Gatcha.
//
// Chaque action du jeu est une route /webhook/<chemin> : un workflow
// (api/workflows/*.json, execute par runtime.js) ou une fonctionnalite native
// (src/native). Le site ne connait que l'URL de base (js/config.js,
// apiBaseUrl). Les executions sont serialisees : une seule action a la fois
// modifie les donnees, ce qui empeche les doubles depenses (deux clics
// rapides lisant le meme solde).

import http from 'node:http';
import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { Store } from './store.js';
import { WorkflowRunner } from './runtime.js';
import { createAdmin, writeSave } from './admin.js';
import { createJsonBackups } from './json-backup.js';
import { recordRequest, provide } from './metrics.js';
import { open as openLive, stats as liveStats } from './live.js';
import { setting } from './native/settings.js';
import { AzureBackup, startBackupSchedule } from './backup.js';
import { initMonitoring, captureError, flushMonitoring } from './monitoring.js';
import { createNative } from './native/index.js';
import { requestContext, freshContext } from './native/context.js';
import { isInvalidGrant, verifyToken } from './native/auth.js';
import { webhookUrl, discordFetch } from './native/discord.js';

// Suivi des erreurs (GlitchTip) le plus tot possible.
await initMonitoring(config.monitoring);
process.on('uncaughtException', async (err) => {
  console.error(err);
  captureError(err, { kind: 'uncaughtException' });
  await flushMonitoring();
  process.exit(1);
});
process.on('unhandledRejection', (err) => {
  console.error(err);
  captureError(err instanceof Error ? err : new Error(String(err)), { kind: 'unhandledRejection' });
});

const store = new Store(config.dbPath);
// Code OAuth Discord deja utilise : cas normal (voir auth.js), pas une erreur a suivre.
// Webhook : la meme adresse que les annonces natives (Admin > Discord, sinon DISCORD_WEBHOOK_URL).
const runner = new WorkflowRunner({ store, overrides: { ...config.overrides, get discordWebhookUrl() { return webhookUrl(store); } }, fetchImpl: (url, options) => discordFetch(url, options, store), onError: (err, ctx) => { if (!isInvalidGrant(err && err.message)) captureError(err, ctx); } });

// --------------------------------------------------------------- workflows
function loadWorkflows(dir) {
  const routes = new Map();
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json'))) {
    const wf = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    const hook = wf.nodes.find((n) => n.type === 'n8n-nodes-base.webhook');
    if (!hook) continue;
    const method = (hook.parameters.httpMethod || 'GET').toUpperCase();
    routes.set(`${method} ${hook.parameters.path}`, { wf, file: f });
  }
  return routes;
}
const routes = loadWorkflows(config.workflowsDir);

// --------------------------------------------------------------- verrou
// File d'attente globale : une execution a la fois. Les appels HTTP externes
// (Discord) relachent le verrou le temps de la requete.
class Mutex {
  constructor() { this.locked = false; this.waiters = []; }
  acquire() {
    if (!this.locked) { this.locked = true; return Promise.resolve(); }
    return new Promise((resolve) => this.waiters.push(resolve));
  }
  release() {
    const next = this.waiters.shift();
    if (next) next();
    else this.locked = false;
  }
}
const mutex = new Mutex();
// Chaque operation sous verrou a son propre contexte (source du journal de
// l'economie), conserve meme quand le verrou est relache pendant un appel
// externe (voir native/context.js).
async function withLock(fn) {
  await mutex.acquire();
  try { return await requestContext.run(freshContext(), fn); } finally { mutex.release(); }
}
// Appel externe (Discord) : relache le verrou pendant l'attente reseau, avec
// un delai maximal pour qu'un Discord lent ne bloque jamais l'API.
const unlocked = async (fn) => {
  mutex.release();
  try { return await fn(); } finally { await mutex.acquire(); }
};

// --------------------------------------------------------------- HTTP
function corsHeaders(req) {
  const origin = req.headers.origin;
  const allowAll = config.allowedOrigins.includes('*');
  const allowed = allowAll ? '*' : (origin && config.allowedOrigins.includes(origin) ? origin : config.allowedOrigins[0]);
  return {
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-File-Name',
    'Access-Control-Max-Age': '86400',
    ...(allowAll ? {} : { Vary: 'Origin' })
  };
}

// Compression gzip (2026-10-15) des reponses texte de plus de 1 Ko (JSON de
// l'API, HTML/CSS/JS du site) quand le navigateur l'accepte. Les images,
// deja compressees, partent telles quelles.
const COMPRESSIBLE = /^(application\/json|text\/|application\/javascript|image\/svg)/;
function send(res, req, status, headers, body) {
  const type = String(headers['Content-Type'] || '');
  const size = body ? (typeof body === 'string' ? Buffer.byteLength(body) : body.length) : 0;
  if (size > 1024 && COMPRESSIBLE.test(type) && !headers['Content-Encoding'] && /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''))) {
    try {
      body = zlib.gzipSync(body, { level: 6 });
      headers = { ...headers, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' };
    } catch (e) { /* envoi non compresse */ }
  }
  res.writeHead(status, { ...corsHeaders(req), ...headers });
  res.end(body);
}

function sendJson(res, req, status, obj, headers = {}) {
  send(res, req, status, { 'Content-Type': 'application/json; charset=utf-8', ...headers }, JSON.stringify(obj ?? null));
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 15 * 1024 * 1024) throw Object.assign(new Error('payload_too_large'), { status: 413 });
    chunks.push(c);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  try { return JSON.parse(raw); } catch (e) { return {}; }
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };

// Fichiers jamais servis, meme presents dans le dossier du site monte :
// outils de test qui contournent la connexion Discord (dev-login), et
// fichiers caches (.git, .env...).
// (DEV_LOGIN=1 les autorise, sur un serveur de test uniquement.)
const BLOCKED_SITE_FILES = new Set(['dev-login.html', 'js/dev-login.js']);

function send404(req, res, root) {
  const notFound = path.join(root, '404.html');
  if (!fs.existsSync(notFound)) return false;
  send(res, req, 404, { 'Content-Type': MIME['.html'] }, fs.readFileSync(notFound));
  return true;
}

function serveStatic(req, res, pathname) {
  if (!config.siteDir) return false;
  const root = path.resolve(config.siteDir);
  let rel;
  try { rel = decodeURIComponent(pathname); } catch (e) { return false; }
  let file = path.resolve(root, '.' + rel);
  if (file !== root && !file.startsWith(root + path.sep)) return false;
  const relPath = path.relative(root, file).split(path.sep).join('/');
  if ((BLOCKED_SITE_FILES.has(relPath) && !config.devLogin) || relPath.split('/').some((seg) => seg.startsWith('.'))) return send404(req, res, root);
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  // Le site servi par l'API parle a l'API elle-meme : apiBaseUrl est reecrit
  // a la volee en "/webhook/" (le fichier du depot garde l'adresse publique,
  // utilisee par le site heberge sur GitHub Pages).
  if (path.relative(root, file).split(path.sep).join('/') === 'js/config.js' && fs.existsSync(file)) {
    const js = fs.readFileSync(file, 'utf8').replace(/apiBaseUrl:\s*"[^"]*"/, `apiBaseUrl: "${config.siteApiBase}"`);
    send(res, req, 200, { 'Content-Type': MIME['.js'], 'Cache-Control': 'no-cache' }, js);
    return true;
  }
  if (!fs.existsSync(file)) return send404(req, res, root);
  const ext = path.extname(file).toLowerCase();
  const entry = staticEntry(file);
  // Images : 1 h (elles changent rarement), puis revalidation par ETag.
  const maxAge = ext === '.html' ? null : /^image\//.test(MIME[ext] || '') && ext !== '.svg' ? 3600 : 300;
  const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': maxAge == null ? 'no-cache' : `public, max-age=${maxAge}`, ETag: entry.etag };
  // Deja en cache chez le navigateur et inchange : 304 sans corps.
  if (String(req.headers['if-none-match'] || '').split(/\s*,\s*/).includes(entry.etag)) {
    res.writeHead(304, { ...corsHeaders(req), ETag: entry.etag, 'Cache-Control': headers['Cache-Control'] });
    res.end();
    return true;
  }
  if (entry.gz && /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''))) {
    send(res, req, 200, { ...headers, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' }, entry.gz);
  } else {
    send(res, req, 200, headers, entry.raw);
  }
  return true;
}

// Cache memoire des fichiers du site (2026-10-18) : lus et compresses une
// seule fois tant qu'ils ne changent pas sur le disque (avant : relecture et
// gzip synchrone a chaque requete, ~20 ms de blocage pour style.css), avec
// un ETag pour repondre 304 aux navigateurs qui ont deja le fichier.
const STATIC_CACHE = new Map();
const STATIC_CACHE_MAX_BYTES = 64 * 1024 * 1024;
let staticCacheBytes = 0;
function staticEntry(file) {
  const st = fs.statSync(file);
  const hit = STATIC_CACHE.get(file);
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit;
  let raw = fs.readFileSync(file);
  const type = MIME[path.extname(file).toLowerCase()] || '';
  // CSS : commentaires et indentation retires a l'envoi (-24 % compresse
  // pour style.css) ; le fichier du depot reste commente.
  if (type.startsWith('text/css')) {
    raw = Buffer.from(raw.toString('utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\n\s+/g, '\n').replace(/\n{2,}/g, '\n'));
  }
  let gz = null;
  if (raw.length > 1024 && COMPRESSIBLE.test(type)) {
    try { gz = zlib.gzipSync(raw, { level: 9 }); } catch (e) { gz = null; }
  }
  const entry = { mtimeMs: st.mtimeMs, size: st.size, raw, gz, etag: `W/"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"` };
  if (hit) staticCacheBytes -= hit.raw.length + (hit.gz ? hit.gz.length : 0);
  const cost = raw.length + (gz ? gz.length : 0);
  if (staticCacheBytes + cost > STATIC_CACHE_MAX_BYTES) { STATIC_CACHE.clear(); staticCacheBytes = 0; }
  STATIC_CACHE.set(file, entry);
  staticCacheBytes += cost;
  return entry;
}

// Images des cartes : servies directement depuis la base (remplace le
// ancien workflow get-image).
// ?size=thumb : la vignette si elle existe (grilles), sinon l'image entiere.
function serveImage(req, res, url) {
  const id = url.searchParams.get('id');
  const thumb = url.searchParams.get('size') === 'thumb' ? store.getThumb(id) : null;
  const att = thumb || store.getAttachment(id);
  if (!att) return sendJson(res, req, 404, { error: 'not_found' });
  send(res, req, 200, { 'Content-Type': att.mime || 'application/octet-stream', 'Cache-Control': 'public, max-age=31536000, immutable' }, Buffer.from(att.data));
}

// Sauvegardes automatiques (si AZURE_BACKUP_SAS_URL est configure).
let backups = null;
if (config.backup.sasUrl) {
  const backup = new AzureBackup({ sasUrl: config.backup.sasUrl, prefix: config.backup.prefix });
  backups = { backup, ...startBackupSchedule({ store, backup, hours: config.backup.hours, retentionDays: config.backup.retentionDays }) };
}

// Fonctionnalites natives (api/src/native) : routes ecrites directement en
// JS, bonus appliques apres certains workflows, notifications push.
const native = createNative({ store, withLock, captureError, workflowsDir: config.workflowsDir });
native.start();

// Execute un workflow sous le verrou et renvoie sa reponse HTTP. hookPath :
// chemin du webhook, pour les bonus natifs appliques apres coup.
async function runWorkflow(route, request, hookPath) {
  return withLock(async () => {
    native.beforeRequest(request.body, request.query, hookPath);
    // Regles natives verifiees AVANT le workflow (taxe d'echange, prix de l'os...).
    const blocked = hookPath ? native.beforeWorkflow(hookPath, request) : null;
    if (blocked) { native.endRequest(); return blocked; }
    let resp;
    try {
      const { responded, done } = runner.run(route.wf, request, { unlocked });
      resp = await responded;
      // L'execution continue apres la reponse (ex. quetes du jour mises a
      // jour apres l'ouverture d'un booster) : on la laisse finir avant de
      // passer a la requete suivante.
      done.then(() => {}, () => {});
      await done;
    } catch (e) {
      // Exemplaires assures mis de cote (market.js) : toujours remis en place.
      native.restore(request);
      native.endRequest();
      throw e;
    }
    if (hookPath) native.afterWorkflow(hookPath, request, resp);
    native.endRequest();
    return resp;
  });
}

const READ_ACTIONS = new Set(['status', 'list', 'get']);

// Route native : meme verrou que les workflows.
async function runNative(method, hookPath, body, query) {
  return withLock(() => {
    native.beforeRequest(body, query, hookPath);
    try { return native.run(method, hookPath, { body, query }); } finally { native.endRequest(); }
  });
}

// Jeton "Authorization: Bearer ..." et adresse du client (derriere un reverse
// proxy : premiere adresse de X-Forwarded-For).
function bearer(req) {
  return String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim() || null;
}
function clientIp(req) {
  return String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '';
}
// Gestes continus (2026-10-26) : le grattage de l'archeologie envoie un paquet
// de points toutes les ~1,5 s ; compte dans la limite des lectures (plus large)
// pour ne pas bloquer un joueur en train de gratter.
const GESTURE_ROUTES = new Set(['archeo:scrape', 'archeo:clean']);
const isWriteRequest = (method, body, path = '') => method !== 'GET' && !READ_ACTIONS.has(body && body.action) && !GESTURE_ROUTES.has(`${path}:${body && body.action}`);
function sendGate(res, req, denied) {
  sendJson(res, req, denied.status, denied.json, denied.headers || {});
}

// --------------------------------------------------------------- batch
// POST /webhook/batch { calls: [{ path, method, query, body }] } : plusieurs
// LECTURES en une seule requete HTTP (pastilles du menu, en-tete...). Chaque
// appel donne exactement la meme reponse qu'en individuel. Ecritures
// refusees : GET, ou POST dont l'action est une lecture.
// 64 (2026-10-29, 24 avant) : tout le gabarit + la page en un seul lot.
const BATCH_MAX = 64;
async function handleBatch(req, res, url) {
  const { calls } = await readBody(req);
  if (!Array.isArray(calls) || !calls.length || calls.length > BATCH_MAX) return sendJson(res, req, 400, { error: 'invalid_batch' });
  const token = bearer(req);
  // Le lot compte pour une seule lecture dans la limite de debit.
  const limited = native.gate({ token, ip: clientIp(req), isWrite: false });
  if (limited) return sendGate(res, req, limited);
  const results = [];
  for (const c of calls) {
    await new Promise(setImmediate); // ne gele pas l'API pendant le lot (voir batch-write)
    const method = String(c && c.method || 'GET').toUpperCase();
    const hookPath = String(c && c.path || '').replace(/^\/+|\/+$/g, '');
    const route = routes.get(`${method} ${hookPath}`);
    const isNative = native.has(method, hookPath);
    const body = c && c.body && typeof c.body === 'object' ? c.body : {};
    if (!route && !isNative) { results.push({ status: 404, json: { error: 'not_found' } }); continue; }
    if (method !== 'GET' && !READ_ACTIONS.has(body.action)) { results.push({ status: 400, json: { error: 'read_only' } }); continue; }
    // Image (binaire, servie en direct par serveImage) : en lot, l'ancien
    // workflow Grist partait sur le reseau en tenant le verrou (2026-12-08).
    if (hookPath === 'image') { results.push({ status: 400, json: { error: 'not_batchable' } }); continue; }
    const query = c.query && typeof c.query === 'object' ? Object.fromEntries(Object.entries(c.query).map(([k, v]) => [k, String(v)])) : {};
    const denied = native.gate({ token, body, query, rate: false });
    if (denied) { results.push({ status: denied.status, json: denied.json }); continue; }
    // Une lecture qui plante ne fait plus echouer tout le lot (le front
    // relancait alors chaque lecture une par une) ; elle part dans GlitchTip.
    // native.scrub comme en individuel (compte test retire des listes).
    try {
      if (isNative) { const r = await runNative(method, hookPath, body, query); results.push({ status: r.status, json: native.scrub(r.json, body, query) }); continue; }
      const resp = await runWorkflow(route, { headers: req.headers, params: {}, query, body, webhookUrl: `${url.origin}/webhook/${hookPath}`, executionMode: 'production' }, hookPath);
      results.push({ status: resp.status, json: resp.raw ? null : native.scrub(resp.json, body, query) });
    } catch (e) {
      console.error(e);
      captureError(e, { hook: 'batch:' + hookPath });
      results.push({ status: 500, json: { error: 'internal_error' } });
    }
  }
  return sendJson(res, req, 200, { results });
}

// --------------------------------------------------------------- batch-write
// POST /webhook/batch-write { path, calls: [body, ...] } (2026-10-18) :
// plusieurs ECRITURES du meme type en une seule requete HTTP (recyclage et
// sacrifice intelligents, fusions et restaurations rapides en lot), au lieu
// d'un appel par carte espace d'une seconde.
// Seulement les chemins de BATCH_WRITE_PATHS ; chaque appel passe les memes
// controles (identite du joueur, regles natives) et donne la meme reponse
// qu'en individuel ; le lot compte pour une seule ecriture dans la limite de
// debit. Un echec n'arrete pas le lot (chaque resultat a son statut).
// 2026-10-29 : + rangement au coffre, souhaits, annulation d'echanges, vitrine.
// 2026-10-31 : + fouille (« Tout fouiller », seulement l'action dig). Limite
// portee de 50 a 2000 : « tout decrafter » tient en une requete (16 ms par
// decraft a la taille de la prod), le site decoupe seul au-dela.
// 2026-12-07 (avis #134) : + ouverture de boosters en lot (open-pack), au plus
// 100 par requete : 60 boosters et plus ne butent plus sur la limite de debit.
const BATCH_WRITE_PATHS = new Set(['disenchant', 'altar-sacrifice', 'craft', 'foil-upgrade', 'card-quality-repair', 'personal-vault', 'wishlist', 'trade', 'showcase', 'dig', 'open-pack']);
const BATCH_WRITE_ACTIONS = { dig: new Set(['dig']) };
const BATCH_WRITE_MAX = 2000;
const BATCH_WRITE_CAP = { 'open-pack': 100 };
async function handleBatchWrite(req, res, url) {
  const { path: rawPath, calls } = await readBody(req);
  const hookPath = String(rawPath || '').replace(/^\/+|\/+$/g, '');
  if (!BATCH_WRITE_PATHS.has(hookPath) || !Array.isArray(calls) || !calls.length || calls.length > (BATCH_WRITE_CAP[hookPath] || BATCH_WRITE_MAX)) return sendJson(res, req, 400, { error: 'invalid_batch' });
  const token = bearer(req);
  const limited = native.gate({ token, ip: clientIp(req), body: calls[0] && typeof calls[0] === 'object' ? calls[0] : {}, isWrite: true });
  if (limited) return sendGate(res, req, limited);
  const isNative = native.has('POST', hookPath);
  const route = isNative ? null : routes.get(`POST ${hookPath}`);
  if (!isNative && !route) return sendJson(res, req, 404, { error: 'not_found' });
  const results = [];
  for (const c of calls) {
    // Rend la main entre deux appels : sans cela, le lot gele l'API pour tous
    // les joueurs jusqu'a sa fin (les appels ne font pas d'attente reelle).
    await new Promise(setImmediate);
    const body = c && typeof c === 'object' ? c : {};
    if (BATCH_WRITE_ACTIONS[hookPath] && !BATCH_WRITE_ACTIONS[hookPath].has(body.action)) { results.push({ status: 400, json: { error: 'invalid_batch' } }); continue; }
    const denied = native.gate({ token, body, query: {}, rate: false });
    if (denied) { results.push({ status: denied.status, json: denied.json }); continue; }
    try {
      if (isNative) { results.push(await runNative('POST', hookPath, body, {})); continue; }
      const resp = await runWorkflow(route, { headers: req.headers, params: {}, query: {}, body, webhookUrl: `${url.origin}/webhook/${hookPath}`, executionMode: 'production' }, hookPath);
      results.push({ status: resp.status, json: resp.raw ? null : resp.json });
    } catch (e) {
      captureError(e, { hook: 'batch-write:' + hookPath });
      results.push({ status: 500, json: { error: 'internal_error' } });
    }
  }
  return sendJson(res, req, 200, { results });
}

// Page d'admin de la base : ses modifications sont journalisees comme telles.
const adminLock = (fn) => withLock(() => { Object.assign(requestContext.getStore(), { source: 'admin-db', actor: 'Page admin de la base' }); return fn(); });
// Apres l'import d'une sauvegarde : le conteneur redemarre (restart: unless-stopped) et
// repart de zero (caches des modules, colonnes manquantes). Le verrou reste pris jusque-la.
// Sauvegardes JSON planifiees (json-backup.js) et mesures pour Admin > Sante (metrics.js).
const jsonBackups = createJsonBackups({ store, dbPath: config.dbPath, withLock, writeSave, days: () => setting(store, 'JsonBackupDays'), keep: () => setting(store, 'JsonBackupKeep') });
provide('backups', () => (backups ? { enabled: true, last: backups.status.lastBackup, lastError: backups.status.lastError } : { enabled: false }));
provide('jsonBackups', () => ({ last: jsonBackups.status.last, lastError: jsonBackups.status.lastError, files: jsonBackups.list().slice(0, 4) }));
provide('live', liveStats);
provide('database', () => ({ sizeMb: Math.round((fs.statSync(config.dbPath).size / 1048576) * 10) / 10 }));
const restartAfterImport = () => { setTimeout(() => process.exit(0), 300); return new Promise(() => {}); };
const handleAdmin = createAdmin({ store, withLock: adminLock, token: config.adminToken, sendJson, corsHeaders, dbPath: config.dbPath, restart: restartAfterImport, backups, jsonBackups, workflowsDir: config.workflowsDir });

const server = http.createServer(async (req, res) => {
  const started = Date.now();
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/webhook/') && url.pathname !== '/webhook/live') res.on('finish', () => recordRequest(url.pathname.slice(9), Date.now() - started, res.statusCode));
  try {
    if (req.method === 'OPTIONS') return send(res, req, 204, {}, '');
    if (url.pathname.startsWith('/admin/api/')) return await handleAdmin(req, res, url);
    if (url.pathname === '/health') return sendJson(res, req, 200, { ok: true, workflows: routes.size, tables: store.stats(), backups: backups ? { enabled: true, lastBackupAt: backups.status.lastBackup?.at || null, lastError: backups.status.lastError } : { enabled: false } });

    if (url.pathname === '/webhook/batch-write' && req.method === 'POST') {
      await handleBatchWrite(req, res, url);
      if (process.env.LOG_REQUESTS !== '0') console.log(`POST /webhook/batch-write ${Date.now() - started}ms`);
      return;
    }
    if (url.pathname === '/webhook/batch' && req.method === 'POST') {
      await handleBatch(req, res, url);
      if (process.env.LOG_REQUESTS !== '0') console.log(`POST /webhook/batch ${Date.now() - started}ms`);
      return;
    }

    // Mises a jour en direct (live.js) : jeton de session dans l'adresse (EventSource n'envoie pas d'en-tete).
    if (url.pathname === '/webhook/live' && req.method === 'GET') {
      const t = verifyToken(url.searchParams.get('token'));
      const userId = t ? Number(t.u) : process.env.AUTH_MODE === 'off' ? Number(url.searchParams.get('userId')) || 0 : 0;
      if (!userId) return sendJson(res, req, 401, { error: 'auth_required' });
      return openLive(req, res, userId, corsHeaders(req));
    }
    const m = url.pathname.match(/^\/webhook\/(.+?)\/?$/);
    if (m) {
      const hookPath = m[1];
      if (req.method === 'GET' && hookPath === 'image') return serveImage(req, res, url);
      const isNativeRoute = native.has(req.method, hookPath);
      const route = isNativeRoute ? null : routes.get(`${req.method} ${hookPath}`);
      if (!isNativeRoute && !route) return sendJson(res, req, 404, { code: 404, message: `The requested webhook "${req.method} ${hookPath}" is not registered.` });
      const body = req.method === 'POST' ? await readBody(req) : {};
      const query = Object.fromEntries(url.searchParams);
      const denied = native.gate({ token: bearer(req), ip: clientIp(req), body, query, isWrite: isWriteRequest(req.method, body, hookPath) });
      if (denied) {
        sendGate(res, req, denied);
        if (process.env.LOG_REQUESTS !== '0') console.log(`${req.method} /webhook/${hookPath} ${denied.status} (${denied.json.error})`);
        return;
      }
      if (isNativeRoute) {
        const resp = await runNative(req.method, hookPath, body, query);
        sendJson(res, req, resp.status, native.scrub(resp.json, body, query));
        if (process.env.LOG_REQUESTS !== '0') console.log(`${req.method} /webhook/${hookPath} ${resp.status} ${Date.now() - started}ms (natif)`);
        return;
      }
      const request = {
        headers: req.headers,
        params: {},
        query,
        body,
        webhookUrl: `${url.origin}${url.pathname}`,
        executionMode: 'production'
      };
      const response = await runWorkflow(route, request, hookPath);
      if (response.raw) send(res, req, response.status, response.headers || {}, response.raw);
      else sendJson(res, req, response.status, native.scrub(response.json, body, query), response.headers || {});
      if (process.env.LOG_REQUESTS !== '0') console.log(`${req.method} /webhook/${hookPath} ${response.status} ${Date.now() - started}ms`);
      return;
    }

    if ((req.method === 'GET' || req.method === 'HEAD') && serveStatic(req, res, url.pathname)) return;
    sendJson(res, req, 404, { error: 'not_found' });
  } catch (err) {
    // Client parti avant la fin de la requete (body incomplet) : ni panne ni bug.
    if (err && (err.code === 'ECONNRESET' || err.message === 'aborted') && req.destroyed) {
      if (!res.headersSent && !res.destroyed) res.destroy();
      return;
    }
    console.error(err);
    const status = err.status || err.httpCode || 500;
    // Les 4xx sont des erreurs de saisie (colonne inconnue...), pas des pannes.
    if (status >= 500) captureError(err, { method: req.method, path: req.url && req.url.split('?')[0] });
    if (!res.headersSent) sendJson(res, req, status, { error: err.message });
  }
});

server.listen(config.port, () => {
  const tables = store.stats();
  console.log(`2Gatcha API sur le port ${config.port} - ${routes.size} workflows, ${Object.keys(tables).length} tables (${config.dbPath})`);
  if (!Object.keys(tables).length) console.warn('Base vide : restaure une sauvegarde (npm run restore, voir README).');
});

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { server.close(); process.exit(0); });

export { server, store, routes };

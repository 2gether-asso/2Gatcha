// Petite couche d'acces a l'API 2Gatcha (routes /webhook/<chemin>). Toutes les reponses sont du JSON.
const API = {
  base() {
    return window.APP_CONFIG.apiBaseUrl.replace(/\/$/, "");
  },

  url(name, query) {
    const path = window.APP_CONFIG.endpoints[name];
    const qs = query ? "?" + new URLSearchParams(query).toString() : "";
    return this.base() + path + qs;
  },

  // API injoignable (2026-10-02) : un vrai echec reseau ("Failed to fetch",
  // pas une erreur HTTP renvoyee par un workflow) declenche une verification
  // rapide ; si le serveur ne repond toujours pas, le joueur bascule sur la
  // page de maintenance, qui le ramene automatiquement des que l'API revient -
  // plutot qu'une page a moitie cassee couverte de toasts d'erreur.
  _offlineCheck: null,
  async _fetch(url, opts) {
    try {
      return await fetch(url, opts);
    } catch (e) {
      if (e instanceof TypeError) this._handleOffline();
      throw e;
    }
  },
  _handleOffline() {
    if (location.pathname.endsWith("maintenance.html") || document.body.hasAttribute("data-no-maintenance") || this._offlineCheck) return;
    // Appareil hors ligne (2026-10-20) : le serveur n'y est pour rien ; la
    // page (servie par le cache de sw.js) reste consultable, avec la pastille
    // "Hors ligne" de shell-extras.js.
    if (navigator.onLine === false) return;
    this._offlineCheck = (async () => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 6000);
      try {
        await fetch(this.url("siteBanner", { _ts: Date.now() }), { cache: "no-store", signal: ctrl.signal });
        return; // le serveur repond : simple echec ponctuel, on reste ici
      } catch (e) {
        try { sessionStorage.setItem("2gatcha_offline_return", location.pathname.split("/").pop() + location.search); } catch (_) {}
        location.replace("maintenance.html?offline=1");
      } finally {
        clearTimeout(timer);
        this._offlineCheck = null;
      }
    })();
  },

  // --- lectures partagees (refonte 2026-10-04) ----------------------------
  // Une meme LECTURE (GET, ou POST dont l'action est status/list/get) lancee
  // plusieurs fois en meme temps par differents bouts de la page (en-tete,
  // pastilles du menu, page elle-meme) ne part qu'une fois, et son resultat
  // reste valable quelques secondes. Toute ECRITURE vide ce cache : on ne
  // relit jamais un solde perime apres une action.
  // + lectures de l'admin (simulateur, codes, "Tout voir"...) : prises pour
  // des ecritures, elles vidaient tout le cache de la page a chaque appel.
  // (La route /batch du serveur, elle, n'accepte que status/list/get.)
  READ_ACTIONS: ["status", "list", "get", "config", "stats", "overrides", "adminList", "catalog", "codes", "redemptions", "preview", "tables", "rows", "row"],
  MEMO_MS: 5000,
  _memo: new Map(),
  _stable(v) {
    if (Array.isArray(v)) return "[" + v.map((x) => this._stable(x)).join(",") + "]";
    if (v && typeof v === "object") return "{" + Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => JSON.stringify(k) + ":" + this._stable(v[k])).join(",") + "}";
    return JSON.stringify(v === undefined ? null : v);
  },
  _readKey(method, name, payload) {
    return method + " " + name + " " + this._stable(payload || {});
  },
  _isRead(method, body) {
    return method === "GET" || this.READ_ACTIONS.includes(body && body.action);
  },
  _shared(key, fn) {
    const hit = this._memo.get(key);
    if (hit && (hit.pending || Date.now() - hit.ts < this.MEMO_MS)) return hit.promise;
    const entry = { pending: true, ts: Date.now(), promise: null };
    entry.promise = fn().then((data) => {
      entry.pending = false;
      entry.ts = Date.now();
      return data;
    }, (err) => {
      if (this._memo.get(key) === entry) this._memo.delete(key);
      throw err;
    });
    this._memo.set(key, entry);
    return entry.promise;
  },
  // names (optionnel) : n'oublie que les lectures de ces endpoints.
  invalidate(names) {
    if (!names) { this._memo.clear(); return; }
    for (const key of [...this._memo.keys()]) {
      if (names.includes(key.split(" ")[1])) this._memo.delete(key);
    }
  },

  // Plusieurs lectures en UNE requete HTTP (route /webhook/batch de l'API).
  // calls : [{ name, query } | { name, body }]. Chaque resultat alimente le
  // cache ci-dessus : les appels individuels identiques faits ensuite par la
  // page repondent instantanement. Lot en echec : appels individuels.
  // = BATCH_MAX de api/src/server.js : au-dela, plusieurs lots en parallele.
  // Serveur pas encore a jour (limite 24, refus 400) : on redescend a 24.
  BATCH_MAX: 64,
  async batch(calls) {
    if (calls.length > this.BATCH_MAX) {
      const parts = [];
      for (let i = 0; i < calls.length; i += this.BATCH_MAX) parts.push(this.batch(calls.slice(i, i + this.BATCH_MAX)));
      return (await Promise.all(parts)).flat();
    }
    const list = calls.map((c) => {
      const method = c.body ? "POST" : "GET";
      return { ...c, method, key: this._readKey(method, c.name, method === "GET" ? c.query : c.body) };
    });
    const individual = (c) => (c.method === "GET" ? this.get(c.name, c.query) : this.post(c.name, c.body));
    // Promesse de chaque lecture, gardee ici et non relue dans le cache : une
    // ecriture lancee pendant le lot (API.invalidate) videait le cache et
    // toutes les lectures repartaient une par une (70 requetes sur ouverture.html).
    const own = new Map();
    const todo = list.filter((c) => {
      const hit = this._memo.get(c.key);
      if (hit && (hit.pending || Date.now() - hit.ts < this.MEMO_MS)) { own.set(c.key, hit.promise); return false; }
      return true;
    });
    if (todo.length) {
      // Entrees "en cours" posees tout de suite : un appel individuel lance
      // pendant le batch attend son resultat au lieu de repartir.
      const resolvers = new Map();
      todo.forEach((c) => {
        let resolve, reject;
        const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
        promise.catch(() => {});
        const entry = { pending: true, ts: Date.now(), promise };
        this._memo.set(c.key, entry);
        own.set(c.key, promise);
        resolvers.set(c.key, { entry, resolve, reject });
      });
      try {
        const res = await this._fetch(this.base() + "/batch", {
          method: "POST",
          headers: this._headers({ "Content-Type": "application/json" }),
          body: JSON.stringify({ calls: todo.map((c) => ({ path: window.APP_CONFIG.endpoints[c.name].replace(/^\//, ""), method: c.method, query: c.query, body: c.body })) })
        });
        if (res.status === 400 && todo.length > 24) throw Object.assign(new Error("batch_too_big"), { tooBig: true });
        if (res.status === 429) {
          this._onRejected(res, await res.json().catch(() => ({})));
          // Trop de requetes : surtout ne pas relancer chaque lecture une par
          // une (20 a 30 appels de plus, tous refuses a leur tour).
          throw Object.assign(new Error("rate_limited"), { rateLimited: true });
        }
        if (!res.ok) { this._report(res.status, "batch", {}); throw new Error("batch_failed"); }
        const { results } = await res.json();
        todo.forEach((c, i) => {
          const r = results[i] || { status: 500, json: {} };
          const { entry, resolve, reject } = resolvers.get(c.key);
          entry.pending = false;
          entry.ts = Date.now();
          if (r.status >= 200 && r.status < 300) {
            if (r.json && Array.isArray(r.json.discoveries) && r.json.discoveries.length && typeof DiscoveryFx !== "undefined") DiscoveryFx.show(r.json.discoveries);
            resolve(r.json);
          } else {
            if (r.status === 401) this._onRejected({ status: 401 }, r.json || {});
            this._report(r.status, c.name, r.json || {});
            const err = new Error((r.json && r.json.error) || `Erreur API (${c.name}): ${r.status}`);
            err.code = r.json && r.json.error;
            err.data = r.json;
            if (this._memo.get(c.key) === entry) this._memo.delete(c.key);
            reject(err);
          }
        });
      } catch (e) {
        if (e.rateLimited) {
          todo.forEach((c) => {
            const { entry, reject } = resolvers.get(c.key);
            if (this._memo.get(c.key) === entry) this._memo.delete(c.key);
            reject(Object.assign(new Error("rate_limited"), { code: "rate_limited" }));
          });
          return Promise.all(list.map(() => null));
        }
        if (e.tooBig) {
          // Relance en lots de 24 : ils posent leurs entrees dans le cache
          // avant leur premier await, on s'y raccroche.
          this.BATCH_MAX = 24;
          todo.forEach((c) => { const { entry } = resolvers.get(c.key); if (this._memo.get(c.key) === entry) this._memo.delete(c.key); });
          this.batch(todo.map(({ name, query, body }) => (body ? { name, body } : { name, query })));
          todo.forEach((c) => {
            const { resolve, reject } = resolvers.get(c.key);
            const hit = this._memo.get(c.key);
            (hit ? hit.promise : individual(c)).then(resolve, reject);
          });
          return Promise.all(list.map((c) => own.get(c.key).catch(() => null)));
        }
        // Repli : chaque lecture repart en individuel.
        todo.forEach((c) => {
          const { entry, resolve, reject } = resolvers.get(c.key);
          if (this._memo.get(c.key) === entry) this._memo.delete(c.key);
          individual(c).then(resolve, reject);
        });
      }
    }
    return Promise.all(list.map((c) => own.get(c.key).catch(() => null)));
  },

  async post(name, body) {
    if (this._isRead("POST", body)) return this._shared(this._readKey("POST", name, body), () => this._readRetry(name, () => this._post(name, body)));
    this.invalidate();
    try {
      let data;
      try {
        data = await this._post(name, body);
      } catch (e) {
        // Exemplaire en edition limitee qui disparaitrait (api/src/native/editions.js).
        if (e.code !== "edition_copy" || (body && body.confirmEdition) || typeof Confirm === "undefined") throw e;
        if (!(await this._confirmEditionLoss(e.data || {}))) { const k = new Error("edition_kept"); k.code = "edition_kept"; throw k; }
        data = await this._post(name, { ...(body || {}), confirmEdition: true });
      }
      // Bonus d'un week-end evenement (api/src/native/events.js) : annonce.
      // Ecritures en lot : bonus cumules sur tout le paquet.
      const bonus = data && data.eventBonus ? data.eventBonus : data && Array.isArray(data.results) ? this._sumEventBonus(data.results) : null;
      if (bonus) this._toastEventBonus(bonus);
      if (data && data.discordPending) this._discordImages(data.discordPending, body);
      return data;
    } finally {
      // Une ecriture peut avoir change n'importe quelle lecture faite pendant
      // qu'elle tournait.
      this.invalidate();
    }
  },

  // Annonces Discord en attente de leur image (api/src/native/discord.js) : dessinees
  // par le studio de partage. En cas d'echec, le serveur les envoie en texte.
  _discordImages(list, body) {
    const owner = { userId: body && body.userId, discordId: body && body.discordId };
    LazyJs.load("js/lazy/share-studio.js").then(async () => {
      for (const a of list) await this._post("discordImage", { ...owner, id: a.id, image: await ShareStudio.announceImage(a) });
    }).catch((e) => {
      // Annonce deja partie en texte (delai depasse, 410) : normal, rien a signaler (GlitchTip #83).
      if (/announce_expired/.test(String((e && (e.code || e.message)) || e))) return;
      // Diagnostic (2026-11-02) : la raison part dans GlitchTip ; l'annonce partira en texte.
      if (typeof Monitor !== "undefined") Monitor.capture(new Error("Annonce Discord : image non créée (" + ((e && e.message) || e) + ")"), { endpoint: "discordImage", browser: navigator.userAgent.slice(0, 120) });
    });
  },

  _sumEventBonus(results) {
    const out = { dust: 0, worms: 0, finishes: 0, label: "" };
    results.forEach((r) => { const b = r && r.json && r.json.eventBonus; if (!b) return; out.dust += b.dust || 0; out.worms += b.worms || 0; out.finishes += b.finishes || 0; out.label = b.label || out.label; });
    return out.dust || out.worms || out.finishes ? out : null;
  },
  _toastEventBonus(b) {
    if (typeof Toast === "undefined") return;
    const parts = [];
    if (b.dust) parts.push(`+${b.dust} poussières`);
    if (b.worms) parts.push(`+${b.worms} vers`);
    if (b.finishes) parts.push(`${b.finishes} finition${b.finishes > 1 ? "s" : ""} améliorée${b.finishes > 1 ? "s" : ""}`);
    if (parts.length) Toast.success(`&#127881; ${String(b.label || "Événement").replace(/[<>&"]/g, "")} : ${parts.join(", ")} en bonus !`);
  },

  // Confirmation de la perte d'exemplaires en edition limitee.
  _confirmEditionLoss(data) {
    const copies = data.copies || [];
    const esc = typeof escHtml === "function" ? escHtml : (s) => String(s);
    const list = copies.map((c) => `<li>${c.icon} <strong>${esc(c.cardName)}</strong> ${c.serialNumber != null ? "#" + String(c.serialNumber).padStart(3, "0") : ""} · édition <strong>${esc(c.label)}</strong></li>`).join("");
    const kept = data.carried && typeof EDITIONS !== "undefined" && EDITIONS[data.carried] ? `<br>Le nouvel exemplaire garde l'édition <strong>${EDITIONS[data.carried].label}</strong>, mais pas les autres.` : "";
    return Confirm.show(`${copies.length > 1 ? "Ces exemplaires sont" : "Cet exemplaire est"} en <strong>édition limitée</strong> et ${copies.length > 1 ? "vont" : "va"} disparaître :<ul style="text-align:left">${list}</ul>${kept}Tu es sûr ?`, { title: "Édition limitée", confirmText: "Oui, je sacrifie", dangerous: true });
  },

  // En-tetes communs : jeton signe du joueur connecte (voir api/src/native/auth.js).
  _headers(extra) {
    const h = { ...(extra || {}) };
    const token = typeof Session !== "undefined" ? Session.token : null;
    if (token) h.Authorization = "Bearer " + token;
    return h;
  },

  // Panne cote serveur (5xx) : signalee dans GlitchTip depuis le navigateur
  // aussi (le serveur ne voit pas un proxy ou un conteneur tombe).
  _report(status, name, data) {
    if (status < 500 || typeof Monitor === "undefined") return;
    Monitor.capture(new Error(`API ${name} : ${status}${data && data.error ? " (" + data.error + ")" : ""}`), { endpoint: name, status, code: data && data.error });
  },

  // Reponse refusee : session invalide (on deconnecte et on propose de se
  // reconnecter) ou trop de requetes (message, une fois par minute ; muet
  // quand l'appelant gere lui-meme la pause : _quietRate, ouverture en lot).
  _onRejected(res, data) {
    if (res.status === 401 && typeof Session !== "undefined" && Session.isLoggedIn()) {
      Session.clear();
      if (!/index\.html$|\/$/.test(location.pathname) || !location.search.includes("relogin")) location.replace("index.html?relogin=1");
    } else if (res.status === 429 && !this._quietRate && typeof Toast !== "undefined" && Date.now() - (this._lastRateToast || 0) > 60000) {
      this._lastRateToast = Date.now();
      Toast.miss(`Doucement ! Trop d'actions d'affilée : réessaie dans ${data.retryAfter || 60} s.`);
    }
  },

  async _post(name, body) {
    if (typeof TopLoadingBar !== "undefined") TopLoadingBar.start();
    try {
      const res = await this._fetch(this.url(name), {
        method: "POST",
        headers: this._headers({ "Content-Type": "application/json" }),
        body: JSON.stringify(body || {})
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        this._onRejected(res, data);
        this._report(res.status, name, data);
        const err = new Error((data.error === "feature_disabled" && data.message) || data.error || `Erreur API (${name}): ${res.status}`);
        err.code = data.error;
        err.data = data;
        // "Deja recupere" (bouton reste affiche apres une recuperation
        // ailleurs, double clic...) : pas une vraie erreur pour le joueur.
        if (this.BENIGN_ERRORS[data.error]) this._lastBenign = { code: data.error, at: Date.now() };
        // Refus de rythme (2026-12-07, GlitchTip #139 #170 #172) : trop vite,
        // rien de casse. Le toast de la page devient une information (ou
        // disparait si la limite de debit vient deja d'etre annoncee).
        else if (res.status === 429 || this.PACE_ERRORS.has(data.error)) this._lastPace = { code: data.error, at: Date.now(), toasted: res.status === 429 && Date.now() - (this._lastRateToast || 0) < 1500 };
        // Refus attendu sur un ecran en retard (compagnon parti en mission,
        // limite deja atteinte, recolte deja faite...) : le toast qui suit est
        // une information, rien a remonter, et la page se recharge (api:stale).
        else if (this.STALE_ERRORS.has(data.error)) {
          this._lastStale = { code: data.error, name, at: Date.now() };
          setTimeout(() => window.dispatchEvent(new CustomEvent("api:stale", { detail: { name, code: data.error, data } })), 0);
        }
        throw err;
      }
      this._announce(data);
      // Carte obtenue qui etait souhaitee : retiree de la liste (shell-extras.js).
      if (typeof WishlistSync !== "undefined") { try { WishlistSync.fromResponse(name, body, data); } catch (e) { /* sans consequence */ } }
      // Une recuperation a eu lieu : les pages peuvent rafraichir leurs boutons.
      if (body && /claim|redeem/.test(String(body.action || ""))) window.dispatchEvent(new CustomEvent("api:claimed", { detail: { name, body } }));
      return data;
    } finally {
      if (typeof TopLoadingBar !== "undefined") TopLoadingBar.stop();
    }
  },

  // Refus attendus (2026-11-29) : rien de casse, l'ecran etait en retard.
  STALE_ERRORS: new Set([
    "pet_on_mission", "pet_cooldown", "daily_limit", "weekly_cap", "already_walked", "nobody_to_walk", "place_closed",
    "dog_max_time", "cat_max_time", "bunny_max_time", "mole_max_time", "rat_max_time", "dog_tired",
    "nothing_ready", "no_free_plot", "nothing_to_fertilize", "nothing_to_clean", "nothing_to_collect", "nothing_to_feed",
    "tile_already_dug", "egg_not_ready", "already_running", "already_done", "already_owned", "no_expedition", "trade_not_pending", "offer_no_longer_available",
    // 2026-12-07 (GlitchTip #119 #133 #135 #127 #158) : carte plus maudite, compagnon parti, partenaire pris, carte deja au soleil, nid plein.
    "not_cursed", "pet_away", "duo_unavailable", "already_sunbathing", "max_eggs",
    // 2026-12-09 : salle des machines V2 (geste deja fait, panne deja reparee, machine deja construite).
    "already_tended", "already_repaired", "already_built",
    // 2027-01-02 (GlitchTip #222 #226) : roue deja tournee ailleurs, partie deja finie (double clic).
    "already_spun", "no_run"
  ]),
  PACE_ERRORS: new Set(["rate_limited", "slow_down"]),
  BENIGN_ERRORS: { nothing_to_claim: "Rien à récupérer : c'est déjà fait.", already_claimed: "Déjà récupéré.", already_rerolled: "Déjà fait aujourd'hui.", goal_not_reached: "L'objectif n'est pas encore atteint." },

  // Annonces renvoyees par l'API apres une action (defi accompli, succes
  // secret, objectif commun atteint...) : un toast chacune.
  _announce(data) {
    if (!data || typeof Toast === "undefined") return;
    // Exclusivites Hard / Chaos a l'ouverture (modex.js : amulette, booster a l'envers, mutation).
    if (Array.isArray(data.modeXNotes)) data.modeXNotes.slice(0, 4).forEach((n, i) => setTimeout(() => Toast.info(`${n.icon} ${escHtml(n.text)}`), 1200 + i * 900));
    // Bonus personnels appliques apres coup (heure de chance, de, talents...).
    if (Array.isArray(data.bonuses) && data.bonuses.length) {
      const pos = data.bonuses.filter((b) => b.dust > 0);
      const neg = data.bonuses.filter((b) => b.dust < 0);
      if (pos.length) Toast.success(`&#10024; Bonus : ${pos.map((b) => `${b.label} +${b.dust}`).join(" · ")}`);
      if (neg.length) Toast.info(`${neg.map((b) => `${b.label} ${b.dust}`).join(" · ")} &#10024;`);
    }
    if (Array.isArray(data.discoveries) && data.discoveries.length && typeof DiscoveryFx !== "undefined") DiscoveryFx.show(data.discoveries);
    if (data.repairSurcharge) Toast.info(`&#129520; Restauration répétée cette semaine : +${data.repairSurcharge} poussières.`);
    if (!Array.isArray(data.notices)) return;
    // Seulement les annonces du serveur (label) ; celles d'un jeu (text, machine
    // a sous de la salle interdite) sont affichees par sa page.
    data.notices.filter((n) => n && n.label).forEach((n, i) => setTimeout(() => {
      Toast.success(`${n.icon || "&#11088;"} ${n.label}`);
      if (n.kind === "achievement" && typeof confetti === "function") confetti({ particleCount: 70, spread: 80, origin: { y: 0.3 } });
    }, 400 + i * 900));
    if (typeof loadNavBadges === "function") setTimeout(() => loadNavBadges(), 600);
  },

  get(name, query) {
    return this._shared(this._readKey("GET", name, query), () => this._readRetry(name, () => this._get(name, query)));
  },

  // Lecture coupee par le reseau (« Failed to fetch », 2026-11-15 : Admin >
  // Economie, blocs Mode de jeu et Fonctionnalites par mode) : une lecture est
  // sans effet, on la relance une fois. Si elle echoue encore, GlitchTip
  // l'apprend (une fois par route et par page), avec la route en tag.
  _netReported: {},
  async _readRetry(name, fn) {
    try { return await fn(); } catch (e) {
      if (!(e instanceof TypeError) || (typeof navigator !== "undefined" && navigator.onLine === false)) throw e;
      await new Promise((r) => setTimeout(r, 700));
      try { return await fn(); } catch (e2) {
        // Page de maintenance : le serveur est arrete expres, rien a signaler (GlitchTip #91).
        // Page quittee ou en arriere-plan (Firefox coupe les requetes en cours
        // et renvoie « NetworkError », GlitchTip #112) : rien a signaler non plus.
        const leaving = API._leaving || (typeof document !== "undefined" && document.visibilityState === "hidden");
        if (e2 instanceof TypeError && !leaving && !this._netReported[name] && typeof Monitor !== "undefined" && !location.pathname.endsWith("maintenance.html")) {
          this._netReported[name] = true;
          Monitor.capture(new Error(`Lecture ${name} coupée : ${e2.message}`), { endpoint: name, via: "network", page: location.pathname.split("/").pop() + location.hash });
        }
        throw e2;
      }
    }
  },

  async _get(name, query) {
    // "_ts" force une URL differente a chaque appel : evite qu'un cache
    // (navigateur ou CDN devant l'API) ne reserve indefiniment une vieille
    // reponse pour des endpoints dont la valeur change (stock de boosters...).
    if (typeof TopLoadingBar !== "undefined") TopLoadingBar.start();
    try {
      const bustedQuery = { ...(query || {}), _ts: Date.now() };
      const res = await this._fetch(this.url(name, bustedQuery), { cache: "no-store", headers: this._headers() });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        this._onRejected(res, data);
        this._report(res.status, name, data);
        const err = new Error((data.error === "feature_disabled" && data.message) || data.error || `Erreur API (${name}): ${res.status}`);
        err.code = data.error;
        err.data = data;
        throw err;
      }
      // Premiere ressource obtenue (discoveries.js) : peut arriver sur une lecture.
      if (data && Array.isArray(data.discoveries) && data.discoveries.length && typeof DiscoveryFx !== "undefined") DiscoveryFx.show(data.discoveries);
      return data;
    } finally {
      if (typeof TopLoadingBar !== "undefined") TopLoadingBar.stop();
    }
  },

  // Petit cache navigateur (sessionStorage, par onglet) pour les donnees qui
  // changent rarement (catalogue de cartes, liste des joueurs) : evite de
  // refaire l'aller-retour a chaque changement de page.
  _cacheGet(key, ttlMs) {
    try {
      const cached = JSON.parse(sessionStorage.getItem(key) || "null");
      if (cached && Date.now() - cached.ts < ttlMs) return cached.data;
    } catch (e) {}
    return null;
  },

  _cacheSet(key, data) {
    try { sessionStorage.setItem(key, JSON.stringify({ ts: Date.now(), data })); } catch (e) {}
  },

  discordLoginUrl() {
    const params = new URLSearchParams({
      client_id: window.APP_CONFIG.discordClientId,
      redirect_uri: window.APP_CONFIG.discordRedirectUri,
      response_type: "code",
      scope: window.APP_CONFIG.discordScope
    });
    return "https://discord.com/api/oauth2/authorize?" + params.toString();
  },

  discordLogin(code) {
    return this.post("discordLogin", { code });
  },

  updatePseudo(userId, pseudo) {
    return this.post("updatePseudo", { userId, pseudo });
  },

  async listUsers() {
    const cached = this._cacheGet("2gatcha_cache_users", 60 * 1000);
    if (cached) return cached;
    const data = await this.get("users");
    this._cacheSet("2gatcha_cache_users", data);
    return data;
  },

  async getCards() {
    const cached = this._cacheGet("2gatcha_cache_cards", 5 * 60 * 1000);
    if (cached) return cached;
    const data = await this.get("cards");
    this._cacheSet("2gatcha_cache_cards", data);
    return data;
  },

  async getExtensions() {
    const cached = this._cacheGet("2gatcha_cache_extensions", 5 * 60 * 1000);
    if (cached) return cached;
    const data = await this.get("extensions");
    this._cacheSet("2gatcha_cache_extensions", data);
    return data;
  },

  openPack(userId, extensionId, mystery = false, opts = {}) {
    return this.post("openPack", { ...(mystery ? { userId, mystery: true } : { userId, extensionId }), ...(opts.bet ? { bet: true } : {}), ...(opts.edge ? { edge: true } : {}) });
  },

  // Annonce Discord automatique (Mythique/Legendaire/Epique) - appelee par
  // le front une fois le reveal termine, jamais par le backend au tirage
  // (voir opening.js onAllRevealed).
  notifyReveal(userId, batchIds) {
    return this.post("notifyReveal", { userId, batchIds, action: "auto" });
  },

  // pullId (optionnel) : exemplaire precis a decrafter.
  disenchantCard(userId, cardId, finish, quality, pullId) {
    return this.post("disenchant", { userId, cardId, finish, quality, pullId });
  },

  craftCard(userId, cardId) {
    return this.post("craft", { userId, cardId });
  },

  getCollection(userId) {
    return this.get("collection", { userId });
  },

  imageUrl(imageId) {
    if (!imageId) return null;
    return this.url("image", { id: imageId });
  },
  // Vignette (grilles) : l'image entiere si l'admin n'a pas encore fait la vignette.
  thumbUrl(imageId) {
    if (!imageId) return null;
    return this.url("image", { id: imageId, size: "thumb" });
  },

  getBoosterStatus(userId) {
    return this.get("boosterStatus", { userId });
  },

  redeemCode(userId, code) {
    return this.post("redeemCode", { userId, code });
  },

  adminCreateCode(discordId, params) {
    return this.post("adminCodes", { discordId, action: "create", ...params });
  },

  adminListCodes(discordId) {
    return this.post("adminCodes", { discordId, action: "list" });
  },

  adminRevokeCode(discordId, code) {
    return this.post("adminCodes", { discordId, action: "revoke", code });
  },

  adminGetStats(discordId) {
    return this.post("adminCodes", { discordId, action: "stats" });
  },

  adminResetV1(discordId, confirm, targetPseudo) {
    return this.post("adminReset", { discordId, confirm, targetPseudo });
  },

  getSiteBanner() {
    return this.get("siteBanner");
  },

  getUnlockConfig() {
    return this.get("unlockConfig");
  },

  getDailyWheelStatus(userId) {
    return this.post("dailyWheel", { userId, action: "status" });
  },

  spinDailyWheel(userId, useKey) {
    return this.post("dailyWheel", { userId, action: "spin", useKey: !!useKey });
  },

  // pullIds : les 3 exemplaires EXACTS poses dans les slots de l'autel.
  altarSacrifice(userId, pullIds) {
    return this.post("altarSacrifice", { userId, pullIds });
  },

  getAchievements(userId) {
    return this.get("achievements", { userId });
  },

  getPullLog(userId) {
    return this.get("pullLog", { userId });
  },

  createTrade(userId, toPseudo, offeredCardId, offeredPullId, requestedCardId) {
    return this.post("trade", { userId, action: "create", toPseudo, offeredCardId, offeredPullId, requestedCardId });
  },

  counterTrade(userId, originalTradeId, offeredCardId, offeredPullId, requestedCardId) {
    return this.post("trade", { userId, action: "counter", originalTradeId, offeredCardId, offeredPullId, requestedCardId });
  },

  listTrades(userId) {
    return this.post("trade", { userId, action: "list" });
  },

  respondTrade(userId, tradeId, accept, requestedPullId) {
    return this.post("trade", { userId, action: "respond", tradeId, accept, requestedPullId });
  },

  cancelTrade(userId, tradeId) {
    return this.post("trade", { userId, action: "cancel", tradeId });
  },

  adminGetConfig(discordId) {
    return this.post("adminConfig", { discordId, action: "get" });
  },

  adminSetConfig(discordId, params) {
    return this.post("adminConfig", { discordId, action: "set", ...params });
  },

  adminUpdateRarity(discordId, rarityId, params) {
    return this.post("adminConfig", { discordId, action: "updateRarity", rarityId, ...params });
  },

  adminUpdateFinish(discordId, finishId, params) {
    return this.post("adminConfig", { discordId, action: "updateFinish", finishId, ...params });
  },

  adminUpdateQuality(discordId, qualityId, params) {
    return this.post("adminConfig", { discordId, action: "updateQuality", qualityId, ...params });
  },

  adminCreateExtension(discordId, params) {
    return this.post("adminExtensions", { discordId, action: "create", ...params });
  },

  adminUpdateExtension(discordId, params) {
    return this.post("adminExtensions", { discordId, action: "update", ...params });
  },

  getLeaderboard() {
    return this.get("leaderboard");
  },

  getRecentPulls() {
    return this.get("recentPulls");
  },

  getPublicProfile(pseudo) {
    return this.get("publicProfile", { pseudo });
  },

  listWishlist(userId) {
    return this.post("wishlist", { userId, action: "list" });
  },

  addToWishlist(userId, cardId) {
    return this.post("wishlist", { userId, action: "add", cardId });
  },

  removeFromWishlist(userId, cardId) {
    return this.post("wishlist", { userId, action: "remove", cardId });
  },

  listShowcase(userId) {
    return this.post("showcase", { userId, action: "list" });
  },

  addToShowcase(userId, cardId) {
    return this.post("showcase", { userId, action: "add", cardId });
  },

  removeFromShowcase(userId, cardId) {
    return this.post("showcase", { userId, action: "remove", cardId });
  },

  // selection (optionnelle) : { pullIds, keepPullId } - voir FusionPicker.
  foilUpgrade(userId, cardId, fromFinish, selection) {
    return this.post("foilUpgrade", { userId, cardId, fromFinish, ...(selection || {}) });
  },

  repairCardQuality(userId, cardId, fromQuality, selection) {
    return this.post("cardQualityRepair", { userId, cardId, fromQuality, ...(selection || {}) });
  },

  unlockSecret(userId) {
    return this.post("unlockSecret", { userId });
  },

  getQuestStatus(userId) {
    return this.post("quests", { userId, action: "status" });
  },
  claimQuestReward(userId) {
    return this.post("quests", { userId, action: "claim" });
  },

  getWeeklyQuestStatus(userId) {
    return this.post("weeklyQuests", { userId, action: "status" });
  },
  claimWeeklyQuestReward(userId) {
    return this.post("weeklyQuests", { userId, action: "claim" });
  },

  listBadges(userId) {
    return this.post("badges", { userId, action: "list" });
  },
  buyBadge(userId, badgeKey) {
    return this.post("badges", { userId, action: "buy", badgeKey });
  },
  selectBadge(userId, badgeKey) {
    return this.post("badges", { userId, action: "select", badgeKey });
  },

  getEventCalendar() {
    return this.get("eventCalendar");
  },

  getBossStatus(userId) {
    return this.post("communityBoss", { userId, action: "status" });
  },

  // Coffre de guilde v2 (2026-10-18) : credits, depots multiples, prise au choix.
  guildChestV2(userId, action = "status", extra = {}) { return this.post("guildChest", { userId, action, ...extra }); },
  getGuildChestStatus(userId) {
    return this.post("guildChest", { userId, action: "status" });
  },
  depositGuildChest(userId, cardId, finish, quality) {
    return this.post("guildChest", { userId, action: "deposit", cardId, finish, quality });
  },
  // depositId + useKey : pioche AU CHOIX contre 1 clef secrete.
  drawGuildChest(userId, depositId) {
    return this.post("guildChest", depositId != null ? { userId, action: "draw", useKey: true, depositId } : { userId, action: "draw" });
  },

  listBlackMarket(userId) {
    return this.post("blackMarket", { userId, action: "list" });
  },
  buyBlackMarket(userId, offerId) {
    return this.post("blackMarket", { userId, action: "buy", offerId });
  },

  getDigStatus(userId) {
    return this.post("dig", { userId, action: "status" });
  },
  guessCard(userId, action, cardId) {
    return this.post("guessCard", { userId, action, cardId });
  },
  expedition(userId, action, extra) {
    return this.post("expedition", { userId, action, ...(extra || {}) });
  },
  dig(userId, tileIndex) {
    return this.post("dig", { userId, action: "dig", tileIndex });
  },
  digSetDepth(userId, depth) { return this.post("dig", { userId, action: "setDepth", depth }); },
  // Ecritures en lot (2026-10-18) : un seul appel HTTP pour plusieurs
  // decrafts / sacrifices / crafts. Renvoie les resultats dans l'ordre
  // ({ status, json }). Tout part en une requete, sauf au-dela de
  // BATCH_WRITE_MAX (= api/src/server.js) ; onChunk(fait, total) apres chaque requete.
  // Serveur pas encore a jour (limite 50, refus 400) : on redescend a 50.
  // Chemin inconnu du serveur (lot refuse : invalid_batch) : un appel par
  // corps, memes resultats ({ status, json }).
  BATCH_WRITE_MAX: 2000,
  async batchWrite(path, bodies, { onChunk, shouldStop } = {}) {
    const out = [];
    const name = Object.keys(window.APP_CONFIG.endpoints).find((k) => window.APP_CONFIG.endpoints[k] === "/" + path);
    for (let i = 0; i < bodies.length;) {
      if (shouldStop && shouldStop()) break;
      const part = bodies.slice(i, i + this.BATCH_WRITE_MAX);
      try {
        const res = await this.post("batchWrite", { path, calls: part });
        out.push(...(res.results || []));
        this._announceBatch(res.results || [], name, part[0]);
      } catch (e) {
        if (e.code !== "invalid_batch") throw e;
        if (part.length > 50) { this.BATCH_WRITE_MAX = 50; continue; }
        if (!name) throw e;
        for (const body of part) {
          if (shouldStop && shouldStop()) break;
          try { out.push({ status: 200, json: await this.post(name, body) }); }
          catch (err) { out.push({ status: err.status || 400, json: { ...(err.data || {}), error: err.code || "error" } }); }
          if (onChunk) onChunk(out.length, bodies.length);
        }
        i += part.length;
        continue;
      }
      i += part.length;
      if (onChunk) onChunk(out.length, bodies.length);
    }
    return out;
  },
  // Ce que _post fait pour un appel seul, sur tout le lot : bonus cumules par
  // libelle, decouvertes et annonces sans doublon, souhaits obtenus retires.
  _announceBatch(results, name, body) {
    const done = results.map((r) => r && r.json).filter((j) => j && typeof j === "object" && !j.error);
    if (!done.length) return;
    const bonuses = new Map(), discoveries = new Map(), notices = new Map();
    let repairSurcharge = 0;
    done.forEach((j) => {
      (Array.isArray(j.bonuses) ? j.bonuses : []).forEach((b) => bonuses.set(b.label, (bonuses.get(b.label) || 0) + (b.dust || 0)));
      (Array.isArray(j.discoveries) ? j.discoveries : []).forEach((d) => discoveries.set(d.key, d));
      (Array.isArray(j.notices) ? j.notices : []).forEach((n) => { if (n) notices.set(n.label || n.text, n); });
      repairSurcharge += Number(j.repairSurcharge) || 0;
    });
    this._announce({ bonuses: [...bonuses].map(([label, dust]) => ({ label, dust })), discoveries: [...discoveries.values()], notices: [...notices.values()], repairSurcharge });
    if (name && typeof WishlistSync !== "undefined") { try { WishlistSync.fromResponse(name, body, { results: done }); } catch (e) { /* sans consequence */ } }
  },
  minerals(userId, action = "status", extra = {}) { return this.post("minerals", { userId, action, ...extra }); },
  // Chenil (2026-10-02) : acheter un os contre des poussieres / lancer le chien.
  buyBone(userId) {
    return this.post("dig", { userId, action: "buyBone" });
  },
  useBone(userId) {
    return this.post("dig", { userId, action: "useBone" });
  },
  // Mode excite (2026-10-15) : beaucoup d'os d'un coup, plusieurs grilles creusees aussitot.
  dogFrenzy(userId) {
    return this.post("dig", { userId, action: "frenzy" });
  },

  getBingoStatus(userId) {
    return this.post("bingo", { userId, action: "status" });
  },
  claimBingo(userId) {
    return this.post("bingo", { userId, action: "claim" });
  },

  adminCreateBoss(discordId, params) {
    return this.post("communityBoss", { discordId, action: "adminCreate", ...params });
  },
  adminCreateMarketOffer(discordId, params) {
    return this.post("blackMarket", { discordId, action: "adminCreate", ...params });
  },
  adminSetBingoGrid(discordId, params) {
    return this.post("bingo", { discordId, action: "adminSetGrid", ...params });
  },
  adminGift(discordId, params) {
    return this.post("adminGift", { discordId, ...params });
  },

  getLevelRewardsStatus(userId) {
    return this.post("levelRewards", { userId, action: "status" });
  },
  claimLevelRewards(userId) {
    return this.post("levelRewards", { userId, action: "claim" });
  },
  adminListLevelRewards(discordId) {
    return this.post("levelRewards", { discordId, action: "adminList" });
  },
  adminSetLevelRewards(discordId, rows) {
    return this.post("levelRewards", { discordId, action: "adminSet", rows });
  },

  challenges(userId, action = "status", extra = {}) {
    return this.post("challenges", { userId, action, ...extra });
  },
  communityGoal(userId, action = "status") {
    return this.post("communityGoal", { userId, action });
  },
  themes(userId, action = "status", key) {
    return this.post("themes", { userId, action, key });
  },
  cosmetics(userId, action = "status", extra = {}) {
    return this.post("cosmetics", { userId, action, ...extra });
  },
  reroll(userId, kind, current) {
    return this.post("reroll", { userId, kind, current });
  },
  getEconomyRules(userId) {
    return this.get("economyRules", { userId });
  },
  getCardInfo(cardId, userId) {
    return this.get("cardInfo", userId ? { cardId, userId } : { cardId });
  },
  wishlistAlerts(userId) {
    return this.post("wishlistAlerts", { userId, action: "status" });
  },
  getProfileWall(profileId) {
    return this.get("profileWall", { profileId });
  },
  postProfileWall(userId, profileId, text) {
    return this.post("profileWall", { userId, action: "post", profileId, text });
  },
  deleteProfileWall(userId, messageId) {
    return this.post("profileWall", { userId, action: "delete", messageId });
  },
  dino(userId, action = "status", extra = {}) {
    return this.post("dino", { userId, action, ...extra });
  },
  garden(userId, action = "status", extra = {}) {
    return this.post("garden", { userId, action, ...extra });
  },
  visuals() { return this.get("visuals"); },
  adminVisuals(discordId, action = "list", extra = {}) { return this.post("adminVisuals", { discordId, action, ...extra }); },
  guildWorks(userId, action = "status", extra = {}) { return this.post("guildWorks", { userId, action, ...extra }); },
  prestige(userId, skill) {
    return this.post("prestige", { userId, skill });
  },
  // --- Progression longue, quotidien, marche (2026-10-07) -----------------
  talents(userId, action = "status", key) { return this.post("talents", { userId, action, key }); },
  mastery(userId, action = "status", extensionId) { return this.post("mastery", { userId, action, extensionId }); },
  constellations(userId, action = "status", key) { return this.post("constellations", { userId, action, key }); },
  cardPrestige(userId, pullIds) { return this.post("cardPrestige", { userId, pullIds }); },
  achievementTiers(userId, action = "status", key) { return this.post("achievementTiers", { userId, action, key }); },
  getServerFeed(since = 0) { return this.get("serverFeed", { since }); },
  dailyBox(userId, action = "status") { return this.post("dailyBox", { userId, action }); },
  dailyDice(userId, action = "status") { return this.post("dailyDice", { userId, action }); },
  welcomeBack(userId, action = "status") { return this.post("welcomeBack", { userId, action }); },
  evening(userId, action = "status") { return this.post("evening", { userId, action }); },
  getToday(userId) { return this.get("today", { userId }); },
  contracts(userId, action = "status", params = {}) { return this.post("contracts", { userId, action, ...params }); },
  auctions(userId, action = "list", params = {}) { return this.post("auctions", { userId, action, ...params }); },
  getExchangeRates() { return this.get("exchangeRates"); },
  insurance(userId, pullId, action) { return this.post("insurance", { userId, pullId, action }); },
  boosterShop(userId, action = "status") { return this.post("boosterShop", { userId, action }); },
  shop(userId, action = "status", key) { return this.post("shop", { userId, action, key }); },
  getWhatNow(userId) { return this.get("whatNow", { userId }); },
  getMyStats(userId) { return this.get("myStats", { userId }); },
  getPlayerCard(pseudo) { return this.get("playerCard", { pseudo }); },
  buyStreakFreeze(userId) { return this.post("loginStreak", { userId, action: "buyFreeze" }); },
  setPushPrefs(userId, prefs) { return this.post("push", { userId, action: "prefs", prefs }); },

  getFishingTournament(userId) {
    return this.get("fishingTournament", userId ? { userId } : {});
  },
  getSkillsLeaderboard() {
    return this.get("skillsLeaderboard");
  },
  uniqueCounter(userId, action, cardId) {
    return this.post("uniqueCounter", { userId, action, cardId });
  },
  personalVault(userId, action, pullId) {
    return this.post("personalVault", { userId, action, pullId });
  },
  getVaultStatus(userId) {
    return this.post("vault", { userId, action: "status" });
  },
  openVault(userId) {
    return this.post("vault", { userId, action: "open" });
  },

  // --- fonctionnalites natives (2026-10-04) ---
  getSetRewards(userId) {
    return this.post("setRewards", { userId, action: "status" });
  },
  claimSetReward(userId, extensionId) {
    return this.post("setRewards", { userId, action: "claim", extensionId });
  },
  // Pages d'album recompensees (Collection V2, 2026-11-07).
  albumPages(userId, action = "status", extensionId, page) {
    return this.post("albumPages", { userId, action, extensionId, page });
  },
  // Ordre de la vitrine (2026-11-07) : { showcase, ordered } ; sans
  // "ordered", le serveur est ancien (voir ShowcaseKit.reorder).
  orderShowcase(userId, cardIds) {
    return this.post("showcase", { userId, action: "order", cardIds });
  },
  getSetCompletions(pseudo) {
    return this.get("setCompletions", { pseudo });
  },
  getTradeMatches(userId) {
    return this.post("tradeMatches", { userId, action: "list" });
  },
  getLoginStreak(userId) {
    return this.post("loginStreak", { userId, action: "status" });
  },
  claimLoginStreak(userId) {
    return this.post("loginStreak", { userId, action: "claim" });
  },
  getEventStatus() {
    return this.get("eventStatus");
  },
  adminGetEvent(discordId) {
    return this.post("adminEvent", { discordId, action: "get" });
  },
  adminSetEvent(discordId, params) {
    return this.post("adminEvent", { discordId, action: "set", ...params });
  },
  bossAttack(userId, pullIds) {
    return this.post("bossAttack", { userId, pullIds });
  },
  getBossLeaderboard(userId) {
    return this.get("bossLeaderboard", { userId });
  },
  adminGetEconomy(discordId) {
    return this.post("adminEconomy", { discordId, action: "get" });
  },
  // Simulateur d'ouverture (admins) : pur calcul, rien n'est ajoute ni consomme.
  adminSimulate(discordId, action, params = {}) {
    return this.post("adminSimulate", { discordId, action, ...params });
  },
  getPushConfig() {
    return this.get("pushConfig");
  },
  adminGetSettings(discordId) {
    return this.post("adminSettings", { discordId, action: "get" });
  },
  adminSetSettings(discordId, values) {
    return this.post("adminSettings", { discordId, action: "set", values });
  },
  adminResetSetting(discordId, key) {
    return this.post("adminSettings", { discordId, action: "reset", key });
  },
  getSeason(userId) {
    return this.post("season", { userId, action: "status" });
  },
  claimSeason(userId) {
    return this.post("season", { userId, action: "claim" });
  },
  adminGetSeason(discordId) {
    return this.post("adminSeason", { discordId, action: "get" });
  },
  adminSetSeasonCard(discordId, season, cardId) {
    return this.post("adminSeason", { discordId, action: "setCard", season, cardId });
  },
  fishing(userId, action, count, bait, zone, pick) {
    return this.post("fishing", { userId, action, count, bait: !!bait, zone: zone || "shore", ...(pick != null ? { pick } : {}) });
  },
  aquarium(userId, action = "status") { return this.post("aquarium", { userId, action }); },
  fishingStatusWithCat(userId) { return this.post("fishing", { userId, action: "status", settleCat: true }); },
  catFeed(userId, count = 1) { return this.post("cat", { userId, action: "feed", count }); },
  upgrades(userId, action = "status", key) { return this.post("upgrades", { userId, action, key }); },
  finishReroll(userId, pullId, action = "status") { return this.post("finishReroll", { userId, pullId, action }); },
  claimSeasonChest(userId) { return this.post("season", { userId, action: "claimChest" }); },
  adminModeFeatures(discordId, action = "status", matrix) { return this.post("adminModeFeatures", { discordId, action, matrix }); },
  machineRoom(userId, action = "status", mode, event) { return this.post("machineRoom", { userId, action, mode, event }); },
  // Salle des machines V2 (2026-12-09) : gestes, pannes, compresseur, moteur, plans, compagnon.
  machineDaily(userId, action, params = {}) { return this.post("machineRoom", { userId, action, ...params }); },
  adminModeSchedule(discordId, action = "status", params = {}) { return this.post("adminModeSchedule", { discordId, action, ...params }); },
  hardLeaderboard(userId) { return this.get("hardLeaderboard", { userId }); },
  seasonal(userId, action = "status") { return this.post("seasonal", { userId, action }); },
  phantom(userId) { return this.get("phantom", { userId }); },
  lottery(userId, action = "status", count) { return this.post("lottery", { userId, action, count }); },
  wanted(userId, action = "status") { return this.post("wanted", { userId, action }); },
  hallOfFame() { return this.get("hallOfFame"); },
  teams(userId) { return this.post("teams", { userId, action: "status" }); },
  duoExpedition(userId, action = "status", params = {}) { return this.post("duoExpedition", { userId, action, ...params }); },
  decraftUndo(userId, action = "list", id) { return this.post("decraftUndo", { userId, action, id }); },
  weeklyGoal(userId, action = "status") { return this.post("weeklyGoal", { userId, action }); },
  modeRules() { return this.get("modeRules"); },
  vacation(userId, action = "status", params = {}) { return this.post("vacation", { userId, action, ...params }); },
  modeExtra(userId, action = "status", params = {}) { return this.post("modeExtra", { userId, action, ...params }); },
  baitExchange(userId, action = "status", params = {}) { return this.post("baitExchange", { userId, action, ...params }); },
  advent(userId, action = "status", params = {}) { return this.post("advent", { userId, action, ...params }); },
  modeX(userId, action = "status", params = {}) { return this.post("modeX", { userId, action, ...params }); },
  coolPlus(userId, action = "status", params = {}) { return this.post("coolPlus", { userId, action, ...params }); },
  hardPlus(userId, action = "status", params = {}) { return this.post("hardPlus", { userId, action, ...params }); },
  draft(userId, action = "status", params = {}) { return this.post("draft", { userId, action, ...params }); },
  skyTree(userId, action = "status", key) { return this.post("skyTree", { userId, action, key }); },
  pets(userId, action = "status", pet) { return this.post("pets", { userId, action, pet }); },
  archeo(userId, action = "status", extra = {}) { return this.post("archeo", { userId, action, ...extra }); },
  // Promenade des compagnons et cuisine du village (2026-10-30).
  walk(userId, action = "status", extra = {}) { return this.post("walk", { userId, action, ...extra }); },
  cook(userId, action = "status", extra = {}) { return this.post("cook", { userId, action, ...extra }); },
  chaosVote(userId, action = "status", rule) { return this.post("chaosVote", { userId, action, rule }); },
  dogGift(userId, action = "status") { return this.post("dogGift", { userId, action }); },
  sundayMarket(userId, action = "status", cardId) { return this.post("sundayMarket", { userId, action, cardId }); },
  playerGift(userId, action = "status", params = {}) { return this.post("playerGift", { userId, action, ...params }); },
  getWeeklyRecap(userId) { return this.get("weeklyRecap", { userId }); },
  adminPreset(discordId, action = "status", params = {}) { return this.post("adminPreset", { discordId, action, ...params }); },
  // action "list" : une lecture (sans action, prise pour une ecriture, elle vidait
  // le cache des lectures et toute la page relisait ses pastilles une par une).
  adminEconomyLog(discordId, params = {}) { return this.post("adminEconomyLog", { discordId, action: "list", ...params }); },
  getEconomyState() { return this.get("economyState"); },
  getRarityPity(userId, extensionId) { return this.get("rarityPity", extensionId ? { userId, extensionId } : { userId }); },
  getTreasureHunt(userId) { return this.get("treasureHunt", { userId }); },
  findTreasure(userId, clue, page) { return this.post("treasureHunt", { userId, clue, page }); },
  getAccountPrestige(userId) { return this.get("accountPrestige", { userId }); },
  adminEvents(discordId, action = "list", params = {}) { return this.post("adminEvents", { discordId, action, ...params }); },
  // Admin V2 (2026-11-07) : tableau de bord et planificateur semi-automatique.
  adminDashboard(discordId) { return this.post("adminDashboard", { discordId }); },
  adminPlanner(discordId, action = "list", params = {}) { return this.post("adminPlanner", { discordId, action, ...params }); },
  adminCosmetics(discordId, action = "list", params = {}) { return this.post("adminCosmetics", { discordId, action, ...params }); },
  chests(userId, action, count, tier, all) {
    return this.post("chests", { userId, action, ...(count ? { count } : {}), ...(tier ? { tier } : {}), ...(all ? { all: true } : {}) });
  },
  // Avis d'un joueur (bouton « Donner un avis », js/lazy/feedback.js).
  sendFeedback(params) { return this.post("feedback", { ...(Session.isLoggedIn() ? { userId: Session.userId } : {}), ...params }); },
  pushAction(userId, action, subscription) {
    return this.post("push", { userId, action, subscription });
  }
};

// Page en train d'etre quittee : les lectures coupees ne sont pas des pannes (GlitchTip #112).
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => { API._leaving = true; });
  window.addEventListener("beforeunload", () => { API._leaving = true; });
  window.addEventListener("pageshow", () => { API._leaving = false; });
}

// Ecran en retard (api:stale) : on recharge le jeu concerne, et les pastilles
// des pages qui ecoutent deja les recuperations (village, accueil, resume).
if (typeof window !== "undefined") {
  const STALE_RELOAD = {
    garden: "loadGarden", archeo: "loadArcheo", fishing: "loadFishing", cat: "loadFishing", dig: "loadDig", "use-bone": "loadDig", dino: "loadDinos"
  };
  window.addEventListener("api:stale", (e) => {
    const d = (e && e.detail) || {};
    try { if (API.invalidate) API.invalidate(); } catch (x) { /* cache absent */ }
    const fn = STALE_RELOAD[d.name] && window[STALE_RELOAD[d.name]];
    if (typeof fn === "function") setTimeout(() => { try { fn(); } catch (x) { /* la page se mettra a jour plus tard */ } }, 300);
    if (d.name === "cook" && window.Kitchen) setTimeout(() => window.Kitchen.load(), 300);
    window.dispatchEvent(new CustomEvent("api:claimed", { detail: { name: d.name, stale: true } }));
  });
}

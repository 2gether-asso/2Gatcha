// Coin du feu (mode Cool, 2027-01-01) : diaporama des plus belles cartes et
// crepitement genere par le navigateur (aucun fichier son, muet par defaut).
(function () {
  const $ = (id) => document.getElementById(id);
  const FIN = { holo: "Holo", gold: "Doré", ghost: "Ghost", diamond: "Diamant", rainbow: "Arc-en-ciel", emerald: "Émeraude" };
  const RANK = ["normal", "holo", "gold", "ghost", "diamond", "rainbow", "emerald"];
  const DELAY = 9000;
  let list = [], i = 0, timer = null, playing = true;

  function show(k) {
    if (!list.length) return;
    i = (k + list.length) % list.length;
    const c = list[i], stage = $("fire-stage");
    stage.classList.remove("swap");
    void stage.offsetWidth;
    stage.classList.add("swap");
    stage.innerHTML = `<img src="${API.imageUrl(c.card.imageId)}" alt="" /><div><strong>${escHtml(c.card.name)}</strong><br /><small>${escHtml([c.card.rarity?.name, FIN[c.finish], fmtSerial(c.serialNumber)].filter(Boolean).join(" · "))}</small></div>`;
    clearTimeout(timer);
    if (playing) timer = setTimeout(() => show(i + 1), DELAY);
  }

  // Bruit brun filtre (souffle) + petits claquements aleatoires.
  const Sound = {
    ctx: null, pop: null,
    start() {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) throw new Error("audio");
      const ctx = (this.ctx = new Ctx());
      const buf = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate), d = buf.getChannelData(0);
      let last = 0;
      for (let k = 0; k < d.length; k++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[k] = last * 3; }
      const src = ctx.createBufferSource(), low = ctx.createBiquadFilter(), gain = ctx.createGain();
      src.buffer = buf; src.loop = true; low.type = "lowpass"; low.frequency.value = 480; gain.gain.value = 0.22;
      src.connect(low).connect(gain).connect(ctx.destination);
      src.start();
      const crack = () => {
        const n = Math.floor(ctx.sampleRate * 0.03), b = ctx.createBuffer(1, n, ctx.sampleRate), x = b.getChannelData(0);
        for (let k = 0; k < n; k++) x[k] = (Math.random() * 2 - 1) * Math.pow(1 - k / n, 6);
        const s = ctx.createBufferSource(), g = ctx.createGain();
        s.buffer = b; g.gain.value = 0.05 + Math.random() * 0.2;
        s.connect(g).connect(ctx.destination);
        s.start();
        this.pop = setTimeout(crack, 80 + Math.random() * 900);
      };
      crack();
    },
    stop() { clearTimeout(this.pop); if (this.ctx) this.ctx.close(); this.ctx = null; }
  };

  document.addEventListener("DOMContentLoaded", async () => {
    const msg = (html) => { $("fire-stage").innerHTML = `<p>${html}</p>`; $("fire-tools").hidden = true; };
    if (!Session.isLoggedIn()) return msg("Connecte-toi pour t'installer au coin du feu.");
    const rules = await API.modeRules().catch(() => null);
    if (!rules) return msg("Impossible d'allumer le feu : recharge la page.");
    if (!(rules.on || []).includes("cool.fireside")) return msg('Le feu est éteint : il se rallume pendant le mode Cool. <a href="index.html">Retour à l\'accueil</a>');
    try {
      const c = await API.getCollection(Session.userId);
      const byId = new Map((c.cards || []).map((x) => [x.cardId, x]));
      const rank = (x) => (x.card.rarity?.sortOrder || 0) * 10 + RANK.indexOf(x.finish || "normal");
      list = (c.owned || []).map((o) => { const card = byId.get(o.cardId); const best = [...(o.copies || [])].sort((a, b) => RANK.indexOf(b.finish) - RANK.indexOf(a.finish))[0]; return card && card.imageId && best ? { ...best, card } : null; }).filter(Boolean).sort((a, b) => rank(b) - rank(a)).slice(0, 30);
    } catch (e) { return msg("Ta collection n'a pas pu être chargée : recharge la page."); }
    if (!list.length) return msg('Ouvre quelques boosters : tes plus belles cartes défileront ici. <a href="ouverture.html">Ouvrir</a>');
    $("fire-tools").hidden = false;
    show(0);
    $("fire-prev").onclick = () => show(i - 1);
    $("fire-next").onclick = () => show(i + 1);
    $("fire-play").onclick = (e) => { playing = !playing; e.target.textContent = playing ? "⏸ Pause" : "▶ Reprendre"; show(playing ? i + 1 : i); };
    $("fire-sound").onclick = (e) => {
      try { if (Sound.ctx) Sound.stop(); else Sound.start(); } catch (x) { Toast.info("Le son n'est pas disponible sur ce navigateur."); return; }
      e.target.textContent = Sound.ctx ? "🔊 Couper le son" : "🔇 Écouter le feu";
      e.target.setAttribute("aria-pressed", String(!!Sound.ctx));
    };
  });
})();

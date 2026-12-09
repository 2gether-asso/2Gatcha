// Salle des machines V2 (2026-12-09) : la salle au quotidien, dans l'onglet
// « Au quotidien » de la salle (communaute.html#machines). Scene animee (etat,
// rouille, fumee, voyants, pannes, compagnon, machines construites), gestes du
// jour, pannes et leurs trois petits jeux (fuite, court-circuit, surchauffe),
// vapeur et compresseur, moteur commun, plans perdus, compagnon mecanicien.
// Donnees : { daily } de chaque reponse machine-room (api/src/native/machine-daily.js).
// js/machine-room.js appelle MachineV2.html(daily) et MachineV2.bind(box, apply).
(function () {
  const esc = escHtml;
  const fmt = fmtNum;
  const KIND = {
    leak: { icon: "&#128167;", label: "Fuite", help: "Écoute l'ordre dans lequel les vannes sifflent, puis ferme-les dans le même ordre." },
    short: { icon: "&#9889;", label: "Court-circuit", help: "Suis chaque câble des yeux et branche chaque prise sur sa borne." },
    heat: { icon: "&#127777;&#65039;", label: "Surchauffe", help: "Ouvre les purges pour faire tomber l'aiguille pile sur la zone verte." }
  };
  const STATE = { ok: "En forme", worn: "Fatiguée", broken: "À bout" };
  const MODE_RULE = { hard: "&#128293; Hard : usure plus rapide, une panne laissée ou ratée abîme sa machine.", chaos: "&#128126; Chaos : l'usure change chaque jour, les pannes laissées se propagent au lendemain." };
  const WIRE = ["#f87171", "#60a5fa", "#4ade80", "#facc15", "#c084fc"];
  const costTxt = (list) => list.map((c) => `${c.icon} ${fmt(c.need)}`).join(" + ");
  const canPay = (list) => list.every((c) => c.have >= c.need);
  const pct = (a, b) => (b > 0 ? Math.min(100, Math.round((a / b) * 100)) : 0);
  let cur = null;

  // ------------------------------------------------------------------ scene
  function scene(d) {
    const by = Object.fromEntries(d.machines.map((m) => [m.key, m]));
    const bdOf = (k) => d.breakdowns.find((b) => b.machine === k && b.state === "open");
    const g = (k, x, inner) => {
      const m = by[k], bd = bdOf(k);
      return `<g class="mv-m mv-${k} st-${m.state} ${bd ? "bd bd-" + bd.kind : ""}" style="--rust:${((100 - m.cond) / 100).toFixed(2)};--speed:${(1.2 + (100 - m.cond) / 18).toFixed(1)}s" transform="translate(${x} 0)">
        ${inner}
        <rect class="mv-rust" x="8" y="62" width="104" height="128" rx="12"/>
        <circle class="mv-lamp" cx="100" cy="74" r="5"/>
        <text class="mv-name" x="60" y="212" text-anchor="middle">${esc(m.label)} · ${m.cond} %</text>
      </g>`;
    };
    const boiler = `<rect class="mv-chim" x="44" y="30" width="30" height="36" rx="4"/>
      <g class="mv-smoke"><circle cx="59" cy="26" r="7"/><circle cx="66" cy="18" r="9"/><circle cx="56" cy="10" r="11"/></g>
      <rect class="mv-body" x="8" y="62" width="104" height="128" rx="12"/>
      <rect class="mv-band" x="8" y="96" width="104" height="8"/><rect class="mv-band" x="8" y="150" width="104" height="8"/>
      <circle class="mv-window" cx="60" cy="128" r="18"/><circle class="mv-fire" cx="60" cy="132" r="11"/>
      <g class="mv-drops"><circle cx="114" cy="112" r="3"/><circle cx="114" cy="112" r="3"/></g>`;
    const gears = `<rect class="mv-body" x="8" y="62" width="104" height="128" rx="12"/>
      <text class="mv-gear g1" x="44" y="138" font-size="62" text-anchor="middle">&#9881;</text>
      <text class="mv-gear g2" x="86" y="110" font-size="40" text-anchor="middle">&#9881;</text>
      <text class="mv-gear g3" x="86" y="170" font-size="34" text-anchor="middle">&#9881;</text>
      <circle class="mv-heat" cx="60" cy="126" r="46"/>`;
    const gen = `<rect class="mv-body" x="8" y="62" width="104" height="128" rx="12"/>
      <g class="mv-coil">${[0, 1, 2, 3, 4].map((i) => `<rect x="24" y="${92 + i * 16}" width="72" height="8" rx="4"/>`).join("")}</g>
      <text class="mv-bolt" x="60" y="146" font-size="40" text-anchor="middle">&#9889;</text>
      <g class="mv-sparks"><path d="M22 70 l6 6 l-4 2 l6 6"/><path d="M96 168 l-6 6 l4 2 l-6 6"/><path d="M104 96 l6 -4 l0 5 l6 -4"/></g>`;
    const cal = `<rect class="mv-body" x="8" y="62" width="104" height="128" rx="12"/>
      <circle class="mv-dial" cx="60" cy="118" r="32"/><path class="mv-zone" d="M 82 96 A 32 32 0 0 1 92 118" />
      <line class="mv-needle" x1="60" y1="118" x2="60" y2="92"/><circle cx="60" cy="118" r="4" class="mv-hub"/>
      <rect class="mv-screen" x="26" y="160" width="68" height="16" rx="3"/>
      <circle class="mv-heat" cx="60" cy="126" r="46"/>`;
    const st = d.steam;
    const fill = pct(st.n, st.cap);
    const pet = d.pet && d.pet.key ? (() => {
      const target = d.breakdowns.find((b) => b.state === "open");
      const idx = target ? ["boiler", "gears", "generator", "calibrator"].indexOf(target.machine) : 1.5;
      const x = 40 + idx * 130 + 96;
      return `<text class="mv-pet ${d.pet.available ? "" : "away"}" x="${x}" y="198" font-size="26">${d.pet.icon}</text>`;
    })() : "";
    const built = (d.blueprints || []).map((b, i) => `<g class="mv-bp ${b.built ? "built" : ""}" transform="translate(${584} ${40 + i * 50})"><title>${esc(b.label)}${b.built ? "" : " (à construire)"}</title><rect x="-2" y="-2" width="48" height="44" rx="10"/><text x="22" y="30" font-size="24" text-anchor="middle">${b.icon}</text></g>`).join("");
    return `<div class="mv-scene" role="img" aria-label="La salle des machines : état moyen ${d.avg} %, ${fmt(st.n)} de vapeur">
      <svg viewBox="0 0 640 220" preserveAspectRatio="xMidYMid meet">
        <defs><linearGradient id="mvWall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a2019"/><stop offset="1" stop-color="#140f0b"/></linearGradient></defs>
        <rect width="640" height="220" fill="url(#mvWall)"/>
        <g class="mv-bricks">${Array.from({ length: 6 }, (_, r) => Array.from({ length: 12 }, (_, c) => `<rect x="${c * 56 + (r % 2) * 28 - 20}" y="${r * 20}" width="52" height="16" rx="2"/>`).join("")).join("")}</g>
        <path class="mv-pipe" d="M 20 52 H 572" /><path class="mv-pipe thin" d="M 100 52 V 62 M 230 52 V 62 M 360 52 V 62 M 490 52 V 62"/>
        <g class="mv-puffs ${st.perDay ? "" : "off"}"><circle cx="160" cy="48" r="5"/><circle cx="300" cy="48" r="4"/><circle cx="430" cy="48" r="5"/></g>
        <rect class="mv-floor" x="0" y="196" width="640" height="24"/>
        ${g("boiler", 40, boiler)}${g("gears", 170, gears)}${g("generator", 300, gen)}${g("calibrator", 430, cal)}
        <g class="mv-tank" transform="translate(556 70)"><title>Vapeur : ${fmt(st.n)} / ${fmt(st.cap)}</title><rect x="0" y="0" width="16" height="120" rx="8"/><rect class="mv-tank-fill" x="2" y="${2 + 116 * (1 - fill / 100)}" width="12" height="${116 * fill / 100}" rx="6"/></g>
        ${built}
        ${pet}
      </svg>
    </div>`;
  }

  // ------------------------------------------------------------------ panneaux
  function machinesHtml(d) {
    const left = d.machines.filter((m) => !m.tended);
    const can = left.filter((m) => canPay(m.cost));
    return `<section class="mv-panel">
      <div class="mv-panel-head"><h3>&#128295; L'entretien du jour</h3>
        ${left.length ? `<button type="button" class="btn mv-tend-all" data-mv="tendAll" ${can.length ? "" : "disabled"}>Tout entretenir (${can.length})</button>` : `<span class="mv-done">&#9989; Tout est fait</span>`}</div>
      <p class="mv-help">Chaque machine perd environ ${String(d.rules.wear).replace(".", ",")} % d'état par jour. Un geste par machine et par jour lui rend ${d.machines[0].gain} %.</p>
      <div class="mv-machines">${d.machines.map((m) => `
        <div class="mv-card st-${m.state} ${m.breakdown ? "has-bd" : ""}">
          <div class="mv-card-top"><span class="mv-ico" aria-hidden="true">${m.icon}</span><b>${esc(m.label)}</b><small>${STATE[m.state]}${m.breakdown ? " · en panne" : ""}</small></div>
          <div class="mv-gauge"><span style="width:${m.cond}%"></span><em>${m.cond} %</em></div>
          ${m.tended ? `<span class="mv-tended">&#10004; ${esc(m.gesture)} : fait</span>` : `<button type="button" class="${canPay(m.cost) ? "btn" : "btn-ghost"} mv-tend" data-mv="tend" data-machine="${m.key}" ${canPay(m.cost) ? "" : "disabled"}>${esc(m.gesture)} <small>${costTxt(m.cost)}</small></button>`}
        </div>`).join("")}</div>
    </section>`;
  }
  function breakdownsHtml(d) {
    const open = d.breakdowns.filter((b) => b.state === "open");
    const mName = (k) => (d.machines.find((m) => m.key === k) || {}).label || k;
    const stateTxt = { fixed: "&#9989; Réparée", pet: `${d.pet.icon || "&#128062;"} Réparée par ${esc(d.pet.label || "ton compagnon")}`, failed: "&#10060; Ratée" };
    return `<section class="mv-panel">
      <div class="mv-panel-head"><h3>&#128680; Les pannes du jour</h3><small>${open.length ? `${open.length} à réparer` : "Rien à réparer"}</small></div>
      <p class="mv-help">Une réparation rend ${d.rules.repairGain} % à la machine et donne ${d.rules.repairDust} &#10024;, ${d.rules.repairSteam} de vapeur, parfois une pièce détachée. ${d.tries} essais par panne. ${MODE_RULE[d.mode] || ""}</p>
      <ul class="mv-bds">${d.breakdowns.map((b) => `
        <li class="mv-bd ${b.state}">
          <span class="mv-ico" aria-hidden="true">${KIND[b.kind].icon}</span>
          <span><b>${KIND[b.kind].label}</b> <small>${esc(mName(b.machine))}</small></span>
          ${b.state === "open" ? `<button type="button" class="btn mv-fix" data-mv="repair" data-id="${b.id}">Réparer${b.triesLeft < d.tries ? ` <small>(${b.triesLeft} essai${b.triesLeft > 1 ? "s" : ""})</small>` : ""}</button>` : `<span class="mv-bd-state">${stateTxt[b.state] || ""}</span>`}
        </li>`).join("") || `<li class="muted">Aucune panne aujourd'hui.</li>`}</ul>
    </section>`;
  }
  function steamHtml(d) {
    const s = d.steam;
    return `<section class="mv-panel">
      <div class="mv-panel-head"><h3>&#9832;&#65039; Vapeur et compresseur</h3><small>${fmt(s.n)} / ${fmt(s.cap)}</small></div>
      <div class="mv-gauge steam"><span style="width:${pct(s.n, s.cap)}%"></span><em>${s.perDay ? `+${s.perDay} par jour` : `Machines trop usées (moins de ${s.minCond} %) : plus de vapeur`}</em></div>
      <p class="mv-help">La salle produit de la vapeur en continu, plus elle est en forme. Le compresseur la dépense pour transformer tes ressources ; le cours change chaque jour.</p>
      <div class="mv-recipes">${d.compressor.map((r) => {
        const full = r.perDay && r.used >= r.perDay;
        const ok = !r.locked && !full && s.n >= r.steam && canPay(r.from);
        return `<div class="mv-recipe ${r.locked ? "locked" : ""}">
          <span class="mv-ico" aria-hidden="true">${r.icon}</span>
          <div><b>${esc(r.label)}</b><small>${costTxt(r.from)} &#10140; ${r.to.map((c) => `${c.icon} ${fmt(c.need)}`).join(" + ")} · &#9832;&#65039; ${r.steam}</small>
          <small class="mv-rate ${r.rate < 100 ? "good" : r.rate > 100 ? "bad" : ""}">Cours du jour : ${r.rate} %${r.perDay ? ` · ${r.used}/${r.perDay} aujourd'hui` : ""}</small></div>
          ${r.locked ? `<span class="mv-lock">&#128274; Construis ${esc(((d.blueprints || []).find((b) => b.key === r.needs) || {}).label || r.needs)}</span>` : `<button type="button" class="${ok ? "btn" : "btn-ghost"}" data-mv="compress" data-recipe="${r.key}" ${ok ? "" : "disabled"}>${full ? "Fait" : "Compresser"}</button>`}
        </div>`;
      }).join("")}</div>
    </section>`;
  }
  function engineHtml(d) {
    const e = d.engine;
    const max = Math.max(1, ...e.tiers.map((t) => t.pts));
    const y = e.yesterday;
    return `<section class="mv-panel">
      <div class="mv-panel-head"><h3>&#127981; Le moteur commun</h3><small>${fmt(e.pts)} pts aujourd'hui · ${e.players} joueur${e.players > 1 ? "s" : ""}</small></div>
      <p class="mv-help">Tout le serveur fait tourner le même moteur : gestes (${e.points.tend} pts), réparations (${e.points.repair}), vapeur dépensée ou déposée (${e.points.steam} par unité), plans déposés (${e.points.plan}). Demain, chacun récupère la prime des paliers atteints aujourd'hui.</p>
      <div class="mv-engine"><span style="width:${pct(e.pts, max)}%"></span>${e.tiers.map((t) => `<i class="${t.reached ? "on" : ""}" style="left:${pct(t.pts, max)}%" title="${fmt(t.pts)} pts : ${esc(t.reward)}"></i>`).join("")}</div>
      <ol class="mv-tiers">${e.tiers.map((t) => `<li class="${t.reached ? "on" : ""}"><b>${fmt(t.pts)}</b> ${esc(t.reward)}</li>`).join("")}</ol>
      <p class="mv-mine">Toi : ${fmt(e.mine)} pts aujourd'hui.</p>
      <div class="mv-claim">${y.claimable ? `<button type="button" class="btn" data-mv="claimEngine">&#127873; Prime d'hier : ${esc(y.reward)}</button>` : y.claimed ? `<small>&#9989; Prime d'hier récupérée (${esc(y.reward)}).</small>` : `<small>${y.pts ? `Hier : ${fmt(y.pts)} pts, aucun palier atteint.` : "Pas de prime à récupérer aujourd'hui."}</small>`}</div>
    </section>`;
  }
  function plansHtml(d) {
    return `<section class="mv-panel">
      <div class="mv-panel-head"><h3>&#128220; Les plans perdus</h3><small>${fmt(d.plans)} fragment${d.plans > 1 ? "s" : ""} en poche</small></div>
      <p class="mv-help">Des fragments de plans se trouvent en fouillant, à la pêche et dans les tablettes d'archéologie (${d.drops.today}/${d.drops.perDay} aujourd'hui). Dépose-les avec de la vapeur : chaque machine construite sert à tout le serveur.</p>
      <div class="mv-bps">${d.blueprints.map((b) => `
        <div class="mv-bp-card ${b.built ? "built" : ""}">
          <span class="mv-ico" aria-hidden="true">${b.icon}</span>
          <div><b>${esc(b.label.charAt(0).toUpperCase() + b.label.slice(1))}</b><small>${esc(b.desc)}</small>
            ${b.built ? `<small class="mv-built">&#9989; Construite pour tout le monde</small>` : `
            <div class="mv-mini"><span>&#128220; ${b.plans.have}/${b.plans.need}</span><i><span style="width:${pct(b.plans.have, b.plans.need)}%"></span></i></div>
            <div class="mv-mini"><span>&#9832;&#65039; ${fmt(b.steam.have)}/${fmt(b.steam.need)}</span><i><span style="width:${pct(b.steam.have, b.steam.need)}%"></span></i></div>
            <small>${b.by} joueur${b.by > 1 ? "s ont" : " a"} déjà aidé.</small>`}
          </div>
          ${b.built ? "" : `<div class="mv-bp-actions">
            <button type="button" class="btn" data-mv="contribute" data-bp="${b.key}" data-what="plans" ${d.plans && b.plans.have < b.plans.need ? "" : "disabled"}>Déposer mes plans</button>
            <button type="button" class="btn-ghost" data-mv="contribute" data-bp="${b.key}" data-what="steam" ${d.steam.n >= 1 && b.steam.have < b.steam.need ? "" : "disabled"}>Déposer de la vapeur</button>
          </div>`}
        </div>`).join("")}</div>
    </section>`;
  }
  function petHtml(d) {
    const p = d.pet;
    if (!p.choices.length && !p.key) return "";
    return `<section class="mv-panel">
      <div class="mv-panel-head"><h3>&#129520; Le compagnon mécanicien</h3><small>${p.key ? `${p.icon} ${esc(p.label)}${p.available ? "" : " (absent)"}` : "Personne"}</small></div>
      <p class="mv-help">Le compagnon affecté à la salle répare tout seul une panne par jour (pas pendant une mission) et gagne de l'XP. Il continue aussi son travail habituel.${p.fixedToday ? " <b>Il a déjà réparé sa panne aujourd'hui.</b>" : ""}</p>
      <div class="mv-pets">${p.choices.map((c) => `<button type="button" class="mv-pet-btn ${p.key === c.key ? "on" : ""}" data-mv="assign" data-pet="${c.key}"><span aria-hidden="true">${c.icon}</span> ${esc(c.label)}</button>`).join("")}
        ${p.key ? `<button type="button" class="mv-pet-btn" data-mv="assign" data-pet="">Personne</button>` : ""}</div>
    </section>`;
  }
  function careHtml(d) {
    const c = d.care;
    const days = Object.entries(c.days || {}).sort(([a], [b]) => a.localeCompare(b));
    return `<section class="mv-panel mv-care ${c.bonus ? "ok" : ""}">
      <div class="mv-panel-head"><h3>&#128197; L'entretien du mois</h3><small>${c.n ? `${c.score} % sur ${c.n} soir${c.n > 1 ? "s" : ""}` : "Premier relevé ce soir"}</small></div>
      <div class="mv-days">${days.map(([k, v]) => `<i title="Le ${Number(k)} : ${v} %" class="${v >= c.threshold ? "on" : ""}" style="height:${Math.max(6, v)}%"></i>`).join("")}</div>
      <p class="mv-help">L'état moyen de la salle est relevé chaque soir. Une moyenne d'au moins ${c.threshold} % sur ${c.minDays} soirs ou plus ajoute <b>une voix</b> à ton vote du mois. ${c.bonus ? "&#9989; Ton vote compte une voix de plus." : ""}</p>
    </section>`;
  }
  function logHtml(d) {
    if (!d.log.length) return "";
    const when = (t) => new Date(t * 1000).toLocaleString("fr-FR", { weekday: "short", hour: "2-digit", minute: "2-digit" });
    return `<section class="mv-panel"><h3>&#128221; Le carnet de la salle</h3><ul class="mv-log">${d.log.map((l) => `<li><span aria-hidden="true">${l.icon}</span> ${esc(l.text)} <small>${when(l.at)}</small></li>`).join("")}</ul></section>`;
  }

  function html(d) {
    cur = d;
    if (!d || !d.enabled) return `<p class="mv-help">La salle au quotidien est fermée pour le moment.</p>`;
    return `<div class="mv">
      ${scene(d)}
      <div class="mv-summary"><span>&#9881;&#65039; État moyen <b>${d.avg} %</b></span><span>&#9832;&#65039; Vapeur <b>${fmt(d.steam.n)}</b></span><span>&#128220; Plans <b>${fmt(d.plans)}</b></span><span>&#127981; Moteur <b>${fmt(d.engine.pts)} pts</b></span></div>
      <div class="mv-grid">${machinesHtml(d)}${breakdownsHtml(d)}${steamHtml(d)}${engineHtml(d)}${plansHtml(d)}${petHtml(d)}${careHtml(d)}${logHtml(d)}</div>
    </div>`;
  }

  // ------------------------------------------------------------------ petits jeux
  function gameBox(b, body) {
    const ov = document.createElement("div");
    ov.className = "card-modal-overlay confirm-overlay mv-game-ov";
    ov.innerHTML = `<div class="confirm-box mv-game kind-${b.kind}">
      <div class="confirm-title">${KIND[b.kind].icon} ${KIND[b.kind].label}</div>
      <p class="mv-help">${KIND[b.kind].help}</p>
      <div class="mv-game-body">${body}</div>
      <p class="mv-game-msg" aria-live="polite"></p>
      <div class="confirm-actions"><button type="button" class="btn-ghost mv-game-close">Plus tard</button><button type="button" class="mv-game-ok" disabled>Réparer</button></div>
    </div>`;
    document.body.appendChild(ov);
    if (typeof syncScrollLock === "function") syncScrollLock();
    const close = () => { ov.remove(); if (typeof syncScrollLock === "function") syncScrollLock(); };
    ov.addEventListener("click", (e) => { if (e.target === ov || e.target.closest(".mv-game-close")) close(); });
    return { ov, close, msg: (t, bad) => { const m = ov.querySelector(".mv-game-msg"); m.innerHTML = t; m.classList.toggle("bad", !!bad); }, ok: ov.querySelector(".mv-game-ok") };
  }

  // Fuite : les vannes sifflent dans un ordre, on les ferme dans le meme ordre.
  function leakGame(b, submit) {
    const n = b.puzzle.valves, seq = b.puzzle.seq;
    const box = gameBox(b, `<div class="mv-valves">${Array.from({ length: n }, (_, i) => `<button type="button" class="mv-valve" data-v="${i}" disabled><span>&#128167;</span></button>`).join("")}</div>
      <div class="mv-seq">${seq.map(() => "<i></i>").join("")}</div>
      <button type="button" class="btn-ghost mv-listen">&#128066; Écouter les vannes</button>`);
    let input = [], replays = 1, playing = false;
    const valves = [...box.ov.querySelectorAll(".mv-valve")];
    const dots = () => box.ov.querySelectorAll(".mv-seq i").forEach((x, i) => x.classList.toggle("on", i < input.length));
    const flash = (i, cls = "hiss") => { valves[i].classList.add(cls); setTimeout(() => valves[i].classList.remove(cls), 380); };
    const play = async () => {
      playing = true; valves.forEach((v) => (v.disabled = true)); input = []; dots();
      const listen = box.ov.querySelector(".mv-listen");
      listen.disabled = true;
      for (const i of seq) { await new Promise((r) => setTimeout(r, 260)); flash(i); await new Promise((r) => setTimeout(r, 420)); }
      playing = false; valves.forEach((v) => (v.disabled = false));
      replays--;
      listen.disabled = replays < 0;
      listen.textContent = replays >= 0 ? "Réécouter (une fois)" : "Plus de réécoute";
      box.msg("À toi : ferme les vannes dans le même ordre.");
    };
    box.ov.querySelector(".mv-listen").addEventListener("click", () => { if (!playing) play(); });
    box.ov.addEventListener("click", async (e) => {
      const v = e.target.closest(".mv-valve");
      if (!v || playing || input.length >= seq.length) return;
      flash(Number(v.dataset.v), "shut");
      input.push(Number(v.dataset.v)); dots();
      if (input.length === seq.length) {
        valves.forEach((x) => (x.disabled = true));
        const r = await submit(input, box);
        if (r && r.retry) { replays = 1; input = []; dots(); box.ov.querySelector(".mv-listen").disabled = false; box.ov.querySelector(".mv-listen").innerHTML = "&#128066; Écouter les vannes"; valves.forEach((x) => (x.disabled = false)); }
      }
    });
    box.ok.hidden = true;
  }

  // Court-circuit : cables emmeles, on relie chaque prise (gauche) a sa borne (droite).
  function shortGame(b, submit) {
    const n = b.puzzle.size, ends = b.puzzle.ends;
    const H = 46 * n + 20, yL = (i) => 30 + i * 46, yR = (j) => 30 + j * 46;
    let seed = b.puzzle.bend || 1;
    const r = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
    const paths = Array.from({ length: n }, (_, i) => {
      const a = yL(i), z = yR(ends[i]);
      const c1 = 90 + r() * 60, c2 = 210 + r() * 60;
      const m1 = 20 + r() * (H - 40), m2 = 20 + r() * (H - 40);
      return `<path class="mv-wire" d="M 46 ${a} C ${c1} ${m1}, ${c2} ${m2}, 314 ${z}"/>`;
    }).join("");
    const box = gameBox(b, `<svg class="mv-wires" viewBox="0 0 360 ${H}">
      ${paths}
      ${Array.from({ length: n }, (_, i) => `<g class="mv-plug" data-l="${i}"><circle cx="30" cy="${yL(i)}" r="15" fill="${WIRE[i]}"/><rect x="40" y="${yL(i) - 4}" width="8" height="8" fill="${WIRE[i]}"/></g>`).join("")}
      ${Array.from({ length: n }, (_, j) => `<g class="mv-term" data-r="${j}"><circle cx="330" cy="${yR(j)}" r="15"/><text x="330" y="${yR(j) + 5}" text-anchor="middle">${j + 1}</text></g>`).join("")}
    </svg>`);
    const ans = Array(n).fill(null);
    let picked = null;
    const paint = () => {
      box.ov.querySelectorAll(".mv-plug").forEach((p) => p.classList.toggle("on", Number(p.dataset.l) === picked));
      box.ov.querySelectorAll(".mv-term").forEach((t) => { const l = ans.indexOf(Number(t.dataset.r)); t.querySelector("circle").style.fill = l >= 0 ? WIRE[l] : ""; });
      box.ok.disabled = ans.some((x) => x == null);
    };
    box.msg("Choisis une prise à gauche, puis la borne où arrive son câble.");
    box.ov.querySelector(".mv-wires").addEventListener("click", (e) => {
      const p = e.target.closest(".mv-plug"), t = e.target.closest(".mv-term");
      if (p) picked = Number(p.dataset.l);
      if (t && picked != null) { const j = Number(t.dataset.r); const prev = ans.indexOf(j); if (prev >= 0) ans[prev] = null; ans[picked] = j; picked = ans.indexOf(null) >= 0 ? ans.indexOf(null) : null; }
      paint();
    });
    box.ok.addEventListener("click", async () => { box.ok.disabled = true; const res = await submit(ans, box); if (res && res.retry) { ans.fill(null); picked = null; paint(); } });
    paint();
  }

  // Surchauffe : chaque purge fait tomber la pression de sa valeur ; viser la zone verte.
  function heatGame(b, submit) {
    const { valves, target, start } = b.puzzle;
    const counts = valves.map(() => 0);
    const max = start + 10;
    const box = gameBox(b, `<div class="mv-heat-game">
      <svg class="mv-dial-big" viewBox="0 0 200 120"><path class="arc" d="M 20 110 A 80 80 0 0 1 180 110"/><path class="zone" d=""/><line class="needle" x1="100" y1="110" x2="100" y2="40"/><circle cx="100" cy="110" r="6"/><text class="val" x="100" y="96" text-anchor="middle"></text></svg>
      <p class="mv-heat-goal">Pression : <b class="cur"></b> · zone verte : <b>${target}</b></p>
      <div class="mv-purges">${valves.map((v, i) => `<div class="mv-purge"><b>−${v}</b><div><button type="button" class="btn-ghost" data-p="${i}" data-d="-1" aria-label="Fermer une purge de ${v}">−</button><span class="n">0</span><button type="button" class="btn" data-p="${i}" data-d="1" aria-label="Ouvrir une purge de ${v}">+</button></div></div>`).join("")}</div>
    </div>`);
    const ang = (v) => Math.PI * (1 - Math.max(0, Math.min(max, v)) / max);
    const pt = (v, r) => [100 + r * Math.cos(ang(v)), 110 - r * Math.sin(ang(v))];
    const [zx1, zy1] = pt(target - 0.5, 80), [zx2, zy2] = pt(target + 0.5, 80);
    box.ov.querySelector(".zone").setAttribute("d", `M ${zx1.toFixed(1)} ${zy1.toFixed(1)} A 80 80 0 0 1 ${zx2.toFixed(1)} ${zy2.toFixed(1)}`);
    const paint = () => {
      const v = start - counts.reduce((s, c, i) => s + c * valves[i], 0);
      const [x, y] = pt(v, 70);
      const nd = box.ov.querySelector(".needle");
      nd.setAttribute("x2", x.toFixed(1)); nd.setAttribute("y2", y.toFixed(1));
      nd.classList.toggle("hit", v === target);
      box.ov.querySelector(".val").textContent = v;
      box.ov.querySelector(".cur").textContent = v;
      box.ov.querySelectorAll(".mv-purge .n").forEach((n, i) => (n.textContent = counts[i]));
      box.ok.disabled = v !== target;
      box.msg(v < target ? "Trop bas : la machine cale, referme une purge." : v === target ? "Pile dans le vert : répare !" : "Encore trop chaud…", v < target);
    };
    box.ov.querySelector(".mv-purges").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-p]");
      if (!btn) return;
      const i = Number(btn.dataset.p);
      counts[i] = Math.max(0, Math.min(20, counts[i] + Number(btn.dataset.d)));
      paint();
    });
    box.ok.addEventListener("click", async () => { box.ok.disabled = true; await submit([...counts], box); });
    paint();
  }

  function openGame(b, apply) {
    const submit = async (answer, box) => {
      try {
        const st = await API.machineDaily(Session.userId, "repair", { id: b.id, answer });
        apply(st);
        if (st.repaired) {
          box.close();
          Toast.success(`&#128295; Réparé ! +${st.repaired.dust} &#10024; +${st.repaired.steam} vapeur${st.repaired.parts ? ` +1 ${resIcon("part")}` : ""}`);
          return null;
        }
        const w = st.wrong || {};
        if (w.failed) { box.close(); Toast.error(`Raté : la panne a eu raison de toi pour aujourd'hui${w.penalty ? ` (machine −${w.penalty} %)` : ""}.`); return null; }
        box.msg(`Ce n'est pas ça… encore ${w.triesLeft} essai${w.triesLeft > 1 ? "s" : ""}.`, true);
        return { retry: true };
      } catch (err) { box.close(); Toast.error(friendlyError(err)); return null; }
    };
    if (b.kind === "leak") leakGame(b, submit);
    else if (b.kind === "short") shortGame(b, submit);
    else heatGame(b, submit);
  }

  // ------------------------------------------------------------------ actions
  const ERR = {
    not_enough: "Il te manque des ressources.", not_enough_steam: "Pas assez de vapeur.", daily_limit: "Déjà fait le nombre de fois permis aujourd'hui.",
    recipe_locked: "Recette pas encore construite.", already_tended: "Déjà entretenue aujourd'hui.", nothing_to_give: "Rien à déposer.", pet_unavailable: "Ce compagnon ne peut pas venir.",
    machine_daily_closed: "La salle au quotidien est fermée."
  };
  function bind(box, apply) {
    if (box.dataset.mvBound) return;
    box.dataset.mvBound = "1";
    box.addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-mv]");
      if (!btn || btn.disabled || !cur) return;
      const action = btn.dataset.mv;
      if (action === "repair") { const b = cur.breakdowns.find((x) => x.id === Number(btn.dataset.id)); if (b) openGame(b, apply); return; }
      const params = {};
      if (action === "tend") params.machine = btn.dataset.machine;
      if (action === "compress") params.recipe = btn.dataset.recipe;
      if (action === "assign") params.pet = btn.dataset.pet;
      if (action === "tendAll") {
        const list = cur.machines.filter((m) => !m.tended && canPay(m.cost));
        if (!(await Confirm.show(`Entretenir ${list.length} machine${list.length > 1 ? "s" : ""} pour ${list.map((m) => costTxt(m.cost)).join(", ")} ?`, { title: "Tout entretenir", confirmText: "Entretenir" }))) return;
      }
      if (action === "contribute") {
        const bp = cur.blueprints.find((x) => x.key === btn.dataset.bp);
        params.blueprint = btn.dataset.bp;
        if (btn.dataset.what === "plans") { params.plans = cur.plans; params.steam = 0; }
        else {
          const max = Math.min(cur.steam.n, bp.steam.need - bp.steam.have);
          const v = await Prompt.show(`Combien de vapeur déposer pour ${esc(bp.label)} ? (${fmt(max)} au plus)`, { title: "Déposer de la vapeur", value: String(max), confirmText: "Déposer" });
          if (v == null) return;
          params.steam = Math.max(0, Math.min(max, Math.floor(Number(String(v).replace(/\s/g, "")) || 0)));
          params.plans = 0;
          if (!params.steam) return;
        }
      }
      btn.disabled = true;
      try {
        const st = await API.machineDaily(Session.userId, action, params);
        apply(st);
        if (st.tended) Toast.success(`&#128295; ${st.tended.length > 1 ? `${st.tended.length} machines entretenues` : "Machine entretenue"} : la salle ronronne.`);
        if (st.compressed) Toast.success(`&#9832;&#65039; Compressé : ${esc(st.compressed.got)}`);
        if (st.engineReward) Toast.success(`&#127981; Prime du moteur : ${esc(st.engineReward)}`);
        if (st.contributed) Toast.success(`&#128220; Déposé : ${st.contributed.plans ? `${st.contributed.plans} plan${st.contributed.plans > 1 ? "s" : ""}` : ""}${st.contributed.plans && st.contributed.steam ? " et " : ""}${st.contributed.steam ? `${fmt(st.contributed.steam)} de vapeur` : ""}.`);
        if (st.built) { Toast.success(`&#127881; ${esc(st.built)} est construite pour tout le monde !`); if (typeof confetti === "function") confetti({ particleCount: 120, spread: 90, origin: { y: 0.5 } }); }
        if ("assigned" in st) Toast.success(st.assigned ? "&#129520; Ton compagnon prend son poste à la salle." : "Plus de compagnon à la salle.");
        if (typeof loadHeaderBoosterBadge === "function") loadHeaderBoosterBadge();
      } catch (err) {
        btn.disabled = false;
        Toast.error(ERR[err.code] || friendlyError(err));
      }
    });
  }

  window.MachineV2 = { html, bind };
})();

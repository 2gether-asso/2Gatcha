// Admin > Difficultes (2026-10-16) : recapitulatif de TOUTES les regles par
// mode de jeu (bonus, malus, fonctionnalites exclusives), un interrupteur par
// regle, tout activer / desactiver par mode, reglages chiffres du mode et
// fonctionnalites fermees. Donnees : api/src/native/moderules.js.

(function () {
  const esc = escHtml;
  const KIND = { bonus: { label: "Bonus", cls: "bonus" }, malus: { label: "Malus", cls: "malus" }, extra: { label: "Exclusivité", cls: "extra" } };
  let state = null;
  let open = null; // mode deplie
  // Valeurs par difficulte (api/src/native/presets.js, 2026-10-18) : chaque
  // reglage du mode est modifiable, on peut en ajouter ou en retirer.
  let ov = null;
  const ovMode = (key) => (ov ? ov.modes.find((m) => m.key === key) : null);
  function valueInput(v, mode) {
    const attrs = `data-ov-mode="${mode}" data-ov-key="${v.key}"`;
    if (v.type === "bool") return `<input type="checkbox" ${attrs} ${v.value ? "checked" : ""} />`;
    if (v.type === "json") return `<button type="button" class="btn-ghost" data-ov-json ${attrs}>Modifier le tableau</button>`;
    return `<input type="number" class="amr-num" ${attrs} value="${v.value}" step="${v.step || "any"}" ${v.min != null ? `min="${v.min}"` : ""} ${v.max != null ? `max="${v.max}"` : ""} />`;
  }
  function presetsBlock(m) {
    const o = ovMode(m.key);
    if (!o) return `<div class="table-scroll"><table class="admin-table amr-presets"><tbody>${m.presets.map((p) => `<tr><td>${esc(p.label)}</td><td class="num">${fmtVal(p.value)}</td></tr>`).join("")}</tbody></table></div>`;
    const inMode = new Set(o.values.map((v) => v.key));
    const groups = {};
    ov.available.filter((a) => !inMode.has(a.key)).forEach((a) => { (groups[a.group] = groups[a.group] || []).push(a); });
    return `
      <div class="table-scroll"><table class="admin-table amr-presets amr-ov"><tbody>${o.values.map((v) => `
        <tr class="${v.changed ? "is-changed" : ""}">
          <td>${esc(v.label)}${v.changed ? ' <span class="amr-new">modifié</span>' : ""}${!v.inBase ? ' <span class="amr-kind amr-kind-extra">ajouté</span>' : ""}<small class="muted"> · ${esc(v.group)}</small></td>
          <td class="num">${valueInput(v, m.key)}</td>
          <td class="amr-ov-actions">${v.changed && v.inBase ? `<button type="button" class="jt-mini" data-ov-reset data-ov-mode="${m.key}" data-ov-key="${v.key}" title="Valeur d'origine (${esc(String(fmtVal(v.base)))})">&#8634;</button>` : ""}<button type="button" class="jt-mini" data-ov-drop data-ov-mode="${m.key}" data-ov-key="${v.key}" title="Ce mode ne touche plus à ce réglage">&times;</button></td>
        </tr>`).join("")}</tbody></table></div>
      ${o.dropped.length ? `<p class="muted amr-dropped">Retirés de ce mode : ${o.dropped.map((d) => `<button type="button" class="amr-chip" data-ov-reset data-ov-mode="${m.key}" data-ov-key="${d.key}" title="Remettre">${esc(d.label)} &#8634;</button>`).join(" ")}</p>` : ""}
      <div class="amr-ov-add">
        <select data-ov-add-select="${m.key}"><option value="">Ajouter un réglage à ce mode…</option>${Object.entries(groups).map(([g, list]) => `<optgroup label="${esc(g)}">${list.map((a) => `<option value="${a.key}">${esc(a.label)}</option>`).join("")}</optgroup>`).join("")}</select>
        <button type="button" class="btn-ghost" data-ov-add="${m.key}">Ajouter</button>
      </div>`;
  }
  async function ovCall(body, okMsg) {
    try {
      ov = await API.post("adminPreset", { discordId: Session.discordId, ...body });
      render();
      if (okMsg) Toast.success(okMsg + (ov.appliedLive ? " Appliqué tout de suite (mode en cours)." : ""));
      return true;
    } catch (err) {
      Toast.error((err.data && err.data.errors && err.data.errors.join(" · ")) || friendlyError(err));
      return false;
    }
  }
  // Reglage JSON du mode : tableau dans une fenetre.
  function editJson(mode, key) {
    const o = ovMode(mode);
    const v = o && o.values.find((x) => x.key === key);
    if (!v) return;
    const overlay = document.createElement("div");
    overlay.className = "ta-modal";
    overlay.innerHTML = `<div class="ta-modal-box" role="dialog" aria-label="${esc(v.label)}"><button type="button" class="ta-close" aria-label="Fermer">&times;</button>
      <h3>${esc(o.label)} : ${esc(v.label)}</h3><div class="amr-json"></div>
      <div class="ta-actions"><button type="button" class="btn" data-save>Enregistrer pour ${esc(o.label)}</button></div></div>`;
    document.body.appendChild(overlay);
    const editor = JsonTable.mount(overlay.querySelector(".amr-json"), v.value, v.base);
    const close = () => overlay.remove();
    overlay.querySelector(".ta-close").addEventListener("click", close);
    overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
    overlay.querySelector("[data-save]").addEventListener("click", async () => {
      let value;
      try { value = editor.get(); } catch (err) { Toast.error(err.message); return; }
      if (await ovCall({ action: "override-set", mode, key, value }, `${v.label} enregistré pour ${o.label}.`)) close();
    });
  }

  const fmtVal = (v) => (typeof v === "number" ? (v > 0 && v < 1 ? Math.round(v * 100) + " %" : v.toLocaleString("fr-FR")) : v === true ? "oui" : v === false ? "non" : esc(String(v)));

  function ruleRow(r) {
    const k = KIND[r.kind] || KIND.extra;
    return `
      <li class="amr-rule ${r.on ? "" : "is-off"}">
        <span class="amr-rule-icon" aria-hidden="true">${r.icon}</span>
        <div class="amr-rule-text">
          <strong>${esc(r.label)}</strong>${r.isNew ? ' <span class="amr-new">nouveau</span>' : ""} <span class="amr-kind amr-kind-${k.cls}">${k.label}</span>
          <p>${esc(r.desc)}</p>
          <div class="amr-also" title="Activer aussi cette règle dans d'autres modes">Aussi en :
            ${(state.modes || []).filter((m) => m.key !== r.mode).map((m) => `<label class="amr-also-chip"><input type="checkbox" data-also="${r.key}" data-also-mode="${m.key}" ${(r.also || []).includes(m.key) ? "checked" : ""} /> ${m.icon} ${esc(m.label)}</label>`).join("")}
          </div>
        </div>
        <label class="amr-switch" title="${r.on ? "Désactiver" : "Activer"}">
          <input type="checkbox" data-rule="${r.key}" ${r.on ? "checked" : ""} aria-label="${esc(r.label)}" />
          <span class="amr-slider" aria-hidden="true"></span>
        </label>
      </li>`;
  }

  function modeCard(m) {
    const on = m.rules.filter((r) => r.on).length;
    const expanded = open === m.key;
    return `
      <section class="amr-mode ${m.current ? "is-current" : ""}" data-mode="${m.key}">
        <header class="amr-mode-head">
          <button type="button" class="amr-toggle" data-open="${m.key}" aria-expanded="${expanded}">
            <span class="amr-mode-icon" aria-hidden="true">${m.icon}</span>
            <span class="amr-mode-title"><strong>${esc(m.label)}</strong>${m.current ? ' <span class="amr-current">mode en cours</span>' : ""}<small>${esc(m.desc)}</small></span>
            <span class="amr-count">${(m.conflicts || []).length ? `⚠️ ${m.conflicts.length} à ouvrir · ` : ""}${on} / ${m.rules.length} règles actives</span>
          </button>
          <div class="amr-mode-actions">
            <button type="button" class="btn-ghost" data-bulk="${m.key}" data-on="1">Tout activer</button>
            <button type="button" class="btn-ghost" data-bulk="${m.key}" data-on="0">Tout désactiver</button>
            <button type="button" class="btn-ghost" data-everywhere="${m.key}" data-on="1" title="Les règles de tous les autres modes jouent aussi dans ce mode">+ règles des autres modes</button>
            <button type="button" class="btn-ghost" data-everywhere="${m.key}" data-on="0">− règles des autres modes</button>
            ${m.current ? "" : `<button type="button" class="btn-secondary" data-apply="${m.key}">Passer en ${esc(m.label)}</button>`}
          </div>
        </header>
        <div class="amr-mode-body" ${expanded ? "" : "hidden"}>
          ${(m.conflicts || []).length ? `<div class="amr-conflict" role="status"><strong>⚠️ Des règles actives ne sont pas jouables dans ce mode :</strong><ul>${m.conflicts.map((c) => `<li>${c.icon} <strong>${esc(c.label)}</strong> est fermé : ${c.rules.map(esc).join(", ")}</li>`).join("")}</ul><button type="button" class="btn" data-open-needs="${m.key}">Ouvrir ce qu'il faut en ${esc(m.label)}</button></div>` : ""}
          <ul class="amr-rules">${m.rules.map(ruleRow).join("")}</ul>
          <div class="amr-extra">
            <details>
              <summary>&#128290; Réglages chiffrés du mode (${ovMode(m.key) ? ovMode(m.key).values.length : m.presets.length})</summary>
              ${presetsBlock(m)}
              <p class="muted">Appliqués d'un coup quand on passe dans ce mode. N'importe quel réglage peut avoir sa valeur pour ce mode ; si c'est le mode en cours, une modification s'applique tout de suite.</p>
            </details>
            <div class="amr-closed">
              <strong>&#128683; Fermé dans ce mode :</strong>
              ${m.closed.length ? m.closed.map((f) => `<span class="amr-chip">${f.icon} ${esc(f.label)}</span>`).join("") : '<span class="muted">rien</span>'}
              <a href="#economie" class="amr-link" data-goto="economie">modifier</a>
            </div>
          </div>
        </div>
      </section>`;
  }

  function render() {
    const box = document.getElementById("modes-admin-zone");
    if (!box || !state) return;
    box.classList.remove("empty-state");
    const total = state.modes.reduce((s, m) => s + m.rules.length, 0);
    const on = state.modes.reduce((s, m) => s + m.rules.filter((r) => r.on).length, 0);
    box.innerHTML = `
      <div class="amr-summary">
        <span><strong>${on}</strong> / ${total} règles actives</span>
        <div class="amr-legend"><span class="amr-kind amr-kind-bonus">Bonus</span><span class="amr-kind amr-kind-malus">Malus</span><span class="amr-kind amr-kind-extra">Exclusivité</span><span class="amr-new">nouveau</span></div>
        <button type="button" class="btn-ghost" id="amr-reset">Tout réactiver</button>
      </div>
      ${state.modes.map(modeCard).join("")}`;
  }

  async function call(action, params = {}, okMsg = "") {
    try {
      state = await API.post("adminModeRules", { discordId: Session.discordId, action, ...params });
      if (!open) open = state.current;
      render();
      if (okMsg) Toast.success(okMsg);
    } catch (err) {
      Toast.error("Difficultés : " + friendlyError(err));
      render();
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    const box = document.getElementById("modes-admin-zone");
    if (!box) return;
    const load = () => { call("status"); ovCall({ action: "overrides" }); };
    if (typeof AdminNav !== "undefined" && AdminNav.onFirstShow) AdminNav.onFirstShow("modes", load); else load();
    box.addEventListener("change", (e) => {
      const cb = e.target.closest("[data-rule]");
      if (cb) call("set", { key: cb.dataset.rule, on: cb.checked }, cb.checked ? "Règle activée." : "Règle désactivée.");
      const al = e.target.closest("[data-also]");
      if (al) call("also", { key: al.dataset.also, mode: al.dataset.alsoMode, on: al.checked }, al.checked ? "Règle ajoutée à ce mode." : "Règle retirée de ce mode.");
      const inp = e.target.closest("input[data-ov-key]");
      if (inp) {
        const value = inp.type === "checkbox" ? inp.checked : Number(inp.value);
        if (inp.type !== "checkbox" && !Number.isFinite(value)) { Toast.error("Nombre attendu."); return; }
        open = inp.dataset.ovMode;
        ovCall({ action: "override-set", mode: inp.dataset.ovMode, key: inp.dataset.ovKey, value }, "Valeur du mode enregistrée.");
      }
    });
    box.addEventListener("click", async (e) => {
      const ovb = e.target.closest("[data-ov-json],[data-ov-reset],[data-ov-drop],[data-ov-add]");
      if (ovb) {
        if (ovb.dataset.ovAdd) {
          const sel = box.querySelector(`[data-ov-add-select="${ovb.dataset.ovAdd}"]`);
          const a = ov.available.find((x) => x.key === sel.value);
          if (!a) { Toast.info("Choisis d'abord un réglage."); return; }
          open = ovb.dataset.ovAdd;
          ovCall({ action: "override-set", mode: ovb.dataset.ovAdd, key: a.key, value: a.value }, `${a.label} ajouté au mode (valeur actuelle, à ajuster).`);
          return;
        }
        const mode = ovb.dataset.ovMode, key = ovb.dataset.ovKey;
        open = mode;
        if (ovb.hasAttribute("data-ov-json")) return editJson(mode, key);
        if (ovb.hasAttribute("data-ov-reset")) return ovCall({ action: "override-reset", mode, key }, "Valeur d'origine rétablie.");
        if (ovb.hasAttribute("data-ov-drop")) return ovCall({ action: "override-set", mode, key, value: null }, "Ce mode ne touche plus à ce réglage.");
      }
      const need = e.target.closest("[data-open-needs]");
      if (need) { open = need.dataset.openNeeds; call("open-needs", { mode: open }, "C'est ouvert : toutes les règles actives de ce mode sont jouables."); return; }
      const ev = e.target.closest("[data-everywhere]");
      if (ev) {
        const m = state.modes.find((x) => x.key === ev.dataset.everywhere);
        const on = ev.dataset.on === "1";
        if (await Confirm.show(on ? `Activer aussi en <strong>${esc(m.label)}</strong> toutes les règles des autres modes ? Elles jouent toutes en même temps, bonus et malus compris.` : `Retirer du mode <strong>${esc(m.label)}</strong> les règles des autres modes ?`, { title: "Règles des autres modes", confirmText: on ? "Tout activer" : "Retirer" })) {
          open = m.key;
          call("everywhere", { mode: m.key, on }, on ? "Toutes les règles jouent aussi dans ce mode." : "Règles des autres modes retirées.");
        }
        return;
      }
      const t = e.target.closest("[data-open],[data-bulk],[data-apply],#amr-reset,[data-goto]");
      if (!t) return;
      if (t.dataset.open) { open = open === t.dataset.open ? null : t.dataset.open; render(); return; }
      if (t.dataset.goto) { e.preventDefault(); if (typeof AdminNav !== "undefined") AdminNav.show(t.dataset.goto); return; }
      if (t.id === "amr-reset") {
        if (await Confirm.show("Réactiver toutes les règles de tous les modes ?", { title: "Tout réactiver", confirmText: "Réactiver" })) call("reset", {}, "Toutes les règles sont actives.");
        return;
      }
      if (t.dataset.bulk) {
        const on = t.dataset.on === "1";
        const m = state.modes.find((x) => x.key === t.dataset.bulk);
        if (!on && !(await Confirm.show(`Désactiver les ${m.rules.length} règles du mode ${esc(m.label)} ? Le mode gardera ses réglages chiffrés (prix, boosters…).`, { title: "Tout désactiver", confirmText: "Désactiver" }))) return;
        open = t.dataset.bulk;
        call("mode", { mode: t.dataset.bulk, on }, on ? "Toutes les règles du mode sont actives." : "Règles du mode désactivées.");
        return;
      }
      if (t.dataset.apply) {
        const m = state.modes.find((x) => x.key === t.dataset.apply);
        if (!(await Confirm.show(`Passer le serveur en mode <strong>${esc(m.label)}</strong> maintenant ? Ses réglages chiffrés sont appliqués d'un coup et ses règles actives prennent effet.`, { title: "Changer de mode", confirmText: `Passer en ${esc(m.label)}` }))) return;
        try {
          await API.adminPreset(Session.discordId, "apply", { preset: m.key, announce: true });
          open = m.key;
          await call("status", {}, `Mode ${m.label} appliqué.`);
          ovCall({ action: "overrides" });
        } catch (err) { Toast.error(friendlyError(err)); }
      }
    });
  });
})();

/* =====================================================================
   saved-and-stats.js — Omul 4
   1. FAVORITE   (localStorage) : toggleFavorite(), isFavorite(), getFavorites()
   2. COMPARAȚIE (localStorage) : addToCompare(), removeFromCompare(), getCompareList()
                                  + evenimentul "compare:changed" pe window (îl ascultă harta)
   3. Pagina „Salvate”    (#view-saved) -> #saved-container
   4. Pagina „Statistici” (#view-stats) -> #overview-container  (Chart.js)

   Depinde de:  apiFetch() din api.js (Omul 1)
   Folosește dacă există: openLot(id) (Omul 3), switchView(), openLexiconTerm(),
                          showStatus()/hideStatus() (Omul 1)
   Chart.js se încarcă singur de pe CDN când se deschide pagina Statistici.
   ===================================================================== */
(function () {
  'use strict';

  /* ---------- 1. CONFIGURARE ---------- */
  const CFG = {
    favKey: 'zebrahack.favorite.v1',
    cmpKey: 'zebrahack.compara.v1',
    maxCompare: 3,
    topDirectii: 15,
    chartJsUrl: 'https://cdn.jsdelivr.net/npm/chart.js@4.4.7/dist/chart.umd.js',
    endpoints: {
      statistici: '/partizi/statistici',
      // se încearcă pe rând până vine ceva pe direcții
      grupari: ['directie', 'directie_silvica', 'directia', 'ds'],
      disponibil: '/romsilva/disponibil',
      geo: '/partizi/geo',   // are `sursa` pe fiecare partidă -> putem separa Romsilva de ASFOR
      lista: '/partizi',
      partida: (id) => '/partizi/' + encodeURIComponent(id),
    },
  };

  // Numele câmpurilor din API. Primele sunt cele reale (văzute în map-and-modal.js),
  // restul sunt variante de rezervă. snake_case / camelCase nu contează.
  const F = {
    id: ['id', 'idPartida', 'partidaId'],
    cod: ['cod', 'codPartida', 'numarPartida', 'nrPartida'],
    nume: ['denumire', 'nume', 'titlu', 'name'],
    directie: ['directie', 'directia', 'directieSilvica', 'ds'],
    ocol: ['ocol', 'ocolSilvic'],
    judet: ['judet', 'county'],
    specii: ['specii', 'esente'],
    speciePrincipala: ['speciePrincipala', 'specieDominanta', 'specie', 'esenta'],
    volum: ['volumMc', 'volum', 'volumM3', 'volumTotal', 'volumTotalMc'],
    pretM3: ['pretLeiMc', 'pretLeiM3', 'pretM3', 'pretMc', 'pretUnitar'],
    pretTotal: ['pretTotal', 'pretPornire', 'pret', 'valoare'],
    mod: ['tipVanzare', 'modVanzare', 'mod'],
    data: ['dataLicitatie', 'dataVanzare', 'data'],
    zone: ['zoneProtejate', 'zonaProtejata', 'ariiProtejate', 'natura2000', 'protejat'],
    // statistici pe direcție
    // /partizi/statistici?grupare=directie -> { grupare, date: [{ cod, nr_partizi, volum_mc, pret_mediu_lei_mc }] }
    // /romsilva/disponibil -> { date: [{ directie, directie_cheie, an, volum_mc, pe_picior_mc, fasonat_mc }] }
    grup: ['directie', 'directia', 'directieSilvica', 'eticheta', 'denumire', 'nume', 'grup', 'cheie', 'valoare', 'name', 'label', 'cod'],
    nrPartizi: ['numarPartizi', 'nrPartizi', 'partizi', 'numar', 'count', 'nr'],
    volumVanzare: ['volumMc', 'volumTotalMc', 'volumTotal', 'volum', 'volumM3', 'totalVolum'],
    pretMediu: ['pretMediuLeiMc', 'pretLeiMcMediu', 'pretMediuMc', 'pretMediu', 'pretMediuM3', 'pretLeiMc'],
    volumDisponibil: ['volumDisponibilMc', 'volumDisponibil', 'disponibilMc', 'disponibil', 'volumMc', 'volum', 'total'],
  };

  /* ---------- 2. UTILITARE ---------- */
  const $ = (sel, root) => (root || document).querySelector(sel);
  const esc = (s) =>
    String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const normKey = (k) => String(k).toLowerCase().replace(/[^a-z0-9]/g, '');

  function pick(obj, keys) {
    if (!obj || typeof obj !== 'object') return undefined;
    const map = {};
    for (const k of Object.keys(obj)) map[normKey(k)] = obj[k];
    for (const k of keys) {
      const v = map[normKey(k)];
      if (v !== undefined && v !== null && v !== '') return v;
    }
    return undefined;
  }

  // Rezervă: prima cheie care CONȚINE un cuvânt (ex. „volum_disponibil_2026_mc”).
  function pickLike(obj, words, opts) {
    if (!obj || typeof obj !== 'object') return undefined;
    const o = opts || {};
    for (const k of Object.keys(obj)) {
      const nk = normKey(k);
      if (!words.some((w) => nk.includes(w)) || (o.avoid || []).some((w) => nk.includes(w))) continue;
      const v = obj[k];
      if (v == null || v === '') continue;
      if (o.numeric && num(v) == null) continue;
      if (o.text && (typeof v !== 'string' || /^[\d\s.,]+$/.test(v))) continue;
      return v;
    }
    return undefined;
  }

  function num(v) {
    if (v == null || v === '') return null;
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (typeof v === 'object') return Array.isArray(v) ? null : num(pick(v, ['valoare', 'value', 'total']));
    let s = String(v).trim().replace(/[^\d.,-]/g, '');
    if (s.includes(',') && s.includes('.')) {
      s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    } else if (s.includes(',')) s = s.replace(',', '.');
    const n = parseFloat(s);
    return Number.isFinite(n) ? n : null;
  }

  function textOf(v) {
    if (v == null) return '';
    if (Array.isArray(v)) return v.map(textOf).filter(Boolean).join(', ');
    if (typeof v === 'object') return textOf(pick(v, ['eticheta', 'denumire', 'nume', 'name', 'specie', 'label', 'cod']));
    return String(v).trim();
  }

  const nf0 = new Intl.NumberFormat('ro-RO', { maximumFractionDigits: 0 });
  const nf1 = new Intl.NumberFormat('ro-RO', { maximumFractionDigits: 1 });
  const nf2 = new Intl.NumberFormat('ro-RO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const nfCompact = new Intl.NumberFormat('ro-RO', { notation: 'compact', maximumFractionDigits: 1 });
  const fmtNr = (n) => (n == null ? '—' : nf0.format(n));
  const fmtM3 = (n) => (n == null ? '—' : nf0.format(n) + ' m³');
  const fmtLei = (n) => (n == null ? '—' : nf0.format(n) + ' lei');
  const fmtLeiM3 = (n) => (n == null ? '—' : nf2.format(n) + ' lei/m³');
  const fmtPct = (n) => (n == null ? '—' : nf1.format(n) + '%');
  function fmtDate(v) {
    const d = new Date(v);
    return isNaN(d) ? String(v) : d.toLocaleDateString('ro-RO', { day: '2-digit', month: 'short', year: 'numeric' });
  }
  function cssVar(name, fallback) {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  }
  // funcțiile colegilor declarate cu `const` nu apar pe window, dar se văd global
  function teamFn(name) {
    if (typeof window[name] === 'function') return window[name];
    try {
      return new Function(`return typeof ${name} === 'function' ? ${name} : null;`)();
    } catch (e) {
      return null;
    }
  }

  async function callApi(endpoint, params) {
    const api = teamFn('apiFetch') || teamFn('apiGet');
    if (!api) throw new Error('apiFetch() lipsește — api.js trebuie încărcat înaintea acestui fișier.');
    let res = await api(endpoint, params || {});
    if (typeof Response !== 'undefined' && res instanceof Response) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      res = await res.json();
    }
    return res;
  }

  // Mesaj pentru utilizator: pe pagina Salvate în cutia ei, altfel în bannerul global al Omului 1.
  let msgTimer = null;
  function notify(msg, type) {
    const box = savedRoot && !savedRoot.closest('[hidden]') && $('.sv-msg', savedRoot);
    clearTimeout(msgTimer);
    if (box) {
      box.textContent = msg;
      box.className = 'sv-msg' + (type ? ' sv-msg--' + type : '');
      msgTimer = setTimeout(() => { box.textContent = ''; box.className = 'sv-msg'; }, 4500);
      return;
    }
    const show = teamFn('showStatus');
    const hide = teamFn('hideStatus');
    if (show) {
      show(msg, type === 'error' ? 'error' : 'info');
      msgTimer = setTimeout(() => hide && hide(), 4500);
    }
  }

  /* ---------- 3. NORMALIZAREA UNEI PARTIZI ---------- */
  function modLabel(v) {
    const t = textOf(typeof v === 'object' && v ? pick(v, ['cod', 'eticheta', 'nume']) : v).toLowerCase();
    if (!t) return '';
    if (t.includes('picior')) return 'Pe picior';
    if (t.includes('fason')) return 'Fasonat';
    return t.charAt(0).toUpperCase() + t.slice(1);
  }

  // specii: [{specie:"Fag", volum_marcat_mc: 120}, ...] -> "Fag 120 m³, Brad 40 m³"
  function speciesText(raw) {
    const list = pick(raw, F.specii);
    if (Array.isArray(list) && list.length) {
      return list
        .map((s) => {
          if (!s || typeof s !== 'object') return { n: String(s), v: null, p: null };
          return {
            n: textOf(pick(s, ['specie', 'nume', 'denumire', 'name'])),
            v: num(pick(s, ['volumMarcatMc', 'volumMc', 'volum'])),
            p: num(pick(s, ['procent', 'pondere'])),
          };
        })
        .filter((s) => s.n)
        .sort((a, b) => (b.v || 0) - (a.v || 0))
        .map((s) => s.n + (s.v != null ? ` ${nf0.format(s.v)} m³` : s.p != null ? ` ${nf0.format(s.p)}%` : ''))
        .join(', ');
    }
    if (typeof list === 'string') return list;
    return textOf(pick(raw, F.speciePrincipala));
  }

  // Zone protejate: în fișă vin ca `intersectii` [{denumire}] + `zone_protejate` {straturi, procent};
  // în /partizi/geo vin ca listă. Rezultat: "" (nu știm) / "Nu" / "Da" / nume zone.
  function protectedText(raw) {
    const inter = pick(raw, ['intersectii']);
    if (Array.isArray(inter) && inter.length) {
      return inter.map((z) => textOf(pick(z, ['denumire', 'nume', 'cod']))).filter(Boolean).join(', ') || 'Da';
    }
    const z = pick(raw, F.zone);
    if (z == null || z === '') return '';
    if (z === true || /^(true|da|yes)$/i.test(String(z))) return 'Da';
    if (z === false || /^(false|nu|no)$/i.test(String(z))) return 'Nu';
    if (Array.isArray(z)) return z.length ? z.map(textOf).filter(Boolean).join(', ') || 'Da' : 'Nu';
    if (typeof z === 'object') {
      const s = pick(z, ['straturi', 'zone', 'lista']);
      if (Array.isArray(s)) return s.length ? 'Da' : 'Nu';
      const pr = num(pick(z, ['procent']));
      return pr != null ? (pr > 0 ? 'Da' : 'Nu') : '';
    }
    return textOf(z);
  }

  function normalizePartida(raw) {
    if (raw == null) return null;
    if (typeof raw !== 'object') return { id: String(raw) };
    if (raw.type === 'Feature' && raw.properties) raw = { id: raw.id, ...raw.properties };
    const rawId = pick(raw, F.id) ?? pick(raw, F.cod);
    const cod = textOf(pick(raw, F.cod));
    const volum = num(pick(raw, F.volum));
    let pretM3 = num(pick(raw, F.pretM3));
    let pret = num(pick(raw, F.pretTotal));
    if (pretM3 == null && pret != null && volum) pretM3 = pret / volum;
    if (pret == null && pretM3 != null && volum != null) pret = pretM3 * volum;
    return {
      id: rawId != null ? String(rawId) : null,
      cod,
      nume: textOf(pick(raw, F.nume)) || (cod ? `Partida ${cod}` : rawId != null ? `Partida ${rawId}` : 'Partidă'),
      directie: textOf(pick(raw, F.directie)),
      ocol: textOf(pick(raw, F.ocol)),
      judet: textOf(pick(raw, F.judet)),
      specie: speciesText(raw),
      mod: modLabel(pick(raw, F.mod)),
      volum,
      pretM3,
      pret,
      data: textOf(pick(raw, F.data)),
      protejat: protectedText(raw),
    };
  }

  const isBare = (p) => p && p.volum == null && p.pretM3 == null && !p.directie;
  const isProtected = (p) => !!p.protejat && p.protejat !== 'Nu';
  const badgeClass = (mod) => (mod === 'Fasonat' ? 'badge-fasonat' : mod === 'Pe picior' ? 'badge-picior' : '');

  /* ---------- 4. LOCALSTORAGE ---------- */
  function loadList(key) {
    try {
      const a = JSON.parse(localStorage.getItem(key) || '[]');
      return Array.isArray(a) ? a.filter((p) => p && p.id) : [];
    } catch (e) {
      return [];
    }
  }
  function saveList(key, list) {
    try {
      localStorage.setItem(key, JSON.stringify(list));
      return true;
    } catch (e) {
      notify('Nu am putut salva în browser (memorie plină sau navigare privată).', 'error');
      return false;
    }
  }

  let favs = loadList(CFG.favKey);
  let cmp = loadList(CFG.cmpKey);
  const registry = new Map(); // partizi „văzute” (din favButtonHTML), ca să nu cerem API-ul degeaba
  const enriching = new Set();

  const isFavorite = (id) => favs.some((p) => p.id === String(id));
  const isInCompare = (id) => cmp.some((p) => p.id === String(id));
  const getFavorites = () => favs.map((p) => ({ ...p }));
  const getCompareList = () => cmp.map((p) => p.id);

  // Din orice primim (obiect, id, JSON, element HTML) facem o partidă cu cât mai multe date.
  function resolve(arg) {
    let p = null;
    if (arg == null) return null;
    if (typeof Element !== 'undefined' && arg instanceof Element) {
      return resolve(arg.dataset.partida || arg.dataset.favId || arg.dataset.id);
    }
    if (typeof arg === 'string' && arg.trim().startsWith('{')) {
      try { p = normalizePartida(JSON.parse(arg)); } catch (e) { return null; }
    } else if (typeof arg === 'object') {
      p = normalizePartida(arg);
    } else {
      const id = String(arg);
      p = registry.get(id) || favs.find((x) => x.id === id) || cmp.find((x) => x.id === id) || { id };
    }
    return p && p.id ? { ...p } : null;
  }

  // Cerem fișa completă (/partizi/{id}) în fundal și completăm datele salvate.
  async function enrich(id) {
    if (enriching.has(id)) return;
    enriching.add(id);
    try {
      const res = await callApi(CFG.endpoints.partida(id));
      const obj = res && !Array.isArray(res) && res.data && typeof res.data === 'object' ? res.data : res;
      const full = normalizePartida(Array.isArray(obj) ? obj[0] : obj);
      if (!full) return;
      const merge = (old) => {
        const out = { ...old };
        for (const [k, v] of Object.entries(full)) if (v != null && v !== '' && k !== 'id') out[k] = v;
        return out;
      };
      let touched = false;
      favs = favs.map((p) => (p.id === id ? ((touched = true), merge(p)) : p));
      cmp = cmp.map((p) => (p.id === id ? ((touched = true), merge(p)) : p));
      if (touched) {
        saveList(CFG.favKey, favs);
        saveList(CFG.cmpKey, cmp);
        renderSaved();
      }
    } catch (e) {
      console.warn('[saved-and-stats] nu am putut completa partida', id, e);
    } finally {
      enriching.delete(id);
    }
  }

  // ---- Favorite ----
  // Sincron: întoarce imediat true/false (fișa Omului 3 citește isFavorite() imediat după).
  function toggleFavorite(arg) {
    const p = resolve(arg);
    if (!p) return false;
    if (isFavorite(p.id)) {
      removeFavorite(p.id);
      return false;
    }
    favs.push({ ...p, savedAt: new Date().toISOString() });
    if (!saveList(CFG.favKey, favs)) { favs.pop(); return false; }
    favoritesChanged(p.id, true);
    if (isBare(p) || !p.specie) enrich(p.id);
    return true;
  }
  function removeFavorite(id) {
    id = String(id);
    favs = favs.filter((p) => p.id !== id);
    saveList(CFG.favKey, favs);
    favoritesChanged(id, false);
  }
  function clearFavorites() {
    favs = [];
    saveList(CFG.favKey, favs);
    favoritesChanged(null, false);
  }
  function favoritesChanged(id, on) {
    syncFavButtons();
    renderSaved();
    document.dispatchEvent(
      new CustomEvent('favorites:changed', { bubbles: true, detail: { id, isFavorite: on, count: favs.length } })
    );
  }

  // ---- Comparație (contractul cu harta Omului 3) ----
  function addToCompare(arg) {
    const p = resolve(arg);
    if (!p) return false;
    if (isInCompare(p.id)) return true;
    if (cmp.length >= CFG.maxCompare) {
      notify(`Poți compara maximum ${CFG.maxCompare} partizi. Scoate una din comparație mai întâi.`, 'error');
      return false;
    }
    cmp.push(p);
    saveList(CFG.cmpKey, cmp);
    compareChanged();
    if (isBare(p) || !p.specie) enrich(p.id);
    return true;
  }
  function removeFromCompare(id) {
    id = String(id);
    cmp = cmp.filter((p) => p.id !== id);
    saveList(CFG.cmpKey, cmp);
    compareChanged();
  }
  function clearCompare() {
    cmp = [];
    saveList(CFG.cmpKey, cmp);
    compareChanged();
  }
  function compareChanged() {
    renderSaved();
    renderCompareBar();
    window.dispatchEvent(new CustomEvent('compare:changed', { detail: { ids: getCompareList() } }));
  }

  // ---- Butonul-stea pentru carduri (Omul 2) ----
  function favButtonHTML(partida, opts) {
    const p = normalizePartida(partida);
    if (!p || !p.id) return '';
    registry.set(p.id, p);
    const on = isFavorite(p.id);
    return `<button type="button" class="fav-btn ${on ? 'is-fav' : ''} ${esc((opts && opts.className) || '')}" data-fav-toggle data-fav-id="${esc(p.id)}"
      aria-pressed="${on}" title="${on ? 'Scoate din salvate' : 'Salvează partida'}"><span aria-hidden="true">${on ? '★' : '☆'}</span><span class="fav-btn-label">${on ? 'Salvată' : 'Salvează'}</span></button>`;
  }
  function syncFavButtons() {
    document.querySelectorAll('[data-fav-toggle]').forEach((el) => {
      const on = isFavorite(el.dataset.favId);
      el.classList.toggle('is-fav', on);
      el.setAttribute('aria-pressed', String(on));
      el.title = on ? 'Scoate din salvate' : 'Salvează partida';
      const icon = el.querySelector('[aria-hidden]');
      const label = el.querySelector('.fav-btn-label');
      if (icon) icon.textContent = on ? '★' : '☆';
      if (label) label.textContent = on ? 'Salvată' : 'Salvează';
    });
  }
  document.addEventListener(
    'click',
    (e) => {
      const btn = e.target.closest && e.target.closest('[data-fav-toggle]');
      if (!btn) return;
      e.preventDefault();
      e.stopPropagation(); // să nu deschidă și fișa cardului
      toggleFavorite(btn.dataset.partida || btn.dataset.favId);
    },
    true
  );

  // Alt tab al aceluiași site a schimbat lista -> ne sincronizăm.
  window.addEventListener('storage', (e) => {
    if (e.key === CFG.favKey) {
      favs = loadList(CFG.favKey);
      syncFavButtons();
      renderSaved();
    } else if (e.key === CFG.cmpKey) {
      cmp = loadList(CFG.cmpKey);
      compareChanged();
    }
  });

  /* ---------- 5. BARA „COMPARĂ” (apare pe hartă când ai ales partizi) ---------- */
  let bar = null;
  let currentView = null;

  function renderCompareBar() {
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'cmp-bar';
      bar.setAttribute('role', 'region');
      bar.setAttribute('aria-label', 'Partizi alese pentru comparație');
      bar.hidden = true;
      bar.addEventListener('click', (e) => {
        const b = e.target.closest('[data-cmp]');
        if (!b) return;
        if (b.dataset.cmp === 'clear') clearCompare();
        else if (b.dataset.cmp === 'open') openComparison();
      });
      document.body.appendChild(bar);
    }
    const show = cmp.length > 0 && currentView !== 'view-saved' && currentView !== 'view-intro';
    bar.hidden = !show;
    if (show) {
      const slots = Array.from({ length: CFG.maxCompare }, (_, i) =>
        `<span class="cmp-slot ${i < cmp.length ? 'is-on' : ''}" aria-hidden="true">${i + 1}</span>`).join('');
      bar.innerHTML = `
        <div class="cmp-bar-slots">${slots}</div>
        <p class="cmp-bar-text"><strong>${cmp.length} din ${CFG.maxCompare}</strong> partizi de comparat</p>
        <button type="button" class="btn btn-primary cmp-bar-open" data-cmp="open" ${cmp.length < 2 ? 'disabled' : ''}>
          ${cmp.length < 2 ? 'Mai alege una' : 'Compară'}</button>
        <button type="button" class="cmp-bar-clear" data-cmp="clear" aria-label="Golește comparația">✕</button>`;
    }
    // harta Omului 3 își ridică cardul deasupra barei
    const map = document.getElementById('map');
    if (map) map.style.setProperty('--map-compare-bar-h', show ? bar.offsetHeight + 12 + 'px' : '0px');
  }

  function openComparison() {
    const go = teamFn('switchView');
    if (go) go('view-saved');
    renderSaved();
    requestAnimationFrame(() => {
      const target = savedRoot && $('.sv-compare', savedRoot);
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  /* ---------- 6. PAGINA „SALVATE” ---------- */
  let savedRoot = null;

  function renderSaved() {
    savedRoot = savedRoot || document.getElementById('saved-container');
    if (!savedRoot) return;
    savedRoot.innerHTML = `
      <section class="sv">
        <header class="sv-head">
          <div>
            <h2>Partizi salvate ${favs.length ? `<span class="sv-count">${favs.length}</span>` : ''}</h2>
            <p class="sv-sub">Rămân aici și după ce închizi pagina. Bifează <strong>2 sau 3</strong> ca să le compari.</p>
          </div>
          ${favs.length ? `<div class="sv-actions">
            <button type="button" class="btn btn-secondary" data-action="export-favs">Descarcă lista (CSV)</button>
            <button type="button" class="btn btn-secondary sv-danger" data-action="clear-favs">Golește lista</button>
          </div>` : ''}
        </header>
        <div class="sv-msg" role="status" aria-live="polite"></div>
        ${favs.length ? `<div class="sv-grid">${favs.map(cardHTML).join('')}</div>` : emptyHTML()}
        <section class="sv-compare" aria-labelledby="sv-compare-title">${compareHTML()}</section>
      </section>`;
  }

  function emptyHTML() {
    return `
      <div class="card empty-state sv-empty">
        <div class="sv-empty-icon" aria-hidden="true">☆</div>
        <h3>Nu ai salvat încă nicio partidă</h3>
        <p>Pe hartă, deschide fișa unei partizi și apasă <strong>Salvează</strong>. O regăsești aici oricând.</p>
        <button type="button" class="btn btn-primary" data-action="goto-catalog">Caută pe hartă</button>
      </div>`;
  }

  function cardHTML(p) {
    const inCmp = isInCompare(p.id);
    const full = !inCmp && cmp.length >= CFG.maxCompare;
    const loc = [p.directie && `DS ${p.directie.replace(/^DS\s+/i, '')}`, p.ocol && `Ocol ${p.ocol.replace(/^(OS|Ocol(ul)?( Silvic)?)\s+/i, '')}`]
      .filter(Boolean).join(' · ');
    const loading = enriching.has(p.id) && isBare(p);
    return `
      <article class="card sv-card ${inCmp ? 'is-selected' : ''}">
        <div class="sv-card-top">
          <label class="sv-pick ${full ? 'is-disabled' : ''}" title="${full ? `Ai deja ${CFG.maxCompare} partizi în comparație` : ''}">
            <input type="checkbox" data-action="compare" data-id="${esc(p.id)}" ${inCmp ? 'checked' : ''}>
            <span>Compară</span>
          </label>
          ${p.mod ? `<span class="badge ${badgeClass(p.mod)}">${esc(p.mod)}</span>` : ''}
        </div>
        <h3 class="sv-card-title">${esc(p.nume)}</h3>
        ${loc ? `<p class="sv-card-loc">${esc(loc)}</p>` : ''}
        ${isProtected(p) ? `<button type="button" class="badge badge-alerta sv-protected" data-action="lexicon" title="Ce înseamnă?">⚠ Zonă protejată</button>` : ''}
        ${loading ? '<p class="sv-loading">Se încarcă detaliile…</p>' : `
        <dl class="sv-facts">
          <div><dt>Volum</dt><dd>${fmtM3(p.volum)}</dd></div>
          <div><dt>Preț de pornire</dt><dd class="price">${fmtLeiM3(p.pretM3)}</dd></div>
          <div class="sv-facts-wide"><dt>Specii</dt><dd class="${p.specie ? '' : 'sv-unknown'}">${esc(p.specie || 'Specie necunoscută')}</dd></div>
        </dl>`}
        <div class="sv-card-actions">
          <button type="button" class="btn btn-secondary" data-action="details" data-id="${esc(p.id)}">Vezi fișa</button>
          <button type="button" class="sv-link-danger" data-action="remove" data-id="${esc(p.id)}">Șterge</button>
        </div>
      </article>`;
  }

  function compareHTML() {
    if (cmp.length < 2) {
      return `<h3 id="sv-compare-title" class="sv-compare-h">Comparație</h3>
        <p class="sv-compare-hint">${cmp.length === 1
          ? `Ai ales <strong>${esc(cmp[0].nume)}</strong>. Mai alege încă una (de aici sau de pe hartă) ca să vezi comparația.`
          : 'Alege 2–3 partizi (bifa „Compară” de mai sus sau butonul „+ Compară” de pe hartă) și apar aici una lângă alta.'}</p>`;
    }
    const prices = cmp.map((p) => p.pretM3).filter((v) => v != null);
    const minPrice = prices.length > 1 ? Math.min(...prices) : null;
    const isBest = (p) => minPrice != null && p.pretM3 === minPrice;

    const rows = [
      ['Mod de vânzare', (p) => (p.mod ? `<span class="badge ${badgeClass(p.mod)}">${esc(p.mod)}</span>` : '—')],
      ['Direcție silvică', (p) => esc(p.directie || '—')],
      ['Ocol silvic', (p) => esc(p.ocol || '—')],
      ['Volum', (p) => fmtM3(p.volum)],
      ['Preț de pornire', (p) => {
        const diff = minPrice && p.pretM3 != null && p.pretM3 !== minPrice
          ? `<span class="sv-diff">+${nf1.format(((p.pretM3 - minPrice) / minPrice) * 100)}% față de cea mai ieftină</span>` : '';
        return `<strong class="price">${fmtLeiM3(p.pretM3)}</strong>${diff}`;
      }, 'sv-row-price'],
      ['Total la pornire', (p) => fmtLei(p.pret)],
      ['Specii', (p) => (p.specie ? esc(p.specie) : '<span class="sv-unknown">Specie necunoscută</span>')],
      ['Zonă protejată', (p) => (!p.protejat ? '—' : isProtected(p) ? `<span class="badge badge-alerta">⚠ ${esc(p.protejat)}</span>` : 'Nu')],
    ];

    return `
      <div class="card sv-compare-card">
        <div class="sv-compare-top">
          <h3 id="sv-compare-title" class="sv-compare-h">Comparație (${cmp.length} partizi)</h3>
          <div class="sv-actions">
            <button type="button" class="btn btn-secondary" data-action="export-cmp">Descarcă comparația (CSV)</button>
            <button type="button" class="btn btn-secondary" data-action="clear-cmp">Golește</button>
          </div>
        </div>
        <div class="sv-table-scroll">
          <table class="sv-table">
            <thead><tr>
              <th scope="col"><span class="visually-hidden">Caracteristică</span></th>
              ${cmp.map((p, i) => `<th scope="col" class="${isBest(p) ? 'is-best' : ''}">
                <span class="sv-nr">${i + 1}</span> ${esc(p.nume)}
                ${isBest(p) ? '<span class="sv-best-tag">✓ Cel mai mic preț/m³</span>' : ''}
                <span class="sv-th-actions">
                  <button type="button" class="sv-link" data-action="details" data-id="${esc(p.id)}">Fișa</button>
                  <button type="button" class="sv-link" data-action="uncompare" data-id="${esc(p.id)}">Scoate</button>
                  ${isFavorite(p.id) ? '' : `<button type="button" class="sv-link" data-action="save" data-id="${esc(p.id)}">☆ Salvează</button>`}
                </span>
              </th>`).join('')}
            </tr></thead>
            <tbody>${rows.map(([label, fn, cls]) => `<tr class="${cls || ''}"><th scope="row">${label}</th>
              ${cmp.map((p) => `<td class="${isBest(p) ? 'is-best' : ''}">${fn(p)}</td>`).join('')}</tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>`;
  }

  function onSavedClick(e) {
    const el = e.target.closest('[data-action]');
    if (!el || !savedRoot.contains(el)) return;
    const id = el.dataset.id;
    switch (el.dataset.action) {
      case 'compare': return; // tratat la "change"
      case 'remove': {
        const p = favs.find((x) => x.id === id);
        removeFavorite(id);
        notify(`„${p ? p.nume : 'Partida'}” a fost scoasă din salvate.`);
        return;
      }
      case 'clear-favs':
        if (window.confirm(`Ștergi toate cele ${favs.length} partizi salvate?`)) clearFavorites();
        return;
      case 'export-favs':
        exportCsv(favs, 'partizi-salvate');
        return notify(`Am descărcat ${favs.length} partizi în format CSV.`, 'ok');
      case 'export-cmp':
        exportCsv(cmp, 'comparatie-partizi');
        return notify('Am descărcat comparația în format CSV.', 'ok');
      case 'clear-cmp': return clearCompare();
      case 'uncompare': return removeFromCompare(id);
      case 'save': return toggleFavorite(id);
      case 'goto-catalog': { const go = teamFn('switchView'); if (go) go('view-catalog'); return; }
      case 'lexicon': { const f = teamFn('openLexiconTerm'); if (f) f('Zonă protejată'); return; }
      case 'details': {
        const open = teamFn('openLot') || teamFn('openPartidaModal');
        if (open) open(id);
        else notify('Fișa partidei nu e disponibilă încă.', 'error');
      }
    }
  }

  function onSavedChange(e) {
    const box = e.target;
    if (box.dataset.action !== 'compare') return;
    if (box.checked) {
      if (!addToCompare(box.dataset.id)) box.checked = false;
    } else {
      removeFromCompare(box.dataset.id);
    }
  }

  /* ---------- 7. EXPORT CSV (se deschide corect în Excel RO) ---------- */
  function exportCsv(list, name) {
    const cols = [
      ['Cod partidă', 'cod'], ['Denumire', 'nume'], ['Direcție silvică', 'directie'], ['Ocol silvic', 'ocol'],
      ['Județ', 'judet'], ['Mod vânzare', 'mod'], ['Specii', 'specieCsv'], ['Zonă protejată', 'protejat'],
      ['Volum (m3)', 'volum'], ['Preț pornire (lei/m3)', 'pretM3'], ['Total la pornire (lei)', 'pret'],
    ];
    const cell = (v) => {
      if (v == null) return '';
      let s;
      if (typeof v === 'number') s = String(Math.round(v * 100) / 100).replace('.', ',');
      else if (typeof v === 'object') s = '="' + v.textCode + '"';
      else {
        s = String(v);
        if (/^[=+\-@]/.test(s)) s = "'" + s; // fără formule injectate în Excel
      }
      return /[";\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const lines = [cols.map((c) => cell(c[0])).join(';')];
    for (const p of list) {
      const row = { ...p, cod: { textCode: p.cod || p.id }, specieCsv: p.specie || 'Specie necunoscută' };
      lines.push(cols.map((c) => cell(row[c[1]])).join(';'));
    }
    const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${name}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /* ---------- 8. PAGINA „STATISTICI” ---------- */
  const ov = { open: new Set(), raw: null, root: null, loading: false, loaded: false, rows: [], warnings: [], showAll: false, sort: { key: 'disponibil', dir: -1 }, query: '', chart: null };

  const dirKey = (name) =>
    String(name || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
      .replace(/^(directia silvica|directia|d\.?\s?s\.?)\s+/, '').replace(/[^a-z0-9]/g, '');

  // Caută ORIUNDE în răspuns (până la 5 niveluri) lista care arată cel mai mult a „rânduri pe direcții”.
  function findRows(res, allowNumberMap) {
    const candidates = [];
    const isPlain = (x) => x && typeof x === 'object' && !Array.isArray(x);
    const visit = (v, depth) => {
      if (!v || typeof v !== 'object' || depth > 5) return;
      if (Array.isArray(v)) {
        if (v.length && v.every(isPlain)) candidates.push(v.map(flatten));
        return;
      }
      const entries = Object.entries(v);
      // { "Suceava": {...}, "Neamț": {...} }
      if (entries.length >= 3 && entries.every(([, x]) => isPlain(x))) {
        candidates.push(entries.map(([k, x]) => ({ directie: k, ...flatten(x) })));
      }
      // { "Suceava": 12345, ... }  — doar pentru disponibil
      if (allowNumberMap && entries.length >= 3 && entries.every(([k, x]) => !isPlain(x) && num(x) != null && /[a-z]/i.test(k))) {
        candidates.push(entries.map(([k, x]) => ({ directie: k, volum: x })));
      }
      for (const [, x] of entries) visit(x, depth + 1);
    };
    visit(res, 0);
    const score = (arr) => {
      const r = arr[0] || {};
      const hasName = !!dirName(r);
      const hasNum = Object.values(r).some((x) => typeof x === 'number' || (typeof x === 'string' && /^\s*-?[\d.,]+\s*$/.test(x)));
      return (hasName ? 1000 : 0) + (hasNum ? 500 : 0) + Math.min(arr.length, 100);
    };
    candidates.sort((a, b) => score(b) - score(a));
    return candidates[0] || [];
  }

  // { directie: {nume:"X"}, totaluri: {volum_mc: 5} } -> adăugăm și câmpurile din obiectele interioare
  function flatten(r) {
    const out = { ...r };
    for (const [k, v] of Object.entries(r)) {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        for (const [k2, v2] of Object.entries(v)) {
          if (v2 == null || typeof v2 === 'object') continue;
          if (!(k2 in out)) out[k2] = v2;
          out[k + '_' + k2] = v2;
        }
      }
    }
    return out;
  }

  // numele direcției: primul câmp text care NU e un număr (ex. „valoare: 123” nu e un nume)
  function dirName(r) {
    for (const k of F.grup) {
      const t = textOf(pick(r, [k]));
      if (t && !/^[\d\s.,]+$/.test(t)) return t;
    }
    const like = textOf(pickLike(r, ['directi', 'nume', 'denumire', 'eticheta'], { avoid: ['id', 'cod'], text: true }));
    if (like) return like;
    // ultima variantă: primul câmp text care pare un nume (nu „m3”, nu „lei”, nu un cod)
    for (const [k, v] of Object.entries(r || {})) {
      if (typeof v !== 'string' || v.length < 3 || /^[\d\s.,-]+$/.test(v)) continue;
      if (/^(id|cod|tip|unitate|grupare|moneda|url|link|an)$/i.test(k) || /unitat|moned|url/i.test(k)) continue;
      return v.trim();
    }
    return '';
  }

  function parseStatistici(res) {
    const _res = res;
    const raw = findRows(res, false);
    const rows = raw.map((r) => {
      const vanzare = num(pick(r, F.volumVanzare)) ?? num(pickLike(r, ['volum'], { numeric: true }));
      let pretM3 = num(pick(r, F.pretMediu)) ?? num(pickLike(r, ['pret'], { numeric: true, avoid: ['total', 'suma', 'min', 'max'] }));
      if (pretM3 == null && vanzare) {
        const tot = num(pickLike(r, ['valoare', 'prettotal', 'suma'], { numeric: true }));
        if (tot != null) pretM3 = tot / vanzare;
      }
      return {
        directie: dirName(r),
        nrPartizi: num(pick(r, F.nrPartizi)) ?? num(pickLike(r, ['partiz', 'numar', 'count'], { numeric: true })),
        vanzare,
        pretM3,
      };
    }).filter((r) => r.directie);
    diagnose('/partizi/statistici', raw, rows, ['nrPartizi', 'vanzare', 'pretM3'], _res);
    return rows;
  }

  function parseDisponibil(res) {
    const raw = findRows(res, true);
    const rows = raw.map((r) => ({
      directie: dirName(r),
      cheie: textOf(pick(r, ['directieCheie', 'cheie'])),
      disponibil: num(pick(r, F.volumDisponibil)) ?? num(pickLike(r, ['disponibil', 'volum'], { numeric: true })),
      pePicior: num(pick(r, ['pePiciorMc', 'pePicior'])),
      fasonat: num(pick(r, ['fasonatMc', 'fasonat'])),
    })).filter((r) => r.directie);
    diagnose('/romsilva/disponibil', raw, rows, ['disponibil'], res);
    return rows;
  }

  function diagnose(endpoint, raw, rows, keys, res) {
    const missing = keys.filter((k) => rows.length && rows.every((r) => r[k] == null));
    if (!rows.length || missing.length) {
      console.warn(`[saved-and-stats] ${endpoint}: nu am recunoscut ${!rows.length ? 'direcțiile' : missing.join(', ')}. ` +
        'Răspunsul complet:', res);
    }
  }

  // Catalogul conține două surse (api-docs): id „RS26-…” = catalogul Romsilva 2026,
  // id „APV-…” = ASFOR. Doar RS26 se compară corect cu disponibilul Romsilva.
  function sourceOf(props, id) {
    if (/^RS26/i.test(id)) return 'rs';
    if (/^APV/i.test(id)) return 'alt';
    const sv = props.sursa;
    const code = String(sv && typeof sv === 'object' ? sv.cod || sv.eticheta || '' : sv || '').toLowerCase();
    if (code.includes('romsilva')) return 'rs';
    if (code) return 'alt';
    return null;
  }

  function catalogFromGeo(geo) {
    const feats = (geo && (geo.features || (geo.date && geo.date.features))) || [];
    const map = new Map();
    const seen = new Set();
    let known = 0, rsTotal = 0, dupTotal = 0;
    for (const f of feats) {
      const pr = f.properties || f;
      const id = String(pr.id ?? f.id ?? '');
      const src = sourceOf(pr, id);
      if (src) known++;
      const name = textOf(pr.directie);
      if (!name) continue;
      const k = dirKey(name);
      if (!map.has(k)) map.set(k, { directie: name, nrPartizi: 0, vanzare: 0, pv: 0, vp: 0, nrAlt: 0, altVol: 0,
        cPicior: 0, cFas: 0, lots: [], dupNr: 0, dupVol: 0, dupLots: [] });
      const r = map.get(k);
      const vol = num(pr.volum_mc ?? pr.volum) || 0;
      const pret = num(pr.pret_lei_mc);
      if (src === 'alt') { r.nrAlt++; r.altVol += vol; continue; }
      rsTotal++;
      const lot = { id, cod: textOf(pr.cod), ocol: textOf(pr.ocol), vol, tip: modLabel(pr.tip_vanzare), pret };
      // aceeași partidă scoasă din nou la licitație: același cod în același ocol
      const key = lot.cod ? `${k}|${dirKey(lot.ocol)}|${lot.cod}` : null;
      if (key && seen.has(key)) { dupTotal++; r.dupNr++; r.dupVol += vol; r.dupLots.push(lot); continue; }
      if (key) seen.add(key);
      r.lots.push(lot);
    }
    // Dacă „duplicatele” sunt foarte multe, codul nu e unic pe ocol -> nu le scoatem (ar fi greșit).
    const dedupe = rsTotal > 0 && dupTotal / rsTotal < 0.25;
    const rows = [...map.values()].map((r) => {
      const lots = dedupe ? r.lots : r.lots.concat(r.dupLots);
      let nr = 0, vanzare = 0, pv = 0, vp = 0, cPicior = 0, cFas = 0;
      for (const l of lots) {
        nr++; vanzare += l.vol;
        if (l.tip === 'Pe picior') cPicior += l.vol; else if (l.tip === 'Fasonat') cFas += l.vol;
        if (l.pret != null && l.vol > 0) { pv += l.pret * l.vol; vp += l.vol; }
      }
      return { directie: r.directie, nrPartizi: nr, vanzare, pretM3: vp > 0 ? pv / vp : null, nrAlt: r.nrAlt, altVol: r.altVol,
        cPicior, cFas, lots, dupNr: dedupe ? r.dupNr : 0, dupVol: dedupe ? r.dupVol : 0 };
    });
    return { rows, count: feats.length, sourcesKnown: known > 0, dupRemoved: dedupe ? dupTotal : 0 };
  }

  function mergeRows(stats, disp) {
    const byKey = new Map();
    const rows = [];
    const add = (a, b) => (b == null ? a : (a || 0) + b);
    const blank = (name) => ({ directie: name, nrPartizi: null, vanzare: null, disponibil: null, pretM3: null, pePicior: null, fasonat: null, nrAlt: null, altVol: null });
    // 1. disponibil Romsilva: are nume frumos (cu diacritice) + cheie
    for (const d of disp) {
      let r = byKey.get(dirKey(d.directie)) || (d.cheie && byKey.get(dirKey(d.cheie)));
      if (!r) { r = blank(d.directie); rows.push(r); }
      r.disponibil = add(r.disponibil, d.disponibil);
      r.pePicior = add(r.pePicior, d.pePicior);
      r.fasonat = add(r.fasonat, d.fasonat);
      byKey.set(dirKey(d.directie), r);
      if (d.cheie) byKey.set(dirKey(d.cheie), r);
    }
    // 2. statistici din catalog: le potrivim după nume sau după cheie
    for (const s of stats) {
      let r = byKey.get(dirKey(s.directie));
      if (!r) { r = blank(s.directie); rows.push(r); byKey.set(dirKey(s.directie), r); }
      r.nrPartizi = add(r.nrPartizi, s.nrPartizi);
      r.vanzare = add(r.vanzare, s.vanzare);
      r.nrAlt = add(r.nrAlt, s.nrAlt);
      for (const k of ['cPicior', 'cFas', 'lots', 'dupNr', 'dupVol']) if (s[k] !== undefined) r[k] = s[k];
      r.altVol = add(r.altVol, s.altVol);
      if (s.pretM3 != null) r.pretM3 = s.pretM3;
    }
    return rows.map((r) => {
      // catalogul s-a încărcat, dar direcția nu are nicio partidă -> 0, nu „lipsă date”
      if (stats.length && r.nrPartizi == null) { r.nrPartizi = 0; r.vanzare = 0; r.faraPartizi = true; }
      return { ...r, procent: r.vanzare != null && r.disponibil ? (r.vanzare / r.disponibil) * 100 : null };
    });
  }

  function totals(rows) {
    const sum = (k) => {
      const v = rows.map((r) => r[k]).filter((x) => x != null);
      return v.length ? v.reduce((a, b) => a + b, 0) : null;
    };
    const wp = rows.filter((r) => r.pretM3 != null);
    const wVol = wp.reduce((a, r) => a + (r.vanzare || 0), 0);
    const pret = wp.length
      ? wVol > 0 ? wp.reduce((a, r) => a + r.pretM3 * (r.vanzare || 0), 0) / wVol : wp.reduce((a, r) => a + r.pretM3, 0) / wp.length
      : null;
    return { nrPartizi: sum('nrPartizi'), vanzare: sum('vanzare'), disponibil: sum('disponibil'), pretM3: pret, nrAlt: sum('nrAlt'), altVol: sum('altVol') };
  }

  async function loadOverview(force) {
    ov.root = ov.root || document.getElementById('overview-container');
    if (!ov.root || ov.loading || (ov.loaded && !force)) return;
    ov.loading = true;
    ov.root.innerHTML = `<div class="ov-loading" role="status"><span class="ov-spinner" aria-hidden="true"></span>Se încarcă statisticile pe direcții silvice…</div>`;

    // statisticile: încercăm valorile posibile pentru ?grupare= până primim rânduri pe direcții
    const loadStats = async () => {
      let last = null;
      for (const g of CFG.endpoints.grupari) {
        last = await callApi(CFG.endpoints.statistici, { grupare: g });
        const rows = parseStatistici(last);
        if (rows.length) return { raw: last, rows, grupare: g };
      }
      return { raw: last, rows: [], grupare: null };
    };
    // 1) din /partizi/geo, cu sursele separate; 2) rezervă: /partizi/statistici (amestecă sursele)
    const loadCatalog = async () => {
      try {
        const geo = await callApi(CFG.endpoints.geo);
        const c = catalogFromGeo(geo);
        if (c.rows.length && c.sourcesKnown) {
          let fara = null; // partizi fără coordonate (nu sunt în /partizi/geo)
          try {
            const l = await callApi(CFG.endpoints.lista, { limita: 1 });
            const total = num(l && l.pagina && l.pagina.total);
            if (total != null && total > c.count) fara = total - c.count;
          } catch (e) { /* nu e grav */ }
          return { raw: null, rows: c.rows, split: true, fara, dupRemoved: c.dupRemoved };
        }
      } catch (e) {
        console.warn('[saved-and-stats] /partizi/geo a eșuat, folosesc /partizi/statistici', e);
      }
      return { ...(await loadStats()), split: false };
    };
    const [st, di] = await Promise.allSettled([loadCatalog(), callApi(CFG.endpoints.disponibil)]);
    ov.loading = false;

    const why = (r) => (r && r.message) || String(r);
    const warnings = [];
    const stats = st.status === 'fulfilled' ? st.value.rows : [];
    const disp = di.status === 'fulfilled' ? parseDisponibil(di.value) : [];
    ov.raw = {
      statistici: st.status === 'fulfilled' ? st.value.raw : null,
      disponibil: di.status === 'fulfilled' ? di.value : null,
    };
    if (st.status === 'rejected') warnings.push({ text: 'Nu am putut încărca partizile scoase la vânzare (' + why(st.reason) + ').' });
    else if (!stats.length) warnings.push({ text: 'Nu am recunoscut datele despre partizile scoase la vânzare.', src: 'statistici' });
    if (di.status === 'rejected') warnings.push({ text: 'Nu am putut încărca volumul disponibil Romsilva (' + why(di.reason) + ').' });
    else if (!disp.length) warnings.push({ text: 'Nu am recunoscut datele despre volumul disponibil Romsilva.', src: 'disponibil' });

    if (!stats.length && !disp.length) {
      ov.root.innerHTML = `
        <div class="card ov-error" role="alert">
          <h3>Statisticile nu sunt disponibile momentan</h3>
          ${warnings.map(warnHTML).join('')}
          <button type="button" class="btn btn-primary" data-ov="reload">Încearcă din nou</button>
        </div>`;
      return;
    }
    ov.split = st.status === 'fulfilled' && st.value.split;
    ov.fara = st.status === 'fulfilled' ? st.value.fara : null;
    ov.dupRemoved = st.status === 'fulfilled' ? st.value.dupRemoved || 0 : 0;
    ov.open = new Set();
    if (st.status === 'fulfilled' && !st.value.split && stats.length) {
      warnings.push({ text: 'Volumul din catalog include și partizile ASFOR (nu doar Romsilva), așa că în unele direcții poate depăși disponibilul.' });
    }
    ov.rows = mergeRows(stats, disp);
    ov.warnings = warnings;
    ov.loaded = true;
    renderOverview();
  }

  // Avertisment + (pentru echipă) ce a trimis API-ul, ca să putem potrivi câmpurile.
  function warnHTML(w) {
    const raw = w.src && ov.raw && ov.raw[w.src];
    const json = raw == null ? '' : JSON.stringify(raw, null, 2);
    return `<div class="ov-warn" role="status"><p>⚠ ${esc(w.text)}</p>${json ? `
      <details class="ov-debug"><summary>Pentru echipă: ce a trimis API-ul</summary>
        <button type="button" class="btn btn-secondary ov-small" data-ov="copy" data-src="${w.src}">Copiază răspunsul</button>
        <pre>${esc(json.length > 3000 ? json.slice(0, 3000) + '\n…' : json)}</pre>
      </details>` : ''}</div>`;
  }

  const kpiHTML = (label, value, hint) =>
    `<div class="card ov-kpi"><span class="ov-kpi-label">${label}</span><strong class="ov-kpi-value">${value}</strong>${hint ? `<span class="ov-kpi-hint">${hint}</span>` : ''}</div>`;

  function renderOverview() {
    const t = totals(ov.rows);
    const pct = t.vanzare != null && t.disponibil ? (t.vanzare / t.disponibil) * 100 : null;
    const top = ov.rows.filter((r) => r.disponibil != null).sort((a, b) => b.disponibil - a.disponibil)[0];
    const many = ov.rows.length > CFG.topDirectii;

    ov.root.innerHTML = `
      <section class="ov">
        <header class="ov-head">
          <div>
            <h2>Lemnul pe direcții silvice</h2>
            <p class="ov-sub">Unde are Romsilva cel mai mult lemn în 2026, la ce preț și cât din el a ajuns deja în catalog.</p>
          </div>
          <button type="button" class="btn btn-secondary" data-ov="reload">Reîncarcă</button>
        </header>
        ${ov.warnings.map(warnHTML).join('')}

        <div class="ov-kpis">
          ${kpiHTML('Disponibil la Romsilva', fmtM3(t.disponibil), top ? `cel mai mult: ${esc(top.directie)}` : '')}
          ${kpiHTML(ov.split ? 'În catalogul Romsilva' : 'Ajuns în catalog', fmtM3(t.vanzare), pct != null ? fmtPct(pct) + ' din disponibil' : '')}
          ${kpiHTML(ov.split ? 'Partizi Romsilva' : 'Partizi în catalog', fmtNr(t.nrPartizi), t.altVol ? `+ ${fmtNr(t.nrAlt)} partizi ASFOR (${fmtM3(t.altVol)})` : '')}
          ${kpiHTML('Preț mediu de pornire', fmtLeiM3(t.pretM3), 'ponderat cu volumul')}
        </div>

        <div class="card ov-chart-card">
          <div class="ov-card-head">
            <h3>Cât din lemnul disponibil a ajuns în catalog</h3>
            ${many ? `<button type="button" class="btn btn-secondary ov-small" data-ov="toggle-all">${ov.showAll ? `Doar primele ${CFG.topDirectii}` : `Toate cele ${ov.rows.length}`}</button>` : ''}
          </div>
          <p class="ov-card-sub">Bara deschisă = tot lemnul disponibil la Romsilva în 2026. Bara închisă = partea scoasă deja la vânzare${ov.split ? ' în catalogul Romsilva (partizile ASFOR sunt numărate separat, în tabel)' : ''}. În m³, ordonat după disponibil.</p>
          ${ov.fara ? `<p class="ov-card-sub">${fmtNr(ov.fara)} partizi fără coordonate nu sunt incluse.</p>` : ''}
          ${ov.dupRemoved ? `<p class="ov-card-sub">${fmtNr(ov.dupRemoved)} partizi apăreau de mai multe ori (același cod în același ocol, scoase din nou la licitație) — le-am numărat o singură dată.</p>` : ''}
          <div class="ov-chart-wrap"><canvas id="ov-chart" role="img" aria-label="Grafic: volum disponibil și volum scos la vânzare pe direcții silvice. Aceleași date sunt în tabelul de mai jos."></canvas></div>
          <p class="ov-chart-error" hidden></p>
        </div>

        <div class="card ov-table-card">
          <div class="ov-card-head">
            <h3>Toate direcțiile</h3>
            <input type="search" class="ov-search" placeholder="Caută direcția…" aria-label="Caută direcția silvică" value="${esc(ov.query)}">
          </div>
          <div class="ov-table-scroll"><table class="ov-table"></table></div>
        </div>
      </section>`;
    renderOvTable();
    drawChart();
  }

  const OV_COLS = [
    ['directie', 'Direcție silvică', (r) => esc(r.directie)],
    ['disponibil', 'Disponibil', (r) => fmtM3(r.disponibil)],
    ['vanzare', 'În catalog', (r) => (r.faraPartizi ? '<span class="muted">nicio partidă</span>' : fmtM3(r.vanzare))],
    ['procent', '% ajuns în catalog', (r) => r.procent == null ? '—'
      : `<span class="ov-meter ${r.procent > 100 ? 'is-over' : ''}" aria-hidden="true"><span style="width:${Math.min(100, r.procent).toFixed(1)}%"></span></span>${fmtPct(r.procent)}${r.procent > 100 ? ` <button type="button" class="badge badge-alerta ov-over" data-why="${esc(dirKey(r.directie))}" aria-expanded="${ov.open && ov.open.has(dirKey(r.directie))}">peste · de ce?</button>` : ''}`],
    ['altVol', 'Alte surse (ASFOR)', (r) => (r.altVol ? `${fmtM3(r.altVol)} <span class="muted">· ${fmtNr(r.nrAlt)}</span>` : '—'), 'split'],
    ['nrPartizi', 'Partizi', (r) => fmtNr(r.nrPartizi)],
    ['pretM3', 'Preț mediu', (r) => fmtLeiM3(r.pretM3)],
  ];

  function renderOvTable() {
    const table = $('.ov-table', ov.root);
    if (!table) return;
    const COLS = OV_COLS.filter((c) => c[3] !== 'split' || ov.split);
    const { key, dir } = ov.sort;
    const q = dirKey(ov.query);
    const rows = ov.rows.filter((r) => !q || dirKey(r.directie).includes(q)).sort((a, b) => {
      const x = a[key], y = b[key];
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      return (typeof x === 'string' ? x.localeCompare(y, 'ro') : x - y) * dir;
    });
    table.innerHTML = `
      <thead><tr>${COLS.map(([k, label]) => {
        const active = k === key;
        return `<th scope="col" aria-sort="${active ? (dir === 1 ? 'ascending' : 'descending') : 'none'}" class="${k === 'directie' ? '' : 'is-num'}">
          <button type="button" data-sort="${k}">${label}<span class="ov-sort" aria-hidden="true">${active ? (dir === 1 ? '▲' : '▼') : '↕'}</span></button></th>`;
      }).join('')}</tr></thead>
      <tbody>${rows.length
        ? rows.map((r) => `<tr>${COLS.map(([k, , fn]) => k === 'directie' ? `<th scope="row">${fn(r)}</th>` : `<td class="is-num">${fn(r)}</td>`).join('')}</tr>` +
            (ov.open && ov.open.has(dirKey(r.directie)) ? `<tr class="ov-why"><td colspan="${COLS.length}">${whyHTML(r)}</td></tr>` : '')).join('')
        : `<tr><td colspan="${COLS.length}" class="ov-empty">Nicio direcție nu se potrivește cu „${esc(ov.query)}”.</td></tr>`}</tbody>`;
  }

  // De ce depășește o direcție disponibilul? Răspunsul îl calculăm din partizile ei.
  function whyHTML(r) {
    const lots = (r.lots || []).slice().sort((a, b) => b.vol - a.vol);
    if (!lots.length) {
      return `<p>Detaliile pe partizi sunt disponibile doar când se încarcă lista completă (/partizi/geo). Încearcă „Reîncarcă”.</p>`;
    }
    const out = [];
    const pct = (a, b) => (a != null && b ? fmtPct((a / b) * 100) : '—');

    // 1. pe picior / fasonat față de disponibilul pe tipuri
    if (r.pePicior != null || r.fasonat != null) {
      const over = (c, d) => d != null && c > d;
      out.push(`<li><strong>Pe tipuri:</strong> pe picior ${fmtM3(r.cPicior)} din ${fmtM3(r.pePicior)} disponibil (${pct(r.cPicior, r.pePicior)})${over(r.cPicior, r.pePicior) ? ' ⚠' : ''}
        · fasonat ${fmtM3(r.cFas)} din ${fmtM3(r.fasonat)} (${pct(r.cFas, r.fasonat)})${over(r.cFas, r.fasonat) ? ' ⚠' : ''}.</li>`);
    }
    // 2. partizi cu volum neobișnuit de mare (posibile greșeli în sursă)
    const sorted = lots.map((l) => l.vol).sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)] || 0;
    const outliers = lots.filter((l) => median > 0 && l.vol > 10 * median);
    if (outliers.length) {
      const ov2 = outliers.reduce((a, l) => a + l.vol, 0);
      out.push(`<li><strong>${outliers.length} ${outliers.length === 1 ? 'partidă are' : 'partizi au'} un volum neobișnuit de mare</strong>
        (peste 10× mediana direcției, de ${fmtM3(median)}), în total ${fmtM3(ov2)}. Fără ele, catalogul ar fi
        <strong>${pct(r.vanzare - ov2, r.disponibil)}</strong> din disponibil. Verifică-le în fișă: pot fi greșeli de introducere în sursă.</li>`);
    }
    // 3. duplicate scoase deja
    if (r.dupNr) out.push(`<li>${fmtNr(r.dupNr)} partizi repetate (${fmtM3(r.dupVol)}) au fost deja numărate o singură dată.</li>`);
    // 4. cele mai mari partizi
    const top = lots.slice(0, 5);
    const topVol = top.reduce((a, l) => a + l.vol, 0);
    out.push(`<li><strong>Cele mai mari ${top.length} partizi</strong> au împreună ${fmtM3(topVol)} (${pct(topVol, r.vanzare)} din volumul direcției):
      <ul class="ov-why-lots">${top.map((l) => `<li>${esc(l.ocol || '—')} · cod ${esc(l.cod || l.id)} · <strong>${fmtM3(l.vol)}</strong>${l.tip ? ` · ${esc(l.tip)}` : ''}
        ${teamFn('openLot') ? ` <button type="button" class="sv-link" data-lot="${esc(l.id)}">fișa</button>` : ''}</li>`).join('')}</ul></li>`);
    if (!outliers.length) {
      out.push(`<li>Nu se văd greșeli evidente în partizi. Diferența vine cel mai probabil din metodologie: volum brut vs. net,
        sau partizi din anii trecuți scoase din nou la vânzare, care nu intră în disponibilul pe 2026.</li>`);
    }
    return `<div class="ov-why-box"><p class="ov-why-title">De ce ${esc(r.directie)} are ${fmtPct(r.procent)} din disponibil?</p><ul>${out.join('')}</ul></div>`;
  }

  let chartJsPromise = null;
  function ensureChartJs() {
    if (window.Chart) return Promise.resolve(window.Chart);
    if (!chartJsPromise) {
      chartJsPromise = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = CFG.chartJsUrl;
        s.async = true;
        s.onload = () => (window.Chart ? resolve(window.Chart) : reject(new Error('Chart.js nu s-a inițializat')));
        s.onerror = () => { chartJsPromise = null; s.remove(); reject(new Error('nu am putut descărca Chart.js')); };
        document.head.appendChild(s);
      });
    }
    return chartJsPromise;
  }

  async function drawChart() {
    const canvas = $('#ov-chart', ov.root);
    const errBox = $('.ov-chart-error', ov.root);
    if (!canvas) return;
    const data = ov.rows.slice().sort((a, b) => (b.disponibil || 0) - (a.disponibil || 0) || (b.vanzare || 0) - (a.vanzare || 0));
    const shown = ov.showAll ? data : data.slice(0, CFG.topDirectii);
    canvas.parentElement.style.height = Math.max(260, shown.length * 30 + 70) + 'px';

    let Chart;
    try {
      Chart = await ensureChartJs();
    } catch (e) {
      canvas.parentElement.hidden = true;
      errBox.hidden = false;
      errBox.textContent = 'Graficul nu s-a putut încărca (' + e.message + '). Toate cifrele sunt în tabelul de mai jos.';
      return;
    }
    if (!document.body.contains(canvas)) return;
    if (ov.chart) ov.chart.destroy();

    const cDisp = cssVar('--chart-disponibil', '#7fb396');
    const cVanz = cssVar('--chart-vanzare', '#1a5e46');
    const cText = cssVar('--muted', '#5a5250');
    const cGrid = 'rgba(0,0,0,0.08)';

    // „Bullet chart”: bara de disponibil e lată și deschisă, cea scoasă la vânzare e îngustă și închisă,
    // desenată peste ea (grouped:false). Primul dataset se desenează deasupra.
    ov.chart = new Chart(canvas, {
      type: 'bar',
      data: {
        labels: shown.map((r) => r.directie),
        datasets: [
          { label: ov.split ? 'Scos la vânzare (catalog Romsilva)' : 'Scos la vânzare (în catalog)', data: shown.map((r) => r.vanzare), backgroundColor: cVanz,
            grouped: false, barPercentage: 0.42, categoryPercentage: 0.9, borderRadius: 4, borderSkipped: 'start' },
          { label: 'Disponibil la Romsilva', data: shown.map((r) => r.disponibil), backgroundColor: cDisp,
            grouped: false, barPercentage: 0.8, categoryPercentage: 0.9, borderRadius: 4, borderSkipped: 'start' },
        ],
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 400 },
        interaction: { mode: 'index', axis: 'y', intersect: false },
        plugins: {
          legend: { position: 'top', align: 'start', reverse: true,
            labels: { color: cText, boxWidth: 12, boxHeight: 12, useBorderRadius: true, borderRadius: 3, padding: 16 } },
          tooltip: {
            padding: 10,
            itemSort: (a, b) => b.datasetIndex - a.datasetIndex,
            callbacks: {
              label: (ctx) => ` ${ctx.dataset.label}: ${fmtM3(ctx.raw)}`,
              afterBody: (items) => {
                const r = shown[items[0].dataIndex];
                const out = [];
                if (r.pePicior != null || r.fasonat != null) out.push(`Disponibil: ${fmtM3(r.pePicior)} pe picior · ${fmtM3(r.fasonat)} fasonat`);
                if (r.faraPartizi) out.push('Nicio partidă în catalog');
                if (r.procent != null) out.push(`Ajuns în catalog: ${fmtPct(r.procent)} din disponibil${r.procent > 100 ? ' (peste disponibil!)' : ''}`);
                if (r.altVol) out.push(`Plus ASFOR: ${fmtM3(r.altVol)} în ${fmtNr(r.nrAlt)} partizi`);
                if (r.nrPartizi != null) out.push(`Partizi: ${fmtNr(r.nrPartizi)}`);
                if (r.pretM3 != null) out.push(`Preț mediu: ${fmtLeiM3(r.pretM3)}`);
                return out;
              },
            },
          },
        },
        scales: {
          x: { beginAtZero: true, border: { display: false }, grid: { color: cGrid },
            ticks: { color: cText, callback: (v) => nfCompact.format(v) }, title: { display: true, text: 'm³', color: cText } },
          y: { border: { display: false }, grid: { display: false }, ticks: { color: cText, autoSkip: false } },
        },
      },
    });
  }

  function onOverviewClick(e) {
    const sortBtn = e.target.closest('[data-sort]');
    if (sortBtn) {
      const k = sortBtn.dataset.sort;
      ov.sort = ov.sort.key === k ? { key: k, dir: -ov.sort.dir } : { key: k, dir: k === 'directie' ? 1 : -1 };
      renderOvTable();
      const again = $(`[data-sort="${k}"]`, ov.root);
      if (again) again.focus();
      return;
    }
    const why = e.target.closest('[data-why]');
    if (why) {
      const k = why.dataset.why;
      if (ov.open.has(k)) ov.open.delete(k); else ov.open.add(k);
      renderOvTable();
      return;
    }
    const lotBtn = e.target.closest('[data-lot]');
    if (lotBtn) { const f = teamFn('openLot'); if (f) f(lotBtn.dataset.lot); return; }
    const btn = e.target.closest('[data-ov]');
    if (!btn) return;
    if (btn.dataset.ov === 'reload') loadOverview(true);
    else if (btn.dataset.ov === 'copy') {
      const txt = JSON.stringify(ov.raw && ov.raw[btn.dataset.src], null, 2);
      (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject())
        .then(() => { btn.textContent = 'Copiat ✓'; })
        .catch(() => { btn.textContent = 'Selectează textul de mai jos și copiază-l'; });
    }
    else if (btn.dataset.ov === 'toggle-all') {
      ov.showAll = !ov.showAll;
      btn.textContent = ov.showAll ? `Doar primele ${CFG.topDirectii}` : `Toate cele ${ov.rows.length}`;
      drawChart();
    }
  }

  /* ---------- 9. PORNIRE ---------- */
  function init() {
    savedRoot = document.getElementById('saved-container');
    if (savedRoot) {
      savedRoot.addEventListener('click', onSavedClick);
      savedRoot.addEventListener('change', onSavedChange);
      renderSaved();
    }
    ov.root = document.getElementById('overview-container');
    if (ov.root) {
      ov.root.addEventListener('click', onOverviewClick);
      ov.root.addEventListener('input', (e) => {
        if (!e.target.classList.contains('ov-search')) return;
        ov.query = e.target.value;
        renderOvTable();
      });
      const statsView = document.getElementById('view-stats');
      if (statsView && !statsView.hidden) loadOverview();
    }

    const visible = document.querySelector('.view:not([hidden])');
    currentView = visible ? visible.id : null;
    document.addEventListener('viewchange', (e) => {
      currentView = e.detail && e.detail.viewId;
      if (currentView === 'view-stats') {
        loadOverview();
        if (ov.chart) requestAnimationFrame(() => ov.chart.resize());
      }
      if (currentView === 'view-saved') renderSaved();
      renderCompareBar();
    });

    renderCompareBar();
    syncFavButtons();
    // anunțăm harta ce era deja ales data trecută
    window.dispatchEvent(new CustomEvent('compare:changed', { detail: { ids: getCompareList() } }));
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  /* ---------- 10. CE EXPUNEM PENTRU COLEGI ---------- */
  Object.assign(window, {
    toggleFavorite, isFavorite, getFavorites, removeFavorite, favButtonHTML, // salvate
    addToCompare, removeFromCompare, getCompareList, isInCompare,           // comparație (harta Omului 3)
    loadOverview, renderSaved,
  });
})();
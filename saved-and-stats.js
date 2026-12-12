/* =====================================================================
   saved-and-stats.js — Omul 4
   - Favorite (localStorage): toggleFavorite(), isFavorite(), getFavorites()
   - Pagina "Salvate & Compară"  -> #saved-container
       carduri, comparație 2–3 loturi (cel mai mic preț/m³ evidențiat), export CSV
   - Pagina "Statistici" (#view-stats) -> #overview-container
       /partizi/statistici + /romsilva/disponibil, grafic Chart.js + tabel sortabil

   Depinde doar de:
   - window.apiFetch(endpoint, params)   (din api.js, Omul 1)
   - window.openPartidaModal(id)         (opțional, din map-and-modal.js, Omul 3)
   Chart.js se încarcă singur de pe CDN dacă nu există deja window.Chart.
   JavaScript simplu, fără import-uri -> merge direct pe GitHub Pages.
   ===================================================================== */
(function () {
  'use strict';

  /* ---------- 1. CONFIGURARE ---------- */
  const CFG = {
    storageKey: 'zebrahack.favorite.v1',
    maxCompare: 3,
    topDirectii: 15, // câte direcții arată graficul înainte de „Arată toate”
    chartJsUrl: 'https://cdn.jsdelivr.net/npm/chart.js@4.4.7/dist/chart.umd.js',
    endpoints: {
      statistici: '/partizi/statistici',
      statisticiParams: { grupare: 'directie' },
      disponibil: '/romsilva/disponibil',
      partida: (id) => '/partizi/' + encodeURIComponent(id),
    },
  };

  // Numele posibile ale câmpurilor din API (snake_case / camelCase nu contează).
  // Dacă API-ul folosește alt nume, adaugă-l aici și gata.
  const F = {
    id: ['id', '_id', 'partidaId', 'idPartida', 'codPartida', 'cod'],
    nume: ['denumire', 'nume', 'titlu', 'name', 'numarPartida', 'nrPartida', 'codPartida', 'cod'],
    directie: ['directie', 'directia', 'directieSilvica', 'ds', 'directieNume'],
    ocol: ['ocol', 'ocolSilvic', 'ocolul', 'ocolNume'],
    judet: ['judet', 'county'],
    specie: ['specii', 'specie', 'speciePrincipala', 'esente', 'esenta', 'species'],
    volum: ['volum', 'volumM3', 'volumTotal', 'volumBrut', 'volumNet', 'vol', 'volume'],
    pret: ['pretPornire', 'pret', 'pretTotal', 'pretStart', 'pretLicitatie', 'valoare', 'price'],
    pretM3: ['pretM3', 'pretMc', 'pretUnitar', 'pretPerM3', 'pricePerM3'],
    mod: ['modVanzare', 'mod', 'tipVanzare', 'tipExploatare', 'tip'],
    data: ['dataLicitatie', 'dataVanzare', 'data', 'date'],
    protejat: ['zoneProtejate', 'zonaProtejata', 'ariiProtejate', 'ariiNaturaleProtejate', 'natura2000', 'protejat', 'inZonaProtejata', 'esteProtejat'],
    // statistici pe direcție
    nrPartizi: ['nrPartizi', 'numarPartizi', 'totalPartizi', 'nrLoturi', 'totalLoturi', 'partizi', 'count', 'numar', 'total'],
    volumVanzare: ['volumScos', 'volumVanzare', 'volumLaVanzare', 'volumLicitat', 'volumTotal', 'volum', 'totalVolum', 'volumM3'],
    pretMediu: ['pretMediuM3', 'pretMediu', 'pretM3Mediu', 'avgPretM3', 'mediePretM3', 'pretM3'],
    pretTotal: ['pretTotal', 'valoareTotala', 'totalPret', 'sumaPret', 'pretPornireTotal', 'valoare'],
    grup: ['grup', 'grupare', 'cheie', 'key', 'valoareGrup', 'nume', 'name', 'label', 'judet'],
    volumDisponibil: ['volumDisponibil', 'disponibil', 'volum', 'volumM3', 'totalDisponibil', 'total', 'valoare', 'value'],
  };

  /* ---------- 2. UTILITARE ---------- */
  const $ = (sel, root) => (root || document).querySelector(sel);
  const esc = (s) =>
    String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const normKey = (k) => String(k).toLowerCase().replace(/[^a-z0-9]/g, '');

  // Primul câmp existent dintr-o listă de nume posibile.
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

  // Rezervă: caută o cheie care CONȚINE unul din cuvinte (ex. „volum_disponibil_2026_m3”).
  function pickLike(obj, words, opts) {
    if (!obj || typeof obj !== 'object') return undefined;
    const avoid = (opts && opts.avoid) || [];
    for (const k of Object.keys(obj)) {
      const nk = normKey(k);
      if (!words.some((w) => nk.includes(w)) || avoid.some((w) => nk.includes(w))) continue;
      const v = obj[k];
      if (v === undefined || v === null || v === '') continue;
      if (opts && opts.numeric && num(v) == null) continue;
      if (opts && opts.text && (typeof v === 'number' || num(v) != null && /^\s*[\d.,]+\s*$/.test(String(v)))) continue;
      return v;
    }
    return undefined;
  }

  // Transformă orice („1.234,5”, „1234.5 m3”, 1234) în număr.
  function num(v) {
    if (v == null || v === '') return null;
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (typeof v === 'object') return num(pick(v, ['valoare', 'value', 'total', 'volum']));
    let s = String(v).trim().replace(/[^\d.,-]/g, '');
    if (s.includes(',') && s.includes('.')) {
      s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    } else if (s.includes(',')) {
      s = s.replace(',', '.');
    }
    const n = parseFloat(s);
    return Number.isFinite(n) ? n : null;
  }

  // Text dintr-o valoare care poate fi și obiect ({nume: "..."}) sau listă.
  function textOf(v) {
    if (v == null) return '';
    if (Array.isArray(v)) return v.map(textOf).filter(Boolean).join(', ');
    if (typeof v === 'object') return textOf(pick(v, ['nume', 'name', 'denumire', 'specie', 'label', 'titlu']));
    return String(v).trim();
  }

  function speciesText(v) {
    if (Array.isArray(v)) {
      return v
        .map((s) => {
          if (s && typeof s === 'object') {
            const n = textOf(pick(s, ['specie', 'nume', 'name', 'denumire', 'esenta']));
            const p = num(pick(s, ['procent', 'pondere', 'percent', 'proportie']));
            return n ? (p != null ? `${n} ${nf0.format(p)}%` : n) : '';
          }
          return String(s);
        })
        .filter(Boolean)
        .join(', ');
    }
    return textOf(v);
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
    if (!v) return '—';
    const d = new Date(v);
    return isNaN(d) ? String(v) : d.toLocaleDateString('ro-RO', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  function cssVar(name, fallback) {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  }

  // apiFetch poate întoarce JSON sau Response — acceptăm ambele.
  async function callApi(endpoint, params) {
    if (typeof window.apiFetch !== 'function') {
      throw new Error('apiFetch() nu există încă (api.js nu e încărcat înaintea acestui fișier).');
    }
    let res = await window.apiFetch(endpoint, params);
    if (typeof Response !== 'undefined' && res instanceof Response) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      res = await res.json();
    }
    return res;
  }

  /* ---------- 3. NORMALIZAREA UNUI LOT (PARTIDĂ) ---------- */
  function normalizePartida(raw) {
    if (raw == null) return null;
    if (typeof raw !== 'object') return { id: String(raw) };
    // Feature GeoJSON de pe hartă (Omul 3): datele sunt în .properties
    if (raw.type === 'Feature' && raw.properties) raw = { id: raw.id, ...raw.properties };
    const volum = num(pick(raw, F.volum));
    const pret = num(pick(raw, F.pret));
    let pretM3 = num(pick(raw, F.pretM3));
    if (pretM3 == null && pret != null && volum) pretM3 = pret / volum;
    const rawId = pick(raw, F.id);
    const nume = textOf(pick(raw, F.nume));
    const directie = textOf(pick(raw, F.directie)) || textOf(pickLike(raw, ['directi'], { avoid: ['id', 'cod'], text: true }));
    return {
      id: rawId != null ? String(rawId) : nume ? `${nume}|${directie}` : null,
      nume: nume || (rawId != null ? `Partida ${rawId}` : 'Partidă fără nume'),
      directie,
      ocol: textOf(pick(raw, F.ocol)),
      judet: textOf(pick(raw, F.judet)),
      specie: speciesText(pick(raw, F.specie)),
      mod: textOf(pick(raw, F.mod)),
      volum,
      pret,
      pretM3,
      data: textOf(pick(raw, F.data)),
      protejat: protectedText(pick(raw, F.protejat)),
    };
  }

  // Zone protejate: listă de nume, boolean sau text -> „Nu” / „Da” / „ROSCI0001, ...”
  function protectedText(v) {
    if (v == null || v === '') return '';
    if (v === true || /^(true|da|yes|1)$/i.test(String(v))) return 'Da';
    if (v === false || /^(false|nu|no|0)$/i.test(String(v))) return 'Nu';
    if (Array.isArray(v)) return v.length ? v.map(textOf).filter(Boolean).join(', ') || 'Da' : 'Nu';
    return textOf(v);
  }
  const isProtected = (p) => !!p.protejat && p.protejat !== 'Nu';
  const speciesOrUnknown = (p) => p.specie || 'Specie necunoscută';

  const isBare = (p) => p && p.volum == null && p.pret == null && !p.directie;

  function modClass(mod) {
    if (/fason/i.test(mod)) return 'sv-badge--fasonat';
    if (/picior/i.test(mod)) return 'sv-badge--picior';
    return '';
  }

  /* ---------- 4. FAVORITE (localStorage) ---------- */
  function loadFavs() {
    try {
      const a = JSON.parse(localStorage.getItem(CFG.storageKey) || '[]');
      return Array.isArray(a) ? a.filter((p) => p && p.id) : [];
    } catch (e) {
      return [];
    }
  }

  function saveFavs() {
    try {
      localStorage.setItem(CFG.storageKey, JSON.stringify(favs));
      return true;
    } catch (e) {
      flash('Nu am putut salva în browser (spațiu plin sau navigare privată).', 'error');
      return false;
    }
  }

  let favs = loadFavs();
  const selected = new Set(); // id-urile bifate pentru comparație
  const registry = new Map(); // loturi „cunoscute” (din favButtonHTML), ca să nu mai cerem API-ul
  const pending = new Set(); // evităm dublu-click în timp ce se încarcă detaliile

  const isFavorite = (id) => favs.some((p) => p.id === String(id));
  const getFavorites = () => favs.map((p) => ({ ...p }));

  async function fetchPartida(id) {
    try {
      const res = await callApi(CFG.endpoints.partida(id));
      const obj = res && typeof res === 'object' && !Array.isArray(res) && res.data ? res.data : res;
      const p = normalizePartida(Array.isArray(obj) ? obj[0] : obj);
      if (p) p.id = String(id);
      return p;
    } catch (e) {
      return null;
    }
  }

  // Acceptă: obiect partidă, id (string/număr), JSON string sau un element HTML cu data-partida / data-fav-id.
  function parseArg(arg) {
    if (arg == null) return null;
    if (typeof Element !== 'undefined' && arg instanceof Element) {
      if (arg.dataset.partida) return parseArg(arg.dataset.partida);
      return parseArg(arg.dataset.favId || arg.dataset.id);
    }
    if (typeof arg === 'string' && arg.trim().startsWith('{')) {
      try {
        return normalizePartida(JSON.parse(arg));
      } catch (e) {
        return null;
      }
    }
    if (typeof arg === 'object') return normalizePartida(arg);
    const id = String(arg);
    return registry.get(id) || { id };
  }

  async function toggleFavorite(arg) {
    let p = parseArg(arg);
    if (!p || !p.id) {
      console.warn('[toggleFavorite] partidă fără id:', arg);
      return false;
    }
    if (isFavorite(p.id)) {
      removeFavorite(p.id);
      return false;
    }
    if (pending.has(p.id)) return false;
    if (isBare(p)) {
      pending.add(p.id);
      const full = await fetchPartida(p.id);
      pending.delete(p.id);
      if (full) p = { ...full, id: p.id };
      if (isFavorite(p.id)) return true;
    }
    favs.push({ ...p, savedAt: new Date().toISOString() });
    if (!saveFavs()) {
      favs.pop();
      return false;
    }
    changed(p.id, true);
    return true;
  }

  function removeFavorite(id) {
    id = String(id);
    favs = favs.filter((p) => p.id !== id);
    selected.delete(id);
    saveFavs();
    changed(id, false);
  }

  function clearFavorites() {
    favs = [];
    selected.clear();
    saveFavs();
    changed(null, false);
  }

  // Anunță restul aplicației + actualizează butoanele-stea + re-randează pagina Salvate.
  function changed(id, on) {
    syncFavButtons();
    renderSaved();
    document.dispatchEvent(
      new CustomEvent('favorites:changed', { detail: { id, isFavorite: on, count: favs.length } })
    );
  }

  // Buton-stea gata făcut pentru Omul 2 (carduri) și Omul 3 (modal / popup hartă).
  function favButtonHTML(partida, opts) {
    const p = normalizePartida(partida);
    if (!p || !p.id) return '';
    registry.set(p.id, p);
    const on = isFavorite(p.id);
    const extra = (opts && opts.className) || '';
    return `<button type="button" class="fav-btn ${on ? 'is-fav' : ''} ${esc(extra)}" data-fav-toggle data-fav-id="${esc(p.id)}"
      aria-pressed="${on}" title="${on ? 'Scoate din salvate' : 'Salvează lotul'}"><span aria-hidden="true">${on ? '★' : '☆'}</span><span class="fav-btn-label">${on ? 'Salvat' : 'Salvează'}</span></button>`;
  }

  function syncFavButtons() {
    document.querySelectorAll('[data-fav-id]').forEach((el) => {
      const on = isFavorite(el.dataset.favId);
      el.classList.toggle('is-fav', on);
      if (el.hasAttribute('data-fav-toggle')) {
        el.setAttribute('aria-pressed', String(on));
        el.title = on ? 'Scoate din salvate' : 'Salvează lotul';
        const icon = el.querySelector('[aria-hidden]');
        const label = el.querySelector('.fav-btn-label');
        if (icon) icon.textContent = on ? '★' : '☆';
        if (label) label.textContent = on ? 'Salvat' : 'Salvează';
      }
    });
  }

  // Click pe orice [data-fav-toggle] — în faza de captură, ca să nu deschidă și modalul cardului.
  document.addEventListener(
    'click',
    (e) => {
      const btn = e.target.closest && e.target.closest('[data-fav-toggle]');
      if (!btn) return;
      e.preventDefault();
      e.stopPropagation();
      toggleFavorite(btn.dataset.partida || registry.get(btn.dataset.favId) || btn.dataset.favId);
    },
    true
  );

  // Sincronizare între tab-uri deschise.
  window.addEventListener('storage', (e) => {
    if (e.key !== CFG.storageKey) return;
    favs = loadFavs();
    for (const id of [...selected]) if (!isFavorite(id)) selected.delete(id);
    syncFavButtons();
    renderSaved();
  });

  /* ---------- 5. PAGINA „SALVATE & COMPARĂ” ---------- */
  let savedRoot = null;
  let flashTimer = null;

  function flash(msg, type) {
    const box = savedRoot && $('.sv-msg', savedRoot);
    if (!box) return;
    box.textContent = msg;
    box.className = 'sv-msg' + (type ? ' sv-msg--' + type : '');
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => {
      box.textContent = '';
      box.className = 'sv-msg';
    }, 4000);
  }

  function renderSaved() {
    savedRoot = savedRoot || document.getElementById('saved-container');
    if (!savedRoot) return;
    const nSel = selected.size;
    const exportLabel = nSel ? `Export CSV (${nSel} selectate)` : 'Export CSV (toate)';

    if (!favs.length) {
      savedRoot.innerHTML = `
        <section class="sv">
          <div class="sv-empty card">
            <div class="sv-empty-icon" aria-hidden="true">☆</div>
            <h2>Nu ai salvat încă niciun lot</h2>
            <p>Apasă pe steluța <strong>Salvează</strong> de pe un lot din listă sau de pe hartă. Îl regăsești aici chiar dacă închizi pagina și îl poți compara cu altele.</p>
            <button type="button" class="btn btn-primary" data-action="goto-catalog">Caută loturi pe hartă</button>
          </div>
          <div class="sv-msg" role="status" aria-live="polite"></div>
        </section>`;
      return;
    }

    savedRoot.innerHTML = `
      <section class="sv">
        <header class="sv-head">
          <div>
            <h2>Loturi salvate <span class="sv-count">${favs.length}</span></h2>
            <p class="sv-sub">Bifează <strong>2 sau 3</strong> loturi ca să le compari unul lângă altul.</p>
          </div>
          <div class="sv-actions">
            <button type="button" class="btn btn-primary" data-action="export">${exportLabel}</button>
            <button type="button" class="btn btn-secondary sv-danger" data-action="clear">Golește lista</button>
          </div>
        </header>
        <div class="sv-msg" role="status" aria-live="polite"></div>
        <div class="sv-grid">${favs.map(cardHTML).join('')}</div>
        <section class="sv-compare" aria-label="Comparație loturi">${compareHTML()}</section>
      </section>`;
  }

  function cardHTML(p) {
    const sel = selected.has(p.id);
    const loc = [p.directie, p.ocol].filter(Boolean).join(' · ');
    return `
      <article class="card sv-card ${sel ? 'is-selected' : ''}" data-id="${esc(p.id)}">
        <div class="sv-card-top">
          <label class="sv-pick">
            <input type="checkbox" data-action="select" data-id="${esc(p.id)}" ${sel ? 'checked' : ''}>
            <span>Compară</span>
          </label>
          ${p.mod ? `<span class="badge sv-badge ${modClass(p.mod)}">${esc(p.mod)}</span>` : ''}
        </div>
        <h3 class="sv-card-title">${esc(p.nume)}</h3>
        ${loc ? `<p class="sv-card-loc">${esc(loc)}</p>` : ''}
        ${isProtected(p) ? `<button type="button" class="sv-protected" data-action="lexicon" title="Ce înseamnă zonă protejată?">⚠ Zonă protejată</button>` : ''}
        <dl class="sv-facts">
          <div><dt>Volum</dt><dd>${fmtM3(p.volum)}</dd></div>
          <div><dt>Preț / m³</dt><dd class="sv-strong">${fmtLeiM3(p.pretM3)}</dd></div>
          <div><dt>Preț pornire</dt><dd>${fmtLei(p.pret)}</dd></div>
          <div><dt>Licitație</dt><dd>${p.data ? esc(fmtDate(p.data)) : '—'}</dd></div>
          <div class="sv-facts-wide"><dt>Specii</dt><dd class="${p.specie ? '' : 'sv-unknown'}">${esc(speciesOrUnknown(p))}</dd></div>
        </dl>
        <div class="sv-card-actions">
          <button type="button" class="btn btn-secondary" data-action="details" data-id="${esc(p.id)}">Detalii</button>
          <button type="button" class="sv-link-danger" data-action="remove" data-id="${esc(p.id)}">Șterge</button>
        </div>
      </article>`;
  }

  function compareHTML() {
    const list = favs.filter((p) => selected.has(p.id));
    if (list.length < 2) {
      const need = 2 - list.length;
      return `<p class="sv-compare-hint">${
        list.length ? `Mai bifează încă ${need} lot ca să vezi comparația.` : 'Comparația apare aici după ce bifezi 2–3 loturi.'
      }</p>`;
    }

    const prices = list.map((p) => p.pretM3).filter((v) => v != null);
    const minPrice = prices.length ? Math.min(...prices) : null;
    const isBest = (p) => minPrice != null && p.pretM3 === minPrice && prices.length > 1;

    const rows = [
      ['Direcție silvică', (p) => esc(p.directie || '—')],
      ['Ocol silvic', (p) => esc(p.ocol || '—')],
      ['Specii', (p) => (p.specie ? esc(p.specie) : '<span class="sv-unknown">Specie necunoscută</span>')],
      ['Zonă protejată', (p) => (p.protejat ? (isProtected(p) ? `<span class="sv-protected-text">⚠ ${esc(p.protejat)}</span>` : 'Nu') : '—')],
      ['Mod vânzare', (p) => (p.mod ? `<span class="badge sv-badge ${modClass(p.mod)}">${esc(p.mod)}</span>` : '—')],
      ['Volum', (p) => fmtM3(p.volum)],
      ['Preț pornire', (p) => fmtLei(p.pret)],
      [
        'Preț / m³',
        (p) => {
          let diff = '';
          if (minPrice && p.pretM3 != null && p.pretM3 !== minPrice) {
            diff = `<span class="sv-diff">+${nf1.format(((p.pretM3 - minPrice) / minPrice) * 100)}% față de cel mai ieftin</span>`;
          }
          return `<strong>${fmtLeiM3(p.pretM3)}</strong>${diff}`;
        },
        'sv-row-price',
      ],
      ['Data licitației', (p) => (p.data ? esc(fmtDate(p.data)) : '—')],
    ];

    return `
      <div class="card sv-compare-card">
        <h3>Comparație (${list.length} loturi)</h3>
        <div class="sv-table-scroll">
          <table class="sv-table">
            <thead>
              <tr>
                <th scope="col"><span class="sr-only">Caracteristică</span></th>
                ${list
                  .map(
                    (p) => `<th scope="col" class="${isBest(p) ? 'is-best' : ''}">
                      ${esc(p.nume)}
                      ${isBest(p) ? '<span class="sv-best-tag">✓ Cel mai mic preț/m³</span>' : ''}
                    </th>`
                  )
                  .join('')}
              </tr>
            </thead>
            <tbody>
              ${rows
                .map(
                  ([label, fn, cls]) => `<tr class="${cls || ''}">
                    <th scope="row">${label}</th>
                    ${list.map((p) => `<td class="${isBest(p) ? 'is-best' : ''}">${fn(p)}</td>`).join('')}
                  </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>`;
  }

  function onSavedClick(e) {
    const el = e.target.closest('[data-action]');
    if (!el || !savedRoot.contains(el)) return;
    const action = el.dataset.action;
    const id = el.dataset.id;

    if (action === 'select') return; // gestionat la "change"
    if (action === 'remove') {
      const p = favs.find((x) => x.id === id);
      removeFavorite(id);
      flash(`„${p ? p.nume : 'Lotul'}” a fost scos din salvate.`);
    } else if (action === 'clear') {
      if (window.confirm(`Ștergi toate cele ${favs.length} loturi salvate?`)) clearFavorites();
    } else if (action === 'export') {
      const list = selected.size ? favs.filter((p) => selected.has(p.id)) : favs;
      exportCsv(list);
      flash(`Am descărcat ${list.length} ${list.length === 1 ? 'lot' : 'loturi'} în format CSV.`, 'ok');
    } else if (action === 'goto-catalog') {
      if (typeof window.switchView === 'function') window.switchView('view-catalog');
    } else if (action === 'lexicon') {
      if (typeof window.openLexiconTerm === 'function') window.openLexiconTerm('Zonă protejată');
    } else if (action === 'details') {
      if (typeof window.openPartidaModal === 'function') window.openPartidaModal(id);
      else flash('Fișa detaliată nu e disponibilă încă (openPartidaModal lipsește).', 'error');
    }
  }

  function onSavedChange(e) {
    const box = e.target;
    if (box.dataset.action !== 'select') return;
    const id = box.dataset.id;
    if (box.checked) {
      if (selected.size >= CFG.maxCompare) {
        box.checked = false;
        flash(`Poți compara maximum ${CFG.maxCompare} loturi deodată. Debifează unul mai întâi.`, 'error');
        return;
      }
      selected.add(id);
    } else {
      selected.delete(id);
    }
    // re-randăm doar ce s-a schimbat, ca să nu pierdem focusul
    const card = box.closest('.sv-card');
    if (card) card.classList.toggle('is-selected', box.checked);
    $('.sv-compare', savedRoot).innerHTML = compareHTML();
    const exp = $('[data-action="export"]', savedRoot);
    if (exp) exp.textContent = selected.size ? `Export CSV (${selected.size} selectate)` : 'Export CSV (toate)';
  }

  /* ---------- 6. EXPORT CSV (se deschide corect în Excel RO) ---------- */
  function exportCsv(list) {
    const cols = [
      ['ID', 'id'],
      ['Denumire', 'nume'],
      ['Direcție silvică', 'directie'],
      ['Ocol silvic', 'ocol'],
      ['Județ', 'judet'],
      ['Specii', 'specieCsv'],
      ['Zonă protejată', 'protejat'],
      ['Mod vânzare', 'mod'],
      ['Volum (m3)', 'volum'],
      ['Preț pornire (lei)', 'pret'],
      ['Preț pe m3 (lei)', 'pretM3'],
      ['Data licitației', 'data'],
      ['Salvat la', 'savedAt'],
    ];
    const cell = (v) => {
      if (v == null) return '';
      let s;
      if (typeof v === 'number') {
        s = String(Math.round(v * 100) / 100).replace('.', ','); // virgulă zecimală pentru Excel RO
      } else {
        s = String(v);
        if (/^[=+\-@]/.test(s)) s = "'" + s; // protecție la formule injectate
      }
      return /[";\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const lines = [cols.map((c) => cell(c[0])).join(';')];
    for (const p of list) {
      const row = { ...p, specieCsv: speciesOrUnknown(p) };
      lines.push(cols.map((c) => cell(row[c[1]])).join(';'));
    }
    const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `loturi-salvate-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /* ---------- 7. PAGINA „STATISTICI” ---------- */
  const ov = { root: null, loading: false, loaded: false, rows: [], warnings: [], showAll: false, sort: { key: 'vanzare', dir: -1 }, query: '', chart: null };

  const dirKey = (name) =>
    String(name || '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/^(directia silvica|directia|d\.?\s?s\.?)\s+/, '')
      .replace(/[^a-z0-9]/g, '');

  // Găsește lista de rânduri în răspuns, oricum ar fi împachetată.
  function findRows(res, allowNumberMap) {
    if (!res) return [];
    if (Array.isArray(res)) return res;
    if (typeof res !== 'object') return [];
    for (const k of ['perDirectie', 'peDirectii', 'directii', 'byDirectie', 'rows', 'items', 'rezultate', 'results', 'data']) {
      const v = pick(res, [k]);
      if (Array.isArray(v)) return v;
      if (v && typeof v === 'object' && k === 'data') return findRows(v, allowNumberMap);
    }
    for (const v of Object.values(res)) {
      if (Array.isArray(v) && v.length && typeof v[0] === 'object') return v;
    }
    // { "DS Suceava": {...}, "DS Neamț": {...} }
    const objEntries = Object.entries(res).filter(([, v]) => v && typeof v === 'object' && !Array.isArray(v));
    if (objEntries.length >= 2) return objEntries.map(([k, v]) => ({ directie: k, ...v }));
    // { "DS Suceava": 12345, ... }  — doar pentru /romsilva/disponibil
    if (allowNumberMap) {
      const numEntries = Object.entries(res).filter(([, v]) => num(v) != null);
      if (numEntries.length >= 2) return numEntries.map(([k, v]) => ({ directie: k, valoare: v }));
    }
    return [];
  }

  const dirName = (r) =>
    textOf(pick(r, F.directie)) || textOf(pick(r, F.grup)) || textOf(pickLike(r, ['directi'], { avoid: ['id', 'cod'], text: true }));

  function parseStatistici(res) {
    const raw = findRows(res, false);
    const rows = raw
      .map((r) => {
        const vanzare = num(pick(r, F.volumVanzare)) ?? num(pickLike(r, ['volum'], { numeric: true }));
        let pretM3 = num(pick(r, F.pretMediu)) ?? num(pickLike(r, ['pret'], { numeric: true, avoid: ['total', 'suma', 'min', 'max'] }));
        if (pretM3 == null && vanzare) {
          const tot = num(pick(r, F.pretTotal));
          if (tot != null) pretM3 = tot / vanzare;
        }
        return {
          directie: dirName(r),
          nrPartizi: num(pick(r, F.nrPartizi)) ?? num(pickLike(r, ['partiz', 'numar', 'count', 'loturi'], { numeric: true })),
          vanzare,
          pretM3,
        };
      })
      .filter((r) => r.directie);
    diagnose('/partizi/statistici', raw, rows, ['nrPartizi', 'vanzare', 'pretM3']);
    return rows;
  }

  function parseDisponibil(res) {
    const raw = findRows(res, true);
    const rows = raw
      .map((r) => ({
        directie: dirName(r),
        disponibil: num(pick(r, F.volumDisponibil)) ?? num(pickLike(r, ['disponibil', 'volum'], { numeric: true })),
      }))
      .filter((r) => r.directie);
    diagnose('/romsilva/disponibil', raw, rows, ['disponibil']);
    return rows;
  }

  // Dacă nu recunoaștem câmpurile, arătăm în consolă cum arată un rând, ca să le adăugați în F.
  function diagnose(endpoint, raw, rows, keys) {
    const missing = keys.filter((k) => rows.length && rows.every((r) => r[k] == null));
    if (!raw.length || !rows.length || missing.length) {
      console.warn(`[saved-and-stats] ${endpoint}: nu am recunoscut ${!rows.length ? 'direcțiile' : missing.join(', ')}. ` +
        'Adaugă numele câmpurilor în obiectul F din saved-and-stats.js. Primul rând primit:', raw[0]);
    }
  }

  function mergeRows(stats, disp) {
    const map = new Map();
    const get = (name) => {
      const k = dirKey(name);
      if (!map.has(k)) map.set(k, { directie: name, nrPartizi: null, vanzare: null, disponibil: null, pretM3: null });
      return map.get(k);
    };
    const add = (a, b) => (b == null ? a : (a || 0) + b);
    for (const s of stats) {
      const r = get(s.directie);
      r.directie = s.directie;
      r.nrPartizi = add(r.nrPartizi, s.nrPartizi);
      r.vanzare = add(r.vanzare, s.vanzare);
      if (s.pretM3 != null) r.pretM3 = s.pretM3;
    }
    for (const d of disp) {
      const r = get(d.directie);
      r.disponibil = add(r.disponibil, d.disponibil);
    }
    return [...map.values()].map((r) => ({
      ...r,
      procent: r.vanzare != null && r.disponibil ? (r.vanzare / r.disponibil) * 100 : null,
    }));
  }

  function totals(rows) {
    const sum = (k) => {
      const vals = rows.map((r) => r[k]).filter((v) => v != null);
      return vals.length ? vals.reduce((a, b) => a + b, 0) : null;
    };
    // preț mediu ponderat cu volumul (dacă avem volume), altfel media simplă
    const withPrice = rows.filter((r) => r.pretM3 != null);
    let pret = null;
    const wVol = withPrice.reduce((a, r) => a + (r.vanzare || 0), 0);
    if (withPrice.length && wVol > 0) pret = withPrice.reduce((a, r) => a + r.pretM3 * (r.vanzare || 0), 0) / wVol;
    else if (withPrice.length) pret = withPrice.reduce((a, r) => a + r.pretM3, 0) / withPrice.length;
    return { nrPartizi: sum('nrPartizi'), vanzare: sum('vanzare'), disponibil: sum('disponibil'), pretM3: pret };
  }

  async function loadOverview(force) {
    ov.root = ov.root || document.getElementById('overview-container');
    if (!ov.root || ov.loading || (ov.loaded && !force)) return;
    ov.loading = true;
    ov.root.innerHTML = `<div class="ov-loading" role="status"><span class="ov-spinner" aria-hidden="true"></span>Se încarcă statisticile…</div>`;

    const [st, di] = await Promise.allSettled([callApi(CFG.endpoints.statistici, CFG.endpoints.statisticiParams), callApi(CFG.endpoints.disponibil)]);
    ov.loading = false;

    const why = (r) => (r && r.message) || String(r);
    const warnings = [];
    const stats = st.status === 'fulfilled' ? parseStatistici(st.value) : [];
    const disp = di.status === 'fulfilled' ? parseDisponibil(di.value) : [];
    if (st.status === 'rejected') warnings.push('Nu am putut încărca loturile scoase la vânzare (' + why(st.reason) + ').');
    else if (!stats.length) warnings.push('Răspunsul de la /partizi/statistici nu conține date pe direcții.');
    if (di.status === 'rejected') warnings.push('Nu am putut încărca volumul disponibil Romsilva (' + why(di.reason) + ').');
    else if (!disp.length) warnings.push('Răspunsul de la /romsilva/disponibil nu conține date pe direcții.');

    if (!stats.length && !disp.length) {
      console.warn('[statistici] răspunsuri brute:', st, di);
      ov.root.innerHTML = `
        <div class="card ov-error" role="alert">
          <h3>Statisticile nu sunt disponibile momentan</h3>
          ${warnings.map((w) => `<p>${esc(w)}</p>`).join('')}
          <button type="button" class="btn btn-primary" data-ov="reload">Încearcă din nou</button>
        </div>`;
      return;
    }

    ov.rows = mergeRows(stats, disp);
    ov.warnings = warnings;
    ov.loaded = true;
    renderOverview();
  }

  function kpiHTML(label, value, hint) {
    return `<div class="card ov-kpi"><span class="ov-kpi-label">${label}</span><strong class="ov-kpi-value">${value}</strong>${
      hint ? `<span class="ov-kpi-hint">${hint}</span>` : ''
    }</div>`;
  }

  function renderOverview() {
    const t = totals(ov.rows);
    const pct = t.vanzare != null && t.disponibil ? (t.vanzare / t.disponibil) * 100 : null;
    const many = ov.rows.length > CFG.topDirectii;

    ov.root.innerHTML = `
      <section class="ov">
        <header class="ov-head">
          <div>
            <h2>Statistici pe direcții silvice</h2>
            <p class="ov-sub">Cât lemn are Romsilva disponibil și cât a scos deja la vânzare, în fiecare direcție silvică.</p>
          </div>
          <button type="button" class="btn btn-secondary" data-ov="reload">Reîncarcă</button>
        </header>
        ${ov.warnings.map((w) => `<p class="ov-warn" role="status">⚠ ${esc(w)}</p>`).join('')}

        <div class="ov-kpis">
          ${kpiHTML('Partizi scoase la vânzare', fmtNr(t.nrPartizi))}
          ${kpiHTML('Volum scos la vânzare', fmtM3(t.vanzare), pct != null ? fmtPct(pct) + ' din disponibil' : '')}
          ${kpiHTML('Volum disponibil Romsilva', fmtM3(t.disponibil))}
          ${kpiHTML('Preț mediu', fmtLeiM3(t.pretM3), 'ponderat cu volumul')}
        </div>

        <div class="card ov-chart-card">
          <div class="ov-card-head">
            <h3>Disponibil vs. scos la vânzare</h3>
            ${
              many
                ? `<button type="button" class="btn btn-secondary ov-small" data-ov="toggle-all">${
                    ov.showAll ? `Doar top ${CFG.topDirectii}` : `Arată toate (${ov.rows.length})`
                  }</button>`
                : ''
            }
          </div>
          <p class="ov-card-sub">Volum în m³, ordonat după volumul disponibil${many && !ov.showAll ? ` — primele ${CFG.topDirectii} direcții` : ''}.</p>
          <div class="ov-chart-wrap"><canvas id="ov-chart" role="img" aria-label="Grafic cu bare: volum disponibil și volum scos la vânzare pe direcții silvice. Aceleași date sunt în tabelul de mai jos."></canvas></div>
          <p class="ov-chart-error" hidden></p>
        </div>

        <div class="card ov-table-card">
          <div class="ov-card-head">
            <h3>Tabel pe direcții</h3>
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
    ['nrPartizi', 'Partizi', (r) => fmtNr(r.nrPartizi)],
    ['vanzare', 'Scos la vânzare', (r) => fmtM3(r.vanzare)],
    ['disponibil', 'Disponibil', (r) => fmtM3(r.disponibil)],
    [
      'procent',
      '% scos din disponibil',
      (r) =>
        r.procent == null
          ? '—'
          : `<span class="ov-meter" aria-hidden="true"><span style="width:${Math.min(100, r.procent).toFixed(1)}%"></span></span>${fmtPct(r.procent)}`,
    ],
    ['pretM3', 'Preț mediu', (r) => fmtLeiM3(r.pretM3)],
  ];

  function renderOvTable() {
    const table = $('.ov-table', ov.root);
    if (!table) return;
    const { key, dir } = ov.sort;
    const q = dirKey(ov.query);
    const rows = ov.rows
      .filter((r) => !q || dirKey(r.directie).includes(q))
      .sort((a, b) => {
        const x = a[key];
        const y = b[key];
        if (x == null && y == null) return 0;
        if (x == null) return 1; // golurile mereu la final
        if (y == null) return -1;
        return (typeof x === 'string' ? x.localeCompare(y, 'ro') : x - y) * dir;
      });

    table.innerHTML = `
      <thead><tr>${OV_COLS.map(([k, label]) => {
        const active = k === key;
        const aria = active ? (dir === 1 ? 'ascending' : 'descending') : 'none';
        return `<th scope="col" aria-sort="${aria}" class="${k === 'directie' ? '' : 'is-num'}">
          <button type="button" data-sort="${k}">${label}<span class="ov-sort" aria-hidden="true">${active ? (dir === 1 ? '▲' : '▼') : '↕'}</span></button>
        </th>`;
      }).join('')}</tr></thead>
      <tbody>${
        rows.length
          ? rows
              .map(
                (r) =>
                  `<tr>${OV_COLS.map(([k, , fn]) =>
                    k === 'directie' ? `<th scope="row">${fn(r)}</th>` : `<td class="is-num">${fn(r)}</td>`
                  ).join('')}</tr>`
              )
              .join('')
          : `<tr><td colspan="${OV_COLS.length}" class="ov-empty">Nicio direcție nu se potrivește cu „${esc(ov.query)}”.</td></tr>`
      }</tbody>`;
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
        s.onerror = () => {
          chartJsPromise = null;
          s.remove();
          reject(new Error('Nu am putut descărca Chart.js'));
        };
        document.head.appendChild(s);
      });
    }
    return chartJsPromise;
  }

  async function drawChart() {
    const canvas = $('#ov-chart', ov.root);
    const errBox = $('.ov-chart-error', ov.root);
    if (!canvas) return;

    const data = ov.rows
      .slice()
      .sort((a, b) => (b.disponibil || 0) - (a.disponibil || 0) || (b.vanzare || 0) - (a.vanzare || 0));
    const shown = ov.showAll ? data : data.slice(0, CFG.topDirectii);

    // înălțime după numărul de direcții (bare orizontale -> etichetele încap)
    canvas.parentElement.style.height = Math.max(260, shown.length * 34 + 70) + 'px';

    let Chart;
    try {
      Chart = await ensureChartJs();
    } catch (e) {
      canvas.parentElement.hidden = true;
      errBox.hidden = false;
      errBox.textContent = 'Graficul nu s-a putut încărca (' + e.message + '). Datele complete sunt în tabelul de mai jos.';
      return;
    }
    if (!document.body.contains(canvas)) return; // între timp s-a re-randat pagina

    if (ov.chart) ov.chart.destroy();

    const cDisp = cssVar('--chart-disponibil', '#2f7d4a');
    const cVanz = cssVar('--chart-vanzare', '#d97706');
    const cText = cssVar('--muted', cssVar('--text-muted', '#5a6b60'));
    const cGrid = cssVar('--border', '#dce3de');

    const bar = { borderRadius: 4, borderSkipped: 'start', barPercentage: 0.85, categoryPercentage: 0.75, maxBarThickness: 14 };

    ov.chart = new Chart(canvas, {
      type: 'bar',
      data: {
        labels: shown.map((r) => r.directie),
        datasets: [
          { label: 'Disponibil Romsilva', data: shown.map((r) => r.disponibil), backgroundColor: cDisp, ...bar },
          { label: 'Scos la vânzare', data: shown.map((r) => r.vanzare), backgroundColor: cVanz, ...bar },
        ],
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 400 },
        interaction: { mode: 'index', axis: 'y', intersect: false },
        plugins: {
          legend: {
            position: 'top',
            align: 'start',
            labels: { color: cText, boxWidth: 12, boxHeight: 12, useBorderRadius: true, borderRadius: 3, padding: 16 },
          },
          tooltip: {
            padding: 10,
            callbacks: {
              label: (ctx) => ` ${ctx.dataset.label}: ${fmtM3(ctx.raw)}`,
              afterBody: (items) => {
                const r = shown[items[0].dataIndex];
                const lines = [];
                if (r.procent != null) lines.push(`Scos la vânzare: ${fmtPct(r.procent)} din disponibil`);
                if (r.nrPartizi != null) lines.push(`Partizi: ${fmtNr(r.nrPartizi)}`);
                if (r.pretM3 != null) lines.push(`Preț mediu: ${fmtLeiM3(r.pretM3)}`);
                return lines;
              },
            },
          },
        },
        scales: {
          x: {
            beginAtZero: true,
            border: { display: false },
            grid: { color: cGrid },
            ticks: { color: cText, callback: (v) => nfCompact.format(v) },
            title: { display: true, text: 'm³', color: cText },
          },
          y: {
            border: { display: false },
            grid: { display: false },
            ticks: { color: cText, autoSkip: false },
          },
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
    const btn = e.target.closest('[data-ov]');
    if (!btn) return;
    if (btn.dataset.ov === 'reload') {
      loadOverview(true);
    } else if (btn.dataset.ov === 'toggle-all') {
      ov.showAll = !ov.showAll;
      btn.textContent = ov.showAll ? `Doar top ${CFG.topDirectii}` : `Arată toate (${ov.rows.length})`;
      const sub = $('.ov-card-sub', ov.root);
      if (sub) sub.textContent = `Volum în m³, ordonat după volumul disponibil${ov.showAll ? '' : ` — primele ${CFG.topDirectii} direcții`}.`;
      drawChart();
    }
  }

  function onOverviewInput(e) {
    if (!e.target.classList.contains('ov-search')) return;
    ov.query = e.target.value;
    renderOvTable();
  }

  /* ---------- 8. PORNIRE ---------- */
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
      ov.root.addEventListener('input', onOverviewInput);
      ov.root.innerHTML = '<div class="ov-loading">Statisticile se încarcă atunci când deschizi această pagină.</div>';
      // Încărcăm statisticile abia când pagina devine vizibilă (router-ul Omului 1 scoate .hidden)
      if ('IntersectionObserver' in window) {
        const io = new IntersectionObserver((entries) => {
          if (entries.some((en) => en.isIntersecting)) {
            io.disconnect();
            loadOverview();
          }
        });
        io.observe(ov.root);
      } else {
        loadOverview();
      }
    }

    // Router-ul Omului 1 (intro.js -> switchView) anunță schimbarea ecranului
    document.addEventListener('viewchange', (e) => {
      const v = e.detail && e.detail.viewId;
      if (v === 'view-stats') {
        loadOverview();
        if (ov.chart) ov.chart.resize();
      } else if (v === 'view-saved') {
        renderSaved();
      }
    });

    syncFavButtons();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  /* ---------- 9. CE EXPUNEM PENTRU COLEGI ---------- */
  Object.assign(window, {
    toggleFavorite, // Omul 2 & 3: toggleFavorite(partida | id)
    isFavorite, // isFavorite(id) -> true/false
    getFavorites, // copie a listei salvate
    removeFavorite,
    favButtonHTML, // Omul 2 & 3: butonul-stea gata făcut
    loadOverview, // se apelează singur la evenimentul „viewchange” spre #view-stats
    renderSaved,
  });
})();
// =========================================================
// MAP-AND-MODAL.JS — Harta partizilor (Omul 3)
// Are nevoie de: MapLibre GL JS (CSS + JS din CDN), style.css, modal.css.
// Expune global: updateMap(filtre), showOnMap(id), openLot(id), closeLot(),
// getReferencePoint().
// Folosește dacă există: applyFilters (Omul 2), addToCompare /
// removeFromCompare / evenimentul "compare:changed" (Omul 4),
// toggleFavorite / isFavorite (Omul 4), apiGet (Omul 1, api.js).
// =========================================================
(function () {
  'use strict';

  // ---------- Configurare ----------
  const API_BASE = 'https://zebrahack.iqnox.tech/api/v1';
  const MAP_STYLE = 'https://tiles.openfreemap.org/styles/liberty';
  const ROMANIA = [[20.2, 43.6], [29.75, 48.3]];
  const STORAGE = { atelier: 'harta.atelier', ref: 'harta.referinta' };

  // Filtre pe care le putem aplica local, pe "properties" din /partizi/geo.
  // Orice altă cheie (necunoscută) duce la o cerere nouă /partizi/geo?filtre.
  const IGNORED_KEYS = new Set(['sort', 'limita', 'cursor', 'pagina']);
  const LOCAL_FILTERS = {
    judet:       (p, v) => sameText(p.judet, v),
    directie:    (p, v) => sameText(p.directie, v),
    ocol:        (p, v) => sameText(p.ocol, v),
    tip_vanzare: (p, v) => p.tip_vanzare === v,
    specie:      (p, v) => sameText(p.specie_principala, v),
    in_zona:     (p, v) => {
      const z = p.zone_protejate || [];
      if (v === 'oricare') return z.length > 0;
      if (v === 'niciuna') return z.length === 0;
      return z.includes(v);
    },
    volum_min:   (p, v) => p.volum_mc != null && p.volum_mc >= Number(v),
    volum_max:   (p, v) => p.volum_mc != null && p.volum_mc <= Number(v),
    pret_min:    (p, v) => p.pret_lei_mc != null && p.pret_lei_mc >= Number(v),
    pret_max:    (p, v) => p.pret_lei_mc != null && p.pret_lei_mc <= Number(v),
    servitute:   (p, v) => Boolean(p.necesita_servitute) === (v === true || v === 'true'),
    cauta:       (p, v) => {
      const q = String(v).trim().toLowerCase();
      return String(p.cod || '').startsWith(q) || String(p.ocol || '').toLowerCase().includes(q);
    },
    bbox: (p, v, f) => {
      const [a, b, c, d] = String(v).split(',').map(Number);
      const [lon, lat] = f.geometry.coordinates;
      return lon >= a && lon <= c && lat >= b && lat <= d;
    }
  };

  // ---------- Stare ----------
  const state = {
    map: null,
    mapReady: false,
    all: [],              // toate punctele încărcate o dată
    byId: new Map(),
    shown: [],            // punctele afișate după filtre
    filters: {},
    requestSeq: 0,        // ca un răspuns vechi să nu suprascrie unul nou
    selectedId: null,
    compareIds: [],
    heatOn: false,
    userPos: null,        // [lon, lat]
    atelier: readJSON(STORAGE.atelier),
    ref: localStorage.getItem(STORAGE.ref) || null, // 'gps' | 'atelier'
    markers: { user: null, atelier: null },
    firstFilterDone: false
  };

  let root, els = {};

  // ---------- Utilitare ----------
  function sameText(a, b) {
    return String(a ?? '').toLocaleLowerCase('ro') === String(b ?? '').toLocaleLowerCase('ro');
  }
  function readJSON(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
  }
  function fmt(n, digits = 0) {
    return Number(n).toLocaleString('ro-RO', { maximumFractionDigits: digits });
  }
  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function haversineKm([lon1, lat1], [lon2, lat2]) {
    const R = 6371, rad = Math.PI / 180;
    const dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  }
  function hasValue(v) {
    if (v == null || v === '') return false;
    if (Array.isArray(v)) return v.length > 0;
    return true;
  }

  // Culorile vin din CSS (style.css + modal.css). MapLibre nu înțelege oklch,
  // așa că le trecem printr-un canvas ca să obținem rgba.
  const colorCtx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  function toRgba(cssColor) {
    colorCtx.clearRect(0, 0, 1, 1);
    colorCtx.fillStyle = '#010203';
    colorCtx.fillStyle = cssColor;
    // Browser vechi care nu înțelege color-mix/oklch în canvas: lăsăm CSS-ul
    // să calculeze culoarea pe un element ascuns.
    if (colorCtx.fillStyle === '#010203' && cssColor.replace(/\s/g, '') !== '#010203') {
      const probe = document.createElement('span');
      probe.style.color = cssColor;
      probe.hidden = true;
      document.body.appendChild(probe);
      colorCtx.fillStyle = getComputedStyle(probe).color;
      probe.remove();
    }
    colorCtx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = colorCtx.getImageData(0, 0, 1, 1).data;
    return `rgba(${r}, ${g}, ${b}, ${(a / 255).toFixed(3)})`;
  }
  function readColors() {
    const cs = getComputedStyle(root);
    const v = name => toRgba(cs.getPropertyValue(name).trim() || 'black');
    return {
      fasonat: v('--c-fasonat'), picior: v('--c-picior'), alerta: v('--c-alerta'),
      primary: v('--primary'), onPrimary: v('--on-primary'), surface: v('--surface'),
      land: v('--map-land'), forest: v('--map-forest'), water: v('--map-water'),
      road: v('--map-road'), roadCasing: v('--map-road-casing'), built: v('--map-built'),
      label: v('--map-label'), heatLow: v('--map-heat-low'), shadow: v('--map-shadow')
    };
  }

  // Funcțiile colegilor pot fi declarate cu `const` (ex. `const apiGet = ...`
  // în api.js); acelea nu apar pe `window`, dar se văd din scope-ul global.
  function teamFn(name) {
    if (typeof window[name] === 'function') return window[name];
    try { return new Function(`return typeof ${name} === 'function' ? ${name} : null;`)(); }
    catch { return null; }
  }

  // ---------- API ----------
  async function apiGetJSON(path, params = {}) {
    const apiGet = teamFn('apiGet');
    if (apiGet) return apiGet(path, params);
    const url = new URL(API_BASE + path);
    Object.entries(params).forEach(([k, v]) => {
      if (!hasValue(v)) return;
      (Array.isArray(v) ? v : [v]).forEach(x => url.searchParams.append(k, x));
    });
    const key = window.APP_KEY || window.API_KEY || '';
    const res = await fetch(url, { headers: key ? { 'X-App-Key': key } : {} });
    if (!res.ok) throw new Error(`API ${res.status}`);
    return res.json();
  }

  // ---------- Interfață (HTML) ----------
  function buildUI() {
    root.innerHTML = `
      <div class="map-canvas" id="map-canvas" role="region" aria-label="Harta partizilor"></div>

      <div class="map-controls">
        <button type="button" class="map-btn" data-act="gps" aria-pressed="false">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="7"/></svg>
          <span>Lângă mine</span>
        </button>
        <button type="button" class="map-btn" data-act="atelier" aria-pressed="false">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/></svg>
          <span>Atelierul meu</span>
        </button>
      </div>

      <div class="map-legend" data-open="false">
        <button type="button" class="map-btn map-legend-toggle" aria-expanded="false" aria-controls="map-legend-body">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4"/></svg>
          <span>Legendă<span class="map-legend-more"> și filtre</span></span>
        </button>
        <div class="map-legend-body" id="map-legend-body">
          <label class="map-legend-label" for="map-judet">Județ</label>
          <select id="map-judet" class="map-judet" data-act="judet">
            <option value="">Toate județele</option>
          </select>
          <p class="map-legend-label">Tip de vânzare</p>
          <label class="map-legend-row">
            <input type="checkbox" data-tip="fasonat" checked>
            <span class="map-key map-key-fasonat" aria-hidden="true"></span>
            <span>Fasonat <span class="map-legend-sub">lemn tăiat, la drum</span></span>
            <span class="map-legend-count" data-count="fasonat">0</span>
          </label>
          <label class="map-legend-row">
            <input type="checkbox" data-tip="pe_picior" checked>
            <span class="map-key map-key-picior" aria-hidden="true"></span>
            <span>Pe picior <span class="map-legend-sub">arbori încă în pădure</span></span>
            <span class="map-legend-count" data-count="pe_picior">0</span>
          </label>
          <p class="map-legend-note">
            <span class="map-key map-key-cluster" aria-hidden="true">12</span>
            <span>Mai multe partizi apropiate. Atinge cercul ca să mărești.</span>
          </p>
          <label class="map-legend-switch">
            <input type="checkbox" data-act="heat">
            <span>Unde e mult lemn</span>
          </label>
          <span class="map-heat-bar" aria-hidden="true"></span>
          <button type="button" class="map-legend-link" data-act="missing" hidden></button>
          <p class="map-legend-hint">Ține apăsat pe hartă ca să-ți marchezi atelierul.</p>
        </div>
      </div>

      <div class="map-toast" role="status" aria-live="polite" hidden></div>

      <div class="map-card" hidden></div>

      <div class="map-overlay" hidden>
        <div class="map-overlay-box">
          <p class="map-overlay-text"></p>
          <button type="button" class="btn btn-primary map-overlay-btn" hidden></button>
        </div>
      </div>
    `;
    els = {
      canvas: root.querySelector('#map-canvas'),
      gpsBtn: root.querySelector('[data-act="gps"]'),
      atelierBtn: root.querySelector('[data-act="atelier"]'),
      legend: root.querySelector('.map-legend'),
      legendToggle: root.querySelector('.map-legend-toggle'),
      heat: root.querySelector('[data-act="heat"]'),
      missing: root.querySelector('[data-act="missing"]'),
      toast: root.querySelector('.map-toast'),
      card: root.querySelector('.map-card'),
      overlay: root.querySelector('.map-overlay'),
      overlayText: root.querySelector('.map-overlay-text'),
      overlayBtn: root.querySelector('.map-overlay-btn')
    };

    // Legenda e deschisă pe calculator, strânsă pe telefon.
    setLegendOpen(window.matchMedia('(min-width: 768px)').matches);
    els.legendToggle.addEventListener('click', () => setLegendOpen(els.legend.dataset.open !== 'true'));

    root.querySelectorAll('.map-legend-row input').forEach(box => {
      box.addEventListener('change', onTipChange);
    });
    root.querySelector('[data-act="judet"]').addEventListener('change', e => {
      const next = { ...state.filters };
      if (e.target.value) next.judet = e.target.value;
      else delete next.judet;
      callApplyFilters(next);
    });
    els.heat.addEventListener('change', () => setHeat(els.heat.checked));
    els.missing.addEventListener('click', () => {
      // Pe telefon trecem pe Listă; pe calculator lista e sub hartă.
      const listBtn = document.querySelector('[data-catalog-mode="list"]');
      if (listBtn && listBtn.offsetParent !== null) listBtn.click();
      const list = document.getElementById('partizi-list');
      if (list) list.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    els.gpsBtn.addEventListener('click', locateUser);
    els.atelierBtn.addEventListener('click', goToAtelier);
    els.card.addEventListener('click', onCardClick);
  }

  function setLegendOpen(open) {
    els.legend.dataset.open = String(open);
    els.legendToggle.setAttribute('aria-expanded', String(open));
  }

  let toastTimer;
  function toast(text, ms = 4500) {
    els.toast.textContent = text;
    els.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { els.toast.hidden = true; }, ms);
  }

  function showOverlay(text, btnLabel, onBtn) {
    els.overlayText.textContent = text;
    els.overlayBtn.hidden = !btnLabel;
    if (btnLabel) {
      els.overlayBtn.textContent = btnLabel;
      els.overlayBtn.onclick = onBtn;
    }
    els.overlay.hidden = false;
    els.overlay.dataset.kind = btnLabel ? 'action' : 'loading';
  }
  function hideOverlay() { els.overlay.hidden = true; }

  // ---------- Hartă ----------
  function initMap() {
    if (state.map || typeof maplibregl === 'undefined') {
      if (typeof maplibregl === 'undefined') showOverlay('Harta nu s-a putut încărca. Verifică conexiunea.', 'Încearcă din nou', () => location.reload());
      return;
    }
    const map = new maplibregl.Map({
      container: els.canvas,
      style: MAP_STYLE,
      bounds: ROMANIA,
      fitBoundsOptions: { padding: 16 },
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false
    });
    map.touchZoomRotate.disableRotation();
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
    state.map = map;

    showOverlay('Se încarcă partizile…');
    const dataPromise = loadAllPoints();

    map.on('load', async () => {
      const colors = readColors();
      restyleBasemap(map, colors);
      addPointImages(map, colors);
      addLayers(map, colors);
      bindMapEvents(map);
      state.mapReady = true;
      drawAtelier();
      setCompareIds(state.compareIds);
      try {
        await dataPromise;
        hideOverlay();
        applyFiltersToMap(state.filters, { initial: true });
        setCompareIds(state.compareIds);
      } catch (err) {
        console.error('[harta]', err);
        showLoadError();
      }
    });
  }

  function showLoadError() {
    showOverlay('Nu am putut încărca partizile. Verifică conexiunea la internet.', 'Încearcă din nou', async () => {
      showOverlay('Se încarcă partizile…');
      try {
        await loadAllPoints();
        hideOverlay();
        applyFiltersToMap(state.filters, { initial: true });
      } catch (err) {
        console.error('[harta]', err);
        showLoadError();
      }
    });
  }

  let loadingPromise = null;
  function loadAllPoints() {
    if (state.all.length) return Promise.resolve();
    if (loadingPromise) return loadingPromise;
    loadingPromise = apiGetJSON('/partizi/geo').then(geo => {
      state.all = (geo.features || []).filter(f => f.geometry && f.geometry.coordinates);
      state.all.forEach(f => {
        f.properties.id = f.properties.id ?? f.id;
        state.byId.set(String(f.properties.id), f);
      });
      fillCounties();
    }).finally(() => { loadingPromise = null; });
    return loadingPromise;
  }

  // Recolorăm harta de fundal: bej, păduri verde pal, drumuri discrete.
  function restyleBasemap(map, c) {
    const layers = map.getStyle().layers || [];
    const set = (id, prop, val) => { try { map.setPaintProperty(id, prop, val); } catch { /* proprietate lipsă */ } };
    const hide = id => { try { map.setLayoutProperty(id, 'visibility', 'none'); } catch { /* ignorăm */ } };
    layers.forEach(l => {
      const id = l.id.toLowerCase();
      const src = String(l['source-layer'] || '').toLowerCase();
      if (l.type === 'background') return set(l.id, 'background-color', c.land);
      if (l.type === 'fill-extrusion') return hide(l.id);
      if (l.type === 'fill') {
        set(l.id, 'fill-outline-color', 'rgba(0,0,0,0)');
        if (/water|ocean|lake|river/.test(id) || src === 'water') return set(l.id, 'fill-color', c.water);
        if (/wood|forest|park|grass|scrub|wetland|nature|meadow/.test(id)) return set(l.id, 'fill-color', c.forest);
        if (/building/.test(id)) return set(l.id, 'fill-color', c.built);
        if (/landuse|residential|industrial|commercial|aeroway|pitch|cemetery|hospital|school/.test(id) || src === 'landuse') return set(l.id, 'fill-color', c.built);
        if (/ice|glacier|sand|rock/.test(id)) return set(l.id, 'fill-color', c.land);
        return;
      }
      if (l.type === 'line') {
        if (/water|river|stream|canal/.test(id) || src === 'waterway') return set(l.id, 'line-color', c.water);
        if (/casing/.test(id)) return set(l.id, 'line-color', c.roadCasing);
        if (/road|highway|street|motorway|trunk|primary|secondary|tertiary|minor|service|path|track|bridge|tunnel/.test(id)) return set(l.id, 'line-color', c.road);
        if (/rail/.test(id)) return set(l.id, 'line-color', c.roadCasing);
        if (/boundary|admin/.test(id)) return set(l.id, 'line-color', c.label);
        return;
      }
      if (l.type === 'symbol') {
        if (/poi|shield|oneway|aerodrome|airport/.test(id)) return hide(l.id);
        set(l.id, 'text-color', c.label);
        set(l.id, 'text-halo-color', c.land);
      }
    });
  }

  // Pătrat arămiu pentru fasonat (ca în lexiconul de pe pagina Acasă), cu
  // contur alb și umbră mică. Pe picior rămâne bulină (strat "circle").
  function addPointImages(map, c) {
    const ratio = 2, size = 22, sq = 13;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size * ratio;
    const ctx = canvas.getContext('2d');
    ctx.scale(ratio, ratio);
    const o = (size - sq) / 2;
    ctx.shadowColor = c.shadow; ctx.shadowBlur = 3; ctx.shadowOffsetY = 1;
    ctx.fillStyle = 'white';
    roundRect(ctx, o - 1.5, o - 1.5, sq + 3, sq + 3, 3.5); ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = c.fasonat;
    roundRect(ctx, o, o, sq, sq, 2); ctx.fill();
    map.addImage('sq-fasonat', ctx.getImageData(0, 0, canvas.width, canvas.height), { pixelRatio: ratio });
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  const EMPTY = { type: 'FeatureCollection', features: [] };
  const FONT = ['Noto Sans Bold'];

  function addLayers(map, c) {
    map.addSource('partizi', {
      type: 'geojson', data: EMPTY,
      cluster: true, clusterRadius: 44, clusterMaxZoom: 10
    });
    map.addSource('partizi-heat', { type: 'geojson', data: EMPTY });
    map.addSource('partizi-alese', { type: 'geojson', data: EMPTY });
    map.addSource('partida-activa', { type: 'geojson', data: EMPTY });

    // "Unde e mult lemn": heatmap ponderat după volum, ascuns implicit.
    map.addLayer({
      id: 'heat', type: 'heatmap', source: 'partizi-heat',
      layout: { visibility: 'none' },
      paint: {
        'heatmap-weight': ['interpolate', ['linear'], ['coalesce', ['get', 'volum_mc'], 0], 0, 0, 500, 0.5, 3000, 1],
        'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 5, 0.6, 11, 2],
        'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 5, 10, 11, 28],
        'heatmap-opacity': 0.72,
        'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'],
          0, 'rgba(0,0,0,0)', 0.15, c.heatLow, 1, c.alerta]
      }
    });

    map.addLayer({
      id: 'clusters', type: 'circle', source: 'partizi', filter: ['has', 'point_count'],
      paint: {
        'circle-color': c.primary,
        'circle-radius': ['step', ['get', 'point_count'], 15, 50, 19, 300, 24, 1500, 30],
        'circle-stroke-color': c.surface,
        'circle-stroke-width': 2
      }
    });
    map.addLayer({
      id: 'cluster-count', type: 'symbol', source: 'partizi', filter: ['has', 'point_count'],
      layout: {
        'text-field': ['get', 'point_count_abbreviated'],
        'text-font': FONT, 'text-size': 12,
        'text-allow-overlap': true, 'text-ignore-placement': true
      },
      paint: { 'text-color': c.onPrimary }
    });

    map.addLayer({
      id: 'pts-picior', type: 'circle', source: 'partizi',
      filter: ['all', ['!', ['has', 'point_count']], ['==', ['get', 'tip_vanzare'], 'pe_picior']],
      paint: {
        'circle-color': c.picior,
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 4.5, 10, 6, 14, 8.5],
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 1.5
      }
    });
    map.addLayer({
      id: 'pts-fasonat', type: 'symbol', source: 'partizi',
      filter: ['all', ['!', ['has', 'point_count']], ['==', ['get', 'tip_vanzare'], 'fasonat']],
      layout: {
        'icon-image': 'sq-fasonat',
        'icon-size': ['interpolate', ['linear'], ['zoom'], 6, 0.75, 10, 0.95, 14, 1.3],
        'icon-allow-overlap': true, 'icon-ignore-placement': true
      }
    });

    // Partida cu cardul deschis: inel.
    map.addLayer({
      id: 'activa', type: 'circle', source: 'partida-activa',
      paint: {
        'circle-radius': 13, 'circle-color': 'rgba(0,0,0,0)',
        'circle-stroke-color': c.primary, 'circle-stroke-width': 3
      }
    });

    // Partizi alese la comparație: contur gros + cifra 1, 2, 3.
    map.addLayer({
      id: 'alese', type: 'circle', source: 'partizi-alese',
      paint: {
        'circle-radius': 12, 'circle-color': c.surface,
        'circle-stroke-color': ['match', ['get', 'tip_vanzare'], 'fasonat', c.fasonat, c.picior],
        'circle-stroke-width': 4
      }
    });
    map.addLayer({
      id: 'alese-nr', type: 'symbol', source: 'partizi-alese',
      layout: {
        'text-field': ['to-string', ['get', 'nr']], 'text-font': FONT, 'text-size': 13,
        'text-allow-overlap': true, 'text-ignore-placement': true
      },
      paint: { 'text-color': c.primary }
    });
  }

  const POINT_LAYERS = ['alese', 'pts-fasonat', 'pts-picior'];

  function bindMapEvents(map) {
    // Țintă de atingere mai mare decât punctul (±12px).
    map.on('click', async e => {
      const box = [[e.point.x - 12, e.point.y - 12], [e.point.x + 12, e.point.y + 12]];
      const pts = map.queryRenderedFeatures(box, { layers: POINT_LAYERS });
      if (pts.length) return openCard(String(pts[0].properties.id));
      const cl = map.queryRenderedFeatures(box, { layers: ['clusters'] });
      if (cl.length) {
        const zoom = await clusterZoom(cl[0].properties.cluster_id);
        map.easeTo({ center: cl[0].geometry.coordinates, zoom });
        return;
      }
      closeCard();
    });

    // Cursor pe calculator.
    ['clusters', ...POINT_LAYERS].forEach(id => {
      map.on('mouseenter', id, () => { map.getCanvas().style.cursor = 'pointer'; });
      map.on('mouseleave', id, () => { map.getCanvas().style.cursor = ''; });
    });

    // Atelierul: apăsare lungă pe telefon, clic dreapta pe calculator.
    let pressTimer = null, pressStart = null;
    const cancelPress = () => { clearTimeout(pressTimer); pressTimer = null; };
    map.on('touchstart', e => {
      if (e.originalEvent.touches.length !== 1) return cancelPress();
      pressStart = e.point;
      const lngLat = e.lngLat;
      pressTimer = setTimeout(() => { pressTimer = null; askAtelier(lngLat); }, 650);
    });
    map.on('touchmove', e => {
      if (pressStart && Math.hypot(e.point.x - pressStart.x, e.point.y - pressStart.y) > 10) cancelPress();
    });
    map.on('touchend', cancelPress);
    map.on('touchcancel', cancelPress);
    map.on('movestart', cancelPress);
    map.on('contextmenu', e => {
      if (e.originalEvent.pointerType === 'touch' || e.originalEvent.sourceCapabilities?.firesTouchEvents) return;
      askAtelier(e.lngLat);
    });
  }

  async function clusterZoom(clusterId) {
    const src = state.map.getSource('partizi');
    const fallback = Math.min(state.map.getZoom() + 2, 12);
    try {
      const z = src.getClusterExpansionZoom(clusterId);
      if (z && typeof z.then === 'function') return await z;
      if (typeof z === 'number') return z;
    } catch { /* versiune veche, cu callback */ }
    return new Promise(resolve => {
      try { src.getClusterExpansionZoom(clusterId, (err, zz) => resolve(err ? fallback : zz)); }
      catch { resolve(fallback); }
    });
  }

  // ---------- Filtrare ----------
  function canFilterLocally(filters) {
    return Object.entries(filters).every(([k, v]) => !hasValue(v) || IGNORED_KEYS.has(k) || LOCAL_FILTERS[k]);
  }

  function filterLocally(filters) {
    const active = Object.entries(filters).filter(([k, v]) => hasValue(v) && LOCAL_FILTERS[k]);
    if (!active.length) return state.all;
    return state.all.filter(f => active.every(([k, v]) => {
      const values = Array.isArray(v) ? v : [v];
      return values.some(x => LOCAL_FILTERS[k](f.properties, x, f));
    }));
  }

  async function applyFiltersToMap(filters, { initial = false } = {}) {
    if (!state.mapReady || !state.all.length) return;
    const seq = ++state.requestSeq;
    let features;
    if (canFilterLocally(filters)) {
      features = filterLocally(filters);
    } else {
      showOverlay('Se încarcă partizile…');
      try {
        const params = Object.fromEntries(Object.entries(filters).filter(([k, v]) => hasValue(v) && !IGNORED_KEYS.has(k)));
        const geo = await apiGetJSON('/partizi/geo', params);
        if (seq !== state.requestSeq) return; // a venit între timp o filtrare mai nouă
        features = (geo.features || []).filter(f => f.geometry && f.geometry.coordinates);
        features.forEach(f => { f.properties.id = f.properties.id ?? f.id; });
        hideOverlay();
      } catch (err) {
        if (seq !== state.requestSeq) return;
        console.error('[harta]', err);
        showOverlay('Nu am putut aplica filtrele. Verifică conexiunea.', 'Încearcă din nou', () => applyFiltersToMap(state.filters));
        return;
      }
    }
    state.shown = features;
    const fc = { type: 'FeatureCollection', features };
    state.map.getSource('partizi').setData(fc);
    if (state.heatOn) state.map.getSource('partizi-heat').setData(fc);
    updateLegend(filters, features);
    updateMissingCount(filters, features.length, seq);

    if (state.selectedId && !features.some(f => String(f.properties.id) === state.selectedId)) closeCard();

    if (!features.length) {
      showOverlay('Nicio partidă cu aceste filtre.', 'Lărgește filtrele', () => callApplyFilters({}));
      return;
    }
    if (els.overlay.dataset.kind === 'action' && !els.overlay.hidden) hideOverlay();
    if (!initial && features.length < state.all.length) fitToResults(features);
  }

  // Încadrează harta pe rezultate, dar nu sare dacă sunt deja toate pe ecran.
  function fitToResults(features) {
    let w = 180, s = 90, e = -180, n = -90;
    features.forEach(f => {
      const [lon, lat] = f.geometry.coordinates;
      if (lon < w) w = lon; if (lon > e) e = lon;
      if (lat < s) s = lat; if (lat > n) n = lat;
    });
    // Nu sărim dacă rezultatele sunt deja pe ecran și ocupă o parte bună din
    // el; dacă sunt pe ecran dar mici (ex. un județ văzut pe toată țara), mărim.
    const view = state.map.getBounds();
    const inView = view.contains([w, s]) && view.contains([e, n]);
    if (inView) {
      const a = state.map.project([w, n]), b = state.map.project([e, s]);
      const c = state.map.getCanvas();
      const W = c.clientWidth, H = c.clientHeight;
      if (Math.abs(b.x - a.x) > W * 0.4 || Math.abs(b.y - a.y) > H * 0.4) return;
    }
    state.map.fitBounds([[w, s], [e, n]], { padding: 48, maxZoom: 12, duration: 600 });
  }

  function updateLegend(filters, features) {
    let fas = 0, pic = 0;
    features.forEach(f => { if (f.properties.tip_vanzare === 'fasonat') fas++; else if (f.properties.tip_vanzare === 'pe_picior') pic++; });
    root.querySelector('[data-count="fasonat"]').textContent = fmt(fas);
    root.querySelector('[data-count="pe_picior"]').textContent = fmt(pic);
    root.querySelectorAll('.map-legend-row input').forEach(box => {
      box.checked = !filters.tip_vanzare || filters.tip_vanzare === box.dataset.tip;
    });
    const sel = root.querySelector('[data-act="judet"]');
    const j = Array.isArray(filters.judet) ? filters.judet[0] : filters.judet;
    sel.value = j && [...sel.options].some(o => o.value === j) ? j : '';
  }

  // Câte partizi din rezultate nu au coordonate: totalul din /partizi minus
  // punctele de pe hartă. Cererea e mică (limita=1).
  let missingTimer;
  function updateMissingCount(filters, shownCount, seq) {
    clearTimeout(missingTimer);
    missingTimer = setTimeout(async () => {
      try {
        const params = Object.fromEntries(Object.entries(filters).filter(([k, v]) => hasValue(v) && !IGNORED_KEYS.has(k)));
        const res = await apiGetJSON('/partizi', { ...params, limita: 1 });
        if (seq !== state.requestSeq) return;
        const total = res?.pagina?.total;
        const missing = typeof total === 'number' ? total - shownCount : 0;
        els.missing.hidden = missing <= 0;
        els.missing.textContent = missing === 1
          ? '1 partidă fără coordonate e doar în listă'
          : `${fmt(missing)} partizi fără coordonate sunt doar în listă`;
      } catch { els.missing.hidden = true; }
    }, 300);
  }

  function callApplyFilters(filters) {
    if (teamFn('applyFilters')) teamFn('applyFilters')(filters);
    else window.updateMap(filters);
  }

  // Bifele Fasonat / Pe picior din legendă. Trec prin applyFilters (Omul 2),
  // ca lista și formularul de filtre să se schimbe și ele.
  function onTipChange(e) {
    const boxes = [...root.querySelectorAll('.map-legend-row input')];
    const on = boxes.filter(b => b.checked).map(b => b.dataset.tip);
    if (!on.length) { // nu lăsăm harta goală: rămâne bifat celălalt tip
      const other = boxes.find(b => b !== e.target);
      other.checked = true;
      on.push(other.dataset.tip);
    }
    const next = { ...state.filters };
    if (on.length === 1) next.tip_vanzare = on[0];
    else delete next.tip_vanzare;
    callApplyFilters(next);
  }

  // Lista de județe vine din punctele deja încărcate (aceleași nume ca în API).
  function fillCounties() {
    const counts = new Map();
    state.all.forEach(f => {
      const j = f.properties.judet;
      if (j) counts.set(j, (counts.get(j) || 0) + 1);
    });
    const sel = root.querySelector('[data-act="judet"]');
    const opts = [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0], 'ro'));
    sel.innerHTML = '<option value="">Toate județele</option>' +
      opts.map(([j, n]) => `<option value="${esc(j)}">${esc(j)} (${fmt(n)})</option>`).join('');
  }

  // ---------- Heatmap ----------
  function setHeat(on) {
    state.heatOn = on;
    if (!state.mapReady) return;
    if (on) state.map.getSource('partizi-heat').setData({ type: 'FeatureCollection', features: state.shown });
    state.map.setLayoutProperty('heat', 'visibility', on ? 'visible' : 'none');
  }

  // ---------- Cardul mic ----------
  function openCard(id) {
    const f = state.byId.get(id) || state.shown.find(x => String(x.properties.id) === id);
    if (!f) return;
    state.selectedId = id;
    if (!window.matchMedia('(min-width: 768px)').matches) setLegendOpen(false);
    const p = f.properties;
    const isFas = p.tip_vanzare === 'fasonat';
    const dist = distanceText(f.geometry.coordinates);
    const inCompare = state.compareIds.includes(id);
    els.card.innerHTML = `
      <div class="map-card-head">
        <div>
          <h3 class="map-card-title">${esc(p.ocol)}</h3>
          <span class="badge ${isFas ? 'badge-fasonat' : 'badge-picior'}">${isFas ? 'Fasonat' : 'Pe picior'}</span>
          ${dist ? `<span class="map-card-dist">${esc(dist)}</span>` : ''}
        </div>
        <button type="button" class="map-card-close" data-act="close" aria-label="Închide">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
        </button>
      </div>
      <dl class="map-card-facts">
        <div><dt>Volum</dt><dd>${p.volum_mc != null ? fmt(p.volum_mc) + ' m³' : 'necunoscut'}</dd></div>
        <div><dt>Preț de pornire</dt><dd class="price">${p.pret_lei_mc != null ? fmt(p.pret_lei_mc, 2) + ' lei/m³' : 'nepublicat'}</dd></div>
        <div><dt>Specia principală</dt><dd${p.specie_principala ? '' : ' class="muted"'}>${p.specie_principala ? esc(p.specie_principala) : 'specie necunoscută'}</dd></div>
      </dl>
      <div class="map-card-actions">
        <button type="button" class="btn btn-secondary" data-act="compare" aria-pressed="${inCompare}">${inCompare ? 'Scoate din comparație' : '+ Compară'}</button>
        <button type="button" class="btn btn-primary" data-act="lot">Vezi fișa</button>
      </div>
    `;
    els.card.hidden = false;
    state.map.getSource('partida-activa').setData({ type: 'FeatureCollection', features: [f] });
  }

  function closeCard() {
    state.selectedId = null;
    els.card.hidden = true;
    if (state.mapReady) state.map.getSource('partida-activa').setData(EMPTY);
  }

  function onCardClick(e) {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const id = state.selectedId;
    if (btn.dataset.act === 'close') return closeCard();
    if (btn.dataset.act === 'lot') {
      if (typeof window.openLot === 'function') window.openLot(id);
      else toast('Fișa partidei nu e încă gata.');
      return;
    }
    if (btn.dataset.act === 'compare') {
      const inCompare = state.compareIds.includes(id);
      const fn = inCompare ? teamFn('removeFromCompare') : teamFn('addToCompare');
      if (typeof fn !== 'function') return toast('Comparația nu e încă disponibilă.');
      fn(id);
    }
  }

  function distanceText(coords) {
    const ref = getReferencePoint();
    if (!ref) return '';
    const km = haversineKm(ref.coords, coords);
    const txt = km < 1 ? 'sub 1 km' : `${fmt(km, km < 10 ? 1 : 0)} km`;
    return `${txt} ${ref.type === 'atelier' ? 'de atelier' : 'de tine'}`;
  }

  // ---------- Comparație (lista e a lui Omul 4) ----------
  function setCompareIds(ids) {
    state.compareIds = (ids || []).map(String).slice(0, 3);
    if (!state.mapReady) return;
    const features = state.compareIds
      .map((id, i) => {
        const f = state.byId.get(id);
        return f && { type: 'Feature', geometry: f.geometry, properties: { ...f.properties, nr: i + 1 } };
      })
      .filter(Boolean);
    state.map.getSource('partizi-alese').setData({ type: 'FeatureCollection', features });
    if (state.selectedId) openCard(state.selectedId);
  }

  // ---------- Lângă mine / Atelierul meu ----------
  function getReferencePoint() {
    if (state.ref === 'atelier' && state.atelier) return { type: 'atelier', coords: state.atelier };
    if (state.ref === 'gps' && state.userPos) return { type: 'gps', coords: state.userPos };
    return null;
  }

  function setRef(type) {
    state.ref = type;
    localStorage.setItem(STORAGE.ref, type);
    els.gpsBtn.setAttribute('aria-pressed', String(type === 'gps'));
    els.atelierBtn.setAttribute('aria-pressed', String(type === 'atelier'));
    if (state.selectedId) openCard(state.selectedId);
    window.dispatchEvent(new CustomEvent('harta:referinta', { detail: getReferencePoint() }));
  }

  // Locația se cere doar aici, la apăsare, niciodată la pornire.
  function locateUser() {
    if (!('geolocation' in navigator)) return toast('Browserul tău nu poate afla locația.');
    els.gpsBtn.classList.add('is-busy');
    navigator.geolocation.getCurrentPosition(pos => {
      els.gpsBtn.classList.remove('is-busy');
      state.userPos = [pos.coords.longitude, pos.coords.latitude];
      drawUser();
      setRef('gps');
      state.map.flyTo({ center: state.userPos, zoom: 10 });
    }, err => {
      els.gpsBtn.classList.remove('is-busy');
      if (err.code === err.PERMISSION_DENIED) {
        toast('Nu am acces la locație. O poți permite din browser: atinge iconița de lângă adresa site-ului și alege „Locație: Permite”.', 8000);
      } else {
        toast('Nu am putut afla locația acum. Încearcă din nou.');
      }
    }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 });
  }

  function goToAtelier() {
    if (!state.atelier) {
      toast('Ține apăsat pe hartă (sau clic dreapta pe calculator) acolo unde e atelierul tău.', 6000);
      return;
    }
    setRef('atelier');
    state.map.flyTo({ center: state.atelier, zoom: 10 });
  }

  function askAtelier(lngLat) {
    closeCard();
    state.selectedId = null;
    els.card.innerHTML = `
      <p class="map-card-title">Pui atelierul aici?</p>
      <p class="muted">Distanțele până la partizi se vor calcula de la acest punct. Îl poți muta oricând.</p>
      <div class="map-card-actions">
        <button type="button" class="btn btn-secondary" data-atelier="no">Anulează</button>
        <button type="button" class="btn btn-primary" data-atelier="yes">Da, e atelierul meu</button>
      </div>
    `;
    els.card.hidden = false;
    els.card.querySelector('[data-atelier="no"]').onclick = closeCard;
    els.card.querySelector('[data-atelier="yes"]').onclick = () => {
      state.atelier = [lngLat.lng, lngLat.lat];
      localStorage.setItem(STORAGE.atelier, JSON.stringify(state.atelier));
      drawAtelier();
      setRef('atelier');
      closeCard();
      toast('Atelierul e salvat pe acest telefon.');
    };
  }

  function drawUser() {
    if (!state.userPos) return;
    if (!state.markers.user) {
      const el = document.createElement('div');
      el.className = 'map-user-dot';
      el.setAttribute('aria-label', 'Locația ta');
      state.markers.user = new maplibregl.Marker({ element: el }).setLngLat(state.userPos).addTo(state.map);
    } else state.markers.user.setLngLat(state.userPos);
  }

  function drawAtelier() {
    if (!state.atelier || !state.map) return;
    if (!state.markers.atelier) {
      const el = document.createElement('div');
      el.className = 'map-atelier';
      el.setAttribute('aria-label', 'Atelierul meu');
      el.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/></svg>';
      state.markers.atelier = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat(state.atelier).addTo(state.map);
    } else state.markers.atelier.setLngLat(state.atelier);
  }

  // =========================================================
  // FIȘA PARTIDEI: openLot(id) deschide #lot-sheet
  // Bottom sheet pe telefon, fereastră pe mijloc pe calculator.
  // Ordinea răspunde la „merită?”: unde e, cât și cu cât, ce specii,
  // ce restricții are, documente, acțiuni.
  // =========================================================
  const lot = { el: null, id: null, lastFocus: null, seq: 0 };

  // Media zonei: prețul pe m³ ponderat cu volumul, pe același ocol,
  // calculată din punctele deja încărcate (fără cerere în plus).
  function zoneAverage(ocol, excludeId) {
    let vol = 0, sum = 0, n = 0;
    state.all.forEach(f => {
      const p = f.properties;
      if (p.ocol !== ocol || String(p.id) === excludeId) return;
      if (p.pret_lei_mc == null || !p.volum_mc) return;
      vol += p.volum_mc; sum += p.pret_lei_mc * p.volum_mc; n++;
    });
    return n >= 3 && vol > 0 ? { avg: sum / vol, n } : null;
  }

  function ensureLotSheet() {
    if (lot.el) return lot.el;
    let el = document.getElementById('lot-sheet');
    if (!el) { el = document.createElement('div'); el.id = 'lot-sheet'; el.hidden = true; document.body.appendChild(el); }
    el.classList.add('sheet-root');
    el.innerHTML = `
      <div class="sheet-backdrop" data-sheet="close"></div>
      <section class="sheet-panel" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
        <div class="sheet-grip" aria-hidden="true"><span></span></div>
        <button type="button" class="sheet-close" data-sheet="close" aria-label="Închide fișa">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
        </button>
        <div class="sheet-body"></div>
      </section>`;
    el.addEventListener('click', onSheetClick);
    enableDragToClose(el.querySelector('.sheet-panel'));
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !el.hidden) closeLot();
    });
    lot.el = el;
    return el;
  }

  async function openLot(id) {
    id = String(id);
    const el = ensureLotSheet();
    const body = el.querySelector('.sheet-body');
    if (el.hidden) lot.lastFocus = document.activeElement;
    lot.id = id;
    const seq = ++lot.seq;
    body.innerHTML = skeletonHTML();
    el.hidden = false;
    document.documentElement.classList.add('sheet-open');
    requestAnimationFrame(() => el.classList.add('is-open'));
    el.querySelector('.sheet-close').focus({ preventScroll: true });
    try {
      const d = await apiGetJSON(`/partizi/${encodeURIComponent(id)}`);
      if (seq !== lot.seq) return; // între timp s-a deschis altă partidă
      body.innerHTML = lotHTML(d);
    } catch (err) {
      if (seq !== lot.seq) return;
      console.error('[fișa]', err);
      body.innerHTML = `
        <div class="sheet-error">
          <p id="sheet-title">Nu am putut încărca fișa partidei.</p>
          <button type="button" class="btn btn-primary" data-sheet="retry">Încearcă din nou</button>
        </div>`;
    }
  }

  function closeLot() {
    const el = lot.el;
    if (!el || el.hidden) return;
    lot.seq++;
    el.classList.remove('is-open');
    document.documentElement.classList.remove('sheet-open');
    const panel = el.querySelector('.sheet-panel');
    panel.style.transform = '';
    const done = () => { el.hidden = true; };
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) done(); else setTimeout(done, 220);
    if (lot.lastFocus && document.contains(lot.lastFocus)) lot.lastFocus.focus({ preventScroll: true });
  }

  function skeletonHTML() {
    return `
      <div class="sheet-skeleton" aria-busy="true" aria-label="Se încarcă fișa">
        <span id="sheet-title" class="visually-hidden">Se încarcă fișa partidei</span>
        <i style="width:70%"></i><i style="width:40%"></i>
        <i class="tall"></i><i style="width:85%"></i><i style="width:60%"></i>
      </div>`;
  }

  function lotHTML(d) {
    const id = String(d.id);
    const tip = (d.tip_vanzare && d.tip_vanzare.cod) || d.tip_vanzare;
    const isFas = tip === 'fasonat';
    const coords = d.punct || state.byId.get(id)?.geometry?.coordinates || null;
    const dist = coords ? distanceText(coords) : '';
    const vol = d.volum_mc, pret = d.pret_lei_mc;

    // Preț față de media ocolului
    let compareHTML = '';
    const zone = pret != null ? zoneAverage(d.ocol, id) : null;
    if (zone) {
      const diff = (pret - zone.avg) / zone.avg * 100;
      const abs = Math.abs(diff);
      if (abs < 3) {
        compareHTML = `<p class="sheet-vs sheet-vs-eq">Cam cât media ocolului (${fmt(zone.avg, 0)} lei/m³)</p>`;
      } else {
        const below = diff < 0;
        compareHTML = `<p class="sheet-vs ${below ? 'sheet-vs-good' : 'sheet-vs-bad'}">
          <strong>${fmt(abs, 0)}% ${below ? 'sub' : 'peste'}</strong> media ocolului (${fmt(zone.avg, 0)} lei/m³, din ${fmt(zone.n)} partizi)</p>`;
      }
    }
    const total = vol != null && pret != null ? vol * pret : null;

    // Specii
    const specii = Array.isArray(d.specii) ? d.specii : [];
    const speciiHTML = specii.length
      ? specii
          .slice().sort((a, b) => (b.volum_marcat_mc || 0) - (a.volum_marcat_mc || 0))
          .map(s => `<span class="chip">${esc(s.specie)}${s.volum_marcat_mc ? ` <span class="chip-sub">${fmt(s.volum_marcat_mc, 0)} m³</span>` : ''}</span>`).join('')
      : `<span class="chip chip-unknown">specie necunoscută</span>`;

    // Zonă protejată
    const straturi = d.zone_protejate?.straturi || [];
    const inter = Array.isArray(d.intersectii) ? d.intersectii : [];
    let zoneHTML = '';
    if (straturi.length || inter.length) {
      const names = inter.map(z => `<li><strong>${esc(z.denumire || z.cod)}</strong>${z.tip ? ` <span class="muted">(${esc(z.tip)})</span>` : ''}</li>`).join('');
      const pct = d.zone_protejate?.procent;
      const reguli = d.restrictii?.reguli || [];
      const glossary = document.getElementById('dictionar-zona-protejata')
        ? '<a href="#dictionar-zona-protejata" data-sheet="close">Ce înseamnă?</a>' : '';
      zoneHTML = `
        <div class="sheet-alert" role="note">
          <p class="sheet-alert-title">Atinge o zonă protejată${pct != null ? ` (${fmt(pct, 0)}% din suprafață)` : ''}</p>
          ${names ? `<ul class="sheet-zones">${names}</ul>` : ''}
          ${reguli.map(r => `<p>${esc(r.text)}</p>`).join('')}
          ${d.restrictii?.nota ? `<p class="sheet-note">${esc(d.restrictii.nota)}</p>` : ''}
          ${glossary}
        </div>`;
    }

    const servHTML = d.necesita_servitute ? `
      <div class="sheet-alert sheet-alert-soft" role="note">
        <p class="sheet-alert-title">Accesul trece prin teren străin</p>
        <p>Partida are nevoie de drept de servitute: drumul până la ea traversează proprietatea altcuiva.</p>
      </div>` : '';

    const docs = Array.isArray(d.documente) ? d.documente.filter(x => x.url) : [];
    const docsHTML = docs.length ? `
      <h3 class="sheet-h">Documente</h3>
      <ul class="sheet-docs">
        ${docs.map(x => `<li><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.tip || 'Document')}</a></li>`).join('')}
      </ul>` : '';

    const nav = d.platforma || coords;
    const navHTML = nav ? `
      <a class="btn btn-secondary" href="https://www.google.com/maps/dir/?api=1&destination=${nav[1]},${nav[0]}" target="_blank" rel="noopener">Navighează</a>` : '';
    const navNote = nav && !isFas
      ? '<p class="sheet-note">Pe picior: Google Maps te duce doar până la cel mai apropiat drum, nu în parchet.</p>' : '';

    const canSave = teamFn('toggleFavorite');
    const saved = canSave && teamFn('isFavorite') && teamFn('isFavorite')(id);
    const inCompare = state.compareIds.includes(id);

    return `
      <header class="sheet-head">
        <h2 id="sheet-title" class="sheet-title">${esc(d.ocol)}</h2>
        <p class="sheet-sub">
          <span class="badge ${isFas ? 'badge-fasonat' : 'badge-picior'}">${isFas ? 'Fasonat' : 'Pe picior'}</span>
          <span>Direcția Silvică ${esc(d.directie)}${d.judet && d.judet !== d.directie ? `, județul ${esc(d.judet)}` : ''}</span>
          ${dist ? `<span class="sheet-dist">${esc(dist)}</span>` : ''}
        </p>
      </header>

      <div class="sheet-numbers">
        <div><span class="sheet-label">Volum</span><span class="sheet-big">${vol != null ? fmt(vol) + ' m³' : 'necunoscut'}</span></div>
        <div><span class="sheet-label">Preț de pornire</span><span class="sheet-big price">${pret != null ? fmt(pret, 2) + ' lei/m³' : 'nepublicat'}</span></div>
        ${total != null ? `<div><span class="sheet-label">Total la pornire</span><span class="sheet-big">${fmt(total, 0)} lei</span></div>` : ''}
      </div>
      ${compareHTML}

      <h3 class="sheet-h">Specii</h3>
      <div class="sheet-chips">${speciiHTML}</div>

      ${zoneHTML}
      ${servHTML}
      ${docsHTML}

      <div class="sheet-actions">
        ${canSave ? `<button type="button" class="btn btn-secondary" data-sheet="save" aria-pressed="${saved}">${saved ? 'Salvată' : 'Salvează'}</button>` : ''}
        <button type="button" class="btn btn-secondary" data-sheet="compare" aria-pressed="${inCompare}">${inCompare ? 'Scoate din comparație' : '+ Compară'}</button>
        ${navHTML}
      </div>
      ${navNote}
      <p class="sheet-code muted">Cod partidă ${esc(d.cod || id)}</p>`;
  }

  function onSheetClick(e) {
    const t = e.target.closest('[data-sheet]');
    if (!t) return;
    const act = t.dataset.sheet;
    if (act === 'close') return closeLot();
    if (act === 'retry') return openLot(lot.id);
    if (act === 'compare') {
      const inCompare = state.compareIds.includes(lot.id);
      const fn = inCompare ? teamFn('removeFromCompare') : teamFn('addToCompare');
      if (typeof fn !== 'function') return toast('Comparația nu e încă disponibilă.');
      fn(lot.id);
      setTimeout(() => {
        const now = state.compareIds.includes(lot.id);
        t.setAttribute('aria-pressed', String(now));
        t.textContent = now ? 'Scoate din comparație' : '+ Compară';
      }, 0);
    }
    if (act === 'save' && teamFn('toggleFavorite')) {
      teamFn('toggleFavorite')(lot.id);
      const now = teamFn('isFavorite') ? teamFn('isFavorite')(lot.id) : t.getAttribute('aria-pressed') !== 'true';
      t.setAttribute('aria-pressed', String(now));
      t.textContent = now ? 'Salvată' : 'Salvează';
    }
  }

  // Tragere în jos ca să închizi (pe telefon), doar când conținutul e sus de tot.
  function enableDragToClose(panel) {
    let startY = null, dy = 0;
    panel.addEventListener('touchstart', e => {
      const body = panel.querySelector('.sheet-body');
      const onGrip = e.target.closest('.sheet-grip, .sheet-head');
      if (!onGrip && body.scrollTop > 0) return;
      startY = e.touches[0].clientY; dy = 0;
      panel.style.transition = 'none';
    }, { passive: true });
    panel.addEventListener('touchmove', e => {
      if (startY == null) return;
      dy = Math.max(0, e.touches[0].clientY - startY);
      panel.style.transform = `translateY(${dy}px)`;
    }, { passive: true });
    panel.addEventListener('touchend', () => {
      if (startY == null) return;
      panel.style.transition = '';
      if (dy > 90) closeLot(); else panel.style.transform = '';
      startY = null;
    });
  }

  // ---------- Funcții globale (contractele cu echipa) ----------
  window.updateMap = function updateMap(filtersObject) {
    state.filters = { ...(filtersObject || {}) };
    applyFiltersToMap(state.filters);
  };

  window.showOnMap = async function showOnMap(id) {
    id = String(id);
    if (teamFn('switchView')) teamFn('switchView')('view-catalog');
    const mapBtn = document.querySelector('[data-catalog-mode="map"]');
    if (mapBtn && mapBtn.getAttribute('aria-pressed') !== 'true') mapBtn.click();
    ensureMap();
    await loadAllPoints().catch(() => {});
    const go = () => {
      const f = state.byId.get(id);
      if (!f) return toast('Partida nu are coordonate pe hartă.');
      state.map.resize();
      state.map.flyTo({ center: f.geometry.coordinates, zoom: 13 });
      openCard(id);
      root.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    if (state.mapReady) go(); else state.map.once('idle', go);
  };

  window.getReferencePoint = getReferencePoint;
  window.openLot = openLot;
  window.closeLot = closeLot;

  // ---------- Pornire ----------
  function ensureMap() {
    if (!state.map) initMap();
    else state.map.resize();
  }

  function start() {
    root = document.getElementById('map');
    if (!root) return;
    root.classList.add('map-root');
    buildUI();
    if (state.ref) {
      els.gpsBtn.setAttribute('aria-pressed', 'false');
      els.atelierBtn.setAttribute('aria-pressed', String(state.ref === 'atelier' && !!state.atelier));
    }

    // Harta se creează doar când tabul Hartă e vizibil (altfel MapLibre nu
    // știe ce dimensiune are containerul).
    const view = document.getElementById('view-catalog');
    if (view && !view.hidden) ensureMap();
    document.addEventListener('viewchange', e => {
      if (e.detail && e.detail.viewId === 'view-catalog') requestAnimationFrame(ensureMap);
    });

    // Comutatorul Hartă / Listă de pe telefon (intro.js).
    document.addEventListener('catalogmodechange', e => {
      if (e.detail && e.detail.mode === 'map') requestAnimationFrame(ensureMap);
    });

    window.addEventListener('compare:changed', e => {
      const d = e.detail;
      setCompareIds(Array.isArray(d) ? d : (d && (d.ids || d.lista)) || []);
    });
    if (teamFn('getCompareList')) state.compareIds = (teamFn('getCompareList')() || []).map(String);

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !els.card.hidden) closeCard();
    });

  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();

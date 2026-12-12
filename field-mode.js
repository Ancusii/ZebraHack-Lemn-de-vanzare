// =========================================================
// FIELD-MODE.JS — Mod „pe teren” pentru telefon
// Afișează distanța, coordonatele, navigația și păstrează
// ultima partidă consultată în localStorage (prefix teren.*)
// =========================================================
(function () {
  'use strict';

  const STORAGE_KEY = 'teren.ultima_partida';
  const RAD = Math.PI / 180;
  const EARTH_RADIUS_KM = 6371;

  const state = {
    lot: null,
    coords: null,
    platformCoords: null,
    tipVanzare: '',
    refPoint: null,
    gpsCoords: null,
    panelEl: null
  };

  function haversineKm([lon1, lat1], [lon2, lat2]) {
    const dLat = (lat2 - lat1) * RAD;
    const dLon = (lon2 - lon1) * RAD;
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLon / 2) ** 2;
    return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(a));
  }

  function formatNumber(val, decimals = 1) {
    if (typeof val !== 'number' || Number.isNaN(val)) return '—';
    return val.toLocaleString('ro-RO', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals
    });
  }

  function escapeHtml(text) {
    return String(text ?? '').replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[ch]));
  }

  function getActiveReference() {
    if (typeof window.getReferencePoint === 'function') {
      const ref = window.getReferencePoint();
      if (ref && Array.isArray(ref.coords) && ref.coords.length === 2) {
        return ref;
      }
    }
    if (state.refPoint && Array.isArray(state.refPoint.coords)) {
      return state.refPoint;
    }
    if (Array.isArray(state.gpsCoords) && state.gpsCoords.length === 2) {
      return { type: 'gps', coords: state.gpsCoords };
    }
    return null;
  }

  function getTargetCoordinates(lotData) {
    if (!lotData) return null;
    if (Array.isArray(lotData.platforma) && lotData.platforma.length === 2) {
      return { coords: lotData.platforma, source: 'platforma' };
    }
    if (Array.isArray(lotData.punct) && lotData.punct.length === 2) {
      return { coords: lotData.punct, source: 'punct' };
    }
    return null;
  }

  function saveLastLot(lotData) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        savedAt: new Date().toISOString(),
        lot: lotData
      }));
    } catch {
      // Ignorăm erorile de storage (ex. mod privat / spațiu plin)
    }
  }

  function loadLastLot() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && parsed.lot ? parsed.lot : null;
    } catch {
      return null;
    }
  }

  function ensurePanel() {
    if (state.panelEl) return state.panelEl;

    const catalogView = document.getElementById('view-catalog');
    if (!catalogView) return null;

    const container = catalogView.querySelector('.container') || catalogView;
    const section = document.createElement('section');
    section.id = 'field-mode-panel';
    section.className = 'card field-mode-card';
    section.setAttribute('aria-label', 'Mod pe teren');
    section.style.marginTop = '16px';
    section.style.padding = '16px';

    container.appendChild(section);
    state.panelEl = section;
    return section;
  }

  function renderPanel() {
    const panel = ensurePanel();
    if (!panel) return;

    const lot = state.lot;
    if (!lot) {
      panel.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
          <div>
            <p class="muted" style="margin:0; font-size:0.8125rem; font-weight:700; text-transform:uppercase; letter-spacing:0.06em;">Mod pe teren</p>
            <h3 style="margin:2px 0 0;">Nicio partidă încărcată încă</h3>
          </div>
          <button type="button" class="btn btn-secondary" data-field-act="gps">Actualizează GPS</button>
        </div>
        <p class="muted" style="margin:10px 0 0; font-size:0.9375rem;">
          Deschide o partidă din hartă sau listă pentru a vedea distanța, coordonatele și ruta spre ea.
        </p>
        <p data-field-feedback role="status" aria-live="polite" class="muted" style="margin:8px 0 0; font-size:0.85rem;"></p>
      `;
      return;
    }

    const target = getTargetCoordinates(lot);
    const ref = getActiveReference();
    const saleType = (lot.tip_vanzare && lot.tip_vanzare.cod) || lot.tip_vanzare || '';
    const isPicior = String(saleType).toLowerCase().includes('picior');

    let distanceHtml = '<span class="muted">Setează GPS-ul sau atelierul de pe hartă pentru distanță</span>';
    if (target && ref) {
      const km = haversineKm(ref.coords, target.coords);
      const refLabel = ref.type === 'atelier' ? 'față de atelier' : 'față de poziția ta GPS';
      const distText = km < 1 ? 'sub 1 km' : `${formatNumber(km, km < 10 ? 1 : 0)} km`;
      distanceHtml = `<strong>${escapeHtml(distText)}</strong> <span class="muted">(${escapeHtml(refLabel)}, în linie dreaptă)</span>`;
    } else if (!target) {
      distanceHtml = '<span class="badge badge-alerta">Partida nu are coordonate GPS</span>';
    }

    const [lon, lat] = target ? target.coords : [null, null];
    const coordsText = target ? `${Number(lat).toFixed(5)}, ${Number(lon).toFixed(5)}` : ' indisponibile';
    const mapsUrl = target
      ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(lat)},${encodeURIComponent(lon)}`
      : '';

    const arrivalNote = !target
      ? 'Nu există coordonate exacte pentru această partidă; verifică ocolul și direcția silvică în fișă.'
      : isPicior
        ? 'Partidă „Pe picior”: Google Maps te duce doar până la cel mai apropiat drum accesibil; intrarea în parchet și scoaterea lemnului se fac pe teren.'
        : target.source === 'platforma'
          ? 'Coordonatele duc spre platforma primară / punctul de încărcare indicat în datele partidei.'
          : 'Coordonatele indică punctul partidei; verifică starea drumului forestier în ultima porțiune.';

    const title = lot.cod ? `Partida ${lot.cod}` : (lot.ocol || 'Partidă selectată');
    const locationLine = [lot.ocol, lot.directie ? `DS ${lot.directie}` : '', lot.judet || '']
      .filter(Boolean)
      .join(' • ');

    panel.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; flex-wrap:wrap;">
        <div>
          <p class="muted" style="margin:0; font-size:0.75rem; font-weight:700; text-transform:uppercase; letter-spacing:0.08em;">
            Mod pe teren • Salvată local
          </p>
          <h3 style="margin:2px 0 4px;">${escapeHtml(title)}</h3>
          ${locationLine ? `<p class="muted" style="margin:0; font-size:0.9rem;">${escapeHtml(locationLine)}</p>` : ''}
        </div>
        <span class="badge ${isPicior ? 'badge-picior' : 'badge-fasonat'}">
          ${isPicior ? 'Pe picior' : 'Fasonat'}
        </span>
      </div>

      <div style="margin-top:12px; padding-top:12px; border-top:1px solid var(--border); display:grid; gap:8px;">
        <div>
          <span class="muted" style="font-size:0.875rem;">Distanță estimată: </span>
          ${distanceHtml}
        </div>
        <div>
          <span class="muted" style="font-size:0.875rem;">Coordonate (lat, lon): </span>
          <strong style="font-variant-numeric:tabular-nums;">${escapeHtml(coordsText)}</strong>
        </div>
        <p style="margin:2px 0 0; font-size:0.92rem; line-height:1.45;">${escapeHtml(arrivalNote)}</p>
      </div>

      <div style="display:flex; flex-wrap:wrap; gap:8px; margin-top:14px;">
        ${mapsUrl
          ? `<a class="btn btn-primary" href="${mapsUrl}" target="_blank" rel="noopener">Deschide în Google Maps</a>`
          : ''}
        ${target
          ? `<button type="button" class="btn btn-secondary" data-field-act="copy">Copiază coordonatele</button>`
          : ''}
        <button type="button" class="btn btn-secondary" data-field-act="gps">Actualizează GPS</button>
      </div>
      <p data-field-feedback role="status" aria-live="polite" class="muted" style="margin:8px 0 0; font-size:0.85rem;"></p>
    `;
  }

  function setFeedback(msg) {
    const el = state.panelEl && state.panelEl.querySelector('[data-field-feedback]');
    if (el) el.textContent = msg;
  }

  function requestGpsOnce() {
    if (!('geolocation' in navigator)) {
      setFeedback('Dispozitivul nu oferă geolocație.');
      return;
    }
    setFeedback('Se caută poziția GPS…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        state.gpsCoords = [pos.coords.longitude, pos.coords.latitude];
        state.refPoint = { type: 'gps', coords: state.gpsCoords };
        renderPanel();
        setFeedback(state.lot
          ? 'Poziția GPS a fost actualizată.'
          : 'Poziția GPS a fost actualizată. Deschide o partidă ca să vezi distanța până la ea.');
      },
      (err) => {
        if (err && err.code === err.PERMISSION_DENIED) {
          setFeedback('Accesul la locație este blocat în browser. Permite locația din setările site-ului.');
        } else {
          setFeedback('Nu s-a putut obține poziția GPS acum.');
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
  }

  async function loadAndShowLot(id) {
    if (!id) return;
    const cached = state.byId ? state.byId.get(String(id)) : null;
    if (!state.lot && cached && cached.geometry && cached.geometry.coordinates) {
      state.lot = {
        id,
        ocol: cached.properties && cached.properties.ocol,
        directie: cached.properties && cached.properties.directie,
        judet: cached.properties && cached.properties.judet,
        tip_vanzare: cached.properties && cached.properties.tip_vanzare,
        punct: cached.geometry.coordinates
      };
      renderPanel();
    }

    try {
      let detail = null;
      if (typeof apiGet === 'function') {
        detail = await apiGet(`/partizi/${encodeURIComponent(id)}`);
      } else if (typeof window.apiGet === 'function') {
        detail = await window.apiGet(`/partizi/${encodeURIComponent(id)}`);
      }
      if (detail && detail.date && typeof detail.date === 'object' && !Array.isArray(detail.date)) {
        detail = detail.date;
      }
      if (detail) {
        state.lot = detail;
        saveLastLot(detail);
        renderPanel();
      }
    } catch {
      // Dacă suntem offline, rămâne afișată ultima partidă salvată în localStorage
    }
  }

  function hookOpenLot() {
    const prevOpenLot = window.openLot;
    window.openLot = function wrappedOpenLot(id) {
      loadAndShowLot(id);
      if (typeof prevOpenLot === 'function') {
        return prevOpenLot.apply(this, arguments);
      }
    };
  }

  function bindEvents() {
    document.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-field-act]');
      if (!btn || !state.panelEl || !state.panelEl.contains(btn)) return;

      const act = btn.dataset.fieldAct;
      if (act === 'gps') {
        requestGpsOnce();
      } else if (act === 'copy') {
        const target = getTargetCoordinates(state.lot);
        if (!target) return;
        const [lon, lat] = target.coords;
        const text = `${Number(lat).toFixed(6)}, ${Number(lon).toFixed(6)}`;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text)
            .then(() => setFeedback(`Copiat în clipboard: ${text}`))
            .catch(() => setFeedback(`Coordonate: ${text}`));
        } else {
          setFeedback(`Coordonate: ${text}`);
        }
      }
    });

    window.addEventListener('harta:referinta', (e) => {
      state.refPoint = e.detail || null;
      renderPanel();
    });

    document.addEventListener('viewchange', (e) => {
      if (e.detail && e.detail.viewId === 'view-catalog') {
        renderPanel();
      }
    });
  }

  function init() {
    state.lot = loadLastLot();
    hookOpenLot();
    bindEvents();
    renderPanel();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
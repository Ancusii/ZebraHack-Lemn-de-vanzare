const numberFormat = new Intl.NumberFormat('ro-RO', { maximumFractionDigits: 2 });
const currencyFormat = new Intl.NumberFormat('ro-RO', {
  style: 'currency',
  currency: 'RON',
  maximumFractionDigits: 0
});

const FIELD_ALIASES = {
  id: ['id', 'id_partida', 'numar_partida', 'cod_partida'],
  title: ['denumire', 'nume', 'partida', 'titlu', 'parchet', 'cod'],
  directie: ['directie', 'directie_silvica'],
  ocol: ['ocol', 'ocol_silvic'],
  specie: ['specie', 'specie_dominanta', 'specii', 'specie_principala'],
  tipVanzare: ['tip_vanzare', 'mod_vanzare', 'tip'],
  volum: ['volum', 'volum_total', 'volum_m3', 'volum_mc'],
  pret: ['pret_total', 'pret', 'pret_lei', 'valoare', 'pret_start'],
  pretPerMetruCub: ['pret_lei_mc'],
  lat: ['lat', 'latitudine', 'latitude'],
  lon: ['lon', 'lng', 'longitudine', 'longitude']
};

function readField(item, aliases) {
  for (const key of aliases) {
    if (item[key] !== undefined && item[key] !== null && item[key] !== '') return item[key];
  }
  return undefined;
}

function asNumber(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value.replace(',', '.').replace(/[^\d.-]/g, ''));
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function getPartizi(payload) {
  if (!payload) return [];
  if (Array.isArray(payload)) return payload;
  for (const key of ['date', 'data', 'partizi', 'results', 'items', 'records', 'rows']) {
    if (Array.isArray(payload[key])) return payload[key];
  }
  for (const key of ['payload', 'result', 'response']) {
    if (payload[key] && typeof payload[key] === 'object') {
      const nested = getPartizi(payload[key]);
      if (nested.length > 0) return nested;
    }
  }
  return [];
}

function formatValue(value, unit = '') {
  const numeric = asNumber(value);
  if (numeric === undefined) return 'Nespecificat';
  return `${numberFormat.format(numeric)}${unit ? ` ${unit}` : ''}`;
}

function makeDetail(label, value) {
  const item = document.createElement('p');
  item.className = 'catalog-card-detail';
  const strong = document.createElement('strong');
  strong.textContent = `${label}: `;
  item.append(strong, document.createTextNode(value));
  return item;
}

function makeCard(partida) {
  const card = document.createElement('article');
  card.className = 'card catalog-card';

  const title = document.createElement('h3');
  const id = readField(partida, FIELD_ALIASES.id);
  const name = readField(partida, FIELD_ALIASES.title);
  title.textContent = name || (id ? `Partida ${id}` : 'Partidă fără denumire');
  card.append(title);

  const saleRaw = readField(partida, FIELD_ALIASES.tipVanzare);
  const saleType = String((saleRaw && typeof saleRaw === 'object' ? saleRaw.cod : saleRaw) || '').toLowerCase();
  const badge = document.createElement('span');
  badge.className = `badge ${saleType.includes('picior') ? 'badge-picior' : 'badge-fasonat'}`;
  badge.textContent = saleType ? (saleType.includes('picior') ? 'Pe picior' : 'Fasonat') : 'Mod de vânzare nespecificat';
  card.append(badge);

  const species = readField(partida, FIELD_ALIASES.specie);
  card.append(makeDetail('Specie', species ? String(species) : 'Specie necunoscută'));

  const directie = readField(partida, FIELD_ALIASES.directie);
  const ocol = readField(partida, FIELD_ALIASES.ocol);
  if (directie) card.append(makeDetail('Direcție silvică', String(directie)));
  if (ocol) card.append(makeDetail('Ocol silvic', String(ocol)));

  const volume = asNumber(readField(partida, FIELD_ALIASES.volum));
  card.append(makeDetail('Volum', formatValue(volume, 'm³')));

  const pricePerCubicMeter = asNumber(readField(partida, FIELD_ALIASES.pretPerMetruCub));
  const price = asNumber(readField(partida, FIELD_ALIASES.pret));
  if (pricePerCubicMeter !== undefined) {
    const priceLine = document.createElement('p');
    priceLine.className = 'price';
    priceLine.textContent = `${currencyFormat.format(pricePerCubicMeter)} / m³`;
    card.append(priceLine);
  } else if (price !== undefined) {
    const priceLine = document.createElement('p');
    priceLine.className = 'price';
    priceLine.textContent = currencyFormat.format(price);
    card.append(priceLine);

    if (volume > 0) {
      card.append(makeDetail('Preț calculat', `${currencyFormat.format(price / volume)} / m³`));
    }
  } else {
    card.append(makeDetail('Preț', 'Nespecificat'));
  }

  const point = Array.isArray(partida.punct) ? partida.punct : null;
  const latitude = point ? point[1] : asNumber(readField(partida, FIELD_ALIASES.lat));
  const longitude = point ? point[0] : asNumber(readField(partida, FIELD_ALIASES.lon));
  const hasCoordinates = latitude !== undefined && longitude !== undefined && latitude !== null && longitude !== null;
  if (!hasCoordinates) {
    const coordinates = document.createElement('p');
    coordinates.className = 'badge badge-alerta';
    coordinates.textContent = 'Fără coordonate';
    card.append(coordinates);
  }

  if (id && (typeof window.openLot === 'function' || typeof window.showOnMap === 'function')) {
    const actions = document.createElement('div');
    actions.className = 'catalog-card-actions';

    if (typeof window.openLot === 'function') {
      card.classList.add('is-clickable');
      card.addEventListener('click', (event) => {
        if (event.target.closest('button, a')) return;
        window.openLot(id);
      });
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'btn btn-primary';
      open.textContent = 'Vezi fișa';
      open.addEventListener('click', () => window.openLot(id));
      actions.append(open);
    }

    if (hasCoordinates && typeof window.showOnMap === 'function') {
      const onMap = document.createElement('button');
      onMap.type = 'button';
      onMap.className = 'btn btn-secondary';
      onMap.textContent = 'Vezi pe hartă';
      onMap.addEventListener('click', () => window.showOnMap(id));
      actions.append(onMap);
    }

    card.append(actions);
  }

  return card;
}

export function extractPartizi(payload) {
  return getPartizi(payload);
}

export function extractPagination(payload, currentPage, pageSize, itemCount) {
  const meta = payload?.meta || payload?.pagination || payload?.pagina || payload?.data?.meta || {};
  const total = Number(meta.total ?? payload?.total ?? payload?.total_count);
  const pagesFromResponse = Number(meta.total_pages ?? payload?.total_pages);
  const pages = Number.isFinite(pagesFromResponse)
    ? pagesFromResponse
    : Number.isFinite(total) ? Math.ceil(total / pageSize) : undefined;
  return {
    page: Number(meta.page ?? meta.current_page ?? currentPage) || currentPage,
    total: Number.isFinite(total) ? total : undefined,
    pages: Number.isFinite(pages) ? pages : undefined,
    hasNext: meta.urmator !== undefined
      ? Boolean(meta.urmator)
      : meta.has_next ?? payload?.has_next ?? (itemCount >= pageSize),
    hasPrevious: meta.has_previous ?? payload?.has_previous ?? currentPage > 1
  };
}

export function extractNextCursor(payload) {
  return payload?.pagina?.urmator
    ?? payload?.meta?.urmator
    ?? payload?.pagination?.urmator
    ?? payload?.data?.pagina?.urmator
    ?? null;
}

export function renderCatalog(container, payload) {
  const partizi = getPartizi(payload);
  container.replaceChildren();

  if (partizi.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state card';
    empty.textContent = 'Nu am găsit partizi pentru filtrele selectate. Încearcă să modifici criteriile.';
    container.append(empty);
    return 0;
  }

  const fragment = document.createDocumentFragment();
  partizi.forEach((partida) => fragment.append(makeCard(partida)));
  container.append(fragment);
  return partizi.length;
}

export function renderFacets(container, payload) {
  container.replaceChildren();
  if (!payload || typeof payload !== 'object') return;

  const facets = payload.filtre || payload.facets || payload;
  const labels = {
    directie: 'Direcții',
    directii: 'Direcții',
    specie: 'Specii',
    specii: 'Specii',
    tip_vanzare: 'Moduri de vânzare'
  };
  const fragment = document.createDocumentFragment();

  Object.entries(labels).forEach(([key, label]) => {
    const values = facets[key];
    if (!Array.isArray(values) || values.length === 0) return;

    const section = document.createElement('section');
    section.className = 'facet-group';
    const heading = document.createElement('h3');
    heading.textContent = label;
    section.append(heading);

    const list = document.createElement('ul');
    values.slice(0, 8).forEach((entry) => {
      const value = typeof entry === 'object' && entry !== null
        ? (entry.eticheta ?? entry.cod ?? entry.valoare ?? entry.nume ?? entry.name ?? entry.value)
        : entry;
      if (value === undefined || value === null || value === '') return;
      const count = typeof entry === 'object' && entry !== null
        ? (entry.n ?? entry.numar ?? entry.count ?? entry.total)
        : undefined;
      const row = document.createElement('li');
      row.textContent = count === undefined ? String(value) : `${value} (${count})`;
      list.append(row);
    });
    section.append(list);
    fragment.append(section);
  });

  container.append(fragment);
}

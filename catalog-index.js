import { RomsilvaAPI } from './api-search.js';
import { renderCatalog, extractPartizi, extractPagination, extractNextCursor } from './catalog-list.js';

const PAGE_SIZE = 12;
const EXPORT_PAGE_SIZE = 1000;
const EXPORT_LABEL = 'Descarcă rezultatele (CSV)';
const FIELDS = ['judet', 'directie', 'specie', 'tip_vanzare', 'volum_min', 'volum_max', 'pret_min', 'pret_max', 'sort'];

const filtersRoot = document.getElementById('filters-container');
const listRoot = document.getElementById('partizi-list');

let current = {};
let page = 1;
let cursors = new Map([[1, null]]);
let lastPagination = { hasNext: false, hasPrevious: false };
let requestSeq = 0;
let lastTotal;
let exporting = false;
const numberFormat = new Intl.NumberFormat('ro-RO');

function buildFilters() {
  filtersRoot.innerHTML = `
    <details class="card filters-panel" id="filters-details">
      <summary class="filters-summary">
        <span>Filtre</span>
        <span class="filters-active muted" id="filters-active"></span>
      </summary>
      <form id="filters-form" novalidate>
        <label for="filter-judet">Județ</label>
        <select id="filter-judet" name="judet"><option value="">Toate județele</option></select>

        <label for="filter-directie">Direcție silvică</label>
        <select id="filter-directie" name="directie"><option value="">Toate direcțiile</option></select>

        <label for="filter-specie">Specia principală</label>
        <select id="filter-specie" name="specie"><option value="">Toate speciile</option></select>

        <label for="filter-vanzare">Mod de vânzare</label>
        <select id="filter-vanzare" name="tip_vanzare">
          <option value="">Toate modurile</option>
          <option value="fasonat">Fasonat</option>
          <option value="pe_picior">Pe picior</option>
        </select>

        <fieldset>
          <legend>Volum (m³)</legend>
          <div class="range-fields">
            <div>
              <label for="filter-volum-min">De la</label>
              <input id="filter-volum-min" name="volum_min" type="number" min="0" step="any" inputmode="decimal" placeholder="Minim">
            </div>
            <div>
              <label for="filter-volum-max">Până la</label>
              <input id="filter-volum-max" name="volum_max" type="number" min="0" step="any" inputmode="decimal" placeholder="Maxim">
            </div>
          </div>
        </fieldset>

        <fieldset>
          <legend>Preț de pornire (lei/m³)</legend>
          <div class="range-fields">
            <div>
              <label for="filter-pret-min">De la</label>
              <input id="filter-pret-min" name="pret_min" type="number" min="0" step="any" inputmode="decimal" placeholder="Minim">
            </div>
            <div>
              <label for="filter-pret-max">Până la</label>
              <input id="filter-pret-max" name="pret_max" type="number" min="0" step="any" inputmode="decimal" placeholder="Maxim">
            </div>
          </div>
        </fieldset>

        <label for="filter-sort">Ordinea în listă</label>
        <select id="filter-sort" name="sort">
          <option value="">Recomandate</option>
          <option value="pret">Preț/m³: crescător</option>
          <option value="-pret">Preț/m³: descrescător</option>
          <option value="-volum">Volum: cel mai mare întâi</option>
          <option value="volum">Volum: cel mai mic întâi</option>
        </select>

        <button class="btn btn-secondary filters-reset" id="reset-filters" type="button">Șterge filtrele</button>
      </form>
    </details>
  `;

  const details = filtersRoot.querySelector('#filters-details');
  details.open = window.matchMedia('(min-width: 768px)').matches;

  const form = filtersRoot.querySelector('#filters-form');
  form.addEventListener('change', () => applyFilters(readForm()));
  form.addEventListener('submit', event => {
    event.preventDefault();
    applyFilters(readForm());
  });
  filtersRoot.querySelector('#reset-filters').addEventListener('click', () => applyFilters({}));
}

function buildList() {
  listRoot.innerHTML = `
    <div class="results-header">
      <h2 id="results-heading">Partizi</h2>
      <p id="results-count" class="muted" aria-live="polite"></p>
      <button class="btn btn-secondary results-export" id="export-csv" type="button" disabled>${EXPORT_LABEL}</button>
    </div>
    <p id="list-status" class="list-status" role="status" hidden></p>
    <div id="catalog-list" class="catalog-list"></div>
    <nav class="pagination" aria-label="Paginarea rezultatelor">
      <button class="btn btn-secondary" id="previous-page" type="button" disabled>Pagina anterioară</button>
      <span id="page-indicator" class="muted"></span>
      <button class="btn btn-secondary" id="next-page" type="button" disabled>Pagina următoare</button>
    </nav>
  `;
  listRoot.querySelector('#previous-page').addEventListener('click', () => {
    if (!lastPagination.hasPrevious) return;
    page = Math.max(1, page - 1);
    loadPage();
  });
  listRoot.querySelector('#export-csv').addEventListener('click', exportResults);
  listRoot.querySelector('#next-page').addEventListener('click', () => {
    if (!lastPagination.hasNext) return;
    page += 1;
    loadPage();
  });
}

function clean(filters) {
  return Object.fromEntries(
    Object.entries(filters || {}).filter(([key, value]) => FIELDS.includes(key) && value !== '' && value != null)
  );
}

function readForm() {
  const form = filtersRoot.querySelector('#filters-form');
  return clean(Object.fromEntries(new FormData(form).entries()));
}

function writeForm(filters) {
  const form = filtersRoot.querySelector('#filters-form');
  FIELDS.forEach(name => {
    const field = form.elements.namedItem(name);
    if (!field) return;
    const value = filters[name] ?? '';
    if (field.tagName === 'SELECT' && value && ![...field.options].some(o => o.value === String(value))) {
      field.add(new Option(String(value), String(value)));
    }
    field.value = String(value);
  });
  const active = Object.keys(filters).filter(key => key !== 'sort').length;
  filtersRoot.querySelector('#filters-active').textContent = active ? `${active} active` : '';
}

function setStatus(text, isError = false) {
  const status = listRoot.querySelector('#list-status');
  status.hidden = !text;
  status.textContent = text || '';
  status.dataset.state = isError ? 'error' : 'loading';
}

async function loadPage() {
  const seq = ++requestSeq;
  const list = listRoot.querySelector('#catalog-list');
  setStatus('Se încarcă partizile…');
  try {
    const cursor = cursors.get(page);
    const params = { ...current, limita: String(PAGE_SIZE) };
    if (cursor) params.cursor = cursor;
    const response = await RomsilvaAPI.getPartizi(params);
    if (seq !== requestSeq) return;

    const next = extractNextCursor(response);
    if (next) cursors.set(page + 1, next);
    else cursors.delete(page + 1);

    const count = renderCatalog(list, response);
    lastPagination = extractPagination(response, page, PAGE_SIZE, count);
    lastPagination.hasPrevious = page > 1;
    const total = lastPagination.total;
    lastTotal = total ?? count;
    if (!exporting) listRoot.querySelector('#export-csv').disabled = lastTotal === 0;
    listRoot.querySelector('#results-count').textContent = total === undefined
      ? `${numberFormat.format(count)} rezultate`
      : `${numberFormat.format(total)} partizi găsite`;
    const pages = total === undefined ? undefined : Math.ceil(total / PAGE_SIZE);
    listRoot.querySelector('#page-indicator').textContent = pages ? `Pagina ${page} din ${numberFormat.format(pages)}` : `Pagina ${page}`;
    listRoot.querySelector('#previous-page').disabled = !lastPagination.hasPrevious;
    listRoot.querySelector('#next-page').disabled = !lastPagination.hasNext;
    setStatus('');
  } catch (error) {
    if (seq !== requestSeq) return;
    list.replaceChildren();
    lastTotal = 0;
    if (!exporting) listRoot.querySelector('#export-csv').disabled = true;
    setStatus(error instanceof Error ? error.message : 'Nu am putut încărca lista.', true);
  }
}

function csvCell(value) {
  if (value === undefined || value === null) return '';
  let text;
  if (typeof value === 'object' && 'textCode' in value) {
    text = `="${value.textCode}"`;
  } else if (typeof value === 'number') {
    text = String(Math.round(value * 1e6) / 1e6).replace('.', ',');
  } else {
    text = String(value);
    if (/^[=+\-@]/.test(text)) text = `'${text}`;
  }
  return /[";\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function labelOf(value) {
  if (value && typeof value === 'object') return value.eticheta ?? value.cod ?? '';
  return value ?? '';
}

function protectedZones(zones) {
  const layers = Array.isArray(zones?.straturi) ? zones.straturi : [];
  if (!layers.length) return 'Nu';
  const names = layers.map(layer => (String(layer).toLowerCase() === 'natura2000' ? 'Natura 2000' : String(layer)));
  return `Da (${names.join(', ')})`;
}

const CSV_COLUMNS = [
  ['Cod partidă', p => ({ textCode: String(p.cod ?? p.id ?? '') })],
  ['Direcție silvică', p => p.directie],
  ['Ocol silvic', p => p.ocol],
  ['Județ', p => p.judet],
  ['Mod vânzare', p => labelOf(p.tip_vanzare)],
  ['Specie principală', p => p.specie_principala || 'Specie necunoscută'],
  ['Zonă protejată', p => protectedZones(p.zone_protejate)],
  ['Necesită servitute', p => (p.necesita_servitute == null ? '' : p.necesita_servitute ? 'Da' : 'Nu')],
  ['Volum (m3)', p => p.volum_mc],
  ['Preț pornire (lei/m3)', p => p.pret_lei_mc],
  ['Total la pornire (lei)', p => (p.volum_mc != null && p.pret_lei_mc != null ? Math.round(p.volum_mc * p.pret_lei_mc * 100) / 100 : undefined)],
  ['Latitudine', p => (Array.isArray(p.punct) ? p.punct[1] : undefined)],
  ['Longitudine', p => (Array.isArray(p.punct) ? p.punct[0] : undefined)],
  ['Sursa datelor', p => labelOf(p.sursa)]
];

function downloadCsv(rows, name) {
  const lines = [CSV_COLUMNS.map(([title]) => csvCell(title)).join(';')];
  rows.forEach(row => lines.push(CSV_COLUMNS.map(([, read]) => csvCell(read(row))).join(';')));
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${name}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function exportResults() {
  if (exporting) return;
  exporting = true;
  const button = listRoot.querySelector('#export-csv');
  const filters = { ...current };
  const rows = [];
  const seen = new Set();
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  try {
    let cursor = null;
    let total;
    do {
      button.textContent = total
        ? `Se pregătesc ${numberFormat.format(rows.length)} din ${numberFormat.format(total)}…`
        : 'Se pregătește fișierul…';
      const params = { ...filters, limita: String(EXPORT_PAGE_SIZE) };
      if (cursor) params.cursor = cursor;
      const response = await RomsilvaAPI.getPartizi(params);
      const batch = extractPartizi(response);
      total = extractPagination(response, 1, EXPORT_PAGE_SIZE, batch.length).total ?? total;
      batch.forEach(item => {
        const key = item.id ?? item.cod;
        if (key != null && seen.has(key)) return;
        if (key != null) seen.add(key);
        rows.push(item);
      });
      const next = extractNextCursor(response);
      cursor = batch.length && next !== cursor ? next : null;
    } while (cursor);

    if (!rows.length) {
      setStatus('Nu sunt partizi de descărcat pentru filtrele alese.');
      return;
    }
    downloadCsv(rows, Object.keys(filters).some(key => key !== 'sort') ? 'partizi-cautare' : 'partizi-toate');
    setStatus(`Am descărcat ${numberFormat.format(rows.length)} partizi în format CSV.`);
    setTimeout(() => {
      const status = listRoot.querySelector('#list-status');
      if (status.dataset.state !== 'error' && status.textContent.startsWith('Am descărcat')) setStatus('');
    }, 4500);
  } catch (error) {
    setStatus(`Nu am putut pregăti fișierul CSV. ${error instanceof Error ? error.message : ''}`.trim(), true);
  } finally {
    exporting = false;
    button.textContent = EXPORT_LABEL;
    button.removeAttribute('aria-busy');
    button.disabled = lastTotal === 0;
  }
}

function updateList(filters) {
  current = clean(filters);
  page = 1;
  cursors = new Map([[1, null]]);
  loadPage();
}

function applyFilters(filters) {
  const next = clean(filters);
  writeForm(next);
  updateList(next);
  if (typeof window.updateMap === 'function') window.updateMap(next);
}

function fillSelect(name, entries) {
  const select = filtersRoot.querySelector(`select[name="${name}"]`);
  if (!select || !Array.isArray(entries)) return;
  const keep = select.value;
  const first = select.options[0];
  select.replaceChildren(first);
  entries
    .slice()
    .sort((a, b) => String(a.eticheta ?? a.cod).localeCompare(String(b.eticheta ?? b.cod), 'ro'))
    .forEach(entry => {
      const value = entry.cod ?? entry.valoare ?? entry.value;
      if (value == null || value === '') return;
      const label = entry.eticheta ?? value;
      select.add(new Option(entry.n != null ? `${label} (${numberFormat.format(entry.n)})` : label, value));
    });
  select.value = keep;
}

async function loadFacets() {
  try {
    const facets = await RomsilvaAPI.getFatete();
    fillSelect('judet', facets.judet);
    fillSelect('directie', facets.directie);
    fillSelect('specie', facets.specie);
    writeForm(current);
  } catch (error) {
    console.error('[filtre]', error);
  }
}

if (filtersRoot && listRoot) {
  buildFilters();
  buildList();
  window.applyFilters = applyFilters;
  window.updateList = updateList;
  loadFacets();
  applyFilters({});
}

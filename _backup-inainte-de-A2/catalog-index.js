import { RomsilvaAPI } from './api-search.js';
import { renderCatalog, extractPagination, extractNextCursor } from './catalog-list.js';

const PAGE_SIZE = 12;
const FIELDS = ['judet', 'directie', 'specie', 'tip_vanzare', 'volum_min', 'volum_max', 'pret_min', 'pret_max', 'sort'];

const filtersRoot = document.getElementById('filters-container');
const listRoot = document.getElementById('partizi-list');

let current = {};
let page = 1;
let cursors = new Map([[1, null]]);
let lastPagination = { hasNext: false, hasPrevious: false };
let requestSeq = 0;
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
    setStatus(error instanceof Error ? error.message : 'Nu am putut încărca lista.', true);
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

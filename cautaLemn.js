import { hideStatus, RomsilvaAPI, showStatus } from './api-search.js';
import {
  extractPagination,
  extractNextCursor,
  renderCatalog,
  renderFacets
} from './catalog-list.js';

const form = document.getElementById('filters-form');
const list = document.getElementById('catalog-list');
const resultCount = document.getElementById('results-count');
const facetCounts = document.getElementById('facet-counts');
const previousButton = document.getElementById('previous-page');
const nextButton = document.getElementById('next-page');
const pageIndicator = document.getElementById('page-indicator');
const pageSize = 10;
let currentPage = 1;
let lastPagination = { hasNext: false, hasPrevious: false };
const cursorsByPage = new Map([[1, null]]);

function readFiltersFromUrl() {
  const params = new URLSearchParams(window.location.search);
  for (const [key, value] of params) {
    const field = form.elements.namedItem(key);
    if (field && field.type !== 'submit') field.value = value;
  }
  currentPage = Math.max(1, Number(params.get('pagina')) || 1);
  if (currentPage > 1 && params.has('cursor')) {
    cursorsByPage.set(currentPage, params.get('cursor'));
  }
}

function collectCriteria() {
  const values = new FormData(form);
  return Object.fromEntries(
    [...values.entries()].filter(([, value]) => value !== '')
  );
}

function updateUrl(criteria, page, cursor) {
  const params = new URLSearchParams(criteria);
  if (page > 1) params.set('pagina', String(page));
  if (cursor) params.set('cursor', cursor);
  const query = params.toString();
  const nextUrl = `${window.location.pathname}${query ? `?${query}` : ''}`;
  window.history.replaceState(null, '', nextUrl);
}

function updatePagination(payload, count) {
  const pagination = extractPagination(payload, currentPage, pageSize, count);
  lastPagination = pagination;
  currentPage = pagination.page;
  const totalText = pagination.total === undefined
    ? `${count} rezultate`
    : `Se afișează ${numberFormat.format(count)} din ${numberFormat.format(pagination.total)} rezultate`;
  resultCount.textContent = totalText;
  pageIndicator.textContent = pagination.pages
    ? `Pagina ${currentPage} din ${pagination.pages}`
    : `Pagina ${currentPage}`;
  previousButton.disabled = !pagination.hasPrevious;
  nextButton.disabled = !pagination.hasNext;
}

const numberFormat = new Intl.NumberFormat('ro-RO');

async function loadCatalog() {
  showStatus('Se încarcă partizile…', 'loading');
  list.replaceChildren();
  resultCount.textContent = '';
  try {
    const criteria = collectCriteria();
    const cursor = cursorsByPage.get(currentPage);
    if (currentPage > 1 && !cursor) {
      throw new Error('Cursorul pentru pagina cerută nu este disponibil. Revino la prima pagină.');
    }

    const filters = { ...criteria, limita: String(pageSize) };
    if (cursor) filters.cursor = cursor;

    const response = await RomsilvaAPI.getPartizi(filters);
    const nextCursor = extractNextCursor(response);
    if (nextCursor) cursorsByPage.set(currentPage + 1, nextCursor);
    else cursorsByPage.delete(currentPage + 1);

    const count = renderCatalog(list, response);
    updatePagination(response, count);
    updateUrl(criteria, currentPage, cursor);
    hideStatus();
  } catch (error) {
    showStatus(error instanceof Error ? error.message : 'A apărut o eroare la încărcarea catalogului.', 'error');
    resultCount.textContent = '';
    list.replaceChildren();
  }
}

async function loadFacets() {
  try {
    const facets = await RomsilvaAPI.getFatete();
    renderFacets(facetCounts, facets);
    populateSelect('filter-directie', facets, ['directie', 'directii'], 'Toate direcțiile');
    populateSelect('filter-specie', facets, ['specie', 'specii'], 'Toate speciile');
  } catch (error) {
    facetCounts.textContent = error instanceof Error
      ? `Filtrele disponibile nu au putut fi încărcate: ${error.message}`
      : 'Filtrele disponibile nu au putut fi încărcate.';
  }
}

function populateSelect(id, payload, keys, defaultLabel) {
  const select = document.getElementById(id);
  const currentValue = select.value;
  const facets = payload?.filtre || payload?.facets || payload;
  const values = keys.map((key) => facets?.[key]).find(Array.isArray) || [];
  select.replaceChildren(new Option(defaultLabel, ''));

  values.forEach((entry) => {
    const value = typeof entry === 'object' && entry !== null
      ? (entry.cod ?? entry.valoare ?? entry.nume ?? entry.name ?? entry.value)
      : entry;
    if (value === undefined || value === null || value === '') return;
    const label = typeof entry === 'object' && entry !== null ? (entry.eticheta ?? value) : value;
    const option = new Option(String(label), String(value));
    select.add(option);
  });

  if ([...select.options].some((option) => option.value === currentValue)) {
    select.value = currentValue;
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  currentPage = 1;
  cursorsByPage.clear();
  cursorsByPage.set(1, null);
  loadCatalog();
});

document.getElementById('reset-filters').addEventListener('click', () => {
  form.reset();
  currentPage = 1;
  cursorsByPage.clear();
  cursorsByPage.set(1, null);
  loadCatalog();
});

previousButton.addEventListener('click', () => {
  if (!lastPagination.hasPrevious) return;
  currentPage = Math.max(1, currentPage - 1);
  loadCatalog();
});

nextButton.addEventListener('click', () => {
  if (!lastPagination.hasNext) return;
  currentPage += 1;
  loadCatalog();
});

readFiltersFromUrl();
Promise.all([loadFacets(), loadCatalog()]);

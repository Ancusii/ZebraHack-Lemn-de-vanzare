const API_BASE = 'https://zebrahack.iqnox.tech/api/v1';
const TEAM_KEY = 'zh4-4d8b8c332f5e460981d4100621e56889';

async function apiFetch(endpoint, params = {}) {
  const url = new URL(`${API_BASE}${endpoint}`);
  Object.entries(params).forEach(([key, value]) => {
    if (value !== '' && value !== null && value !== undefined) {
      url.searchParams.set(key, value);
    }
  });

  const response = await fetch(url.toString(), {
    headers: { 'X-App-Key': TEAM_KEY }
  });

  if (!response.ok) {
    throw new Error(`Eroare server (${response.status}): Nu s-au putut încărca datele.`);
  }

  return response.json();
}

const apiGet = apiFetch;

const RomsilvaAPI = {
  getPartizi: (filtre) => apiFetch('/partizi', filtre),
  getFatete: () => apiFetch('/partizi/fatete'),
  getGeo: (filtre) => apiFetch('/partizi/geo', filtre),
  getPartidaById: (id) => apiFetch(`/partizi/${id}`),
  getStatistici: (grupare = 'directie') => apiFetch('/partizi/statistici', { grupare }),
  getDisponibil: () => apiFetch('/romsilva/disponibil')
};

function showStatus(message, type = 'loading') {
  const banner = document.getElementById('global-status');
  if (!banner) return;
  banner.textContent = message;
  banner.dataset.state = type;
  banner.hidden = false;
}

function hideStatus() {
  const banner = document.getElementById('global-status');
  if (banner) banner.hidden = true;
}
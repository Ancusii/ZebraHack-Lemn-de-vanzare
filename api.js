const API_BASE = 'https://zebrahack.iqnox.tech/api/v1';
const TEAM_KEY = 'zh4-4d8b8c332f5e460981d4100621e56889';

// Funcția principală de comunicare cu serverul ZebraHack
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

// Funcții scurte 
const RomsilvaAPI = {
  getPartizi: (filtre) => apiFetch('/partizi', filtre),
  getFatete: () => apiFetch('/partizi/fatete'),
  getGeo: (filtre) => apiFetch('/partizi/geo', filtre),
  getPartidaById: (id) => apiFetch(`/partizi/${id}`),
  getStatistici: (grupare = 'directie') => apiFetch('/partizi/statistici', { grupare }),
  getDisponibil: () => apiFetch('/romsilva/disponibil')
};

// Stări de interfață (cerință obligatorie: loading / eroare / gol)
function showStatus(message, type = 'loading') {
  const banner = document.getElementById('global-status');
  if (!banner) return;
  banner.textContent = message;
  banner.className = `status-banner ${type}`;
  banner.classList.remove('hidden');
}

function hideStatus() {
  const banner = document.getElementById('global-status');
  if (banner) banner.classList.add('hidden');
}
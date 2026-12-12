# Catalogul Romsilva 2026

Proiectul nostru pentru ZebraHack 4.0, hackathonul de Tehnologii Web 2026 al Facultății de Automatică și Calculatoare, Universitatea POLITEHNICA din București.

Site publicat: https://tehnologii-web-upb.github.io/zebrahack-2026-zh26-699fd1bd/

## Ce problemă rezolvă

Am ales provocarea **Catalogul Romsilva**. Romsilva publică anual partizile de lemn oferite la vânzare (27.269 în catalogul 2026), dar într-o formă greu de folosit pentru un cumpărător. Site-ul îl ajută pe cumpărător să găsească repede, de pe telefon, partizile potrivite: ce e aproape de el, ce specie, ce volum și la ce preț. Apoi le poate compara și salva.

## Ce poate face utilizatorul

- **Hartă și listă sincronizate.** Partizile apar pe o hartă MapLibre, cu forme diferite pentru lemnul fasonat (pătrat) și cel pe picior (triunghi), grupate în clustere. Aceleași filtre (județ, direcție silvică, specie, mod de vânzare, volum, preț) se aplică și hărții, și listei. Pe telefon se poate comuta între Hartă și Listă.
- **Ce e lângă mine.** Distanța față de poziția GPS sau față de atelierul salvat, plus o hartă de căldură a volumului disponibil.
- **Fișa partidei.** Speciile, volumul, prețul pe m³ față de media ocolului silvic, avertisment când partida atinge o zonă protejată, documentele (APV, schița parchetului) și navigarea cu Google Maps.
- **Mod pe teren.** Ultima partidă deschisă rămâne salvată în browser, cu coordonatele, distanța și ruta spre ea.
- **Salvate și comparație.** Partizile favorite rămân în browser. Se pot compara 2 sau 3 partizi una lângă alta, iar cea mai ieftină pe m³ e evidențiată.
- **Export CSV.** Favoritele, comparația și rezultatele oricărei căutări (toate partizile găsite, nu doar pagina curentă) se descarcă în format CSV, care se deschide corect în Excel, cu diacritice.
- **Statistici.** Volumul disponibil și prețul mediu pe direcții silvice, cu grafice Chart.js.
- **Dicționar.** Termenii silvici (partidă, fasonat, pe picior, zonă protejată etc.) explicați simplu pe pagina de start.

## Date

Toate datele vin din API-ul ZebraHack (`https://zebrahack.iqnox.tech/api/v1`), care expune catalogul Romsilva 2026: `/partizi`, `/partizi/geo`, `/partizi/{id}`, `/partizi/fatete`, `/partizi/statistici` și `/romsilva/disponibil`.

## Tehnologii

HTML, CSS și JavaScript care rulează direct în browser, fără framework și fără pas de build. Biblioteci externe, încărcate de pe CDN:

- [MapLibre GL JS](https://maplibre.org/) 5.2 pentru hartă
- [Chart.js](https://www.chartjs.org/) 4.4 pentru grafice

## Structura fișierelor

| Fișier | Rol |
|---|---|
| `index.html` | Pagina unică, cu cele 4 secțiuni: Acasă, Hartă, Statistici, Salvate |
| `api.js`, `api-search.js` | Accesul la API |
| `intro.js`, `intro.css` | Pagina de start și dicționarul |
| `catalog-index.js`, `catalog-list.js`, `filters.css` | Filtrele, lista de partizi și exportul CSV al căutării |
| `map-and-modal.js`, `modal.css` | Harta și fișa partidei |
| `field-mode.js` | Modul pe teren |
| `saved-and-stats.js`, `charts.css` | Favorite, comparație și statistici |
| `style.css`, `tema-a2.css` | Stilul de bază și tema vizuală |

## Rulare locală

Scripturile folosesc module JavaScript, care nu se încarcă dacă deschizi `index.html` direct din folder (`file://`). Pornește un server local din folderul proiectului, de exemplu:

```
npx serve .
```

sau extensia Live Server din VS Code, apoi deschide adresa afișată.

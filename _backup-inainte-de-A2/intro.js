// =========================================================
// INTRO.JS — Navigare între ecrane + animațiile paginii Acasă
// =========================================================

// 1. NAVIGAREA ÎNTRE CELE 4 ECRANE ALE APLICAȚIEI
function switchView(viewId) {
  document.querySelectorAll('.view').forEach(section => {
    section.hidden = (section.id !== viewId);
  });

  document.querySelectorAll('.tabbar button').forEach(btn => {
    const isSelected = btn.dataset.target === viewId;
    btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
  });

  window.scrollTo({ top: 0, behavior: 'smooth' });
  document.dispatchEvent(new CustomEvent('viewchange', { detail: { viewId } }));
}

document.querySelectorAll('.tabbar button').forEach(btn => {
  btn.addEventListener('click', () => switchView(btn.dataset.target));
});

// Comutator Hartă / Listă pe telefon în tabul Catalog
document.querySelectorAll('[data-catalog-mode]').forEach(btn => {
  btn.addEventListener('click', () => {
    const mode = btn.dataset.catalogMode;
    const catalogView = document.getElementById('view-catalog');
    if (catalogView) catalogView.dataset.mode = mode;

    document.querySelectorAll('[data-catalog-mode]').forEach(b => {
      const active = b.dataset.catalogMode === mode;
      b.className = active ? 'btn btn-primary' : 'btn btn-secondary';
      b.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    document.dispatchEvent(new CustomEvent('catalogmodechange', { detail: { mode } }));
  });
});

// 2. PARTICULE DE LUMINĂ ÎN PĂDURE (CANVAS CONTINUU)
(function initForestDust() {
  const canvas = document.getElementById('forest-dust');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  let particles = [];

  function resize() {
    canvas.width = canvas.offsetWidth;
    canvas.height = canvas.offsetHeight;
  }

  function createParticles() {
    const count = Math.min(42, Math.floor((canvas.width * canvas.height) / 18000));
    particles = Array.from({ length: count }, () => ({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height,
      r: 1 + Math.random() * 2.2,
      vx: (Math.random() - 0.5) * 0.28,
      vy: -0.15 - Math.random() * 0.35,
      alpha: 0.25 + Math.random() * 0.55,
      phase: Math.random() * Math.PI * 2
    }));
  }

  function animate() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    particles.forEach(p => {
      p.x += p.vx + Math.sin(p.phase) * 0.12;
      p.y += p.vy;
      p.phase += 0.015;

      if (p.y < -10) { p.y = canvas.height + 10; p.x = Math.random() * canvas.width; }
      if (p.x < -10) p.x = canvas.width + 10;
      if (p.x > canvas.width + 10) p.x = -10;

      const glow = p.alpha * (0.7 + 0.3 * Math.sin(p.phase));
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(245, 214, 167, ${glow})`;
      ctx.fill();
    });
    requestAnimationFrame(animate);
  }

  window.addEventListener('resize', () => { resize(); createParticles(); });
  resize();
  createParticles();
  animate();
})();

// 3. LEXICON SILVIC INTERACTIV CU CICLU AUTOMAT
const LEXICON_TERMS = [
  {
    name: "Partidă",
    tag: "Unitatea de licitație",
    tagClass: "neutral",
    desc: "Un lot delimitat de lemn pe care Romsilva îl scoate la licitație ca un întreg. Fiecare partidă are un număr unic, un volum estimat în metri cubi și un preț de pornire.",
    img: "https://images.unsplash.com/photo-1542273917363-3b1817f69a2d?auto=format&fit=crop&w=1000&q=80"
  },
  {
    name: "Pe picior",
    tag: "Bulină verde pe hartă",
    tagClass: "picior",
    desc: "Arborii sunt încă în pădure. Cumpărătorul se ocupă de exploatare, tăiere și scoaterea lemnului la drumul forestier.",
    img: "https://images.unsplash.com/photo-1448375240586-882707db888b?auto=format&fit=crop&w=1000&q=80"
  },
  {
    name: "Fasonat",
    tag: "Pătrat arămiu pe hartă",
    tagClass: "fasonat",
    desc: "Lemnul este deja doborât, curățat de crengi, sortat pe dimensiuni și adus la drum auto, pregătit direct pentru încărcare și transport.",
    img: "https://images.unsplash.com/photo-1513836279014-a89f7a76ae86?auto=format&fit=crop&w=1000&q=80"
  },
  {
    name: "Direcție și Ocol Silvic",
    tag: "Localizare administrativă",
    tagClass: "neutral",
    desc: "Direcția Silvică reprezintă filiala județeană a Romsilva, iar Ocolul Silvic este unitatea locală care administrează direct pădurea respectivă.",
    img: "https://images.unsplash.com/photo-1511497584788-876760111969?auto=format&fit=crop&w=1000&q=80"
  },
  {
    name: "Preț de pornire",
    tag: "Prag minim la licitație",
    tagClass: "neutral",
    desc: "Suma minimă stabilită de Romsilva (în lei pe metru cub sau pe întreaga partidă) de la care pornesc ofertele cumpărătorilor în cadrul licitației.",
    img: "https://images.unsplash.com/photo-1473448912268-2022ce9509d8?auto=format&fit=crop&w=1000&q=80"
  },
  {
    name: "Disponibil & Specie",
    tag: "Stoc anual și esență",
    tagClass: "neutral",
    desc: "Disponibilul arată volumul total oferit de Romsilva în 2026 pe fiecare județ, iar specia indică esența lemnului (fag, molid, stejar, brad etc.).",
    img: "https://images.unsplash.com/photo-1425913397330-cf8af2ff40a1?auto=format&fit=crop&w=1000&q=80"
  },
  {
    name: "Zonă protejată",
    tag: "Arie naturală / Natura 2000",
    tagClass: "neutral",
    desc: "Pădure aflată într-un parc natural, rezervație sau sit Natura 2000. Exploatarea lemnului este permisă doar cu avize speciale și reguli stricte privind perioada tăierii și protejarea biodiversității.",
    img: "https://images.unsplash.com/photo-1501854140801-50d01698950b?auto=format&fit=crop&w=1000&q=80"
  }
];

LEXICON_TERMS.forEach(t => {
  const pre = new Image();
  pre.src = t.img;
});

(function initLexicon() {
  const listEl = document.getElementById('lexicon-list');
  const stageEl = document.getElementById('lexicon-stage');
  const titleEl = document.getElementById('lex-visual-title');
  const descEl = document.getElementById('lex-visual-desc');
  const tagEl = document.getElementById('lex-tag');
  const imgEl = document.getElementById('lex-visual-img');
  const bodyEl = document.getElementById('lex-visual-body');
  const progressEl = document.getElementById('lex-progress');
  if (!listEl || !stageEl) return;

  let currentIndex = 0;
  let paused = false;
  let progress = 0;
  const DURATION = 5500;

  LEXICON_TERMS.forEach((term, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'lex-item' + (idx === 0 ? ' active' : '');
    btn.innerHTML = `
      <span class="lex-item-left">
        <span class="lex-dot"></span>
        <span class="lex-item-name">${term.name}</span>
      </span>
      <span class="lex-item-num">0${idx + 1}</span>
    `;
    btn.addEventListener('click', () => {
      selectTerm(idx);
      progress = 0;
    });
    listEl.appendChild(btn);
  });

  function selectTerm(idx) {
    currentIndex = idx;
    const term = LEXICON_TERMS[idx];
    listEl.querySelectorAll('.lex-item').forEach((el, i) => {
      el.classList.toggle('active', i === idx);
    });

    titleEl.textContent = term.name;
    descEl.textContent = term.desc;
    tagEl.textContent = term.tag;
    tagEl.className = `lex-tag ${term.tagClass}`;
    imgEl.src = term.img;

    bodyEl.style.animation = 'none';
    bodyEl.offsetHeight;
    bodyEl.style.animation = 'fadeUpTerm 0.4s ease';
  }

  stageEl.addEventListener('mouseenter', () => { paused = true; });
  stageEl.addEventListener('mouseleave', () => { paused = false; });

  let lastTime = performance.now();
  function tick(now) {
    const dt = now - lastTime;
    lastTime = now;
    if (!paused) {
      progress += dt;
      if (progress >= DURATION) {
        progress = 0;
        selectTerm((currentIndex + 1) % LEXICON_TERMS.length);
      }
      progressEl.style.width = `${(progress / DURATION) * 100}%`;
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
})();

// 4. ANIMATIE CIFRE LA SCROLL
(function initCounters() {
  const counters = document.querySelectorAll('.stat-num[data-target]');
  const observer = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      const el = entry.target;
      const target = Number(el.dataset.target);
      const start = performance.now();
      const duration = 1400;

      function step(now) {
        const t = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - t, 3);
        el.textContent = Math.round(target * eased).toLocaleString('ro-RO');
        if (t < 1) requestAnimationFrame(step);
      }
      requestAnimationFrame(step);
      observer.unobserve(el);
    });
  }, { threshold: 0.35 });

  counters.forEach(c => observer.observe(c));
})();

// 5. DESCHIDERE TERMEN DIN FIȘA PARTIDEI
window.openLexiconTerm = function (termName) {
  switchView('view-intro');
  const idx = LEXICON_TERMS.findIndex(t => t.name.toLowerCase() === termName.toLowerCase());
  const buttons = document.querySelectorAll('#lexicon-list .lex-item');
  if (idx !== -1 && buttons[idx]) {
    buttons[idx].click();
  }
  const section = document.getElementById('dictionar-zona-protejata');
  if (section) {
    section.scrollIntoView({ behavior: 'smooth' });
  }
};

if (window.location.hash === '#dictionar-zona-protejata') {
  window.addEventListener('DOMContentLoaded', () => window.openLexiconTerm('Zonă protejată'));
}
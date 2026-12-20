'use strict';

// Zeigt public/data.json an. Auswahl steht in der URL, z. B. #netflix/serien,
// damit man einen Link auf eine bestimmte Liste teilen kann.

const IMG = 'https://image.tmdb.org/t/p/';
const TYPES = { filme: 'movies', serien: 'series' };

const $ = (id) => document.getElementById(id);
const els = {
  stand: $('stand'),
  services: $('services'),
  grid: $('grid'),
  message: $('message'),
  heading: $('list-heading'),
  intro: $('intro'),
  toggle: document.querySelectorAll('.toggle button'),
};

let data = null;
let lists = [];          // Rubriken (z. B. Cosy Krimis) zuerst, dann die Dienste
let serviceNames = {};   // Dienst-ID -> Anzeigename
const state = { service: null, type: 'filme' };

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k in node) node[k] = v;
    else node.setAttribute(k, v);
  }
  node.append(...children.filter((c) => c != null));
  return node;
}

function formatStand(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return 'Datenstand: ' + d.toLocaleString('de-DE', {
    day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit',
    timeZone: 'Europe/Berlin',
  }) + ' Uhr';
}

function showMessage(text) {
  els.message.textContent = text;
  els.message.hidden = !text;
}

function readHash() {
  const [service, type] = decodeURIComponent(location.hash.slice(1)).split('/');
  if (lists.some((l) => l.id === service)) state.service = service;
  if (type in TYPES) state.type = type;
}

function writeHash() {
  history.replaceState(null, '', `#${state.service}/${state.type}`);
}

function renderServices() {
  els.services.replaceChildren(...lists.map((s) => {
    const chip = el('button', {
      type: 'button',
      class: 'chip' + (s.logo ? '' : ' no-logo') + (s.isCollection ? ' collection' : ''),
      'aria-pressed': String(s.id === state.service),
      'data-id': s.id,
    },
      s.logo ? el('img', { src: IMG + 'w92' + s.logo, alt: '', width: 32, height: 32, loading: 'lazy' }) : null,
      s.isCollection ? el('span', { class: 'chip-icon', 'aria-hidden': 'true' }, s.icon || '🔍') : null,
      s.name,
    );
    chip.querySelector('img')?.addEventListener('error', (e) => {
      e.target.remove();
      chip.classList.add('no-logo');
    }, { once: true });
    chip.addEventListener('click', () => select({ service: s.id }));
    return chip;
  }));
}

function card(key, rank, where) {
  const t = data.titles[key];
  if (!t) return null;
  const fallback = () => el('span', { class: 'fallback' }, t.title);
  let img = null;
  if (t.poster) {
    img = el('img', { src: IMG + 'w342' + t.poster, alt: '', loading: 'lazy', decoding: 'async', width: 342, height: 513 });
    img.addEventListener('error', () => img.replaceWith(fallback()), { once: true });
  }
  const poster = el('div', { class: 'poster' },
    img ?? fallback(),
    el('span', { class: 'rank', 'aria-hidden': 'true' }, String(rank)),
    t.rating ? el('span', { class: 'rating', title: 'TMDB-Bewertung' }, '★ ' + t.rating.toLocaleString('de-DE')) : null,
  );
  const label = `${rank}. ${t.title}${t.year ? ` (${t.year})` : ''}${t.rating ? `, TMDB-Bewertung ${t.rating.toLocaleString('de-DE')}` : ''}`;
  const link = el('a', { href: t.url, target: '_blank', rel: 'noopener', title: t.overview || t.title, 'aria-label': label },
    poster,
    el('h3', {}, t.title),
    t.year ? el('span', { class: 'year' }, String(t.year)) : null,
    where?.length ? el('span', { class: 'where' }, 'bei ' + where.map((id) => serviceNames[id] || id).join(', ')) : null,
  );
  return el('li', { class: 'card' }, link);
}

function renderGrid() {
  const list = lists.find((l) => l.id === state.service);
  const keys = list?.[TYPES[state.type]] || [];
  const what = state.type === 'filme' ? 'Filme' : 'Serien';
  els.heading.textContent = list?.isCollection ? `${list.name}: ${what}` : `Beliebte ${what} bei ${list?.name ?? ''}`;
  els.intro.textContent = list?.isCollection ? list.description || '' : '';
  els.intro.hidden = !els.intro.textContent;
  els.grid.replaceChildren(...keys.map((k, i) => card(k, i + 1, list?.available?.[k])).filter(Boolean));
  showMessage(keys.length ? '' : `In „${list?.name ?? 'dieser Liste'}“ gibt es gerade keine ${what}.`);
}

function render() {
  for (const chip of els.services.children) {
    chip.setAttribute('aria-pressed', String(chip.dataset.id === state.service));
  }
  for (const b of els.toggle) b.setAttribute('aria-pressed', String(b.dataset.type === state.type));
  renderGrid();
}

function select(change) {
  Object.assign(state, change);
  writeHash();
  render();
  if (change.service) revealChip(true);
}

// Gewählten Dienst in der wischbaren Leiste sichtbar machen, ohne die Seite zu scrollen.
function revealChip(smooth = false) {
  const chip = els.services.querySelector('[aria-pressed="true"]');
  if (!chip) return;
  const bar = els.services;
  if (chip.offsetLeft < bar.scrollLeft || chip.offsetLeft + chip.offsetWidth > bar.scrollLeft + bar.clientWidth) {
    bar.scrollTo({ left: chip.offsetLeft - 16, behavior: smooth ? 'smooth' : 'instant' });
  }
}

for (const b of els.toggle) b.addEventListener('click', () => select({ type: b.dataset.type }));
window.addEventListener('hashchange', () => { readHash(); render(); revealChip(); });

async function init() {
  try {
    const res = await fetch('data.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(res.status === 404 ? 'missing' : 'HTTP ' + res.status);
    data = await res.json();
  } catch (err) {
    els.stand.textContent = '';
    showMessage(err.message === 'missing'
      ? 'Noch keine Daten vorhanden. Sie entstehen beim ersten Lauf der GitHub Action.'
      : 'Die Daten konnten nicht geladen werden. Bitte später noch einmal versuchen.');
    return;
  }
  if (!data.services?.length) {
    showMessage('Keine Dienste in den Daten gefunden.');
    return;
  }
  els.stand.textContent = formatStand(data.generated);
  serviceNames = Object.fromEntries(data.services.map((s) => [s.id, s.name]));
  lists = [...(data.collections || []).map((c) => ({ ...c, isCollection: true })), ...data.services];
  state.service = data.services[0].id;
  readHash();
  renderServices();
  render();
  revealChip();
}

init();

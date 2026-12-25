// Holt die beliebtesten Filme und Serien je Streamingdienst von TMDB
// und schreibt public/data.json. Läuft in der GitHub Action (Node 20+, keine Abhängigkeiten).
//
// Umgebungsvariablen:
//   TMDB_TOKEN     TMDB Read Access Token (Pflicht, nur als Secret in der Action)
//   TMDB_API_BASE  optional, z. B. für einen lokalen Test-Server

import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG_FILE = path.join(ROOT, 'config', 'services.json');
const OUT_FILE = path.join(ROOT, 'public', 'data.json');

const API = (process.env.TMDB_API_BASE || 'https://api.themoviedb.org/3').replace(/\/$/, '');
const TOKEN = process.env.TMDB_TOKEN;
const USER_AGENT = 'streaming-charts/1.0 (+https://github.com/KungFuBrot/Streaming)';
const MAX_BYTES = 1024 * 1024;
const OVERVIEW_MAX = 220;

const log = (...a) => console.log(...a);
const warn = (...a) => console.warn('WARNUNG:', ...a);

// ---------- TMDB ----------

async function tmdb(endpoint, params = {}) {
  const url = new URL(API + endpoint);
  for (const [k, v] of Object.entries(params)) {
    if (v != null && v !== '') url.searchParams.set(k, String(v));
  }

  for (let attempt = 1; ; attempt++) {
    let res;
    try {
      res = await fetch(url, {
        headers: { Authorization: `Bearer ${TOKEN}`, Accept: 'application/json', 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(20000),
      });
    } catch (err) {
      if (attempt >= 3) throw new Error(`${endpoint}: ${err.message}`);
      await sleep(1000 * attempt);
      continue;
    }
    if (res.ok) return res.json();
    if ((res.status === 429 || res.status >= 500) && attempt < 3) {
      const wait = Number(res.headers.get('retry-after')) || attempt * 2;
      await sleep(wait * 1000);
      continue;
    }
    throw new Error(`${endpoint}: HTTP ${res.status}`);
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// "Disney+" und "Disney Plus" sollen gleich aussehen, Groß-/Kleinschreibung egal.
function normalize(name) {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\+/g, 'plus')
    .replace(/[^a-z0-9]/g, '');
}

async function loadProviders(type, cfg) {
  const data = await tmdb(`/watch/providers/${type}`, { watch_region: cfg.region, language: cfg.language });
  const byName = new Map();
  for (const p of data.results || []) byName.set(normalize(p.provider_name), p);
  return byName;
}

function matchProviders(service, byName) {
  const names = service.match?.length ? service.match : [service.name];
  const found = [];
  for (const n of names) {
    const p = byName.get(normalize(n));
    if (p && !found.some((f) => f.provider_id === p.provider_id)) found.push(p);
  }
  return found;
}

function shortText(text) {
  if (!text) return '';
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= OVERVIEW_MAX) return t;
  const cut = t.slice(0, OVERVIEW_MAX);
  return cut.slice(0, Math.max(cut.lastIndexOf(' '), OVERVIEW_MAX - 30)).replace(/[,.;:\s]+$/, '') + ' …';
}

function toTitle(item, type) {
  const isMovie = type === 'movie';
  const date = isMovie ? item.release_date : item.first_air_date;
  return {
    title: (isMovie ? item.title : item.name) || (isMovie ? item.original_title : item.original_name) || '?',
    year: date ? Number(date.slice(0, 4)) || null : null,
    type: isMovie ? 'movie' : 'tv',
    poster: item.poster_path || null,
    rating: typeof item.vote_average === 'number' ? Math.round(item.vote_average * 10) / 10 : null,
    overview: shortText(item.overview),
    url: `https://www.themoviedb.org/${isMovie ? 'movie' : 'tv'}/${item.id}`,
  };
}

async function discover(type, providerIds, cfg) {
  const data = await tmdb(`/discover/${type}`, {
    watch_region: cfg.region,
    with_watch_providers: providerIds.join('|'),
    with_watch_monetization_types: cfg.monetization,
    language: cfg.language,
    sort_by: 'popularity.desc',
    include_adult: 'false',
    page: 1,
  });
  return (data.results || []).slice(0, cfg.perType);
}

// ---------- Rubriken (z. B. Cosy Krimis) ----------
//
// Eine Rubrik ist eine handverlesene Liste "Titel (Jahr)" in config/services.json.
// Jeder Titel wird bei TMDB per Namen gesucht; gezeigt wird nur, was gerade bei
// einem der Dienste läuft, sortiert nach TMDB-Bewertung.
// Für Kinderlisten: strictYear verwirft Treffer mit falschem Jahr, maxFsk
// lässt Titel mit höherer Altersfreigabe weg (außer denen in fskExceptions).

function parseEntry(raw) {
  const m = raw.match(/^(.*?)\s*\((\d{4})\)\s*$/);
  return m ? { query: m[1], year: Number(m[2]) } : { query: raw.trim(), year: null };
}

function itemYear(item, type) {
  const date = type === 'movie' ? item.release_date : item.first_air_date;
  return date ? Number(date.slice(0, 4)) : null;
}

async function findTitle(type, entry, cfg, strictYear = false) {
  const search = (year) => tmdb(`/search/${type}`, {
    query: entry.query,
    language: cfg.language,
    include_adult: 'false',
    [type === 'movie' ? 'year' : 'first_air_date_year']: year,
  }).then((d) => d.results || []);

  // Erst mit Jahr suchen; Jahresangaben weichen manchmal um eins ab, dann ohne Jahr nochmal.
  let results = entry.year ? await search(entry.year) : [];
  if (!results.length) results = await search(null);
  if (!results.length) return null;
  if (entry.year) {
    const near = results.find((r) => Math.abs((itemYear(r, type) ?? 0) - entry.year) <= 1);
    if (near) return near;
    if (strictYear) return null;
  }
  return results[0];
}

// Bei welchen unserer Dienste läuft ein Titel? (Flatrate, kostenlos oder mit Werbung)
async function availableAt(type, id, cfg, services) {
  const data = await tmdb(`/${type}/${id}/watch/providers`);
  const offers = data.results?.[cfg.region] || {};
  const ids = new Set([...(offers.flatrate || []), ...(offers.free || []), ...(offers.ads || [])].map((p) => p.provider_id));
  return services.filter((s) => s.providers.some((p) => ids.has(p))).map((s) => s.id);
}

// Deutsche Altersfreigabe laut TMDB als Zahl, null wenn keine eingetragen ist.
// Bei mehreren Angaben zählt die strengste.
async function fskOf(type, id, cfg) {
  const data = await tmdb(type === 'movie' ? `/movie/${id}/release_dates` : `/tv/${id}/content_ratings`);
  const ratings = (data.results || [])
    .filter((r) => r.iso_3166_1 === cfg.region)
    .flatMap((r) => (type === 'movie' ? (r.release_dates || []).map((d) => d.certification) : [r.rating]))
    .filter((r) => /^\d+$/.test(r ?? ''))
    .map(Number);
  return ratings.length ? Math.max(...ratings) : null;
}

async function buildCollection(col, cfg, services, titles) {
  const entry = { id: col.id, name: col.name, description: col.description || '', movies: [], series: [], available: {} };
  const names = Object.fromEntries(services.map((s) => [s.id, s.name]));
  let notFound = 0;

  for (const [type, list] of [['movie', entry.movies], ['tv', entry.series]]) {
    const candidates = [];
    for (const raw of col.titles?.[type] || []) {
      const item = await findTitle(type, parseEntry(raw), cfg, col.strictYear);
      if (!item) {
        warn(`Rubrik ${col.name}: nicht gefunden: ${raw} (${type})`);
        notFound++;
        continue;
      }
      const key = (type === 'movie' ? 'm' : 't') + item.id;
      const where = await availableAt(type, item.id, cfg, services);
      const found = `${type === 'movie' ? item.title : item.name} (${itemYear(item, type) ?? '?'})`;
      log(`  ${raw} -> ${key} ${found} ★${item.vote_average ?? '-'}: ${where.map((id) => names[id]).join(', ') || 'bei keinem Dienst'}`);
      if (!where.length || candidates.some((c) => c.key === key)) continue;
      if (col.maxFsk != null && !col.fskExceptions?.includes(raw)) {
        const fsk = await fskOf(type, item.id, cfg);
        if (fsk > col.maxFsk) {
          warn(`Rubrik ${col.name}: ausgelassen, FSK ${fsk}: ${found}`);
          continue;
        }
      }
      candidates.push({ key, item, where });
    }
    candidates.sort((a, b) => (b.item.vote_average ?? 0) - (a.item.vote_average ?? 0) || (b.item.vote_count ?? 0) - (a.item.vote_count ?? 0));
    for (const c of candidates.slice(0, col.perType ?? cfg.perType)) {
      titles[c.key] ??= toTitle(c.item, type);
      list.push(c.key);
      entry.available[c.key] = c.where;
    }
  }

  if (!entry.movies.length && !entry.series.length) throw new Error('kein Titel der Liste läuft gerade bei einem der Dienste');
  log(`Rubrik ${col.name}: ${entry.movies.length} Filme, ${entry.series.length} Serien verfügbar` + (notFound ? `, ${notFound} Titel nicht gefunden` : ''));
  return entry;
}

// Rubrik "kind": "top": aus den aktuell beliebtesten Titeln aller Dienste
// (pool Seiten à 20) die mit der besten TMDB-Bewertung. minVotes hält Titel
// mit nur einer Handvoll Stimmen fern, withoutGenres z. B. Talkshows und Reality.
async function buildTop(col, cfg, services, titles) {
  const entry = { id: col.id, name: col.name, description: col.description || '', movies: [], series: [], available: {} };
  const providerIds = [...new Set(services.flatMap((s) => s.providers))];

  for (const [type, list] of [['movie', entry.movies], ['tv', entry.series]]) {
    const pool = [];
    for (let page = 1; page <= (col.pool || 5); page++) {
      const data = await tmdb(`/discover/${type}`, {
        watch_region: cfg.region,
        with_watch_providers: providerIds.join('|'),
        with_watch_monetization_types: cfg.monetization,
        language: cfg.language,
        sort_by: 'popularity.desc',
        include_adult: 'false',
        'vote_count.gte': col.minVotes?.[type],
        without_genres: col.withoutGenres?.[type],
        page,
      });
      for (const item of data.results || []) if (!pool.some((p) => p.id === item.id)) pool.push(item);
      if (page >= (data.total_pages || 1)) break;
    }
    pool.sort((a, b) => (b.vote_average ?? 0) - (a.vote_average ?? 0) || (b.vote_count ?? 0) - (a.vote_count ?? 0));

    // Bei welchen Diensten? Titel ohne Treffer (Daten widersprechen sich mal) überspringen.
    for (const item of pool) {
      if (list.length >= cfg.perType) break;
      const where = await availableAt(type, item.id, cfg, services);
      if (!where.length) continue;
      const key = (type === 'movie' ? 'm' : 't') + item.id;
      titles[key] ??= toTitle(item, type);
      list.push(key);
      entry.available[key] = where;
    }
    log(`Rubrik ${col.name} (${type}): ${pool.length} beliebte Titel geprüft, Top: ${list.slice(0, 5).map((k) => `${titles[k].title} ★${titles[k].rating}`).join(', ')}`);
  }

  if (!entry.movies.length && !entry.series.length) throw new Error('keine Titel gefunden');
  return entry;
}

// ---------- Hauptablauf ----------

async function readJson(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

async function main() {
  if (!TOKEN) {
    console.error('FEHLER: TMDB_TOKEN ist nicht gesetzt.');
    process.exit(1);
  }

  const cfg = await readJson(CONFIG_FILE);
  if (!cfg?.services?.length) throw new Error('config/services.json fehlt oder ist leer');
  const previous = await readJson(OUT_FILE);

  const providers = {
    movie: await loadProviders('movie', cfg),
    tv: await loadProviders('tv', cfg),
  };
  log(`Provider in ${cfg.region}: ${providers.movie.size} (Filme), ${providers.tv.size} (Serien)`);

  const titles = {};
  const services = [];
  const missing = [];
  let fresh = 0;

  for (const service of cfg.services) {
    const movieProv = matchProviders(service, providers.movie);
    const tvProv = matchProviders(service, providers.tv);
    if (!movieProv.length && !tvProv.length) {
      warn(`Dienst nicht gefunden: ${service.name} (gesucht: ${(service.match || [service.name]).join(', ')})`);
      missing.push(service.name);
      continue;
    }

    const all = [...movieProv, ...tvProv];
    const entry = {
      id: service.id,
      name: service.name,
      logo: all[0].logo_path || null,
      providers: [...new Set(all.map((p) => p.provider_id))],
      movies: [],
      series: [],
    };

    try {
      for (const [type, prov, list] of [['movie', movieProv, entry.movies], ['tv', tvProv, entry.series]]) {
        if (!prov.length) continue;
        for (const item of await discover(type, prov.map((p) => p.provider_id), cfg)) {
          const key = (type === 'movie' ? 'm' : 't') + item.id;
          titles[key] ??= toTitle(item, type);
          list.push(key);
        }
      }
      fresh++;
      log(`${service.name}: ${entry.movies.length} Filme, ${entry.series.length} Serien (Provider ${entry.providers.join(', ')})`);
    } catch (err) {
      // Lieber den alten Stand dieses Dienstes behalten als eine leere Kachel zeigen.
      const old = previous?.services?.find((s) => s.id === service.id);
      if (!old) {
        warn(`${service.name}: ${err.message}, keine alten Daten vorhanden, Dienst fehlt diesmal`);
        missing.push(service.name);
        continue;
      }
      warn(`${service.name}: ${err.message}, behalte alten Stand`);
      Object.assign(entry, { movies: old.movies, series: old.series, stale: true });
      for (const key of [...old.movies, ...old.series]) titles[key] ??= previous.titles[key];
    }
    services.push(entry);
  }

  if (fresh === 0) {
    console.error('FEHLER: Für keinen Dienst kamen frische Daten. data.json bleibt unverändert.');
    process.exit(1);
  }

  const collections = [];
  for (const col of cfg.collections || []) {
    try {
      const build = col.kind === 'top' ? buildTop : buildCollection;
      collections.push({ ...(await build(col, cfg, services, titles)), icon: col.icon || null });
    } catch (err) {
      const old = previous?.collections?.find((c) => c.id === col.id);
      if (!old) {
        warn(`Rubrik ${col.name}: ${err.message}, keine alten Daten vorhanden, Rubrik fehlt diesmal`);
        continue;
      }
      warn(`Rubrik ${col.name}: ${err.message}, behalte alten Stand`);
      for (const key of [...old.movies, ...old.series]) titles[key] ??= previous.titles[key];
      collections.push({ ...old, stale: true });
    }
  }

  const content = { version: 1, region: cfg.region, collections, services, missing, titles };

  // Nur schreiben, wenn sich mehr als der Zeitstempel ändert, damit die Action nichts committet.
  if (previous) {
    const { generated: _ignored, ...prevContent } = previous;
    if (JSON.stringify(prevContent) === JSON.stringify(content)) {
      log('Daten unverändert, data.json bleibt wie sie ist.');
      return;
    }
  }

  const out = JSON.stringify({ generated: new Date().toISOString(), ...content }, null, 1) + '\n';
  const bytes = Buffer.byteLength(out);
  if (bytes > MAX_BYTES) warn(`data.json ist ${(bytes / 1024).toFixed(0)} KB groß (Ziel: unter 1 MB)`);
  await writeFile(OUT_FILE, out);
  log(`data.json geschrieben: ${services.length} Dienste, ${Object.keys(titles).length} Titel, ${(bytes / 1024).toFixed(0)} KB`);
}

main().catch((err) => {
  console.error('FEHLER:', err.message);
  process.exit(1);
});

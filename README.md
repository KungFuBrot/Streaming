# Was läuft gerade?

Statische Website, die die aktuell beliebtesten Filme und Serien je Streamingdienst in Deutschland zeigt, dazu Rubriken wie „Cosy Krimis“. Eine GitHub Action holt die Daten täglich von der TMDB-API, die Verfügbarkeit dort stammt von JustWatch. Plain HTML, CSS und JS, kein Build-Schritt.

Seite: https://kungfubrot.github.io/streaming/

## Aufbau

| Pfad | Inhalt |
| --- | --- |
| `config/services.json` | Dienste, Rubriken, Region, Sprache, Anzahl je Liste |
| `scripts/fetch-data.mjs` | holt die Daten von TMDB, schreibt `public/data.json` (Node 20+, ohne Abhängigkeiten) |
| `public/` | die Website: `index.html`, `style.css`, `app.js`, `tmdb-logo.svg`, `data.json` |
| `.github/workflows/pages.yml` | täglicher Lauf (05:17 UTC), manueller Start, Deploy auf GitHub Pages |

## Einrichtung

1. **TMDB-Konto anlegen**: auf https://www.themoviedb.org/signup registrieren und die E-Mail bestätigen.
2. **API-Zugang beantragen**: unter *Einstellungen → API* (https://www.themoviedb.org/settings/api) einen API-Schlüssel für eine nicht-kommerzielle Nutzung beantragen. Danach steht dort der **API Read Access Token**, eine lange Zeichenkette, die mit `eyJ` beginnt. Genau den braucht die Action, nicht den kurzen „API Key“.
3. **Secret setzen**: im Repo unter *Settings → Secrets and variables → Actions → New repository secret*
   - Name: `TMDB_TOKEN`
   - Wert: der Read Access Token

   Oder per Kommandozeile (fragt den Wert ab, er landet nicht im Verlauf):
   ```
   gh secret set TMDB_TOKEN --repo KungFuBrot/streaming
   ```
   Der Token wird nur in der Action benutzt. Er steht in keiner Datei im Repo und kommt nie ins Frontend.
4. **Pages einschalten**: *Settings → Pages → Build and deployment → Source: GitHub Actions*.
5. **Ersten Lauf starten**: *Actions → Daten aktualisieren und deployen → Run workflow*. Danach läuft es jeden Tag von selbst.

Bis zum ersten Lauf zeigt die Seite „Noch keine Daten vorhanden“.

## Wie die Action arbeitet

- **Zeitplan oder manueller Start**: `fetch-data.mjs` holt neue Daten. `data.json` wird nur neu geschrieben, wenn sich mehr als der Zeitstempel geändert hat. Nur dann committet die Action. Anschließend wird `public/` mit `actions/deploy-pages` ausgeliefert.
- **Push auf `main`**: Die Seite wird nur neu ausgeliefert, ohne TMDB-Abfrage.
- **Provider-IDs** werden bei jedem Lauf über `/watch/providers/movie` und `/watch/providers/tv` (Region DE) per Namen ermittelt. Ein nicht gefundener Dienst erscheint als Warnung im Log und in `missing`, die übrigen laufen weiter.
- **Wenn ein Dienst bei TMDB scheitert**, bleibt dessen Liste vom Vortag stehen (`stale: true`). Kommen für gar keinen Dienst frische Daten, bricht der Lauf ab und die alte `data.json` bleibt.

## Einen Dienst hinzufügen

Einen Eintrag in `config/services.json` ergänzen:

```json
{ "id": "mubi", "name": "MUBI", "match": ["MUBI"] }
```

- `id`: kurz, ohne Leerzeichen, steht in der URL (`#mubi/filme`)
- `name`: Anzeigename auf der Seite
- `match`: Namen, wie TMDB den Anbieter führt. Groß- und Kleinschreibung, Leerzeichen und `+`/„Plus“ spielen keine Rolle. Mehrere Namen werden zusammengefasst, z. B. „Netflix“ und „Netflix basic with Ads“.

Welche Namen TMDB verwendet, steht im Log der Action. Alternativ in der API-Doku unter *Watch Providers*.

## Rubriken

Eine Rubrik ist eine Liste quer über alle Dienste, z. B. „Cosy Krimis“. Sie wird in `config/services.json` unter `collections` beschrieben:

```json
{
  "id": "cosy",
  "name": "Cosy Krimis",
  "description": "Gemütliche Krimis zum Miträtseln …",
  "keywords": ["amateur detective", "whodunit", "murder mystery", "cozy"],
  "withGenres": { "movie": [80, 9648], "tv": [80, 9648] },
  "excludeGenres": { "movie": [27, 53, 16, 99], "tv": [16, 99, 10764, 10762] },
  "minVotes": { "movie": 100, "tv": 20 }
}
```

- `keywords`: TMDB-Schlagwörter, werden bei jedem Lauf über `/search/keyword` per Namen gesucht. Titel mit mindestens einem davon kommen in Frage. Ein Schlagwort „cozy mystery“ gibt es bei TMDB nicht, deshalb die Umwege über „amateur detective“, „whodunit“ usw.
- `withGenres`: mindestens eins dieser Genres muss passen (80 = Krimi, 9648 = Mystery)
- `excludeGenres`: Genres, die ausgeschlossen werden (27 Horror, 53 Thriller, 16 Animation, 99 Doku, 10764 Reality, 10762 Kinder)
- Das Log der Action listet die gefundenen Titel einer Rubrik auf, damit man die Auswahl prüfen kann.
- `minVotes`: Mindestzahl an TMDB-Stimmen, damit wenig bewertete Titel nicht mit einer Zufallsnote oben landen
- Es zählen nur Titel, die bei einem der konfigurierten Dienste per Abo, kostenlos oder mit Werbung laufen. Sortiert wird nach TMDB-Bewertung. Für jeden Titel fragt das Skript ab, bei welchen Diensten er läuft. Die Seite zeigt das unter dem Poster an.

## Schema von `public/data.json`

```jsonc
{
  "generated": "2026-12-20T05:17:42.123Z",  // Zeitpunkt der letzten inhaltlichen Änderung (ISO 8601, UTC)
  "version": 1,                              // Schema-Version
  "region": "DE",
  "collections": [                           // Rubriken, auf der Seite vor den Diensten
    {
      "id": "cosy",
      "name": "Cosy Krimis",
      "description": "Gemütliche Krimis …",
      "movies": ["m9876"],                   // nach TMDB-Bewertung sortiert (max. 20)
      "series": ["t5432"],
      "available": { "m9876": ["netflix", "zdf"] }, // bei welchen Diensten (IDs aus "services") der Titel läuft
      "stale": true                          // nur vorhanden, wenn der Abruf scheiterte
    }
  ],
  "services": [
    {
      "id": "netflix",                       // aus config/services.json
      "name": "Netflix",
      "logo": "/pbpMk2JmcoNnQwx5JGpXngfoWtp.jpg", // TMDB-Bildpfad oder null
      "providers": [8, 1796],                // verwendete TMDB-Provider-IDs
      "movies": ["m1234", "m5678"],          // Schlüssel in "titles", nach Beliebtheit sortiert (max. 20)
      "series": ["t4321"],                   // dito für Serien
      "stale": true                          // nur vorhanden, wenn der Abruf scheiterte und die Liste vom letzten Lauf stammt
    }
  ],
  "missing": ["WOW"],                        // Dienste, die bei TMDB nicht gefunden oder nicht abgerufen werden konnten
  "titles": {
    "m1234": {                               // "m" + TMDB-ID für Filme, "t" + TMDB-ID für Serien
      "title": "Beispielfilm",               // deutscher Titel, sonst Originaltitel
      "year": 2025,                          // oder null
      "type": "movie",                       // "movie" oder "tv"
      "poster": "/abc123.jpg",               // TMDB-Bildpfad oder null
      "rating": 7.4,                         // TMDB-Bewertung 0–10, eine Nachkommastelle, oder null
      "overview": "Kurzbeschreibung …",      // höchstens ca. 220 Zeichen, kann leer sein
      "url": "https://www.themoviedb.org/movie/1234"
    }
  }
}
```

Bilder liegen unter `https://image.tmdb.org/t/p/<größe><pfad>`. Die Seite nutzt `w342` für Poster und `w92` für Dienst-Logos. Ein Titel, der bei mehreren Diensten läuft, steht nur einmal in `titles`. Die Datei bleibt so bei etwa 150–200 KB.

## Lokal testen

```
node scripts/fetch-data.mjs     # braucht TMDB_TOKEN in der Umgebung
npx serve public                # oder: python -m http.server -d public
```

## Hinweise

This product uses the TMDB API but is not endorsed or certified by TMDB. Streaming-Verfügbarkeit: JustWatch.

Das Projekt ist nicht-kommerziell: keine Werbung, keine Affiliate-Links.

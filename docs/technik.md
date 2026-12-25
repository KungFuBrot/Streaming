# Technik und Einrichtung

Wie die Daten geholt werden und wie sich Dienste und Rubriken ändern lassen. Was die Seite zeigt, steht im [README](../README.md).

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
   gh secret set TMDB_TOKEN --repo KungFuBrot/Streaming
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

Rubriken gehen quer über alle Dienste und stehen in `config/services.json` unter `collections`, auf der Seite vor den Diensten. `icon` ist ein Emoji für den Chip. Es gibt zwei Arten.

### Aktuell top (`"kind": "top"`)

```json
{
  "id": "top",
  "kind": "top",
  "name": "Aktuell top",
  "icon": "⭐",
  "pool": 5,
  "minVotes": { "movie": 300, "tv": 150 },
  "withoutGenres": { "tv": "10763,10764,10767" }
}
```

- Das Skript holt über `/discover` die aktuell beliebtesten Titel bei allen konfigurierten Diensten zusammen, `pool` Seiten à 20, also 100 Filme und 100 Serien.
- Davon zählen nur Titel mit mindestens `minVotes` Stimmen, damit kein Film mit drei Bewertungen oben landet. `withoutGenres` nimmt TMDB-Genres heraus, hier Nachrichten, Reality und Talkshows.
- Gezeigt werden die `perType` am besten bewerteten, mit den Diensten, bei denen sie laufen.

### Handverlesene Liste

```json
{
  "id": "cosy",
  "icon": "🔍",
  "name": "Cosy Krimis",
  "description": "Handverlesene gemütliche Krimis …",
  "titles": {
    "movie": ["Knives Out (2019)", "Dampfnudelblues (2013)"],
    "tv": ["Father Brown (2013)", "Die Rosenheim-Cops (2002)"]
  }
}
```

- `titles`: je Zeile „Titel (Jahr)“, am besten der Originaltitel. Das Jahr ist optional, hilft aber bei gleichnamigen Titeln (Erscheinungsjahr bzw. Start der Serie; eine Abweichung um ein Jahr ist erlaubt).
- Bei jedem Lauf sucht das Skript jeden Titel über `/search/movie` bzw. `/search/tv` und fragt ab, bei welchen der konfigurierten Dienste er per Abo, kostenlos oder mit Werbung läuft.
- Gezeigt wird nur, was gerade verfügbar ist, sortiert nach TMDB-Bewertung, höchstens `perType` je Typ (allgemein 20, je Rubrik überschreibbar). Unter dem Poster steht, bei welchen Diensten.
- Das Log der Action zeigt für jeden Eintrag, welcher TMDB-Titel gefunden wurde und wo er läuft. Trifft die Suche daneben, den Titel genauer schreiben oder das Jahr ergänzen.

Die Rubrik „Kinder ab 4“ nutzt zusätzliche Prüfungen, damit kein unpassender Titel hineinrutscht:

- `"strictYear": true`: Weicht das Jahr um mehr als eins ab, gilt der Titel als nicht gefunden. Ohne diese Angabe nimmt das Skript dann den ersten Treffer.
- `"maxFsk": 0`: Titel, für die TMDB eine höhere deutsche Altersfreigabe kennt, werden ausgelassen und im Log gemeldet. Fehlt die Angabe bei TMDB, bleibt der Titel drin; die Auswahl der Liste zählt dann allein.
- `"fskExceptions": ["Pocoyo (2005)"]`: Titel, die trotz höherer Angabe bei TMDB gezeigt werden, genau so geschrieben wie in `titles`. Nötig, weil TMDB viele Vorschulserien mit FSK 6 führt und die Hasenserie „Simon“ sogar mit FSK 18.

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
      "icon": "🔍",                          // Emoji für den Chip oder null
      "movies": ["m9876"],                   // nach TMDB-Bewertung sortiert (max. 20, "Kinder ab 4" max. 80)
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

# Was läuft gerade? 🍿

Die aktuell beliebtesten Filme und Serien je Streamingdienst in Deutschland, dazu die Rubriken „Aktuell top“ (über alle Dienste) und „Cosy Krimis“ (handverlesen, mit Angabe, wo sie gerade laufen).

### ➜ [kungfubrot.github.io/streaming](https://kungfubrot.github.io/streaming/)

- Eine GitHub Action holt die Daten jeden Morgen von der TMDB-API; die Verfügbarkeit dort stammt von JustWatch.
- Statische Seite aus HTML, CSS und JavaScript, ohne Build-Schritt, ohne Werbung und Affiliate-Links.
- Dienste und Rubriken stehen in `config/services.json`.

Einrichtung (TMDB-Token, GitHub Pages), Konfiguration und Datenformat: [docs/technik.md](docs/technik.md).

## Lokal testen

```sh
node scripts/fetch-data.mjs     # braucht TMDB_TOKEN in der Umgebung
npx serve public
```

## Hinweis

This product uses the TMDB API but is not endorsed or certified by TMDB. Streaming-Verfügbarkeit: JustWatch.

# Was läuft gerade? (What's on?) 🍿

The currently most popular films and series per streaming service in Germany, plus the sections "Aktuell top" (across all services), "Cosy Krimis" (cosy mysteries) and "Kinder ab 4" (for children aged 4 and up). The last two are hand-picked and show where each title is currently available. The site itself is in German.

### ➜ [kungfubrot.github.io/Streaming](https://kungfubrot.github.io/Streaming/)

- A GitHub Action fetches the data every morning from the TMDB API; availability there comes from JustWatch.
- Static site made of HTML, CSS and JavaScript, no build step, no ads or affiliate links.
- Services and sections are listed in `config/services.json`.

Setup (TMDB token, GitHub Pages), configuration and data format: [docs/technik.md](docs/technik.md) (German).

## Test locally

```sh
node scripts/fetch-data.mjs     # needs TMDB_TOKEN in the environment
npx serve public
```

## Note

This product uses the TMDB API but is not endorsed or certified by TMDB. Streaming availability: JustWatch.

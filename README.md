# Irish Travel Advice Map

An interactive world map visualising official travel advice from Ireland's Department of Foreign Affairs (DFA), coloured by warning level and updated automatically every day.

I built it after my trip to Jordan was cancelled: the DFA makes you check each country one by one, and I wanted to see the whole world at a glance.

## Live map

**[travelmap.ie](https://travelmap.ie)**

[![Irish Travel Advice Map](travelmap.png)](https://travelmap.ie)

## How it works

There is no back end. A scheduled GitHub Actions workflow ([`update_travel_advice.yml`](.github/workflows/update_travel_advice.yml)) does all the work every day at 01:00 UTC, and the site is static.

1. **Scrape:** `travel_advice.py` is a Playwright script that:
   1. Visits the [DFA travel advice landing page](https://www.ireland.ie/en/dfa/overseas-travel/advice/)
   2. Extracts all country/territory links using CSS selectors
   3. Visits each country's advice page and scrapes the warning level from the `.accordion_travel` class
   4. Outputs the results as JSON (country slug → advisory level) to `frontend/public/travel_advice.json`
2. **Archive:** the workflow saves a dated copy of that file (e.g. `frontend/public/history/2026-04-04.json`).
3. **Track changes:** `compare_travel_advice.py` compares each day's snapshot with the previous day's and adds any changes in warning level (plus countries added or removed) to `frontend/public/travel_updates.json`, which powers the [Advisory Updates](https://travelmap.ie/updates) page.
4. **Publish:** if anything changed, the workflow commits the new data back to this repo, and the Angular + Leaflet front end on Vercel reads it to colour the map.

For the full story, including the French overseas territories problem, see the [write-up](travelmap.pdf).

## Data sources

- Travel advice from [Ireland's Department of Foreign Affairs](https://www.ireland.ie/en/dfa/overseas-travel/advice/)
- Country boundaries from the [geo-countries GeoJSON dataset](https://github.com/datasets/geo-countries)
- French territory boundaries from [france-geojson](https://github.com/gregoiredavid/france-geojson)

## Disclaimer

This is an independent project and is not affiliated with the DFA. Always check current advice at [www.ireland.ie](https://www.ireland.ie) before travelling.

The countries and territories shown are those listed by the DFA and do not represent a personal political position. Borders come from the GeoJSON dataset used and are not statements about territorial recognition or sovereignty.

## Questions or issues

Open a GitHub issue.

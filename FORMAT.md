# Data formats

Two files. Plain JSON, no dependencies.

## watchlist.json (what the user follows)
- `check_every_minutes`: how often the schedule runs (step 6).
- `items[]`: one per thing followed.
  - `id`, `name`, `kind` (`stock` | `crypto` | `commodity` | `macro` | `topic`)
  - `price`: where the latest price comes from: `{source, id}`. Sources: `coingecko`, `yahoo`, `fred`. Omit for a pure news `topic`.
  - `history` (optional): a long series for "what happened last time", e.g. FRED CBBTCUSD for Bitcoin.
  - `news_queries[]`: broad search terms (e.g. "oil price"). Used for headlines and for HOURLY live counts (fix 2).
    Broad searches hit Google's 100-per-search cap on a daily view, so their spike baseline is built
    from our own 30-minute runs (needs 7+ full days first; until then: LEARNING).
  - `themes[]`: narrow search terms (e.g. "OPEC", "bitcoin quantum") that stay under the cap per day (fix 1).
    Their history can be downloaded, so spike alerts work from day 1. Claude suggests themes; the user approves.
    A theme is only useful if one day of it returns well under 100 articles.

## State files (local, per user: data/state/)
- `live_<slug>.json` per search: every article seen by live runs (deduped by title + outlet), and every run
  `{at, returned, capped}`. A run covers the 60 minutes before `at`. A UTC day is only used if runs covered
  at least 90% of it; otherwise it is a gap (computer off), never filled in.

## briefing.json (what the skill produces)
Top level:
- `mode`: `briefing` now. Later: `alert` (news spike), `receipts` (claim check), `consequences`. Same item shape for all.
- `version`, `generated_at` (UTC).
- `series{}`: every data series used, by key. Each has `name`, `source`, `id`, `url`, `retrieved` (UTC), `unit`, `frequency`, `measures`, `does_not_measure`.
- `items[]`.

Each item:
- `id`, `name`, `kind`
- `latest`: `{value, date, series}`. `series` is a key into `series{}`.
- `moves[]`: `{label, series, from:{date,value}, to:{date,value}, change_pct, computed}`.
  - `computed: true` = we calculated `change_pct` from `from`/`to`. Tests (step 7) recompute it and fail on mismatch.
  - `computed: false` = copied as-is from the source (e.g. CoinGecko's 24h change). `from` is then null.
- `news[]`: `{title, outlet, url, published, query, check:{label, why, checked_against:[{name,url}]}}`.
  `NOT CHECKED` until Claude writes `checks.json` and `scripts/apply_checks.mjs` validates it.
- `news_level[]`: live spike-detector status per search (`SPIKE`, `normal`, `LEARNING`, `NO_DATA`, `CANT_TELL`).
- `spike`: null, or `{query, last24h, baseline, ratio, history}` where `history` lists earlier spikes of the same
  search and the price change 1/7/30 days after each (history only), with a note if there are fewer than 3 cases.
- Top level also has `run`, `errors[]`, and `mode` = `alert` when any item has a spike.
- Each series also has `raw`: the saved download file in `data/runs/<run>/raw/`, so every number can be recomputed.
- `notes[]`: plain-language caveats.

Rules: never fill a gap with an estimate. A blank in the source stays blank; the move uses the nearest real date on or before and shows that date.

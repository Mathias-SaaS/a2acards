# Ecosystem reports

Each JSON file in this folder is one monthly A2A ecosystem report. The build turns every report into:

- a page at `/reports/<YYYY-MM>/` with `Report` and `Dataset` JSON-LD,
- the data itself at `/reports/<YYYY-MM>.json` and a Markdown copy at `/reports/<YYYY-MM>.md`,
- an entry in `/reports/`, `/llms.txt` and `/sitemap.xml`.

The files are generated. Don't edit the numbers by hand; regenerate instead.

## Make a report

Run this in a full clone (not a shallow one), on `main` after the month's last crawl:

```sh
git fetch --unshallow   # only needed once in a shallow clone
npm run report:ecosystem -- --month 2027-01
npm test && npm run build
```

Then open a pull request titled `Report: A2A ecosystem report, <Month YYYY>`.

| Option | Default | Meaning |
| --- | --- | --- |
| `--month` | required | Report id (`YYYY-MM`), the month the report is published. |
| `--until` | last day of `--month` | Last crawl day to include (UTC). |
| `--published` | the date already in the file, or today (UTC) | Publication date shown on the page. |
| `--ref` | `HEAD` | Git ref to read crawl history from. |

## What a report covers

- **Period:** every daily crawl after the previous report's last crawl, up to `--until`. The first report (2026-12) starts at the first crawl in history.
- **Comparison:** changes are measured from the previous report's last crawl. The first report compares with the first crawl in its period.
- **Data:** `registry/crawled/cards.json` at each crawl commit, merged with the curated cards in `registry/cards/` at the same commit, the same way `npm run build:registry` does it.
- **Validator results:** every stored card is checked again with the current validator in `src/lib/a2a-validator.js`, so all crawls in a report use the same rules. Rule ids link to `/validator/rules/<id>/`.

The page text is filled in from the JSON by `scripts/report-render.mjs`, so every number on the page comes from the data file.

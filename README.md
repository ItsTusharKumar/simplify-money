# Track

A React Native (Expo) rebuild of the Track screen: every transaction across a user's accounts, month by
month, searchable, and still there when the network is not.

## Run it

You need Node 22.13+ (or 24.3+) and git.

```bash
npm install
npm run demo
```

`npm run demo` fetches the mock API into `.mock/` the first time, starts it on port 4010, and starts Expo
with the app already pointed at your computer's Wi-Fi address. Then:

- **Android emulator:** press `a`.
- **Real phone:** same Wi-Fi, scan the QR code with Expo Go.

To use other data: `FIXTURES=/path/to/data npm run demo`. `PORT` works too.

**Using the APK:** start the mock server yourself, then tap **Server** in the app and enter your computer's
address, for example `192.168.1.20:4010`. On an emulator the default already works.

## Check it

```bash
npm test             # all tests
npm run typecheck
FIXTURES=/path/to/data npm test   # the checkpoint test, against other data
```

| Tests | What they would catch |
|---|---|
| `tests/core.test.ts` | Wrong paise, wrong grouping, wrong Indian month, a record shape we stop reading |
| `tests/sync.test.ts` | Lost or repeated rows, old data beating new, a failure clearing the screen. One test kills the app at every single database statement and checks that the next launch recovers |
| `tests/spending.test.ts` | Categories that do not add up to the month, a budget in the wrong month, a budget lost in a full re-sync |
| `tests/checkpoint.test.ts` | Runs the real mock server, with its 500, 429, 503 and slow pages, and compares all 13 months and the count with `checkpoint.json`. Categories must add up to the same totals |

## How it fits together

```
API ──> parseRecord ──> SQLite ──> screen
        (two shapes      (one row
        become one)      per id)
```

- `src/core/`: money, Indian time, record parsing and totals. Plain functions, no React.
- `src/data/`: the API client, the database and the sync engine.
- `src/ui/`: the list, the detail and server sheets.

The screen only ever reads from the database, and the network only ever writes to it. That is why losing the
network cannot take anything off the screen.

## Spending, filter and budgets

- **Spending** shows where the money went, by category, for 1, 3 or 6 months or the whole history. It uses the
  same rule as the month totals, so the categories always add up to Spent. Tap one to see its transactions.
- **Filter** narrows the list by category and months, and works together with search.
- **Budgets** are set per category for the newest month or the one after it. A budget stays until it is changed,
  and earlier months keep what they had. Budgets are stored apart from bank data, so a sync cannot touch them.

## Sync

1. **First launch** pages through the list. Each page and the position after it are saved in one database
   transaction, so a killed app carries on from the page it reached.
2. **Then the change feed** is applied from the token the *first* page gave, which covers anything that
   changed while paging. Later launches do only this step.
3. **The latest version wins** by `updated_at`, so old copies in the feed change nothing. Deleted rows are
   remembered, so an old copy cannot bring them back.
4. **If the token is refused (410)**, everything is fetched again while the old data stays on screen. Rows
   the server no longer has are removed only once the new copy is complete.
5. **If two syncs race**, each has a run number, and only the newest may write.

## Write-up

- [Decision log](docs/DECISIONS.md)
- [What the data made me decide](docs/DATA.md)
- [Review of PR #412](docs/PR-REVIEW.md)
- [AI disclosure](docs/AI.md)
- [What's unfinished](docs/UNFINISHED.md)

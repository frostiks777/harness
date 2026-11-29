# Session Spend

Shows one estimated money figure for the current session below the composer,
next to the shipped activity and token pills.

- **Host** (`index.js`) registers the `sessionCost` session projection. It folds
  `assistant/message` and `assistant/attempt` usage, prices every request with
  the DeepSeek API card in force at that request's timestamp, and keeps the
  whole-log total independent of history paging or compaction.
- **Client** (`client.js`) adds the `cost` entry to `conversation.composer.dock`
  and renders `≈ $0.0042`; the native tooltip breaks the figure down by input,
  cache read, cache write, output, and request count.

## Pricing

Constants live at the top of `index.js`, taken from
<https://api-docs.deepseek.com/quick_start/pricing/> (read 2026-10-28):

| Model | Cache hit input | Cache miss input | Output |
|---|---|---|---|
| `deepseek-flash` | $0.003 / $0.006 | $0.15 / $0.30 | $0.60 / $1.20 |
| `deepseek-v4-pro` | $0.022 / $0.044 | $0.66 / $1.32 | $1.98 / $3.96 |

Off-peak / peak USD per 1M tokens. Peak is 01:00-04:00 and 06:00-10:00 UTC,
Monday through Friday. Chinese public holidays are not modelled.

This is an estimate at public API prices: the signed-in Desktop account may be
billed differently, and cache writes are priced at the cache-miss input rate.

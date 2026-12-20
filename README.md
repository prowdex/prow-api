[![Prow API — REST and MCP for trading apps and AI agents](assets/cover.png)](https://prowdex.com/docs/api/quick-start)

<p align="center">
  <strong><a href="https://app.prowdex.com/settings/api/new">Get your API key</a></strong>
  &nbsp;&nbsp;&nbsp; <a href="https://prowdex.com/docs/api/quick-start">Documentation</a>
  &nbsp;&nbsp;&nbsp; <a href="https://app.prowdex.com/api/v1/openapi.json">OpenAPI</a>
  &nbsp;&nbsp;&nbsp; <a href="mcp/">Connect MCP</a>
</p>

Use the **Prow API** to compare perpetual funding, find spot pairs, search prediction markets and monitor your bots. Build a dashboard in Node.js or Python, or connect an AI assistant to our hosted MCP server. You review and start each bot in Prow.

## Try it without a key

With Node.js 20 or later, clone the repo and run the offline demo. No packages to install.

```bash
git clone https://github.com/prowdex/prow-api.git
cd prow-api
node prow.mjs demo
```

The demo validates a sample SOL grid against simulated responses. Look for `valid: true`, `created: false` and `started: false`. To test connectivity, run `node prow.mjs spec`. It reads the live OpenAPI document. Its sample price is illustrative.

## Connect your own key

[Create a read-only key in Prow](https://app.prowdex.com/settings/api/new) for each integration. Choose **See your account and bots**. In Bash, paste the key at the hidden prompt.

```bash
read -rsp 'Prow API key: ' PROW_API_KEY
echo
export PROW_API_KEY
node prow.mjs key
node prow.mjs market hyperliquid BTC
```

The first call shows permissions and limits. The second returns the BTC perpetual price and funding data. Check `as_of` before using a quote.

Keep the key in your local environment or secret manager. Never paste it into chat, a GitHub issue or browser code. You can [revoke a key](https://app.prowdex.com/settings/api) at any time.

## Pick an integration

| Client | First request |
| --- | --- |
| [JavaScript](client.mjs) | Import `prow` in a server-side Node.js module |
| [Python 3.10+](python/) | `python3 python/prow.py markets grvt BTC` |
| [Hosted MCP](mcp/) | `node mcp/check.mjs` |
| [Agent skill](skills/prow-bots/SKILL.md) | Give an agent a read-only market lookup |
| [Other languages](REFERENCE.md) | Use the OpenAPI schemas and the `x-api-key` header |

### Read a quote in JavaScript

Save this as `quote.mjs` in the repository root and run `node quote.mjs`.

```js
import { prow } from './client.mjs';

const client = prow(process.env.PROW_API_KEY);
const { market, as_of } = await client.market('hyperliquid', 'BTC');

console.log({
  symbol: market.market,
  price: market.price,
  quote: market.quote_asset,
  hourlyFundingPct: market.funding_hourly_pct,
  observedAt: as_of,
});
```

### Compare markets from the terminal

[![Venues on Prow — Hyperliquid, Aster, Lighter, Phoenix, GMTrade, GRVT, Polymarket and predict.fun](assets/venues.png)](https://prowdex.com/venues)

```bash
node prow.mjs market aster ETH
node prow.mjs market lighter SOL
node prow.mjs markets phoenix SOL
node prow.mjs markets gmtrade SOL swap
node prow.mjs markets grvt BTC perp
node prow.mjs predictions bitcoin
```

The first two calls return individual quotes. The next three search venue catalogs. The last searches prediction events across Polymarket, predict.fun and Hyperliquid where available. See the [request guide](REFERENCE.md) for filters, permissions and pagination.

## Prepare a bot for review

Run any example locally. The JSON files describe requests to Prow and use illustrative settings.

| Workflow | Offline command |
| --- | --- |
| [Grid](examples/grid/) | `node examples/bot.mjs grid` |
| [Spot grid](examples/grid/README.md#spot-grid) | `node examples/bot.mjs grid demo spot` |
| [DCA](examples/dca/) | `node examples/bot.mjs dca` |
| [Spot DCA](examples/dca/README.md#spot-dca) | `node examples/bot.mjs dca demo spot` |
| [QFL entry](examples/dca/README.md#qfl-entry) | `node examples/bot.mjs dca demo qfl` |
| [Ladder](examples/ladder/) | `node examples/bot.mjs ladder` |
| [Arbitrage](examples/arbitrage/) | `node examples/bot.mjs arbitrage` |
| [Funding](examples/funding/) | `node examples/bot.mjs funding` |
| [Spot hedge](examples/hedge/) | `node examples/bot.mjs hedge` |

For a current setup, try `node prow.mjs ready hyperliquid BTC` with read access. For custom drafts, follow the [validation and review walkthrough](examples/).

> [!IMPORTANT]
> A key with `bots:control` can affect running bots. A stop request can close positions or sell inventory. Read the [control guide](examples/README.md#inspect-one-existing-bot) before enabling this permission. Keep account data and review links private.

## Run the offline tests

```bash
npm test
python3 -B -m unittest discover -s python
```

Both suites use simulated HTTP responses. For more examples, see the [Prow API cookbook](https://prowdex.com/docs/api/cookbook-build) and [hosted tool reference](https://prowdex.com/docs/api/tools).

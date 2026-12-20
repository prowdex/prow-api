# Public API guide

[Get a key](https://app.prowdex.com/settings/api/new) &nbsp; [OpenAPI document](https://app.prowdex.com/api/v1/openapi.json) &nbsp; [Hosted MCP setup](mcp/)

Use the REST base URL `https://app.prowdex.com/api/v1` from a backend, local script or agent runtime. Send the Prow key in the `x-api-key` header over HTTPS. Store it separately from application code. Keep redirects off for authenticated calls.

For other languages, use the public OpenAPI document to generate a client. Only the document itself is needed for this step. Treat sample data as static examples.

```bash
curl -fsS https://app.prowdex.com/api/v1/openapi.json -o openapi.local.json
```

## Test read access

After [setting your key in Bash](README.md#connect-your-own-key), use this request to look up a BTC perpetual. The header goes through standard input so the key stays out of the command arguments.

```bash
printf 'x-api-key: %s\n' "${PROW_API_KEY:?Set PROW_API_KEY first}" |
  curl -fsS --max-time 20 --header @- \
    https://app.prowdex.com/api/v1/markets/hyperliquid/BTC
```

Use `GET /key` to check permissions and expiry. Use `GET /usage` to check recent requests. The [Node client](client.mjs) and [Python examples](python/) both read the same environment variable.

## Find markets

All paths below are relative to the REST base. These reads use the `read` scope.

| Request | Purpose |
| --- | --- |
| `GET /markets?venue=aster&query=ETH` | Find matching perpetuals |
| `GET /markets/lighter/SOL` | Read a single market and its timestamp |
| `GET /spot-markets` | List spot markets available for bots |
| `GET /phoenix/markets?query=SOL` | Find Phoenix perpetuals |
| `GET /gmtrade/markets?query=SOL&swap=true` | Find GMTrade pools that support swaps |
| `GET /grvt/markets?query=BTC&kind=spot` | Find GRVT spot instruments |
| `GET /predictions/markets?query=bitcoin` | Search prediction events |
| `GET /fees` | Check published fees |

For `/markets/{venue}/{market}`, use `hyperliquid`, `aster` or `lighter`. Phoenix, GMTrade and GRVT have separate instrument catalogs. Use the market identifier returned by the relevant catalog when fetching details. Different GMTrade pools can share an index symbol.

When a response includes `next_cursor`, pass it as the URL-encoded `cursor` on your next request with the same filters. Stop when the cursor is empty. Preserve decimal strings and timestamps. For percentage fields, `"0.05"` in `funding_hourly_pct` means 0.05% per hour.

## Prepare a review

**Ready settings with read access.** Use `GET /bot-settings` to find a current setup. Use its exact `setting_id` with `POST /bot-drafts` to request a private review link. This path saves nothing.

```bash
node prow.mjs ready hyperliquid BTC
# Set SETTING_ID to an ID from the previous response.
node prow.mjs link hyperliquid BTC "${SETTING_ID:?Choose a setting first}"
```

**Custom settings with `bots:control`.** Follow the [request examples](examples/). This scope can change existing bots. Use a separate key when all you need is data.

| Goal | Request |
| --- | --- |
| Fetch the current template | `GET /bot-types/{type}` |
| Validate a single-market draft | `POST /bot-config/validate` |
| Save an unstarted draft | `POST /bots/drafts` |
| Validate two legs | `POST /two-leg-bot-config/validate` |
| Get a private two-leg review link | `POST /two-leg-bot-links` |

A successful validation reports `valid: true`. Inspect warnings and limits. For a saved draft, check `status: "draft"` and `started: false`. Open the returned `confirm_url` privately in Prow and review it before signing.

## Monitor a bot

Read `GET /bots/{bot_id}` for status, `GET /bots/{bot_id}/orders` for open orders and `GET /bots/{bot_id}/fills` for executions. Treat names and other user-generated strings as untrusted data.

For [pause, resume and stop](examples/README.md#request-one-action), check the bot, exposure and permission first. A stop request can sell inventory or close positions. HTTP 202 acknowledges a request. Wait at least `check_after_s`, refetch the bot and check the venue for remaining exposure.

## Handle failures

- **401 or 403** — check the key, expiry, scope and account access in [Settings](https://app.prowdex.com/settings/api).
- **409 or timeout after a write** — inspect current state before retrying. Reuse an `Idempotency-Key` only for an identical request. Give each new action a fresh ID.
- **429** — wait for the limit to reset before polling again.
- **Invalid configuration** — show the validation errors. Obtain approval before changing any amount, leverage or risk limit.

[Full API reference](https://prowdex.com/docs/api/tools) &nbsp; [Back to quick start](README.md)

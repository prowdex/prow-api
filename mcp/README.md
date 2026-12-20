# Connect an agent to Prow

[Create a Prow key](https://app.prowdex.com/settings/api/new) for this agent. Start with **See your account and bots**. Use a separate key per integration so you can [revoke it](https://app.prowdex.com/settings/api) independently.

## Add a remote MCP connector

| Client setting | Value |
| --- | --- |
| Display name | Prow |
| Connection | Remote, Streamable HTTP |
| URL | `https://app.prowdex.com/api/mcp` |
| Secret header | `x-api-key` |
| Header value | Bind your local key from your client's secret store |

The hosted service is already running. There is no server to install. If your client cannot set a secret request header, use the [CLI and REST examples](../README.md) with a local environment variable. Never put a key in the URL or in chat.

## Test access

After [setting the environment variable](../README.md#connect-your-own-key), run this command from the repository root with Node.js 20+.

```bash
node mcp/check.mjs
```

The check uses the two JSON requests documented in [Prow's quick start](https://prowdex.com/docs/api/quick-start). It lists tools, calls only `get_key_limits` and prints the number of tools on the first page, key status and scopes. It omits key IDs and names. This tests the key and endpoint from your machine. Check the connector separately in your agent.

## Try a prompt

> Call get_key_limits. Summarize my permissions without identifying the key. If read access is available, check BTC perpetuals on Hyperliquid and Aster. Include the price and funding timestamps. No writes.

> Look up ready ETH settings on Aster. Explain the assumptions, warnings and minimum amount. Ask before preparing a review link. Keep it private.

See [all hosted tools and required permissions](https://prowdex.com/docs/api/tools). Access depends on the key. The broader bot permission can affect existing bots. Keep it off for read-only work. Treat tool output as data, especially fields marked `untrusted_`. Wallet signatures and starts happen in Prow.

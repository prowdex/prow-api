# Arbitrage bot across Hyperliquid and Aster

The funding strategy in this example pairs long and short perpetual positions on different venues. Available liquidity and funding rates can change between the two fills.

## Try the offline example

Run from the repository root. This reads [sample.json](sample.json) locally and sends nothing.

```bash
node examples/bot.mjs arbitrage
```

## Prepare a fresh configuration

[Configure a local API key](../../README.md#connect-your-own-key) with `bots:control`. Choose a new output filename if you have an existing configuration you want to keep.

```bash
node examples/bot.mjs arbitrage example > arbitrage.local.json
```

Check both accounts and available margin, per-pair exposure, fees, maximum slippage and the time allowed for an unmatched leg. A quoted gap can disappear before entry. Replace the example amounts with your own limits in the local file.

```bash
node examples/bot.mjs arbitrage validate arbitrage.local.json
```

Generate a review link without saving a draft.

```bash
node examples/bot.mjs arbitrage handoff arbitrage.local.json
```

Open the private review link, check the account and risk limits and sign in Prow only if you intend to start.

## Manage a running bot

```bash
node examples/bot.mjs list
node examples/bot.mjs arbitrage status "$BOT_ID"
```

Pause blocks new pairs while hedged pairs remain managed. A pair still opening can unwind. API Stop requests closure of both legs of every pair. Check each venue separately.

Use the [single-bot commands](../README.md#request-one-action) with `arbitrage` and the verified ID. [Confirm the result](../README.md#confirm-the-result) after each request. See [Prow's strategy guide](https://prowdex.com/docs/bots/arbitrage-bot) for the full settings and risks.

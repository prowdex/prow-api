# Spot hedge with a Hyperliquid short

This example pairs an existing SOL holding with a SOL perpetual short. The sample identifies Hyperliquid spot SOL as USOL. An external balance must be checked by its owner.

## Try the offline example

Run from the repository root. This reads [sample.json](sample.json) locally and sends nothing.

```bash
node examples/bot.mjs hedge
```

## Prepare a fresh configuration

[Configure a local API key](../../README.md#connect-your-own-key) with `bots:control`. Choose a new output filename if you have an existing configuration you want to keep.

```bash
node examples/bot.mjs hedge example > hedge.local.json
```

Confirm that size is measured in coins, the selected spot source is correct and the short matches the intended quantity. Review margin, liquidation distance, funding and the protective guard. Replace the example amounts with your own limits in the local file.

```bash
node examples/bot.mjs hedge validate hedge.local.json
```

Generate a review link without saving a draft.

```bash
node examples/bot.mjs hedge handoff hedge.local.json
```

Open the private review link, check the account and risk limits and sign in Prow only if you intend to start.

## Manage a running bot

```bash
node examples/bot.mjs list
node examples/bot.mjs hedge status "$BOT_ID"
```

Check the open short and its guard after a pause. API Stop requests closure of the short. The underlying spot holding remains exposed to price changes.

Use the [single-bot commands](../README.md#request-one-action) with `hedge` and the verified ID. [Confirm the result](../README.md#confirm-the-result) after each request. See [Prow's strategy guide](https://prowdex.com/docs/bots/spot-hedge) for the full settings and risks.

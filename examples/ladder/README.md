# Ladder bot on Hyperliquid

A Ladder uses part of the allocation for its first entry and spreads the rest across price levels. A falling market can fill every additional buy in a long setup.

## Try the offline example

Run from the repository root. This reads [sample.json](sample.json) locally and sends nothing.

```bash
node examples/bot.mjs ladder
```

## Prepare a fresh configuration

[Configure a local API key](../../README.md#connect-your-own-key) with `bots:control`. Choose a new output filename if you have an existing configuration you want to keep.

```bash
node examples/bot.mjs ladder example hyperliquid BTC > ladder.local.json
```

The API template is called ladder. Its draft uses `type: "grid"` with a `combo` object. Review the first share, range, stop and breakeven behavior. Removing combo turns this into a different strategy. Replace the example amounts with your own limits in the local file.

```bash
node examples/bot.mjs ladder validate ladder.local.json
```

Only after approving the exact configuration, choose a unique request ID and save the unstarted draft.

```bash
node examples/bot.mjs ladder save ladder.local.json "$REQUEST_ID" --confirm-save
```

Open the private review link, check the account and risk limits and sign in Prow only if you intend to start.

## Manage a running bot

```bash
node examples/bot.mjs list
node examples/bot.mjs ladder status "$BOT_ID"
```

The list may report a Grid. Use Ladder status to verify the combo settings before any action. Pause can leave the position open. API Stop requests a market exit.

Use the [single-bot commands](../README.md#request-one-action) with `ladder` and the verified ID. [Confirm the result](../README.md#confirm-the-result) after each request. See [Prow's strategy guide](https://prowdex.com/docs/bots/combo-bot) for the full settings and risks.

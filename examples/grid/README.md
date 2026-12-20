# Grid bot on Hyperliquid

A neutral grid places orders on both sides of the market. The synthetic SOL example has ten levels between 90 and 110 and two protective thresholds. A trend can build exposure on one side.

## Try the offline example

Run from the repository root. This reads [sample.json](sample.json) locally and sends nothing.

```bash
node examples/bot.mjs grid
```

## Prepare a fresh configuration

[Configure a local API key](../../README.md#connect-your-own-key) with `bots:control`. Choose a new output filename if you have an existing configuration you want to keep.

```bash
node examples/bot.mjs grid example hyperliquid SOL neutral > grid.local.json
```

Check that the current price is inside the range, that both stop levels are appropriate and that each level meets the market minimum. Compare the expected spacing with fees. Replace the example amounts with your own limits in the local file.

```bash
node examples/bot.mjs grid validate grid.local.json
```

Only after approving the exact configuration, choose a unique request ID and save the unstarted draft.

```bash
node examples/bot.mjs grid save grid.local.json "$REQUEST_ID" --confirm-save
```

Open the private review link, check the account and risk limits and sign in Prow only if you intend to start.

## Spot grid

The [spot configuration](spot.json) buys inventory on Hyperliquid. Run the demo offline and copy the settings to a new local file.

```bash
node examples/bot.mjs grid demo spot
cp -n examples/grid/spot.json grid-spot.local.json
```

Verify the current spot pair identifier, replace the illustrative range, check the stop and size each level before validating. Keep `kind` set to `spot`, direction long and leverage 1. The demo output includes a report. Only the settings file goes to validation.

```bash
node examples/bot.mjs grid validate grid-spot.local.json
```

Use the save command above with `grid-spot.local.json` and a fresh request ID. Review and sign in Prow. Confirm the market kind in the status response. Stopping can sell the accumulated spot inventory.

## Manage a running bot

```bash
node examples/bot.mjs list
node examples/bot.mjs grid status "$BOT_ID"
```

Pause leaves a filled position and its protection in place. API Stop requests a reduce-only exit for this perpetual example. A spot grid would sell its inventory.

Use the [single-bot commands](../README.md#request-one-action) with `grid` and the verified ID. [Confirm the result](../README.md#confirm-the-result) after each request. See [Prow's strategy guide](https://prowdex.com/docs/bots/grid-bot) for the full settings and risks.

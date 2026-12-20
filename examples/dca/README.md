# DCA bot on Aster

This long ETH example uses a limit base order and up to three additional orders. The local sample sets the deal start to manual. A running bot can be waiting for its first deal with zero fills.

## Try the offline example

Run from the repository root. This reads [sample.json](sample.json) locally and sends nothing.

```bash
node examples/bot.mjs dca
```

## Prepare a fresh configuration

[Configure a local API key](../../README.md#connect-your-own-key) with `bots:control`. Choose a new output filename if you have an existing configuration you want to keep.

```bash
node examples/bot.mjs dca example aster ETH long > dca.local.json
```

Check base size, maximum extra orders, scaling, take profit and loss limits. Fresh templates can have a different start condition. Use the manual setting if each deal should wait for you. Replace the example amounts with your own limits in the local file.

```bash
node examples/bot.mjs dca validate dca.local.json
```

Only after approving the exact configuration, choose a unique request ID and save the unstarted draft.

```bash
node examples/bot.mjs dca save dca.local.json "$REQUEST_ID" --confirm-save
```

Open the private review link, check the account and risk limits and sign in Prow only if you intend to start.

## QFL entry

The [QFL sample](qfl.json) is a long DCA on Hyperliquid. It watches hourly candles for a base, a bounce and a break below the base. An active bot can wait without opening a deal. Run the local demo and copy the editable settings.

```bash
node examples/bot.mjs dca demo qfl
cp -n examples/dca/qfl.json qfl.local.json
```

Review the lookback, crack and bounce percentages, position budget and exit levels. Leave `draft.start.kind` set to `qfl`. Prow supplies the seed.

```bash
node examples/bot.mjs dca validate qfl.local.json
```

Use the save command above with `qfl.local.json` and a fresh request ID. Review and sign in Prow. Use `dca status` and confirm `start_condition` is `qfl` before managing the bot.

## Spot DCA

The [spot sample](spot.json) uses a Hyperliquid spot pair and a manual start. Copy the file for editing.

```bash
node examples/bot.mjs dca demo spot
cp -n examples/dca/spot.json dca-spot.local.json
```

Verify the current spot pair identifier, available quote balance and the cost of all safety orders. Keep `kind` set to `spot`, direction long and leverage 1.

```bash
node examples/bot.mjs dca validate dca-spot.local.json
```

Save with `dca-spot.local.json` and a fresh request ID, then review and sign in Prow. Check the spot market kind before sending a command. Stopping can sell inventory.

## Manage a running bot

```bash
node examples/bot.mjs list
node examples/bot.mjs dca status "$BOT_ID"
```

Use Start deal in Prow for a manual deal. Pause leaves any open position exposed. API Stop requests closure immediately, even when the strategy was waiting for take profit.

Use the [single-bot commands](../README.md#request-one-action) with `dca` and the verified ID. [Confirm the result](../README.md#confirm-the-result) after each request. See [Prow's strategy guide](https://prowdex.com/docs/bots/dca-bot) for the full settings and risks.

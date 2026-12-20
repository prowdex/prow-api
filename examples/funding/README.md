# Funding bot on Hyperliquid

The bot pairs spot holdings with short perpetual positions. The local steady-mode example restricts selection to three eligible symbols. Funding can turn negative and rising prices can strain short margin.

## Try the offline example

Run from the repository root. This reads [sample.json](sample.json) locally and sends nothing.

```bash
node examples/bot.mjs funding
```

## Prepare a fresh configuration

[Configure a local API key](../../README.md#connect-your-own-key) with `bots:control`. Choose a new output filename if you have an existing configuration you want to keep.

```bash
node examples/bot.mjs funding example > funding.local.json
```

Review the capital cap, coin list and current funding after fees. Supply at least three eligible symbols when using a coin list. Check which existing spot holdings are excluded. Replace the example amounts with your own limits in the local file.

```bash
node examples/bot.mjs funding validate funding.local.json
```

Generate a review link without saving a draft.

```bash
node examples/bot.mjs funding handoff funding.local.json
```

Open the private review link, check the account and risk limits and sign in Prow only if you intend to start.

## Manage a running bot

```bash
node examples/bot.mjs list
node examples/bot.mjs funding status "$BOT_ID"
```

Pause prevents new entries while existing positions stay managed. API Stop requests a market close on both sides of every pair. Check the remaining spot balance and shorts.

Use the [single-bot commands](../README.md#request-one-action) with `funding` and the verified ID. [Confirm the result](../README.md#confirm-the-result) after each request. See [Prow's strategy guide](https://prowdex.com/docs/bots/funding-bot) for the full settings and risks.

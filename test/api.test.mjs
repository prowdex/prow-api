import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prow } from '../skills/prow-bots/scripts/api.mjs';
import { base, key, queue, review } from './fixtures.mjs';

test('credentials are required and malformed inputs never reach transport', () => {
  const { send, calls } = queue();
  for (const bad of [undefined, null, '', '  ', 'key\r\nvalue', 'trailing ', 12]) {
    assert.throws(() => prow(bad, send), /PROW_API_KEY/);
  }
  assert.equal(calls.length, 0);
});

test('read commands use fixed HTTPS endpoints, encoded parameters and a key header', async () => {
  const http = queue({}, {}, {}, {}, {}, {}, {}, {});
  const api = prow(key, http.send);
  await api.fees();
  await api.types();
  await api.market('lighter', 'SOL');
  await api.market('hyperliquid', 'BTC');
  await api.ready('hyperliquid', 'xyz:ABC/USD');
  await api.opportunities('arbitrage');
  await api.opportunities('funding');
  await api.predictions('BTC & ETH? #1 / 東京');
  assert.deepEqual(
    http.calls.map((c) => c.url),
    [
      '/fees',
      '/bot-types',
      '/markets/lighter/SOL',
      '/markets/hyperliquid/BTC',
      '/bot-settings?venue=hyperliquid&market=xyz%3AABC%2FUSD',
      '/arbitrage-opportunities?limit=5',
      '/funding-opportunities?limit=5',
      '/predictions/markets?limit=5&query=BTC+%26+ETH%3F+%231+%2F+%E6%9D%B1%E4%BA%AC',
    ].map((path) => base + path)
  );
  for (const c of http.calls) {
    assert.equal(c.method, 'GET');
    assert.equal(c.body, undefined);
    assert.equal(c.redirect, 'error');
    assert.ok(c.signal instanceof AbortSignal);
    assert.equal(c.headers.get('x-api-key'), key);
    assert.equal(c.headers.get('accept'), 'application/json');
    assert.equal(c.headers.has('authorization'), false);
    assert.equal(c.headers.has('idempotency-key'), false);
    assert.ok(!c.url.includes(key));
  }
});

test('key and bot summaries omit unrelated account details and private cursors', async () => {
  const bot = { type: 'dca', market: 'ETH', venue: 'aster', status: 'running', fills_count: 0 };
  const http = queue(
    {
      status: 'active',
      scopes: ['read'],
      account_id: 'hidden',
      orders_can_be_placed_by_this_key: false,
    },
    { data: [{ ...bot, name: 'untrusted text', account: 'hidden' }], next_cursor: 'hidden' }
  );
  const api = prow(key, http.send);
  assert.deepEqual(await api.key(), {
    status: 'active',
    scopes: ['read'],
    orders_can_be_placed_by_this_key: false,
  });
  assert.deepEqual(await api.bots(), { data: [bot], more: true });
  assert.deepEqual(http.paths(), ['GET /key', 'GET /bots']);
});

test('invalid venues, market segments and unsupported opportunities fail locally', async () => {
  const http = queue();
  const api = prow(key, http.send);
  const invalid = [
    '',
    '..',
    'a/../b',
    'a/./b',
    '/ETH',
    'SOL//USDC',
    'a?url=b',
    'ETH#x',
    'https://example.invalid/',
    'a%2fb',
    'abc\\def',
    'xyz:ABC/USD',
    'A'.repeat(21),
    null,
  ];
  for (const symbol of invalid) {
    assert.throws(() => api.market('aster', symbol), /market|symbol/i);
  }
  assert.throws(() => api.market('https://example.invalid', 'BTC'), /Hyperliquid or Aster/);
  assert.throws(() => api.predictions('q'.repeat(61)));
  await assert.rejects(api.predictions(key), /PROW_API_KEY/);
  assert.throws(() => api.opportunities('fake'), /arbitrage or funding/);
  assert.throws(() => api.ready('lighter', 'BTC'), /market data/);
  for (const bad of ['a/../b', 'SOL//USDC', 'a?url=b', 'A'.repeat(31)]) {
    assert.throws(() => api.ready('aster', bad), /market|symbol/i);
  }
  assert.equal(http.calls.length, 0);
});

test('failed requests never echo credentials or raw response text and never retry', async () => {
  const privateText = 'private-server-message-' + key;
  for (const [response, expected] of [
    [new Error(privateText), /interrupted/],
    [new Response(privateText), /non-JSON/],
    [{ nested: { note: privateText } }, /sensitive/],
    [[], /sensitive/],
    ...[301, 401, 403, 409, 429, 500].map((status) => [
      new Response(privateText, { status }),
      new RegExp('HTTP ' + status),
    ]),
  ]) {
    const http = queue(response);
    await assert.rejects(prow(key, http.send).fees(), (error) => {
      assert.match(error.message, expected);
      assert.ok(!error.message.includes(key));
      assert.ok(!error.message.includes('private-server-message'));
      return true;
    });
    assert.deepEqual(http.paths(), ['GET /fees']);
  }
});

test('a ready setting opens a review link without a save or write scope', async () => {
  const setting_id = 'grid-long~mid';
  const http = queue(
    { data: [{ setting_id }] },
    { created: false, confirm_url: review, extra: 'private' }
  );
  const api = prow(key, http.send);
  const ready = await api.ready('hyperliquid', 'BTC');
  const result = await api.link('hyperliquid', 'BTC', ready.data[0].setting_id, '150');
  assert.deepEqual(result, { created: false, started: false, confirm_url: review });
  assert.deepEqual(http.paths(), [
    'GET /bot-settings?venue=hyperliquid&market=BTC',
    'POST /bot-drafts',
  ]);
  assert.deepEqual(http.calls[1].body, {
    venue: 'hyperliquid',
    market: 'BTC',
    setting_id,
    amount_usd: 150,
  });
  assert.equal(http.calls[1].headers.has('idempotency-key'), false);
});

test('ready links reject out-of-range amounts or fabricated setting formats locally', async () => {
  const http = queue();
  const api = prow(key, http.send);
  for (const amount of ['0', '01', '-1', '1.25', '1e3', '1000001']) {
    await assert.rejects(api.link('aster', 'ETH', 'grid-long~mid', amount), /whole USD/);
  }
  await assert.rejects(api.link('aster', 'ETH', 'bad/id'), /setting_id/);
  assert.equal(http.calls.length, 0);
});

test('review URLs must point to the fixed Prow origin and exact review path', async () => {
  for (const confirm_url of [
    undefined,
    '/bots/new',
    'http://app.prowdex.com/bots/new',
    'https://app.prowdex.com.example.invalid/bots/new',
    'https://example.invalid@app.prowdex.com/bots/new',
    'https://app.prowdex.com:444/bots/new',
    'https://app.prowdex.com/bots/new/other',
    review + '#fragment',
  ]) {
    const http = queue({ created: false, confirm_url });
    await assert.rejects(
      prow(key, http.send).link('aster', 'ETH', 'grid-long~mid'),
      /review link|handoff/
    );
    assert.deepEqual(http.paths(), ['POST /bot-drafts']);
  }
  for (const flags of [{ created: true }, { created: false, started: true }]) {
    const http = queue({ ...flags, confirm_url: review });
    await assert.rejects(
      prow(key, http.send).link('aster', 'ETH', 'grid-long~mid'),
      /ready link|handoff/
    );
  }
});

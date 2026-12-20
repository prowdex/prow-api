import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spec, prow } from '../skills/prow-bots/scripts/api.mjs';
import { run } from '../skills/prow-bots/scripts/cli.mjs';
import { base, key, queue } from './fixtures.mjs';

// Keep CI offline. The "spec" command itself fetches the published schema.
const market = { venue: 'hyperliquid', market: 'BTC', price: '12.34' };
const contract = {
  openapi: '3.1.0',
  servers: [{ url: 'https://unused.invalid/' }],
  paths: {
    '/markets/{venue}/{market}': {
      get: {
        responses: {
          200: {
            content: {
              'application/json': { example: { market: { ...market, untrusted_name: key } } },
            },
          },
        },
      },
    },
    '/bots/drafts': { parameters: [], get: {}, post: {} },
  },
};

test('spec only reads the fixed public document, even with a configured key', async () => {
  for (const credential of [undefined, key]) {
    const http = queue(contract);
    const result = await run(['spec'], credential, http.send);
    assert.deepEqual(result, {
      source: base + '/openapi.json',
      openapi: '3.1.0',
      paths: 2,
      operations: 3,
      example: { live: false, ...market },
    });
    assert.deepEqual(http.paths(), ['GET /openapi.json']);
    const [request] = http.calls;
    assert.equal(request.url, result.source);
    assert.equal(request.redirect, 'error');
    assert.deepEqual(Object.fromEntries(request.headers), { accept: 'application/json' });
    assert.ok(request.signal instanceof AbortSignal);
  }
});

test('spec ignores external references and rejects invalid responses without echoing them', async () => {
  for (const reply of [
    Response.redirect('https://unused.invalid'),
    new Response(key, { status: 500 }),
    new Response(key),
    { openapi: '3.1.0', paths: { route: { $ref: 'https://unused.invalid/' } } },
    { error: key },
  ]) {
    const http = queue(reply);
    await assert.rejects(spec(http.send), (error) => !error.message.includes(key));
    assert.equal(http.calls.length, 1);
  }
});

test('catalog reads use venue-specific filters, a five-result limit and the Prow key', async () => {
  for (const [args, path] of [
    [['phoenix'], '/phoenix/markets?limit=5'],
    [['phoenix', 'SOL'], '/phoenix/markets?limit=5&query=SOL'],
    [['grvt', 'BTC'], '/grvt/markets?limit=5&query=BTC'],
    [['grvt', 'BTC', 'spot'], '/grvt/markets?limit=5&query=BTC&kind=spot'],
    [['grvt', 'ETH', 'perp'], '/grvt/markets?limit=5&query=ETH&kind=perp'],
    [['gmtrade', 'SOL', 'swap'], '/gmtrade/markets?limit=5&query=SOL&swap=true'],
    [['gmtrade', 'BTC', 'perp-only'], '/gmtrade/markets?limit=5&query=BTC&swap=false'],
  ]) {
    const page = { venue: args[0], data: [] };
    const http = queue(page);
    assert.deepEqual(await run(['markets', ...args], key, http.send), page);
    assert.deepEqual(http.paths(), ['GET ' + path]);
    const [request] = http.calls;
    assert.equal(request.url, base + path);
    assert.equal(request.redirect, 'error');
    assert.equal(request.headers.get('x-api-key'), key);
    assert.equal(request.body, undefined);
  }
});

test('bad catalog queries, secrets and extra spec arguments fail before a request', async () => {
  const http = queue();
  for (const args of [
    ['spec', 'https://unused.invalid'],
    ['markets'],
    ['markets', 'aster'],
    ['markets', 'grvt', '../BTC'],
    ['markets', 'gmtrade', 'ETH&limit=1'],
    ['markets', 'grvt', 'A'.repeat(25)],
    ['markets', 'grvt', key],
    ['markets', 'phoenix', 'SOL', 'spot'],
    ['markets', 'grvt', 'BTC', 'swap'],
    ['markets', 'gmtrade', 'SOL', 'spot'],
  ]) {
    await assert.rejects(run(args, key, http.send));
  }
  assert.throws(() => prow(key, http.send).markets('grvt', ['BTC']));
  await assert.rejects(run(['markets', 'grvt'], '', http.send), /PROW_API_KEY/);
  assert.equal(http.calls.length, 0);
});

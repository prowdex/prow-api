import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prow } from '../skills/prow-bots/scripts/api.mjs';
import { base, control, draft, grid, key, queue, review, valid } from './fixtures.mjs';

const requestId = 'example-draft_003';
const validate = 'POST /bot-config/validate';
const paired = {
  arbitrage: { strategies: ['funding'], capitalUsd: 500, pairUsd: 100, coins: ['SOL'] },
  funding: { mode: 'steady', capitalUsd: 500, coins: ['BTC', 'ETH', 'SOL'] },
  hedge: { coin: 'SOL', size: 1, spot: { source: 'hl_spot', token: 'USOL' } },
};

test('custom examples use the requested market, strategy and supported direction', async () => {
  for (const [type, direction] of [
    ['grid', 'neutral'],
    ['dca', 'short'],
    ['ladder', undefined],
  ]) {
    const example = type === 'ladder'
      ? { ...grid.draft, combo: { firstShare: 0.5, trailStop: true } }
      : { type, investment: 150 };
    const http = queue({ type, example, untrusted_name: 'omit' });
    const result = await prow(key, http.send).example(type, 'aster', 'SOL', direction);
    assert.deepEqual(result, { venue: 'aster', market: 'SOL', draft: example });
    const query = direction ? '&direction=' + direction : '';
    assert.deepEqual(http.paths(), ['GET /bot-types/' + type + '?venue=aster&market=SOL' + query]);
  }
});

test('a Ladder requires a Grid payload with combo settings, distinct from a regular Grid', async () => {
  for (const [type, example] of [
    ['ladder', grid.draft],
    ['ladder', { ...grid.draft, type: 'ladder' }],
    ['ladder', { ...grid.draft, combo: [] }],
    ['grid', { ...grid.draft, combo: { firstShare: 0.5 } }],
  ]) {
    const http = queue({ type, example });
    await assert.rejects(prow(key, http.send).example(type, 'hyperliquid', 'SOL'), /No example/);
  }
});

test('unsupported templates or mismatched example responses cannot become drafts', async () => {
  const http = queue({ type: 'dca', example: { type: 'dca' } });
  const api = prow(key, http.send);
  for (const args of [
    ['unavailable'],
    ['grid', 'lighter', 'BTC'],
    ['funding', 'aster', 'SOL'],
    ['ladder', 'aster', 'SOL', 'long'],
    ['dca', 'aster', 'SOL', 'neutral'],
  ])
    await assert.rejects(api.example(...args));
  assert.equal(http.calls.length, 0);
  await assert.rejects(api.example('grid', 'aster', 'SOL'), /No example/);
  assert.equal(http.calls.length, 1);
});

test('validation only returns review fields and does not check scope or save anything', async () => {
  const limits = { max_investment_usd: '150', max_leverage: 1 };
  const http = queue({
    ...valid,
    limits_you_sign_in_prow: limits,
    account_id: 'omit',
    params: { omit: true },
  });
  const report = await prow(key, http.send).prepare(grid);
  assert.deepEqual(report, {
    ...valid,
    limits_you_sign_in_prow: limits,
    created: false,
    started: false,
  });
  assert.deepEqual(http.paths(), [validate]);
  assert.deepEqual(http.calls[0].body, grid);
});

test('invalid configurations, actions and request IDs make no HTTP calls', async () => {
  const http = queue();
  const api = prow(key, http.send);
  for (const input of [
    null,
    [],
    {},
    { ...grid, draft: null },
    { ...grid, draft: [] },
    { ...grid, draft: { type: 'funding' } },
    { ...grid, venue: 'lighter' },
    { ...grid, market: '../key' },
    { ...grid, started: true },
    { ...grid, confirm_url: review },
    { type: 'funding', draft: paired.funding, market: 'SOL' },
  ])
    await assert.rejects(api.prepare(input));
  for (const id of [undefined, '1234567', 'x'.repeat(81), 'bad value', 'bad\nvalue', 'foo.bar.1']) {
    await assert.rejects(api.prepare(grid, 'save', id), /request ID/);
  }
  await assert.rejects(api.prepare(grid, 'start'), /save/);
  await assert.rejects(api.prepare(grid, 'handoff'), /save/);
  await assert.rejects(
    api.prepare({ type: 'hedge', draft: paired.hedge }, 'save', requestId),
    /handoff/
  );
  assert.equal(http.calls.length, 0);
});

test('failed validation or any reported error prevents follow-up requests', async () => {
  const failure = { code: 'low', field: 'investment', message: 'Below minimum' };
  for (const report of [
    { ...valid, valid: false },
    { ...valid, errors: [failure] },
  ]) {
    const http = queue(report);
    const result = await prow(key, http.send).prepare(grid, 'save', requestId);
    assert.deepEqual(result, { ...report, valid: false, created: false, started: false });
    assert.deepEqual(http.paths(), [validate]);
  }
});

test('validation must explicitly confirm success and return an empty array of errors', async () => {
  for (const bad of [{ valid: true }, { valid: true, errors: {} }, { valid: 'true', errors: [] }]) {
    const http = queue(bad, control, draft);
    const result = await prow(key, http.send).prepare(grid, 'save', requestId);
    assert.deepEqual(http.paths(), [validate]);
    assert.equal(result.valid, false);
    assert.equal(result.created, false);
  }
});

test('credential fields and the active API key cannot enter settings payloads', async () => {
  const http = queue();
  const api = prow(key, http.send);
  for (const field of ['api_key', 'privateKey', 'secret', 'token', 'seed-phrase', 'authorization']) {
    const input = { ...grid, draft: { ...grid.draft, nested: [{ [field]: 'placeholder' }] } };
    await assert.rejects(api.prepare(input), /credential/i);
  }
  await assert.rejects(api.prepare({ ...grid, draft: { ...grid.draft, label: key } }), /PROW_API_KEY/);
  assert.equal(http.calls.length, 0);
});

test('a save needs an active key and an exact bots:control permission in a list', async () => {
  for (const access of [
    { ...control, status: 'revoked' },
    { status: 'active' },
    { status: 'active', scopes: ['read'] },
    { status: 'active', scopes: ['bots:control:other'] },
    { status: 'active', scopes: 'not-bots:control' },
  ]) {
    const http = queue(valid, access, draft);
    await assert.rejects(
      prow(key, http.send).prepare(grid, 'save', requestId),
      /bots:control|permission|scope/
    );
    assert.deepEqual(http.paths(), [validate, 'GET /key']);
  }
});

test('save validates the same input first and attaches idempotency only to the final write', async () => {
  const input = structuredClone(grid);
  const http = queue(valid, control, { ...draft, untrusted_name: 'omit', account_id: 'omit' });
  const result = await prow(key, http.send).prepare(input, 'save', requestId);
  assert.deepEqual(input, grid);
  assert.deepEqual(http.paths(), [validate, 'GET /key', 'POST /bots/drafts']);
  assert.deepEqual(
    http.calls.map((c) => c.body),
    [grid, undefined, grid]
  );
  assert.deepEqual(
    http.calls.map((c) => c.headers.get('idempotency-key')),
    [null, null, requestId]
  );
  for (const c of http.calls) {
    assert.ok(c.url.startsWith(base + '/'));
    assert.equal(c.headers.get('x-api-key'), key);
    assert.equal(c.redirect, 'error');
    if (c.method === 'POST') assert.equal(c.headers.get('content-type'), 'application/json');
  }
  assert.equal(result.status, 'draft');
  assert.equal(result.created, true);
  assert.equal(result.started, false);
  assert.equal(result.confirm_url, review);
  assert.deepEqual(result.validation, valid);
  assert.ok(!JSON.stringify(result).includes('omit'));
});

test('a timed-out save is never retried automatically', async () => {
  const http = queue(valid, control, new Error('test interrupted'));
  await assert.rejects(prow(key, http.send).prepare(grid, 'save', requestId), /inspect drafts/);
  assert.deepEqual(http.paths(), [validate, 'GET /key', 'POST /bots/drafts']);
});

test('unexpected save results cannot be presented as unstarted drafts', async () => {
  for (const change of [
    { status: 'running' },
    { created: 'yes' },
    { started: true },
    { started: 'true' },
    { valid: false },
    { errors: [{}] },
    { confirm_url: '/bots/new' },
  ]) {
    const http = queue(valid, control, { ...draft, ...change });
    await assert.rejects(prow(key, http.send).prepare(grid, 'save', requestId));
    assert.deepEqual(http.paths(), [validate, 'GET /key', 'POST /bots/drafts']);
  }
});

for (const [type, example] of Object.entries(paired)) {
  test(type + ' uses a dedicated validation and link flow with no saved draft', async () => {
    const confirm_url = 'https://app.prowdex.com/bots/new?type=' + type;
    const http = queue(
      { type, example },
      { ...valid, type },
      { ...valid, type, created: false, started: false, confirm_url }
    );
    const api = prow(key, http.send);
    const input = await api.example(type);
    assert.deepEqual(input, { type, draft: example });
    const result = await api.prepare(input, 'handoff');
    assert.deepEqual(http.paths(), [
      'GET /bot-types/' + type,
      'POST /two-leg-bot-config/validate',
      'POST /two-leg-bot-links',
    ]);
    assert.deepEqual(
      http.calls.map((c) => c.body),
      [undefined, input, input]
    );
    assert.ok(http.calls.every((c) => !c.headers.has('idempotency-key')));
    assert.equal(result.created, false);
    assert.equal(result.started, false);
    assert.equal(result.confirm_url, confirm_url);
  });
}

test('a two-leg handoff never claims success when validation or link creation fails', async () => {
  const input = { type: 'funding', draft: paired.funding };
  const invalid = queue({ ...valid, valid: false });
  const result = await prow(key, invalid.send).prepare(input, 'handoff');
  assert.equal(result.valid, false);
  assert.deepEqual(invalid.paths(), ['POST /two-leg-bot-config/validate']);
  for (const change of [
    { created: true },
    { valid: false },
    { started: true },
    { type: 'arbitrage' },
    { confirm_url: 'https://example.invalid/bots/new' },
  ]) {
    const http = queue(valid, {
      ...valid,
      type: 'funding',
      created: false,
      started: false,
      confirm_url: review,
      ...change,
    });
    await assert.rejects(prow(key, http.send).prepare(input, 'handoff'));
    assert.deepEqual(http.paths(), ['POST /two-leg-bot-config/validate', 'POST /two-leg-bot-links']);
  }
});

test('editing the caller settings in flight cannot alter a validated save', async () => {
  const input = structuredClone(grid);
  const http = queue(valid, control, draft);
  const saved = prow(key, http.send).prepare(input, 'save', requestId);
  input.draft.leverage = 10;
  await saved;
  assert.deepEqual(http.calls[2].body, grid);
});

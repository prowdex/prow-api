import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { runExample } from '../examples/bot.mjs';
import { base, control, draft, key, queue, valid } from './fixtures.mjs';

const id = 'bbbb0000-0000-4000-8000-000000000002';
const other = 'cccc0000-0000-4000-8000-000000000003';
const commandId = 'example-command-0001';
const path = '/bots/' + id;
const getBot = 'GET ' + path;
const actions = {
  pause: '--confirm-pause',
  resume: '--confirm-resume',
  stop: '--confirm-stop-and-close',
};
const types = ['grid', 'dca', 'ladder', 'arbitrage', 'funding', 'hedge'];
const file = (type) => fileURLToPath(new URL('../examples/' + type + '/sample.json', import.meta.url));
const run = (http, ...argv) => runExample(argv, { key, send: http.send });

function bot(strategy, overrides = {}) {
  const type = strategy === 'ladder' ? 'grid' : strategy;
  const settings = strategy === 'ladder' ? { type, combo: { firstShare: 0.5 } } : { type };
  return {
    bot: {
      id,
      type,
      settings,
      status: 'running',
      resumable_by_this_key: false,
      queued_since: null,
      untrusted_name: 'omit this text',
      ...overrides,
    },
  };
}

function ack(action, overrides = {}, status = 202) {
  return Response.json(
    {
      requested: true,
      check_after_s: 5,
      confirm_with: 'get_bot',
      replayed: false,
      bot_id: id,
      status: action + '_requested',
      ...overrides,
    },
    { status }
  );
}

test('spot and QFL variants stay offline and round trip their exact public input', async () => {
  for (const [type, variant] of [['grid', 'spot'], ['dca', 'spot'], ['dca', 'qfl']]) {
    const http = queue(valid);
    const demo = await run(http, type, 'demo', variant);
    assert.equal(http.calls.length, 0);
    assert.equal(demo.started, false);
    assert.equal(demo.input.draft.type, type);
    assert.equal(demo.input.draft.direction, 'long');
    assert.equal(demo.input.venue, 'hyperliquid');
    if (variant === 'qfl') assert.equal(demo.input.draft.start.kind, 'qfl');
    else {
      assert.equal(demo.input.kind, 'spot');
      assert.equal(demo.input.draft.leverage, 1);
    }
    const input = fileURLToPath(new URL('../examples/' + type + '/' + variant + '.json', import.meta.url));
    const result = await run(http, type, 'validate', input);
    assert.equal(result.valid, true);
    assert.deepEqual(http.calls[0].body, demo.input);
    assert.deepEqual(http.paths(), ['POST /bot-config/validate']);
  }
});

test('QFL status uses DCA and shows the start condition without exposing account settings', async () => {
  const settings = { start: { kind: 'qfl' } };
  const status = await run(queue(bot('dca', { settings })), 'dca', 'status', id);
  assert.equal(status.strategy, 'dca');
  assert.equal(status.start_condition, 'qfl');
  assert.equal(status.settings, undefined);
});

test('demo accepts only the documented local files', async () => {
  const http = queue();
  for (const args of [['grid', 'qfl'], ['dca', '../grid'], ['ladder', 'spot'], ['dca', 'spot', 'extra']]) {
    await assert.rejects(run(http, args[0], 'demo', ...args.slice(1)), /Unknown offline example/);
  }
  assert.equal(http.calls.length, 0);
});

for (const type of types) {
  test(type + ' defaults to a local sample, then fetches and validates only when asked', async () => {
    const offline = queue();
    const demo = await run(offline, type);
    assert.deepEqual(demo, await run(offline, type, 'demo'));
    assert.equal(demo.validated, false);
    assert.equal(demo.created, false);
    assert.equal(demo.started, false);
    assert.equal(offline.calls.length, 0);
    const { venue, market, draft: sample } = demo.input;
    const http = queue({ type, example: sample }, valid);
    const input = await run(http, type, 'example', ...(venue ? [venue, market] : []));
    assert.deepEqual(input.draft, sample);
    const result = await run(http, type, 'validate', file(type));
    assert.equal(result.valid, true);
    assert.equal(result.created, false);
    assert.equal(result.started, false);
    assert.equal(http.calls.length, 2);
    assert.equal(
      http.calls[1].url,
      base + (venue ? '/bot-config/validate' : '/two-leg-bot-config/validate')
    );
    assert.deepEqual(http.calls[1].body, demo.input);
  });

  test(type + ' management checks key, bot and state before one confirmed action', async () => {
    for (const [action, flag] of Object.entries(actions)) {
      const current = action === 'resume' ? { status: 'paused', resumable_by_this_key: true } : {};
      const http = queue(control, bot(type, current), ack(action));
      const result = await run(http, type, action, id, commandId, flag);
      assert.deepEqual(http.paths(), ['GET /key', getBot, 'POST ' + path + '/' + action]);
      assert.equal(result.confirmed, false);
      assert.equal(result.status, action + '_requested');
      assert.equal(result.check_after_s, 5);
      assert.equal(result.bot_id, id);
      assert.ok(!JSON.stringify(result).includes('omit this text'));
      for (const c of http.calls) {
        assert.ok(c.url.startsWith(base + '/'));
        assert.equal(c.headers.get('x-api-key'), key);
        assert.equal(c.headers.get('idempotency-key'), c.method === 'POST' ? commandId : null);
        assert.equal(c.redirect, 'error');
        assert.equal(c.body, undefined);
      }
    }
  });
}

test('list and status are read-only and hide bot names and private cursor values', async () => {
  const item = bot('ladder');
  const http = queue({ data: [item.bot], next_cursor: 'private' }, item);
  const list = await run(http, 'list');
  assert.equal(list.more, true);
  assert.equal(list.data[0].id, id);
  const details = await run(http, 'ladder', 'status', id);
  assert.equal(details.strategy, 'ladder');
  assert.doesNotMatch(JSON.stringify({ list, details }), /private|untrusted_name|omit this text/);
  assert.deepEqual(http.paths(), ['GET /bots?status=running&limit=20', getBot]);
});

test('rejects invalid arguments, wrong file types and missing confirmations before any request', async () => {
  const http = queue();
  for (const args of [
    ['../grid'],
    ['unknown', 'demo'],
    ['grid', 'start', id],
    ['grid', 'stop-all'],
    ['grid', 'pause', id, commandId],
    ['grid', 'resume', id, commandId, actions.pause],
    ['grid', 'stop', id, commandId, '--confirm-stop'],
    ['grid', 'stop', id, 'bad', actions.stop],
    ['grid', 'pause', '../key', commandId, actions.pause],
    ['grid', 'status', id.toUpperCase()],
    ['grid', 'pause', id, key, actions.pause],
    ['grid', 'save', file('grid'), commandId],
    ['grid', 'validate', file('ladder')],
    ['ladder', 'validate', file('grid')],
    ['funding', 'handoff', file('hedge')],
    ['hedge', 'save', file('hedge'), commandId, '--confirm-save'],
    ['grid', 'handoff', file('grid')],
    ['arbitrage', 'example', 'aster', 'SOL'],
  ])
    await assert.rejects(run(http, ...args));
  assert.equal(http.calls.length, 0);
});

test('single-market save and two-leg handoff produce separate, unstarted review links', async () => {
  const store = queue(valid, control, draft);
  const saved = await run(store, 'grid', 'save', file('grid'), commandId, '--confirm-save');
  assert.equal(saved.created, true);
  assert.equal(saved.started, false);
  assert.deepEqual(store.paths(), ['POST /bot-config/validate', 'GET /key', 'POST /bots/drafts']);
  assert.equal(store.calls[2].headers.get('idempotency-key'), commandId);
  const confirm_url = 'https://app.prowdex.com/bots/new?type=funding';
  const link = queue(valid, { ...valid, type: 'funding', confirm_url, created: false, started: false });
  const result = await run(link, 'funding', 'handoff', file('funding'));
  assert.equal(result.confirm_url, confirm_url);
  assert.equal(result.created, false);
  assert.deepEqual(link.paths(), ['POST /two-leg-bot-config/validate', 'POST /two-leg-bot-links']);
});

test('wrong scopes, mismatched IDs or strategies and ineligible states prevent all writes', async () => {
  for (const permissions of [
    { ...control, scopes: ['read'] },
    { ...control, status: 'revoked' },
  ]) {
    const http = queue(permissions);
    await assert.rejects(run(http, 'grid', 'stop', id, commandId, actions.stop), /bots:control/);
    assert.deepEqual(http.paths(), ['GET /key']);
  }
  for (const [type, action, state] of [
    ['grid', 'pause', bot('grid', { id: other })],
    ['ladder', 'stop', bot('grid')],
    ['grid', 'stop', bot('ladder')],
    ['grid', 'stop', bot('grid', { settings: null })],
    ['dca', 'pause', bot('dca', { status: 'paused' })],
    ['hedge', 'pause', bot('funding')],
    ['grid', 'resume', bot('grid', { status: 'paused', resumable_by_this_key: false })],
    ['grid', 'resume', bot('grid', { status: 'paused', resumable_by_this_key: 'true' })],
    ['funding', 'stop', bot('funding', { status: 'stopping' })],
    ['arbitrage', 'stop', bot('arbitrage', { queued_since: '2026-01-01T00:00:00Z' })],
  ]) {
    const http = queue(control, state);
    await assert.rejects(run(http, type, action, id, commandId, actions[action]));
    assert.deepEqual(http.paths(), ['GET /key', getBot]);
  }
});

test('failed or ambiguous controls do not retry, follow redirects or print private payloads', async () => {
  for (const reply of [
    new Error(key),
    new Response(key, { status: 409 }),
    new Response(key, { status: 429 }),
    new Response(key, { status: 302 }),
    ack('stop', {}, 200),
    ack('pause'),
    ack('stop', { bot_id: other }),
    ack('stop', { requested: false }),
    ack('stop', { message: key }),
  ]) {
    const http = queue(control, bot('grid'), reply);
    await assert.rejects(run(http, 'grid', 'stop', id, commandId, actions.stop), (err) => {
      assert.ok(!err.message.includes(key));
      return true;
    });
    assert.deepEqual(http.paths(), ['GET /key', getBot, 'POST ' + path + '/stop']);
  }
});

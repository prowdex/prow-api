import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from '../skills/prow-bots/scripts/cli.mjs';
import { control, draft, grid, key, queue, review, valid } from './fixtures.mjs';

const root = new URL('../', import.meta.url);
const cli = 'skills/prow-bots/scripts/cli.mjs';

// Exercise the real entry points in fresh processes. No environment or credentials
// are inherited. Install a replacement transport before loading the entry point.
function command(args, { entry = 'prow.mjs', credential = key, replies = [] } = {}) {
  const mock = `
    const replies = ${JSON.stringify(replies)};
    globalThis.fetch = async () => {
      if (!replies.length) throw new Error('Unexpected request');
      const [status, payload] = replies.shift();
      return Response.json(payload, {status});
    };
  `;
  const preload = 'data:text/javascript;base64,' + Buffer.from(mock).toString('base64');
  const child = spawnSync(process.execPath, ['--import', preload, entry, ...args], {
    cwd: root,
    env: credential ? { PROW_API_KEY: credential } : {},
    encoding: 'utf8',
    timeout: 5000,
  });
  assert.ifError(child.error);
  assert.equal(child.signal, null);
  const output = child.stdout + child.stderr;
  assert.ok(!output.includes(key), 'CLI output contained the test credential');
  return child;
}

function settings(t, contents) {
  const dir = mkdtempSync(fileURLToPath(new URL('./fixture-', import.meta.url)));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'input.json');
  writeFileSync(path, contents);
  return path;
}

test('demo stays offline with and without credentials, in both entry points', async () => {
  const http = queue();
  const expected = await run(['demo'], key, http.send);
  assert.equal(http.calls.length, 0);
  assert.match(expected.mode, /Offline/);
  assert.deepEqual(expected.calls, ['GET /bot-types/grid', 'POST /bot-config/validate']);
  assert.deepEqual(expected.input, grid);
  assert.equal(expected.result.valid, true);
  assert.equal(expected.result.created, false);
  assert.equal(expected.result.started, false);
  for (const [entry, credential] of [
    ['prow.mjs', null],
    [cli, key],
  ]) {
    const child = command(['demo'], { entry, credential });
    assert.equal(child.status, 0, child.stderr);
    assert.deepEqual(JSON.parse(child.stdout), expected);
    assert.equal(child.stderr, '');
  }
});

test('help needs no key and missing credentials fail without a stack trace', () => {
  const help = command([], { credential: null });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /demo/);
  const missing = command(['market', 'hyperliquid', 'SOL'], { credential: null });
  assert.equal(missing.status, 1);
  assert.equal(missing.stdout, '');
  assert.match(missing.stderr, /PROW_API_KEY/);
  assert.doesNotMatch(missing.stderr, /at file:|Error:/);
});

test('invalid commands, argument counts and settings files cannot send anything', async (t) => {
  const path = settings(t, '{"not":"complete"');
  const http = queue();
  for (const args of [
    ['start'],
    ['pause', 'bot'],
    ['delete'],
    ['key', 'extra'],
    ['save', path],
    ['validate'],
    ['market', 'aster'],
    ['link', 'aster', 'SOL'],
    ['example', 'grid', 'aster'],
  ])
    await assert.rejects(run(args, key, http.send), /command|argument/i);
  await assert.rejects(run(['predictions', key], key, http.send), /PROW_API_KEY/);
  await assert.rejects(run(['validate', path], key, http.send), /settings JSON/);
  await assert.rejects(run(['validate', 'not-json.txt'], key, http.send), /local JSON/);
  assert.equal(http.calls.length, 0);
});

test('CLI validates a local file and exits 2 for an invalid bot without attempting to save', (t) => {
  const path = settings(t, JSON.stringify(grid));
  const invalid = {
    ...valid,
    valid: false,
    errors: [{ code: 'range', field: 'upper', message: 'Invalid range' }],
  };
  const child = command(['save', path, 'example-001'], { replies: [[200, invalid]] });
  assert.equal(child.status, 2, child.stderr);
  assert.equal(child.stderr, '');
  assert.deepEqual(JSON.parse(child.stdout), { ...invalid, created: false, started: false });
});

test('CLI dispatch keeps validation, explicit save and two-leg handoff separate', async (t) => {
  const path = settings(t, JSON.stringify(grid));
  const http = queue(valid, valid, control, draft);
  const result = await run(['validate', path], key, http.send);
  assert.equal(result.created, false);
  assert.deepEqual(http.paths(), ['POST /bot-config/validate']);
  const saved = await run(['save', path, 'grid-request-1'], key, http.send);
  assert.equal(saved.confirm_url, review);
  assert.equal(saved.started, false);
  assert.equal(http.calls.at(-1).headers.get('idempotency-key'), 'grid-request-1');
  const two = { type: 'funding', draft: { mode: 'steady', capitalUsd: 500 } };
  const pairPath = settings(t, JSON.stringify(two));
  const links = queue(valid, {
    ...valid,
    type: two.type,
    created: false,
    started: false,
    confirm_url: review,
  });
  const handoff = await run(['handoff', pairPath], key, links.send);
  assert.equal(handoff.confirm_url, review);
  assert.equal(handoff.created, false);
  assert.deepEqual(links.paths(), ['POST /two-leg-bot-config/validate', 'POST /two-leg-bot-links']);
  assert.deepEqual(links.calls[1].body, two);
});

test('CLI suppresses private error bodies and refuses successful responses echoing a key', () => {
  for (const status of [200, 403]) {
    const body = { private: { message: 'sensitive mock message', credential: key } };
    const child = command(['fees'], { replies: [[status, body]] });
    assert.equal(child.status, 1);
    assert.equal(child.stdout, '');
    assert.doesNotMatch(child.stderr, /sensitive mock message/);
    assert.match(child.stderr, status === 403 ? /HTTP 403/ : /sensitive/);
  }
});

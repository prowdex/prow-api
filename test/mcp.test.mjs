import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkConnection } from '../mcp/check.mjs';
import { key, queue } from './fixtures.mjs';

const response = (id, result) => ({ jsonrpc: '2.0', id, result });
const list = response(1, { tools: [{ name: 'get_key_limits' }, { name: 'another_tool' }] });
const info = { status: 'active', scopes: ['read'], prefix: 'hidden', key_id: 'hidden' };

test('MCP check reads only limits over the hosted endpoint and omits identifiers', async () => {
  for (const result of [
    { structuredContent: info },
    { content: [{ type: 'text', text: JSON.stringify(info) }] },
  ]) {
    const http = queue(list, response(2, result));
    assert.deepEqual(await checkConnection(key, http.send), {
      tools_on_first_page: 2,
      status: 'active',
      scopes: ['read'],
    });
    assert.deepEqual(
      http.calls.map((c) => c.body),
      [
        { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
        {
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: { name: 'get_key_limits', arguments: {} },
        },
      ]
    );
    for (const call of http.calls) {
      assert.equal(call.method, 'POST');
      assert.equal(call.url, 'https://app.prowdex.com/api/mcp');
      assert.equal(call.headers.get('x-api-key'), key);
      assert.equal(call.redirect, 'error');
    }
  }
});

test('MCP check stops on missing tools, malformed responses, HTTP failures and secret echoes', async () => {
  for (const responses of [
    [response(1, { tools: [{ name: 'another_tool' }] })],
    [response(8, list.result)],
    [new Error(key)],
    [new Response(key, { status: 401 })],
    [list, response(2, { isError: true })],
    [list, response(2, { structuredContent: { ...info, note: key } })],
    [list, response(2, { content: [] })],
  ]) {
    const http = queue(...responses);
    await assert.rejects(checkConnection(key, http.send), (e) => !e.message.includes(key));
    assert.equal(http.calls.length, responses.length);
  }
  const offline = queue();
  await assert.rejects(checkConnection('', offline.send), /PROW_API_KEY/);
  assert.equal(offline.calls.length, 0);
});

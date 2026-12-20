import { pathToFileURL } from 'node:url';

// The hosted Prow endpoint accepts these two direct JSON-RPC requests.
// Never execute a tool selected by the server or an untrusted message.
const endpoint = 'https://app.prowdex.com/api/mcp';

export async function checkConnection(key, send = globalThis.fetch) {
  if (typeof key !== 'string' || !/^[!-~]+$/.test(key))
    throw new Error(
      'Set PROW_API_KEY locally. Create a key at https://app.prowdex.com/settings/api/new'
    );

  async function rpc(id, method, params = {}) {
    let response;
    try {
      response = await send(endpoint, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
        headers: {
          'x-api-key': key,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
      });
    } catch {
      throw new Error('Unable to connect to Prow MCP.');
    }
    if (!response.ok)
      throw new Error('Prow MCP HTTP ' + response.status + '. Check key access and rate limits.');
    let envelope;
    try {
      envelope = await response.json();
    } catch {
      throw new Error('Expected the Prow JSON response.');
    }
    if (
      envelope?.jsonrpc !== '2.0' ||
      envelope.id !== id ||
      envelope.error ||
      !envelope.result ||
      envelope.result.isError ||
      JSON.stringify(envelope).includes(key)
    ) {
      throw new Error('MCP request failed or returned an unexpected response.');
    }
    return envelope.result;
  }

  const { tools } = await rpc(1, 'tools/list');
  if (!Array.isArray(tools) || !tools.some((t) => t?.name === 'get_key_limits'))
    throw new Error('Prow key information is unavailable.');
  const result = await rpc(2, 'tools/call', { name: 'get_key_limits', arguments: {} });
  let info = result.structuredContent;
  if (!info) {
    try {
      info = JSON.parse(result.content.find((item) => item.type === 'text').text);
    } catch {
      throw new Error('Expected JSON key information.');
    }
  }
  if (
    typeof info?.status !== 'string' ||
    !Array.isArray(info.scopes) ||
    !info.scopes.every((scope) => typeof scope === 'string') ||
    JSON.stringify(info).includes(key)
  )
    throw new Error('Unexpected key information.');
  return { tools_on_first_page: tools.length, status: info.status, scopes: info.scopes };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(JSON.stringify(await checkConnection(process.env.PROW_API_KEY), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

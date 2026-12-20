// Synthetic credentials and deterministic, in-memory HTTP responses only.
export const key = 'example-local-key-never-valid';
export const origin = 'https://app.prowdex.com';
export const base = origin + '/api/v1';
const botId = 'aaaa0000-0000-4000-8000-000000000001';
export const review = origin + '/bots/new?type=grid-futures&from=' + botId;
export const control = { status: 'active', scopes: ['bots:control'] };
export const valid = {
  valid: true,
  errors: [],
  warnings: [{ code: 'review', field: 'slLow', message: 'Review the loss limit' }],
};
export const grid = {
  venue: 'hyperliquid',
  market: 'SOL',
  draft: {
    type: 'grid',
    direction: 'long',
    investment: 150,
    leverage: 1,
    lower: 90,
    upper: 110,
    spacing: 'geometric',
    count: 10,
    slLow: 85,
  },
};
export const draft = {
  ...valid,
  bot_id: botId,
  status: 'draft',
  created: true,
  started: false,
  confirm_url: review,
};

export function queue(...responses) {
  const calls = [];
  const send = async (url, init) => {
    calls.push({
      url: String(url),
      method: init.method,
      redirect: init.redirect,
      signal: init.signal,
      headers: new Headers(init.headers),
      body: init.body ? JSON.parse(init.body) : undefined,
    });
    if (!responses.length) throw new Error('Unexpected request in offline fixture');
    const response = responses.shift();
    if (response instanceof Error) throw response;
    return response instanceof Response ? response : Response.json(response);
  };
  return { send, calls, paths: () => calls.map((c) => c.method + ' ' + c.url.replace(base, '')) };
}

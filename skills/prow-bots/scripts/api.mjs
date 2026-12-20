// Fixed endpoints and no automatic redirects. The caller never passes a URL or a header.
const ORIGIN = 'https://app.prowdex.com';
const marketPattern = /^[A-Za-z0-9@:._/-]{1,30}$/;
const simple = ['grid', 'dca', 'ladder'];
const paired = ['arbitrage', 'funding', 'hedge'];
const check = (v, msg) => {
  if (!v) throw new Error(msg);
};
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const only = (item, keys) =>
  Object.fromEntries(keys.filter((k) => Object.hasOwn(item, k)).map((k) => [k, item[k]]));

function pair(venue, market, allowLighter = false) {
  check(
    ['hyperliquid', 'aster'].includes(venue) || (allowLighter && venue === 'lighter'),
    'Choose Hyperliquid or Aster for bot settings. Lighter is available for market data.'
  );
  check(
    typeof market === 'string' &&
      marketPattern.test(market) &&
      !market.split('/').some((p) => ['.', '..', ''].includes(p)),
    'Invalid market label.'
  );
  return { venue, market };
}

function validReport(data) {
  return data.valid === true && Array.isArray(data.errors) && data.errors.length === 0;
}

function checkSettings(value, hedge, path = '') {
  if (value === null || typeof value !== 'object') return;
  for (const [field, child] of Object.entries(value)) {
    const name = field.toLowerCase().replace(/[^a-z]/g, '');
    // A hedge names its spot asset with draft.spot.token.
    if (
      hedge &&
      value.source === 'hl_spot' &&
      path === '.draft.spot' &&
      field === 'token' &&
      typeof child === 'string'
    )
      continue;
    check(
      !/^(key|apikey|prowapikey|privatekey|secret|token|authorization|password|seedphrase)$/.test(name),
      'Remove credential fields from settings.'
    );
    checkSettings(child, hedge, path + '.' + field);
  }
}

function reviewLink(data) {
  let link;
  try {
    link = new URL(data.confirm_url);
  } catch {
    throw new Error('Missing or invalid Prow review link.');
  }
  check(
    link.origin === ORIGIN &&
      !link.username &&
      !link.password &&
      link.pathname === '/bots/new' &&
      !link.hash &&
      (data.started === undefined || data.started === false),
    'Unexpected Prow handoff. Check your drafts in the app.'
  );
  if (data.status === 'draft') {
    const ids = link.searchParams.getAll('from');
    check(
      typeof data.bot_id === 'string' &&
        /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(data.bot_id) &&
        ids.length === 1 &&
        ids[0] === data.bot_id &&
        [...link.searchParams.keys()].every((k) => ['from', 'type'].includes(k)),
      'Unexpected draft reference. Check your drafts in Prow.'
    );
  }
  return {
    ...only(data, [
      'summary',
      'warnings',
      'limits_you_sign_in_prow',
      'created',
      'status',
      'minimum_investment_usd',
    ]),
    confirm_url: link.href,
    started: false,
  };
}

const errors = {
  401: 'Check the key or create a new one in Prow.',
  403: 'Check the key permissions and venue availability in Prow.',
  409: 'Check existing drafts and the request ID before retrying.',
  429: 'Rate limit reached. Wait before retrying.',
};

// Read the public contract without a key. Never follow a server URL or $ref in the document.
export async function spec(send = globalThis.fetch) {
  const url = ORIGIN + '/api/v1/openapi.json';
  let doc;
  try {
    const response = await send(url, {
      method: 'GET',
      headers: { accept: 'application/json' },
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok || response.redirected) throw new Error();
    doc = await response.json();
  } catch {
    throw new Error('Could not read the public Prow OpenAPI document.');
  }
  check(
    object(doc?.paths) && typeof doc.openapi === 'string' && /^3\.\d+\.\d+$/.test(doc.openapi),
    'Unexpected OpenAPI document.'
  );
  const methods = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'trace'];
  const paths = Object.values(doc.paths);
  const route = doc.paths['/markets/{venue}/{market}']?.get;
  const sample = route?.responses?.[200]?.content?.['application/json']?.example?.market;
  check(
    sample?.venue === 'hyperliquid' && sample.market === 'BTC' &&
      typeof sample.price === 'string' && /^\d+(\.\d+)?$/.test(sample.price),
    'The public BTC example has changed. Check the API guide.'
  );
  return {
    source: url,
    openapi: doc.openapi,
    paths: paths.length,
    operations: paths.reduce((n, path) => n + methods.filter((m) => object(path?.[m])).length, 0),
    example: {
      live: false,
      ...only(sample, ['venue', 'market', 'price']),
    },
  };
}

export function prow(key, send = globalThis.fetch) {
  check(
    typeof key === 'string' && /^[!-~]+$/.test(key),
    'Set PROW_API_KEY locally. Create a key at https://app.prowdex.com/settings/api/new'
  );
  async function call(path, body, requestId) {
    check(
      ![decodeURIComponent(path), requestId, body && JSON.stringify(body)].some((s) =>
        s?.includes(key)
      ),
      'Keep PROW_API_KEY out of parameters and settings.'
    );
    const headers = { 'x-api-key': key, accept: 'application/json' };
    if (body) headers['content-type'] = 'application/json';
    if (requestId) headers['Idempotency-Key'] = requestId;
    let response, raw;
    try {
      response = await send(ORIGIN + '/api/v1' + path, {
        method: body ? 'POST' : 'GET',
        headers,
        redirect: 'error',
        signal: AbortSignal.timeout(20000),
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      if (response.ok) raw = await response.text();
    } catch {
      throw new Error(
        'Request interrupted. If saving, inspect drafts before reusing the same request ID.'
      );
    }
    // Never echo raw HTTP errors. Treat names from markets and users as untrusted data.
    if (!response.ok)
      throw new Error(
        'Prow HTTP ' +
          response.status +
          '. ' +
          (errors[response.status] || 'Check the parameters and access in Prow.')
      );
    let result;
    try {
      result = JSON.parse(raw);
    } catch {
      throw new Error('Unexpected non-JSON response.');
    }
    check(
      object(result) && !JSON.stringify(result).includes(key),
      'Unexpected or sensitive Prow response.'
    );
    return result;
  }

  return {
    async key() {
      const info = await call('/key');
      return only(info, [
        'status',
        'scopes',
        'expires_at',
        'rate',
        'build_budget',
        'bots_can_be_started_by_this_key',
        'orders_can_be_placed_by_this_key',
      ]);
    },
    fees: () => call('/fees'),
    types: () => call('/bot-types'),
    async bots() {
      const { data, next_cursor } = await call('/bots');
      return {
        data: data.map((b) =>
          only(b, ['type', 'market', 'venue', 'status', 'fills_count', 'last_tick_at'])
        ),
        more: Boolean(next_cursor),
      };
    },
    market(venue, market) {
      pair(venue, market, true);
      check(/^[A-Za-z0-9]{1,20}$/.test(market), 'Invalid market label for a price query.');
      return call('/markets/' + venue + '/' + encodeURIComponent(market));
    },
    markets(venue, query, filter) {
      check(['phoenix', 'gmtrade', 'grvt'].includes(venue), 'Choose phoenix, gmtrade or grvt.');
      const params = new URLSearchParams({ limit: '5' });
      if (query !== undefined) {
        check(
          typeof query === 'string' && /^[A-Za-z0-9]{1,24}$/.test(query),
          'Use a symbol prefix of 1–24 letters or digits.'
        );
        params.set('query', query);
      }
      if (filter !== undefined) {
        if (venue === 'grvt' && ['spot', 'perp'].includes(filter)) params.set('kind', filter);
        else if (venue === 'gmtrade' && ['swap', 'perp-only'].includes(filter))
          params.set('swap', String(filter === 'swap'));
        else throw new Error('Use spot or perp for GRVT, swap or perp-only for GMTrade.');
      }
      return call('/' + venue + '/markets?' + params);
    },
    predictions(query = '') {
      check(
        typeof query === 'string' && [...query].length <= 60,
        'Use up to 60 characters for a prediction search.'
      );
      return call(
        '/predictions/markets?' + new URLSearchParams({ limit: '5', ...(query ? { query } : {}) })
      );
    },
    opportunities(type) {
      check(['arbitrage', 'funding'].includes(type), 'Choose arbitrage or funding.');
      return call('/' + type + '-opportunities?limit=5');
    },
    ready(venue, market) {
      return call('/bot-settings?' + new URLSearchParams(pair(venue, market)));
    },
    async link(venue, market, setting_id, amount) {
      check(
        /^[a-z]{3,5}-[a-z]{3,7}~(short|mid|long)$/.test(setting_id),
        'Pass a setting_id from ready.'
      );
      const body = { ...pair(venue, market), setting_id };
      if (amount !== undefined) {
        check(
          /^[1-9]\d{0,6}$/.test(amount) && +amount <= 1e6,
          'Pass a whole USD amount from 1 to 1000000.'
        );
        body.amount_usd = +amount;
      }
      const result = await call('/bot-drafts', body);
      check(result.created === false, 'Unexpected ready link response.');
      return reviewLink(result);
    },
    async example(type, venue, market, direction) {
      const two = paired.includes(type);
      check(two || simple.includes(type), 'Choose grid, dca, ladder, arbitrage, funding or hedge.');
      check(!two || venue === undefined, 'Two-leg examples use their own venue selection.');
      const options = two ? {} : pair(venue, market);
      if (direction) {
        check(
          ['long', 'short', ...(type === 'grid' ? ['neutral'] : [])].includes(direction) &&
            type !== 'ladder',
          'Use long or short for Grid or DCA. Neutral applies to Grid only.'
        );
        options.direction = direction;
      }
      const info = await call('/bot-types/' + type + (two ? '' : '?' + new URLSearchParams(options)));
      check(
        info.type === type &&
          object(info.example) &&
          (two ||
            (type === 'ladder'
              ? info.example.type === 'grid' && object(info.example.combo)
              : info.example.type === type && info.example.combo == null)),
        'No example is currently available for these settings.'
      );
      return two ? { type, draft: info.example } : { venue, market, draft: info.example };
    },
    async prepare(body, action = 'validate', requestId) {
      check(object(body) && object(body.draft), 'Expected a JSON object with draft settings.');
      // A caller editing settings during validation must not change what gets saved.
      body = structuredClone(body);
      checkSettings(body, body.type === 'hedge');
      const two = paired.includes(body.type);
      const allowed = two
        ? ['type', 'draft', 'account_id']
        : ['venue', 'market', 'kind', 'draft', 'account_id'];
      check(
        Object.keys(body).every((k) => allowed.includes(k)),
        'Unexpected field in settings file.'
      );
      if (!two) {
        pair(body.venue, body.market);
        check(body.kind === undefined || ['spot', 'perp'].includes(body.kind), 'Choose perp or spot.');
        check(simple.includes(body.draft.type), 'Use a Grid, DCA or Ladder draft.');
      }
      check(
        action === 'validate' || action === (two ? 'handoff' : 'save'),
        two ? 'Use handoff for a two-leg link.' : 'Use save for a single-market draft.'
      );
      if (action === 'save')
        check(
          typeof requestId === 'string' && /^[A-Za-z0-9_-]{8,80}$/.test(requestId),
          'Use a unique 8–80 character request ID with letters, digits, underscores or hyphens.'
        );
      const validation = await call(
        two ? '/two-leg-bot-config/validate' : '/bot-config/validate',
        body
      );
      const report = only(validation, [
        'valid',
        'errors',
        'warnings',
        'summary',
        'min_investment',
        'min_investment_currency',
        'limits_you_sign_in_prow',
        'markets',
      ]);
      if (action === 'validate' || !validReport(report))
        return { ...report, valid: validReport(report), created: false, started: false };
      if (!two) {
        const access = await call('/key');
        check(
          access.status === 'active' &&
            Array.isArray(access.scopes) &&
            access.scopes.includes('bots:control'),
          'Saving needs an active key with bots:control. Nothing was saved.'
        );
      }
      const result = await call(
        two ? '/two-leg-bot-links' : '/bots/drafts',
        body,
        two ? undefined : requestId
      );
      check(
        result.started === false &&
          validReport(result) &&
          (two
            ? result.created === false && result.type === body.type
            : result.status === 'draft' && typeof result.created === 'boolean'),
        'Unexpected draft result. Check Prow before retrying.'
      );
      return { validation: report, ...reviewLink(result) };
    },
  };
}

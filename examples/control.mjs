// The examples expose only single-bot operations. They never accept an endpoint,
// withdraw, sign a wallet request, start a bot or retry a command automatically.
import { prow } from '../skills/prow-bots/scripts/api.mjs';

const base = 'https://app.prowdex.com/api/v1/bots';
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const requestPattern = /^[A-Za-z0-9_-]{8,80}$/;
const confirmations = {
  pause: '--confirm-pause',
  resume: '--confirm-resume',
  stop: '--confirm-stop-and-close',
};
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const requireThat = (ok, message) => {
  if (!ok) throw new Error(message);
};

// The API represents a Ladder as Grid settings with a combo object.
export function strategyOf(type, settings) {
  if (type !== 'grid') return type;
  requireThat(isObject(settings), 'Missing grid settings. Check the bot in Prow.');
  if (settings.combo == null) return 'grid';
  requireThat(isObject(settings.combo), 'Unrecognized Ladder settings. Check the bot in Prow.');
  return 'ladder';
}

function summary(bot) {
  const fields = [
    'id',
    'type',
    'venue',
    'network',
    'market',
    'market_kind',
    'status',
    'last_tick_at',
    'position_size',
    'fills_count',
    'resumable_by_this_key',
    'queued_since',
  ];
  const data = Object.fromEntries(fields.filter((name) => Object.hasOwn(bot, name)).map((k) => [k, bot[k]]));
  if (bot.type === 'dca' && bot.settings?.start?.kind === 'qfl') data.start_condition = 'qfl';
  return data;
}

export async function control(strategy, action, args, key, send = globalThis.fetch) {
  const [id, requestId, flag] = args;
  const list = action === 'list';
  const write = Object.hasOwn(confirmations, action);
  requireThat(list || action === 'status' || write, 'Choose list, status, pause, resume or stop.');
  requireThat(
    args.length === (list ? 0 : write ? 3 : 1),
    'Incorrect arguments. See examples/README.md.'
  );
  if (!list) requireThat(typeof id === 'string' && uuid.test(id), 'Use the exact lowercase bot ID.');
  if (write) {
    requireThat(
      typeof requestId === 'string' && requestPattern.test(requestId),
      'Use a unique 8–80 character request ID.'
    );
    requireThat(flag === confirmations[action], 'Missing explicit confirmation for this action.');
  }
  const api = prow(key, send);
  requireThat(!args.some((arg) => arg.includes(key)), 'Keep the API key out of arguments.');

  // Calls never follow redirects, so an API key cannot be forwarded to another host.
  async function request(url, mutation = false) {
    const headers = { 'x-api-key': key, accept: 'application/json' };
    if (mutation) headers['Idempotency-Key'] = requestId;
    let response;
    const uncertain = 'Check bot status in Prow before trying again.';
    try {
      response = await send(url, {
        method: mutation ? 'POST' : 'GET',
        headers,
        redirect: 'error',
        signal: AbortSignal.timeout(20000),
      });
    } catch {
      throw new Error('Request interrupted. ' + uncertain);
    }
    const hints = {
      401: 'Check the API key.',
      403: 'Check permissions and account access.',
      404: 'Check the bot ID.',
      409: 'Check current status, the previous command and any cooldown in Prow.',
      429: 'Wait for the rate limit to reset.',
    };
    if (response.status !== (mutation ? 202 : 200) || response.redirected) {
      throw new Error(
        'Unexpected HTTP ' + response.status + '. ' + (hints[response.status] || uncertain)
      );
    }
    let body;
    try {
      body = await response.json();
    } catch {
      throw new Error('Unreadable response. ' + uncertain);
    }
    requireThat(isObject(body) && !JSON.stringify(body).includes(key), 'Unsafe response. ' + uncertain);
    return body;
  }

  if (list) {
    const page = await request(base + '?status=running&limit=20');
    requireThat(Array.isArray(page.data), 'Unexpected bot list.');
    return { data: page.data.map(summary), more: Boolean(page.next_cursor) };
  }

  if (write) {
    const permissions = await api.key();
    requireThat(
      permissions.status === 'active' &&
        Array.isArray(permissions.scopes) &&
        permissions.scopes.includes('bots:control'),
      'This action needs an active key with bots:control.'
    );
  }
  const url = base + '/' + id;
  const { bot } = await request(url);
  requireThat(isObject(bot) && bot.id === id, 'Unexpected bot ID. Check the account in Prow.');
  requireThat(
    strategyOf(bot.type, bot.settings) === strategy,
    'Bot type does not match the requested strategy.'
  );
  if (!write) return { ...summary(bot), strategy };

  // Check again just before the POST. State can change between requests; the API
  // is authoritative and can still refuse a command, e.g. during the cooldown.
  requireThat(bot.queued_since == null, 'A command is pending. Check status again later.');
  if (action === 'resume') {
    requireThat(
      bot.status === 'paused' && bot.resumable_by_this_key === true,
      'Only the same API key can resume its own applied pause. Check Prow.'
    );
  } else if (action === 'pause') {
    requireThat(bot.status === 'running', 'Pause requires a running bot.');
  } else {
    requireThat(
      ['running', 'paused'].includes(bot.status),
      'This example stops running or paused bots only. Review other states in Prow.'
    );
  }

  const result = await request(url + '/' + action, true);
  requireThat(
    result.bot_id === id &&
      result.requested === true &&
      result.status === action + '_requested' &&
      typeof result.replayed === 'boolean' &&
      Number.isSafeInteger(result.check_after_s) &&
      result.check_after_s >= 0,
    'Unrecognized acknowledgement. Check Prow before retrying.'
  );
  return {
    bot_id: id,
    strategy,
    status: result.status,
    requested: true,
    replayed: result.replayed,
    check_after_s: result.check_after_s,
    confirmed: false,
    next: 'Run status for this bot after the indicated delay. Verify outstanding orders and positions in Prow.',
  };
}

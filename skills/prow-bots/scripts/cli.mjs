import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { prow, spec } from './api.mjs';

const help = `Prow API    https://app.prowdex.com/settings/api/new

Offline       demo
Public        spec  (live OpenAPI document, sample price, no key)
Account       key | fees | types | bots
Read          market VENUE MARKET | predictions [QUERY] | opportunities arbitrage|funding
Markets       markets phoenix [QUERY]
              markets grvt [QUERY [spot|perp]]
              markets gmtrade [QUERY [swap|perp-only]]
Ready setups  ready VENUE MARKET | link VENUE MARKET SETTING_ID [USD]
Draft input   example grid|dca|ladder VENUE MARKET [DIRECTION]
              example arbitrage|funding|hedge
Review        validate FILE.json | handoff FILE.json
Save draft    save FILE.json REQUEST_ID

Only save persists a draft. Start in Prow after reviewing the settings.`;

async function load(path) {
  if (!path.endsWith('.json')) throw new Error('Expected a local JSON file.');
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch {
    throw new Error('Could not read the settings JSON.');
  }
}

async function demo() {
  const calls = [];
  const api = prow('offline-example-no-credential', async (url, opt) => {
    const path = new URL(url).pathname.replace('/api/v1', '');
    calls.push(opt.method + ' ' + path);
    if (path === '/bot-types/grid')
      return Response.json({
        type: 'grid',
        example: {
          type: 'grid',
          investment: 150,
          leverage: 1,
          direction: 'long',
          lower: 90,
          upper: 110,
          count: 10,
          spacing: 'geometric',
          slLow: 85,
        },
      });
    if (path === '/bot-config/validate')
      return Response.json({
        valid: true,
        warnings: [],
        errors: [],
        limits_you_sign_in_prow: { max_investment_usd: '150', max_leverage: 1 },
      });
    throw new Error('Unsupported demo step');
  });
  const input = await api.example('grid', 'hyperliquid', 'SOL');
  const result = await api.prepare(input);
  return { mode: 'Offline simulation with synthetic prices', calls, input, result };
}

export async function run([cmd = 'help', ...args], key = process.env.PROW_API_KEY, send) {
  if (['help', '--help', '-h'].includes(cmd)) return help;
  if (cmd === 'demo') return demo();
  const arity = new Map([
    ['spec', [0]],
    ['key', [0]],
    ['fees', [0]],
    ['types', [0]],
    ['bots', [0]],
    ['market', [2]],
    ['markets', [1, 2, 3]],
    ['predictions', [0, 1]],
    ['opportunities', [1]],
    ['ready', [2]],
    ['link', [3, 4]],
    ['example', [1, 3, 4]],
    ['validate', [1]],
    ['handoff', [1]],
    ['save', [2]],
  ]);
  if (!arity.get(cmd)?.includes(args.length))
    throw new Error('Unknown command or incorrect argument count. Run help.');
  if (cmd === 'spec') return spec(send);
  if (key && args.some((arg) => arg.includes(key)))
    throw new Error('Keep PROW_API_KEY out of arguments.');
  const api = prow(key, send);
  if (['validate', 'handoff', 'save'].includes(cmd))
    return api.prepare(await load(args[0]), cmd, args[1]);
  return api[cmd](...args);
}

export async function main() {
  try {
    const result = await run(process.argv.slice(2));
    console.log(typeof result === 'string' ? result : JSON.stringify(result, null, 2));
    if (result?.valid === false) process.exitCode = 2;
  } catch (e) {
    const secret = process.env.PROW_API_KEY;
    console.error(secret && e.message.includes(secret) ? 'Command failed.' : e.message);
    process.exitCode = 1;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();

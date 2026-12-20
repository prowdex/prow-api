import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { prow } from '../skills/prow-bots/scripts/api.mjs';
import { control, strategyOf } from './control.mjs';

const single = ['grid', 'dca', 'ladder'];
const paired = ['arbitrage', 'funding', 'hedge'];
const variants = new Map([
  ['grid/spot', 'grid/spot.json'],
  ['dca/spot', 'dca/spot.json'],
  ['dca/qfl', 'dca/qfl.json'],
]);
const help = `Prow bot examples for grid, dca, ladder, arbitrage, funding and hedge

node examples/bot.mjs TYPE                      Offline sample
node examples/bot.mjs dca demo qfl             Offline QFL entry
node examples/bot.mjs grid demo spot           Offline spot grid
node examples/bot.mjs dca demo spot            Offline spot DCA
node examples/bot.mjs TYPE example [VENUE MARKET [DIRECTION]]
node examples/bot.mjs TYPE validate SETTINGS.json
node examples/bot.mjs TYPE save SETTINGS.json REQUEST_ID --confirm-save
node examples/bot.mjs TYPE handoff SETTINGS.json
node examples/bot.mjs list
node examples/bot.mjs TYPE status BOT_ID
node examples/bot.mjs TYPE pause BOT_ID REQUEST_ID --confirm-pause
node examples/bot.mjs TYPE resume BOT_ID REQUEST_ID --confirm-resume
node examples/bot.mjs TYPE stop BOT_ID REQUEST_ID --confirm-stop-and-close

Save stores a draft. Handoff creates a review link. Start and sign in Prow.
Stop requests a market close and may sell inventory. Read examples/README.md first.`;

async function load(path) {
  if (typeof path !== 'string' || !path.endsWith('.json')) throw new Error('Choose a local JSON file.');
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch {
    throw new Error('Cannot read the settings JSON.');
  }
}

function checked(strategy, input) {
  const draft = input?.draft;
  const actual = paired.includes(strategy) ? input?.type : strategyOf(draft?.type, draft);
  if (!draft || actual !== strategy) throw new Error('Settings do not match the selected strategy.');
  return input;
}

export async function runExample(argv, options = {}) {
  const [strategy, action = 'demo', ...args] = argv;
  if (!strategy || ['help', '--help', '-h'].includes(strategy)) return help;
  const isList = strategy === 'list' && argv.length === 1;
  const two = paired.includes(strategy);
  if (!isList && !two && !single.includes(strategy)) throw new Error('Unknown strategy. Run help.');
  if (!isList && action === 'demo') {
    const name = args.length === 0 ? strategy + '/sample.json' : variants.get(strategy + '/' + args[0]);
    if (!name || args.length > 1) throw new Error('Unknown offline example. Run help.');
    const sample = JSON.parse(
      await readFile(new URL('./' + name, import.meta.url), 'utf8')
    );
    return {
      mode: 'Offline example with synthetic settings',
      strategy,
      input: checked(strategy, sample),
      validated: false,
      created: false,
      started: false,
    };
  }
  const key = options.key ?? process.env.PROW_API_KEY;
  if (key && argv.some((arg) => arg.includes(key)))
    throw new Error('Keep the API key out of arguments.');
  const { send } = options;
  if (isList) return control(null, 'list', [], key, send);
  if (['status', 'pause', 'resume', 'stop'].includes(action)) {
    return control(strategy, action, args, key, send);
  }
  if (action === 'example') {
    if (two ? args.length !== 0 : ![2, 3].includes(args.length)) {
      throw new Error('Check example arguments for this strategy.');
    }
    return checked(strategy, await prow(key, send).example(strategy, ...args));
  }
  const saving = !two && action === 'save' && args.length === 3 && args[2] === '--confirm-save';
  const reading = args.length === 1 && (action === 'validate' || (two && action === 'handoff'));
  if (!saving && !reading) throw new Error('Invalid command or missing confirmation. Run help.');
  const input = checked(strategy, await load(args[0]));
  return prow(key, send).prepare(input, action, args[1]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = await runExample(process.argv.slice(2));
    console.log(typeof result === 'string' ? result : JSON.stringify(result, null, 2));
    if (result?.valid === false) process.exitCode = 2;
  } catch (error) {
    const key = process.env.PROW_API_KEY;
    console.error(key && error.message.includes(key) ? 'Command failed.' : error.message);
    process.exitCode = 1;
  }
}

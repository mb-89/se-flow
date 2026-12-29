// `round` (SPEC R6.g): one round of the integrator (src/node/round.js).
const { called } = require('../named.js');
const args = require('../node/cli-args.js');
const { need } = require('../node/token.js');
const project = require('../node/project.js');
const rest = require('../node/runner/rest.js');
const settingsOf = require('../node/runner/settings.js');
const cache = require('../node/cache.js');
const { inSession, ownerHere } = require('../node/act.js');
const { repoOf } = require('../node/github-write.js');
const { isOld } = require('../node/toolfile.js');
const { unserved, hasCode } = require('../node/serves.js');
const { real } = require('../node/runner/deps.js');
const signIn = require('../node/runner/sign-in.js');
const { within } = require('../node/door.js');
const redRuns = require('../node/red-runs.js');
const { round, storeOf, CALL_S } = require('../node/round.js');

const pairs = (what) => ({ type: 'string', description: `${what}, each as <card>=<session id>, separated by spaces.` });

module.exports = {
  name: 'round',
  tool: {
    writes: 'on a card whose claim it ends, a comment and its labels; on a card with an answer of the person whose move was cut short, the old label goes; on a blessed card that waits for others, one comment that says so; with last, one comment on the card that the person reads next; on a design that nobody would notice, by the rule of the setting by_rule, the tool\'s own yes or its send-back, signed as the tool\'s and never as the person\'s; and starts of the project\'s workflows: runs of flow-runner and flow-sweep, which spend API credits, at most max_workers at once and within day_budget_usd in 24 hours, and flow-merge, which merges the outputs that have the yes of the person or of that rule',
    input: { started: pairs('The sessions you started since the last round'), ended: pairs('The sessions of the last answer\'s look that you looked at and that have ended: their claims end'), again: { type: 'string', description: 'Cards of the last answer\'s released whose cause is gone, by their numbers, separated by spaces: they may start again. Say it once: it counts until a worker claims the card.' }, asked: { type: 'string', description: 'Only issues that the person named in the talk with the dispatcher, by their numbers, in their order, separated by spaces: their word is the go for the design of each. They come first. Say it once: it counts until a worker claims the issue.' }, lift: args.LIFT, wait: { type: 'boolean', description: 'Before the round, wait up to half a minute for the merge, or the check of the sign-in, that is on its way. The answer\'s "then" says when to give it.' }, free: { type: 'boolean', description: 'Do only what starts no work: end dead claims and an answer that was cut short, let the rule decide, and start the merge of what has its yes. No session, run, batch or second look starts; left_out in the answer names what a full round would start now.' }, last: { type: 'boolean', description: 'Your last round before you close down: where it finds no work, it says on the issue that the person reads next that nobody looks any more, and how they start the work again.' } },
    args: (i) => [...['started', 'ended', 'again', 'asked'].filter((k) => i[k]).map((k) => `--${k}=${i[k]}`), ...['lift', 'wait', 'free', 'last'].filter((k) => i[k]).map((k) => `--${k}`)],
  },
  async run(argv) {
    const o = args.parse(argv, ['repo', 'dir', 'json', 'lift', 'wait', 'started', 'ended', 'again', 'asked', 'free', 'last'], ['json', 'lift', 'wait', 'free', 'last']);
    const repo = repoOf(o.repo, process.env, o.dir).full;
    // What a round asks besides the cards, it asks again in the next one: each question is conditional, and what has not changed costs nothing.
    const copy = cache.open(repo, process.env, 'asked.json');
    const gh = rest.door(repo, need(), { cache: copy });
    const { root, values } = project.load(o.dir);
    // A call of a tool that answers too late is heard by nobody. A person at a terminal has time.
    const timed = inSession(process.env) ? (work) => within(CALL_S, work) : (work) => work();
    const r = await timed(async () => round({
      repo, gh, deps: real({ cache: copy }), store: storeOf(repo), me: ownerHere().replace(/^session:/, '') || '<your session id>', lift: !!o.lift, wait: !!o.wait, last: !!o.last, free: !!o.free, started: o.started, ended: o.ended, again: o.again, asked: o.asked,
      ref: ((await gh.api('GET', `repos/${repo}`)) || {}).default_branch || 'main', settings: settingsOf.load(process.env, values), wrote: signIn.read(root), redRuns: () => redRuns(repo, need), rule: { unserved: unserved(o.dir), hasCode: hasCode(o.dir) }, toolIsOld: (src, base) => isOld(src, repo, base, root),
    })).catch((e) => { throw e.passing ? Object.assign(new Error(`${e.message}. The round has not ended; call round again with the same words: what it did stands, and nothing starts twice`), { passing: true }) : e; }).finally(() => copy.save(Date.now()));
    if (o.json) { console.log(JSON.stringify(r, null, 2)); return 0; }
    console.log([...r.did, ...r.start.map((x) => `Start a session: ${x.title}, on ${x.model}; ${x.why}`), ...r.look.map((x) => `Look at ${x.session}: ${x.why}`), ...r.archive.map((x) => `Archive ${x.session}: ${x.why}`), ...r.released.map((x) => `Given back: ${called({ number: x.card, title: x.title })}: ${x.why}`), ...r.tell.map((t) => `Tell the person: ${t}`), r.waits, r.idle ? `No work waits in ${repo}.` : '', r.then].filter(Boolean).join('\n'));
    return 0;
  },
};

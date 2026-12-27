// `tested <card>` (SPEC R5.o): the test that the merge asks for where the setting merge_test names one. An integrator runs it in their own
// session, for one blessed issue. It goes the way of the merge up to its check (src/node/runner/merge.js `trial`), runs the command on that commit
// in a clean checkout, and records on the issue how it ended. It writes nothing else: no branch, no label.
// Green needs an exit of 0 and the counts of the tests that ran (src/merge.js `proves`).
// The record stops a slip, not a liar: who may write on the issue can write one by hand, and no program sees whether the command ran.
const act = require('../node/act.js');
const answers = require('../answers.js');
const merge = require('../merge.js');
const job = require('../node/runner/merge.js');
const project = require('../node/project.js');
const rest = require('../node/runner/rest.js');
const { causeIn, endOf } = require('../node/runner/cause.js');
const { cleanRun } = require('../node/clean-run.js');
const { client } = require('../node/github-write.js');
const { need } = require('../node/token.js');
const { unmarked } = require('../card.js');
const { clean } = require('../private.js');

const refuse = (cause, expected, remedy) => new Error(`${cause}; expected ${expected}; remedy: ${remedy}`);
const short = (c) => c.slice(0, 7);
// How a shell says that it ran nothing (126, 127), or that somebody ended it (137, 143): that says nothing of the work.
const NO_VERDICT = [126, 127, 137, 143];
const lasted = (s) => (s < 90 ? `${s} s` : `${Math.round(s / 60)} min`);

module.exports = {
  name: 'tested',
  // `how`: the stand-ins of a test.
  async run(args, how = {}) {
    const a = act.parse(args, { repo: 'owner/name', json: true });
    const n = act.numberOf(a._[0]);
    const env = how.env || process.env;
    if (env.GITHUB_ACTIONS === 'true') throw refuse('this runs on GitHub', 'the machine of the one who merges', `run node flow.html tested ${n} in a session`);
    const { request, repo } = how.request ? { request: how.request, repo: how.repo } : (({ request: r, repo: x }) => ({ request: r, repo: x.full }))(client({ repo: a.repo }));
    const gh = how.gh || rest.door(repo, need());
    const lines = [];
    const tree = how.dir || process.env.FLOW_PROJECT || '.';
    const at = await job.trial({ repo, tree, gh, request, settings: project.load(tree).values, say: (t) => lines.push(t) }, n);
    if (!at.commit) throw refuse(`there is nothing to test: ${lines.join(' ') || `#${n} waits until what it depends on is merged`}`, 'a blessed output that only its test holds back', `node flow.html moves ${n} says where it stands`);
    const { command, base, from } = at;
    act.mayGoOut(command);
    const tell = (r, text) => { console.log(a.json ? JSON.stringify({ number: n, ...r }, null, 2) : text); return r.green ? 0 : 1; };
    if (at.verdict.green) return tell({ ...at.verdict.record, had: true }, `#${n} has its green test for this commit already. The merge takes it: call round.`);
    if (!a.json) console.log(`#${n}: runs ${command} on ${short(at.commit)}, its branch with ${base} at ${short(from)} merged in.`);
    const r = await cleanRun(at.git, at.commit, command, { base, from, folder: at.folder });
    const fault = r.none ? `it did not start: ${r.none}` : r.late ? `it had no end after ${r.minutes} min` : r.code == null || NO_VERDICT.includes(r.code) ? `it ended with ${r.code == null ? 'a signal' : r.code}, so it did not run to its end` : '';
    const got = fault ? { green: null, none: clean(fault) } : merge.proves(r.code, clean(r.result));
    const record = { commit: at.commit, tree: at.tree, base: from, command, code: r.code == null ? null : r.code, seconds: r.seconds, by: act.ownerHere(env) || 'a person', ...got };
    const word = got.none ? 'no result' : got.green ? 'green' : 'red';
    const ran = got.ran == null ? '' : ` ${got.ran} ran, ${got.passed} passed, ${got.failed} failed, ${got.not_run ? `**${got.not_run} not run**` : '0 not run'}, chosen against \`${short(from)}\`.${got.why ? ` Why none ran: ${unmarked(got.why)}` : ''}`;
    const means = got.none ? ` It is ${word}: ${unmarked(got.none)}. So nothing merges, and nothing goes back for rework.` : '';
    const text = (last) => `${merge.testMark(record)}Tested for its merge: ${word}.${ran}${means} \`${unmarked(command.replace(/`/g, "'"))}\` ran ${lasted(r.seconds)} on \`${short(at.commit)}\`, the branch with \`${base}\` at \`${short(from)}\` merged in, on the machine of ${record.by} and not on GitHub.${r.code ? ` It ended with ${r.code}.` : ''}\n\n${last}`;
    let body = text(unmarked(clean((word === 'red' ? causeIn : endOf)(r.out || ''))));
    try { act.mayGoOut(body); } catch (e) { body = text('Its output holds private data, so it is not here: run the test again to read it.'); }
    await request('POST', `issues/${n}/comments`, { body: answers.marked(body) });
    await at.git.fetch();
    const moved = at.git.tip(base) !== from ? ` ${base} has moved while it ran, so this counts no more: run it again.` : '';
    const next = got.none ? ` The cause: ${got.none}. Make this machine ready for it, or correct the command of merge_test, and run it again.` : got.green ? ' The merge takes it: call round.' : ' The merge sends it back for rework.';
    return tell({ ...record, moved: !!moved }, `#${n}: ${word} after ${lasted(r.seconds)}, and recorded on the issue.${ran.replace(/[*`]/g, '')}${moved || next}`);
  },
};

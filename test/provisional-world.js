// Provisional work on this machine (SPEC R5.y, R5.z): GitHub and git from test/actions.js, workers with checkouts of their own, the integrator's
// one command, the answers of the person, and the job of flow-merge with the workflow text that setup writes.
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const cp = require('node:child_process');
const { github, runFlow, sh, names } = require('./actions.js');
const { tmp } = require('./tmp.js');
const workflows = require('../src/node/runner/workflows.js');
const looks = require('../src/node/runner/merge.js');
const acts = require('../src/acts.js');
const act = require('../src/node/act.js');
const versions = require('../src/template/versions.js');
const { repository } = require('../src/node/repository.js');
const { shared } = require('../src/node/shared.js');
const { sync } = require('../src/node/provisional.js');
const { headMark } = require('../src/merge.js');
const provisional = require('../src/provisional.js');
const { fromIssue } = require('../src/card.js');
const { issue, handedIn: body } = require('./fixtures/acts/github.js');

const MERGE = workflows.merge();
const DEV = 'provisional/dev';
const PLAIN = body.replace(/^\| (DV|OP|CH)\d+ .*\n/gm, '').replace('| partly | | Met:', '| yes | | Met:').replace('| ! | In SE:', '| | In SE:');
const ASKS = PLAIN.replace(/(### Open points\n\n\|[^\n]*\n\|[^\n]*\n)/, '$1| OP1 | Which name does the command get? | Two fit. | decision | `count` or `tally` | `count` | |\n');
// Each design names all files that a test writes: a build is held to them (SPEC R4.f).
const FILES = ['a', 'b', 'c', 'shared', 'new', 'more', 'late', 'out', 'hand', 'bad', 'x', 'same', 'g', 'f', 'f0', 'f1', 'f2', 'f3', 'f4', 'f5'].map((f) => `${f}.txt`).concat('f.js', 'pic.bin', 'flow.yaml', 'README.md');
const DESIGN = (b) => b.slice(0, b.indexOf('## Implementation'));
const bodyOf = (n, asks) => (asks ? ASKS : PLAIN).replace(/ER1\.4/g, `ER1.${n}`).replace(/^blocked_by: .*$/m, 'blocked_by: []').replace(/^where: .*$/m, `where: [${FILES.join(', ')}]`);
const CHOICE = '### Choices\n\n| ID | Choice | Instead of | Why |\n|---|---|---|---|\n| CH1 | OP1: `count` | `tally` | It is the shorter word. |\n\n';
const deciding = (b) => b.replace(/(## Implementation[\s\S]*?)(### Deviations)/, `$1${CHOICE}$2`);

async function start(cards, { setting = 'on' } = {}) {
  const issues = Object.fromEntries(cards.map(({ n, asks, blockedBy = [], state = 'se:wait-input', text }) => [n, { ...issue(n, [state], { title: `Part ${n}`, body: text || DESIGN(bodyOf(n, asks)), blockedBy }), notes: [] }]));
  const w = await github({ issues, files: { 'flow.yaml': `batch: "off"\nmerge: "on"\nprovisional: "${setting}"\nrunner_check: check.yml\nvisible: "README.md"\n`, 'shared.txt': 'one\ntwo\nthree\n' } });
  w.plumbing = true;
  w.tokens.session = { issues: 'write', contents: 'write', 'pull-requests': 'write', actions: 'write', statuses: 'write' };
  const request = (method, p, b) => new Promise((ok, no) => {
    const r = http.request({ host: '127.0.0.1', port: w.port, path: `/repos/o/r${p ? '/' : ''}${p}`, method, headers: { authorization: 'Bearer session' }, agent: false }, (res) => {
      let t = ''; res.on('data', (d) => { t += d; }); res.on('end', () => { const j = JSON.parse(t); if (res.statusCode < 300) ok(j); else no(Object.assign(new Error(j.message), { status: res.statusCode })); });
    });
    r.on('error', no); r.end(b ? JSON.stringify(b) : undefined);
  });
  const repo = { owner: 'o', name: 'r', full: 'o/r' };
  const tree = tmp();
  sh(['clone', '-q', `file://${w.git}`, tree]);
  w.tree = tree;
  const open = () => shared(repository({ tree, repo: 'o/r' }), { base: 'main', branch: DEV });
  const how = { request, repo, shared: open, env: {} };
  const opts = { role: 'agent', base: 'main', provisional: setting, provisional_branch: DEV };
  let nth = 0;
  // A worker writes files on the branch of its claim, in a checkout of its own.
  w.write = (n, files, more = () => {}) => {
    const mine = tmp();
    sh(['clone', '-q', '-b', `work/ER1.${n}`, `file://${w.git}`, mine]);
    more(mine);
    for (const [f, t] of Object.entries(files)) { if (t == null) fs.unlinkSync(path.join(mine, f)); else fs.writeFileSync(path.join(mine, f), t); }
    sh(['add', '-A'], mine); sh(['commit', '-q', '-m', `Build ${n}, ${nth += 1}`], mine); sh(['push', '-q', 'origin', `work/ER1.${n}`], mine);
  };
  w.claim = (n) => act.run(n, 'pull', { ...opts, by: 'a worker session' }, how);
  w.push = (n, text, { nothing = false } = {}) => act.run(n, 'push', { ...opts, body: versions.stamp(issues[n].body, text, { date: '2026-12-23', event: 'Built', by: '', what: 'The work.' }), built: { nothing, local: () => '' } }, how);
  w.build = async (n, files, text) => { const r = await w.claim(n); w.write(n, files); await w.push(n, text || bodyOf(n)); return r; };
  w.request = request;
  w.sync = ({ tree: at, ...o } = {}) => sync(at ? shared(repository({ tree: at, repo: 'o/r' }), { base: 'main', branch: DEV }) : open(), { request, repo: 'o/r', ...o });
  // How many git programs this process starts, up to `done`.
  w.counted = () => { const was = cp.spawnSync; const all = []; cp.spawnSync = (...a) => { if (a[0] === 'git') all.push(a[1].filter((x) => !/^(-c|user\.)/.test(x))[0]); return was(...a); }; return { all, runs: () => all.length, done: () => { cp.spawnSync = was; } }; };
  w.answer = async (n, name, o = {}) => {
    const i = issues[n];
    const plan = acts.steps(fromIssue(i, { comments: i.notes }), name, { role: 'person', ...o });
    for (const s of plan.steps) {
      await request(s.method, s.path, s.body);
      if (/comments$/.test(s.path)) Object.assign(i.notes[i.notes.length - 1], { author_association: 'OWNER', user: { login: 'person' } });
    }
  };
  w.merge = async () => { const r = await runFlow(MERGE, { world: w, runId: `5${nth += 1}`, beside: true }); assert.strictEqual(r.jobs.merge.result, 'success', r.jobs.merge.log); return r.jobs.merge.log; };
  // The same look in this process, for a test that takes hundreds of them.
  const api = (method, p, b) => request(method, p.replace(/^repos\/o\/r\/?/, ''), b);
  const gh = { api, issue: (n) => api('GET', `issues/${n}`), comments: (n) => api('GET', `issues/${n}/comments`), dispatch: (wf, ref, inputs) => api('POST', `actions/workflows/${wf}/dispatches`, { ref, inputs }), run: (id) => api('GET', `actions/runs/${id}`), runs: async (wf, n) => (await api('GET', `actions/workflows/${wf}/runs?per_page=${n}`)).workflow_runs || [], jobs: async (id) => (await api('GET', `actions/runs/${id}/jobs`)).jobs };
  w.look = async (settings = {}, more = {}) => { const said = []; await looks.look({ repo: 'o/r', tree, gh, request, say: (t) => said.push(t), quiet: (t) => said.push(t), sleep: async () => {}, settings: { merge: 'on', runner_base: 'main', runner_check: 'check.yml', provisional: setting, provisional_branch: DEV, visible: 'README.md', max_workers: 3, after_merge: '', by_rule: 'on', ...settings }, ...more }); return said.join('\n'); };
  // A checkout of a branch, and a commit in it that somebody makes by hand.
  w.clone = (branch) => { const m = tmp(); sh(['clone', '-q', '-b', branch, `file://${w.git}`, m]); return m; };
  w.put = (m, files, message) => { for (const [f, t] of Object.entries(files)) { if (t == null) fs.unlinkSync(path.join(m, f)); else fs.writeFileSync(path.join(m, f), t); } sh(['add', '-A'], m); sh(['commit', '-q', '-m', message], m); };
  w.main = (files, message = 'By hand') => { const m = w.clone('main'); w.put(m, files, message); sh(['push', '-q', 'origin', 'main'], m); };
  // Work that somebody merges into the shared branch by hand: `from` is the start of its branch, `more` a repair in the merge itself.
  w.hand = (n, files, message, { from = DEV, more = null } = {}) => {
    const m = w.clone(DEV);
    sh(['checkout', '-q', '-b', `provisional/${n}`, `origin/${from}`], m);
    w.put(m, files, `Work ${n}`);
    sh(['checkout', '-q', DEV], m);
    if (!more) sh(['merge', '-q', '--no-ff', '-m', message, `provisional/${n}`], m);
    else { sh(['merge', '-q', '--no-ff', '--no-commit', `provisional/${n}`], m); w.put(m, more, message); }
    sh(['push', '-q', 'origin', DEV], m);
  };
  // An output that waits, whose branch somebody made without a claim.
  w.waits = (n) => { w.issues[n].notes.push({ id: 1, body: `Handed in (wait-output).${headMark(w.tip(`work/ER1.${n}`))}`, author_association: 'NONE', user: { login: 'github-actions[bot]' }, created_at: new Date().toISOString() }); w.pulls.push(`work/ER1.${n}`); };
  // A build that is handed in and that the command has not joined: `provisional` as the mark says.
  w.handed = (n, mark = true) => {
    Object.assign(issues[n], { body: bodyOf(n), labels: ['se:package', ...(mark ? ['se:provisional'] : []), 'se:wait-output'].map((name) => ({ name })) });
    w.waits(n);
    if (mark) { const c = issues[n].notes[issues[n].notes.length - 1]; c.body = c.body.replace('\n\n<!-- flow:head', `${provisional.mark([])}\n\n<!-- flow:head`); }
  };
  // The branch of an issue as a checkout, and back again.
  w.send = (m, ...more) => sh(['push', '-q', 'origin', 'HEAD', ...more], m);
  // A merge that somebody solves by hand: these files as they say, in one commit with these words.
  w.solve = (branch, from, files, message) => {
    const m = w.clone(branch);
    try { sh(['merge', '-q', '--no-ff', '--no-commit', `origin/${from}`], m); } catch { /* it conflicts: the files say how it goes on */ }
    w.put(m, files, message);
    w.send(m);
  };
  w.files = (ref) => sh(['ls-tree', '-r', '--name-only', ref], w.git).split('\n').filter((f) => /\.txt$/.test(f));
  w.show = (ref, f) => sh(['show', `${ref}:${f}`], w.git);
  w.at = (n) => (issues[n].state === 'closed' ? 'closed' : names(issues[n]).filter((l) => l !== 'se:package').sort().join(' '));
  w.words = (n) => issues[n].notes.map((c) => c.body).join('\n----\n');
  w.log = (ref) => sh(['log', '--first-parent', '--format=%s', ref], w.git).split('\n');
  return w;
}

// `run` gets a world with these issues, and the world goes afterwards.
const within = (cards, run, how) => async () => { const w = await start(cards, how); try { await run(w); } finally { await w.close(); } };

module.exports = { DEV, PLAIN, DESIGN, bodyOf, deciding, start, within };

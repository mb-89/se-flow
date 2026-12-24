// GitHub Actions and GitHub on this machine, as far as the runner's workflow uses them (test/split.test.js): it runs a
// workflow's text, job by job. Each job has a workspace, a home and a token of its own (GitHub's pages: a new machine
// for each job, and a token with the job's permissions). The token opens on the fake GitHub only what the job's
// `permissions:` name. Nothing here reaches the network: `curl`, `npm` and `claude` are stubs on the PATH, and node's https goes to a server
// of the test.
'use strict';
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { CLAUDE_CODE } = require('../src/node/runner/agent.js');
const { tmp } = require('./tmp.js');

const FLOW_HTML = require('./built.js');
const sh = (args, cwd) => {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};

// ---------- the workflow's text ----------

const deeper = (text, n) => new RegExp(`^ {${n}}\\S`).test(text);
// The keys of a block at the indent n: { key: { value, lines } }.
function keys(lines, n) {
  const out = {};
  let at = null;
  for (const l of lines) {
    if (/^\s*#/.test(l) || !l.trim()) { if (at) at.lines.push(l); continue; }
    const m = deeper(l, n) && /^\s*([\w-]+):(?:\s+(.*))?$/.exec(l);
    if (m) out[m[1]] = at = { value: m[2] || '', lines: [] };
    else if (at) at.lines.push(l);
  }
  return out;
}
const map = (k, n) => Object.fromEntries(Object.entries(k ? keys(k.lines, n) : {}).map(([a, b]) => [a, b.value === '|' ? b.lines.filter((l) => !l.trim() || l.search(/\S/) >= n + 2).map((l) => l.slice(n + 2)).join('\n').trim() : b.value.replace(/^(["'])(.*)\1$/, '$2')]));
function stepsOf(k) {
  const out = [];
  for (const l of k ? k.lines : []) {
    if (/^ {6}- /.test(l)) out.push([l.replace('- ', '  ')]);
    else if (out.length) out[out.length - 1].push(l);
  }
  return out.map((lines) => {
    const s = keys(lines, 8);
    return { ...map({ lines }, 8), with: map(s.with, 10), env: map(s.env, 10) };
  });
}
// { env, jobs: { <id>: { needs, if, permissions, env, outputs, steps } } } of a workflow's text.
function parse(text) {
  const top = keys(text.split('\n'), 0);
  const jobs = Object.fromEntries(Object.entries(keys(top.jobs.lines, 2)).map(([id, j]) => {
    const k = keys(j.lines, 4);
    const own = k.permissions ? map(k.permissions, 6) : map(top.permissions, 2);
    return [id, { ...map({ lines: j.lines }, 4), needs: ((k.needs || {}).value || '').replace(/[[\]\s]/g, '').split(',').filter(Boolean), permissions: own, env: map(k.env, 6), outputs: map(k.outputs, 6), steps: stepsOf(k.steps) }];
  }));
  return { top: map({ lines: text.split('\n') }, 0), env: map(top.env, 2), jobs };
}

// ---------- GitHub ----------

const RIGHTS = [[/^issues/, 'issues'], [/^(git|branches|commits|contents|compare)\b/, 'contents'], [/^pulls\/\d+\/merge/, 'contents'], [/^pulls/, 'pull-requests'], [/^actions/, 'actions'], [/^check-runs/, 'checks'], [/^rules/, 'contents'], [/^statuses/, 'statuses']];
const names = (i) => i.labels.map((l) => l.name);
// The mark of this process in the tokens of its jobs: a job that looks through the whole machine sees those of other test files too.
const OWN = `_p${process.pid}`;


// It keeps the runs of its workflows (`runs`), the ones that wait to start (`queue`: { file, ref, inputs, run }), and the pull requests.
// `check(ref, sha)` gives the conclusion of a run of check.yml, which ends at once. `shift` moves its clock, and the clock of
// each program of a run.
// { issues: { <n>: issue with `notes` }, git: the bare repository, tokens: { <token>: permissions }, calls, refused }.
async function github({ issues = {}, files = {}, branches = {} } = {}) {
  const git = tmp();
  sh(['init', '-q', '--bare', '-b', 'main', git]);
  const seed = tmp();
  sh(['init', '-q', '-b', 'main', seed]);
  const commit = (all, message) => {
    for (const [f, text] of Object.entries(all)) { fs.mkdirSync(path.dirname(path.join(seed, f)), { recursive: true }); fs.writeFileSync(path.join(seed, f), text); }
    sh(['add', '-A'], seed);
    sh(['commit', '-q', '--allow-empty', '-m', message], seed);
  };
  commit({ 'README.md': 'the project\n', ...files }, 'base');
  for (const [name, own] of Object.entries(branches)) { sh(['checkout', '-q', '-b', name, 'main'], seed); commit(own, `the start of ${name}`); }
  sh(['push', '-q', git, '--all'], seed);
  const world = { git, issues, tokens: {}, calls: [], refused: [], api: { status: 200, body: { content: [] } }, runs: [], queue: [], pulls: [], mergedPulls: {}, allows: {}, shift: 0, checks: [], check: () => 'success', statuses: [], rules: null };
  const now = () => new Date(Date.now() + world.shift).toISOString();
  const quiet = (...args) => { const r = spawnSync('git', args, { cwd: git, encoding: 'utf8' }); return r.status === 0 ? r.stdout.trim() : ''; };
  const summary = (i) => ({ blocked_by: (i.blockedBy || []).filter((n) => issues[n].state === 'open').length, blocking: Object.values(issues).filter((x) => x.state === 'open' && (x.blockedBy || []).includes(i.number)).length });
  const seen = (i) => ({ ...i, repository_url: 'https://api.github.com/repos/o/r', comments: i.notes.length, issue_dependencies_summary: summary(i) });
  // A run starts to wait; a check ends at once.
  world.dispatch = (file, ref, inputs = {}) => {
    const card = inputs.card ? ` #${inputs.card} ${inputs.ask || ''}` : '';
    const run = { id: 7000 + world.runs.length, name: file.replace('.yml', ''), display_title: file.replace('.yml', '') + card, path: `.github/workflows/${file}`, status: 'queued', conclusion: null, run_attempt: 1, created_at: now(), html_url: `https://github.com/o/r/actions/runs/${7000 + world.runs.length}` };
    world.runs.unshift(run);
    if (file === 'check.yml') {
      Object.assign(run, { head_sha: world.tip(ref), status: 'completed', conclusion: world.check(ref, world.tip(ref), 1) });
      world.checks.push({ ref, sha: run.head_sha, conclusion: run.conclusion });
    } else world.queue.push({ file, ref, inputs, run });
    return run;
  };
  const answer = (method, p, body) => {
    if (/^issues\/comments\?/.test(p)) return [200, /page=1$/.test(p) ? Object.values(issues).flatMap((i) => i.notes) : []];
    const log = /^actions\/jobs\/(\d+)\/logs$/.exec(p);
    if (log) return [200, world.logs || '', true];
    if (/^actions\/workflows\?/.test(p)) return [200, { workflows: [] }];
    const once = method === 'POST' && /^actions\/runs\/(\d+)\/rerun-failed-jobs$/.exec(p);
    // The next attempt of a check: it ends at once too, on the same commit.
    if (once) { const r = world.runs.find((x) => String(x.id) === once[1]); r.run_attempt += 1; r.conclusion = world.check('', r.head_sha, r.run_attempt); return [201, {}]; }
    const act = /^actions\/(?:workflows\/([\w-]+\.yml)\/(dispatches|runs)|runs\/(\d+)(\/jobs)?)/.exec(p);
    if (act) {
      if (act[2] === 'dispatches') return [200, { workflow_run_id: world.dispatch(act[1], body.ref, body.inputs).id }];
      if (act[2]) return [200, { workflow_runs: world.runs.filter((r) => r.path.endsWith(`/${act[1]}`)) }];
      const r = world.runs.find((x) => String(x.id) === act[3]);
      // GitHub shows a new run a moment after it gave its id (`late`: the reads of a check that come too early).
      if (r && world.late && !act[4] && r.path.endsWith('/check.yml')) { world.late -= 1; return [404, { message: 'Not Found' }]; }
      return act[4] ? [200, { jobs: world.jobs && r.path.endsWith('/check.yml') ? world.jobs(r) : [{ id: r.id, name: 'check', conclusion: r.conclusion, steps: [{ name: 'Tests', conclusion: r.conclusion }] }] }] : r ? [200, r] : [404, { message: 'Not Found' }];
    }
    // The annotations of a job, from the lines it printed (`printed`: by the run's id).
    const notes = /^check-runs\/(\d+)\/annotations/.exec(p);
    if (notes) return [200, [...((world.printed || {})[notes[1]] || '').matchAll(/^::(?:notice|error) title=([\w-]+)::(.*)$/gm)].map(([, title, text]) => ({ title, message: text.replace(/%0A/g, '\n').replace(/%25/g, '%') }))];
    const part = /^git\/(ref|refs|commits)(?:\/(?:heads\/)?(.*))?$/.exec(p);
    if (part && world.plumbing) {
      const [, what, name] = part;
      if (what === 'ref') { const sha = quiet('rev-parse', '-q', '--verify', `refs/heads/${name}`); return sha ? [200, { object: { sha } }] : [404, { message: 'Not Found' }]; }
      if (what === 'commits' && method === 'GET') return [200, { tree: { sha: quiet('rev-parse', `${name}^{tree}`) } }];
      if (what === 'commits') return [201, { sha: sh(['commit-tree', body.tree, ...body.parents.flatMap((x) => ['-p', x]), '-m', body.message], git) }];
      sh(['update-ref', method === 'POST' ? body.ref : `refs/heads/${name}`, body.sha], git);
      return [200, {}];
    }
    // The newest commit of a path since a time, and the files of a commit with the moves that git sees.
    const path_ = /^commits\?sha=([^&]*)&path=([^&]*)&since=([^&]*)&per_page=1$/.exec(p);
    if (path_) { const [ref, file, since] = path_.slice(1).map(decodeURIComponent); return [200, quiet('log', '-1', '--format=%H', `--since=${since}`, ref, '--', file).split('\n').filter(Boolean).map((sha) => ({ sha }))]; }
    const its = /^commits\/(\w+)\?page=1$/.exec(p);
    if (its) return [200, { files: quiet('show', '-M', '--name-status', '--format=', its[1]).split('\n').filter(Boolean).map((l) => { const [s, a, b] = l.split('\t'); return b ? { status: 'renamed', previous_filename: a, filename: b } : { status: { A: 'added', D: 'removed' }[s] || 'modified', filename: a }; }) }];
    if (/^commits\?sha=/.test(p) && world.plumbing) return [200, quiet('log', '-z', '--format=%B', decodeURIComponent(/sha=([^&]*)/.exec(p)[1])).split('\0').map((message) => ({ commit: { message } }))];
    const one = /^issues\/(\d+)(?:\/(comments|labels|events|dependencies)(?:\/([^?]+))?)?/.exec(p);
    if (one) {
      const i = issues[one[1]];
      if (!i) return [404, { message: 'Not Found' }];
      if (method === 'GET' && one[2] === 'dependencies') return [200, Object.values(issues).filter((x) => (/blocked_by/.test(one[3]) ? (i.blockedBy || []).includes(x.number) : (x.blockedBy || []).includes(i.number))).map(seen)];
      if (method === 'GET') return [200, one[2] === 'comments' ? i.notes : one[2] ? [] : seen(i)];
      i.updated_at = now();
      if (one[2] === 'comments') i.notes.push({ id: i.notes.length + 1, body: body.body, author_association: 'NONE', user: { login: 'github-actions[bot]' }, created_at: now() });
      else if (one[2] === 'labels' && method === 'POST') i.labels.push(...body.labels.filter((name) => !names(i).includes(name)).map((name) => ({ name })));
      else if (one[2] === 'labels') i.labels = i.labels.filter((l) => l.name !== decodeURIComponent(one[3]));
      else Object.assign(i, body);
      return [200, {}];
    }
    if (method === 'POST' && p === 'issues') {
      const number = Math.max(0, ...Object.keys(issues).map(Number)) + 1;
      issues[number] = { id: 9000 + number, number, title: body.title, body: body.body, state: 'open', labels: body.labels.map((name) => ({ name })), user: { login: 'person' }, author_association: 'OWNER', created_at: now(), updated_at: now(), notes: [] };
      return [201, seen(issues[number])];
    }
    if (/^issues\?/.test(p)) {
      const q = new URLSearchParams(p.slice(7));
      const [want, size, page] = [q.get('labels').split(','), Number(q.get('per_page') || 30), Number(q.get('page') || 1)];
      return [200, Object.values(issues).filter((i) => i.state === 'open' && want.every((l) => names(i).includes(l))).slice(size * (page - 1), size * page).map(seen)];
    }
    const between = /^compare\/(.+)\.\.\.(.+)$/.exec(decodeURIComponent(p));
    if (between) {
      const [from, to] = between.slice(1).map((x) => quiet('rev-parse', '-q', '--verify', `${decodeURIComponent(x)}^{commit}`));
      if (!from || !to) return [404, { message: 'Not Found' }];
      const files = quiet('diff', '--numstat', '--no-renames', '-z', `${from}...${to}`).split('\0').filter(Boolean).map((l) => l.split('\t')).map(([a, d, filename]) => ({ filename, additions: Number(a) || 0, deletions: Number(d) || 0 }));
      return [200, { merge_base_commit: { sha: quiet('merge-base', from, to) }, files }];
    }
    const there = /^contents\/([^?]+)\?ref=(.+)$/.exec(p);
    if (there) {
      const r = spawnSync('git', ['cat-file', 'blob', `${decodeURIComponent(there[2])}:${decodeURIComponent(there[1])}`], { cwd: git });
      return r.status === 0 ? [200, { encoding: 'base64', content: r.stdout.toString('base64') }] : [404, { message: 'Not Found' }];
    }
    const branch = /^branches\/(.*)/.exec(p);
    if (branch) return spawnSync('git', ['rev-parse', '-q', '--verify', `refs/heads/${branch[1]}`], { cwd: git }).status === 0 ? [200, { name: branch[1], commit: { sha: quiet('rev-parse', `refs/heads/${branch[1]}`) } }] : [404, { message: 'Branch not found' }];
    if (/^rules\//.test(p)) return [200, world.branchRules || []];
    const pull = (i) => ({ number: 31 + i, head: { ref: world.pulls[i], sha: (world.mergedPulls[i] || {}).head || quiet('rev-parse', '-q', '--verify', `refs/heads/${world.pulls[i]}`) }, merged_at: (world.mergedPulls[i] || {}).at || null, merge_commit_sha: (world.mergedPulls[i] || {}).sha || null, html_url: `https://github.com/o/r/pull/${31 + i}` });
    // As GitHub does: one open pull request for a branch.
    if (method === 'POST' && p === 'pulls' && world.pulls.some((h, i) => h === body.head && !world.mergedPulls[i])) return [422, { message: `A pull request already exists for o:${body.head}.` }];
    if (method === 'POST' && p === 'pulls') { world.pulls.push(body.head); return [201, pull(world.pulls.length - 1)]; }
    if (/^pulls\?/.test(p) && world.plumbing) return [200, world.pulls.map((h, i) => i).filter((i) => decodeURIComponent(p).endsWith(`:${world.pulls[i]}`) && !!world.mergedPulls[i] === /state=closed/.test(p)).map(pull)];
    if (/^statuses\//.test(p)) { world.statuses.push({ sha: p.slice(9), ...body }); return [201, {}]; }
    // The merge of a pull request. `rules` stands for a rule of main: { check, strict }. The check of a run that was started by hand
    // does not count for it (GitHub's page "Troubleshooting required status checks"), a status does.
    const into = /^pulls\/(\d+)\/merge$/.exec(p);
    if (into) {
      const head = world.pulls[into[1] - 31];
      if (world.mergedPulls[into[1] - 31]) return [405, { message: 'Pull Request is not mergeable' }];
      if ((world.only || ['merge', 'squash', 'rebase']).indexOf(body.merge_method) < 0) return [405, { message: `${{ merge: 'Merge commits', squash: 'Squash merges', rebase: 'Rebase merges' }[body.merge_method]} are not allowed on this repository.` }];
      const tip = world.tip(head);
      if (world.onMerge) world.onMerge(head);
      const main = world.tip('main');
      if (body.sha !== tip) return [409, { message: 'Head branch was modified. Review and try the merge again.' }];
      if (world.rules && world.rules.refuses) return [405, { message: world.rules.refuses }];
      if (world.rules && !world.statuses.some((s) => s.sha === tip && s.state === 'success' && s.context === world.rules.check)) return [405, { message: `Required status check "${world.rules.check}" is expected.` }];
      const base = quiet('merge-base', main, tip);
      if (world.rules && world.rules.strict && base !== main) return [405, { message: 'The head branch is not up to date with the base branch.' }];
      const tree = quiet('merge-tree', '--write-tree', main, tip).split('\n')[0];
      const sha = sh(['commit-tree', tree, '-p', main, ...(body.merge_method === 'merge' ? ['-p', tip] : []), '-m', `${body.commit_title}\n\n${body.commit_message}`], git);
      sh(['update-ref', 'refs/heads/main', sha], git);
      world.mergedPulls[into[1] - 31] = { head: tip, at: now(), sha };
      if (world.loses) { world.loses = false; return [502, { message: 'Bad Gateway' }]; }
      return [200, { sha, merged: true }];
    }
    return [200, []];
  };
  const server = http.createServer((req, res) => {
    let text = '';
    req.on('data', (d) => { text += d; });
    req.on('end', () => {
      const say = ([status, body, raw]) => { res.writeHead(status); res.end(raw ? body : JSON.stringify(body)); };
      const host = req.headers['x-host'];
      if (host === 'api.anthropic.com') { say(/oauth/.test(req.url) ? [200, { access_token: 'sk-ant-oat01-x', expires_in: 600 }] : [world.api.status, world.api.body]); return; }
      if (host === 'identity') { say([200, { value: 'jwt' }]); return; }
      const p = req.url.replace('/repos/o/r/', '');
      const token = String(req.headers.authorization || '').replace(/^\w+ /, '');
      // Every token reads the repository itself.
      if (req.url === '/repos/o/r') { say([200, { default_branch: 'main', ...world.allows }]); return; }
      const need = RIGHTS.find(([re]) => re.test(p))[1];
      const has = (world.tokens[token] || {})[need];
      world.calls.push(`${req.method} ${p}`);
      if (!(has === 'write' || (has === 'read' && req.method === 'GET'))) { world.refused.push(`${token}: ${req.method} ${p}`); say([403, { message: 'Resource not accessible by integration' }]); return; }
      const fault = world.fails && world.fails(req.method, p, token);
      if (fault) { say(fault); return; }
      say(answer(req.method, p, text ? JSON.parse(text) : null));
    });
  });
  await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); });
  world.port = server.address().port;
  world.close = () => new Promise((ok) => { server.closeAllConnections(); server.close(ok); });
  world.tip = (name) => sh(['rev-parse', `refs/heads/${name}`], git);
  return world;
}

// ---------- a run ----------

const script = (file, text) => fs.writeFileSync(file, text, { mode: 0o755 });

// Runs the text. o: { world, inputs, secrets, vars, agent: the shell text of the agent's work ($OUT is its out folder),
// lost: (artifact) => whether its download fails, dies: (job, step) => whether the machine of the job is lost before that step, only: the jobs to run, given: the
// results of an earlier attempt, beside: other runs go on, so what changes in git may be theirs }. Answers { jobs: { <id>: { result, outputs, steps, log } }, artifacts, looks }.
async function runFlow(text, o) {
  const { world, inputs = {}, secrets = { ANTHROPIC_API_KEY: 'sk-key' }, vars = {}, agent = 'true', dies = () => false, lost = () => false, attempt = 1, event = null, runId = '1234567', beside = false, given = { jobs: {}, artifacts: {} }, only = null } = o;
  const flow = parse(text);
  const bin = tmp();
  const looks = path.join(bin, 'looks');
  script(path.join(bin, 'curl'), `#!/bin/bash\nwhile [ $# -gt 0 ]; do [ "$1" = -o ] && { cp ${FLOW_HTML} "$2"; exit; }; shift; done; echo look >> ${looks}\n`);
  script(path.join(bin, 'npm'), '#!/bin/bash\nexit 1\n');
  // The agent acknowledges first (one word); its work is the second call.
  script(path.join(bin, 'claude'), `#!/bin/bash\n[ "$1" = --version ] && { echo '${CLAUDE_CODE.version} (Claude Code)'; exit; }\nif [ "$2" != 'Answer with the one word: ready' ]; then export OUT="$PWD/.flow-runner/out"\n${agent}\nfi\necho '{"type":"result","subtype":"success","is_error":false,"num_turns":1,"total_cost_usd":0.1,"duration_ms":1,"result":"ready"}'\n`);
  script(path.join(bin, 'shim.js'), `const http = require('http');\n${world.shift ? `const D = Date; global.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(D.now() + ${world.shift}); } static now() { return D.now() + ${world.shift}; } };\n` : ''}require('https').request = (u, init, done) => { const url = new URL(u); return http.request({ host: '127.0.0.1', port: ${world.port}, path: url.pathname + url.search, method: init.method, headers: { ...init.headers, 'x-host': url.host } }, done); };\n`);
  fs.writeFileSync(path.join(bin, 'event.json'), JSON.stringify(event ? event.payload : { inputs }));
  const run = { jobs: { ...given.jobs }, artifacts: { ...given.artifacts } };
  for (const [id, job] of Object.entries(flow.jobs)) {
    if (only && !only.includes(id)) continue;
    const at = { always: () => true, needs: Object.fromEntries(job.needs.map((n) => [n, run.jobs[n]])), inputs, secrets, vars, github: { token: `${beside ? 'beside' : 'ghs'}_${id}${attempt}${beside ? `_${runId}` : ''}${OWN}`, event: event ? event.payload : {} }, runner: {}, steps: new Proxy({}, { get: (all, k) => all[k] || { outputs: {} } }), toJSON: JSON.stringify };
    const value = (x, more) => String(x).replace(/\$\{\{(.*?)\}\}/g, (m, e) => { const all = { ...at, ...more }; const v = new Function(...Object.keys(all), `return (${e});`)(...Object.values(all)); return v == null || v === false ? '' : v; });
    const texts = (m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, value(v)]));
    const good = job.needs.every((n) => run.jobs[n].result === 'success');
    if (!(job.if ? value(job.if) && (good || /always\(\)/.test(job.if)) : good)) { run.jobs[id] = { result: 'skipped', outputs: {}, steps: {}, log: '' }; continue; }
    const machine = tmp();
    const workspace = path.join(machine, 'workspace');
    fs.mkdirSync(workspace);
    world.tokens[at.github.token] = job.permissions;
    fs.writeFileSync(path.join(machine, '.gitconfig'), `[url "file://${world.git}"]\n\tinsteadOf = https://github.com/o/r.git\n`);
    const files = Object.fromEntries(['GITHUB_ENV', 'GITHUB_PATH', 'GITHUB_OUTPUT', 'GITHUB_STEP_SUMMARY'].map((k) => [k, path.join(machine, k)]));
    const env = {
      PATH: `${bin}:${process.env.PATH}`, HOME: machine, RUNNER_TEMP: machine, TMPDIR: machine, FLOW_CACHE: 'off', NODE_OPTIONS: `--require ${path.join(bin, 'shim.js')}`,
      GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: 'o/r', GITHUB_REF_NAME: 'main', GITHUB_RUN_ID: String(runId), GITHUB_RUN_ATTEMPT: String(attempt), GITHUB_API_URL: 'https://api.github.com', GITHUB_EVENT_NAME: event ? event.name : 'workflow_dispatch', GITHUB_EVENT_PATH: path.join(bin, 'event.json'), ...files,
      ...(job.permissions['id-token'] === 'write' ? { ACTIONS_ID_TOKEN_REQUEST_URL: 'https://identity/token?x=1', ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'runtime-token' } : {}),
    };
    const own = {};
    const paths = [];
    const got = { result: 'success', outputs: {}, steps: {}, log: '' };
    const before = sh(['for-each-ref'], world.git);
    for (const s of job.steps) {
      if (dies(id, s.name)) { got.result = 'failure'; break; }
      if (got.result !== 'success' && !/always\(\)/.test(s.if || '')) continue;
      if (s.if && !value(s.if)) continue;
      let ok = true;
      if (/^actions\/checkout/.test(s.uses)) {
        const tree = path.resolve(workspace, s.with.path || '.');
        for (const a of [['init', '-q', tree], ['-C', tree, 'remote', 'add', 'origin', `file://${world.git}`], ['-C', tree, 'fetch', '-q', 'origin', '+refs/heads/*:refs/remotes/origin/*'], ['-C', tree, 'checkout', '-q', '-B', 'main', 'origin/main']]) sh(a);
      } else if (/^actions\/upload-artifact/.test(s.uses)) {
        const all = value(s.with.path).split('\n').map((f) => path.resolve(workspace, f.trim())).filter((f) => fs.existsSync(f));
        const kept = tmp();
        for (const f of all) fs.cpSync(f, fs.statSync(f).isDirectory() ? kept : path.join(kept, path.basename(f)), { recursive: true, dereference: true });
        ok = !(s.with.name in run.artifacts) && (all.length > 0 || s.with['if-no-files-found'] !== 'error');
        if (ok && all.length) run.artifacts[s.with.name] = kept;
        if (s.id) at.steps[s.id] = { outputs: { 'artifact-id': ok && all.length ? '1' : '' } };
      } else if (/^actions\/download-artifact/.test(s.uses)) {
        ok = s.with.name in run.artifacts && !lost(s.with.name);
        if (ok) fs.cpSync(run.artifacts[s.with.name], path.resolve(workspace, s.with.path), { recursive: true });
      } else if (s.run) {
        const file = path.join(machine, 'step.sh');
        fs.writeFileSync(file, value(s.run));
        fs.writeFileSync(files.GITHUB_OUTPUT, '');
        const child = spawn('bash', ['-e', file], { cwd: workspace, stdio: ['ignore', 'pipe', 'pipe'], env: { ...env, ...own, ...texts(flow.env), ...texts(job.env), ...texts(s.env), PATH: [...paths, env.PATH].join(':') } });
        for (const x of [child.stdout, child.stderr]) x.on('data', (d) => { got.log += d; });
        ok = (await new Promise((done) => { child.on('exit', done); })) === 0;
        const lines = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean) : []);
        const pairs = (f) => Object.fromEntries(lines(f).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
        Object.assign(own, pairs(files.GITHUB_ENV));
        paths.unshift(...lines(files.GITHUB_PATH));
        if (s.id) at.steps[s.id] = { outputs: new Proxy(pairs(files.GITHUB_OUTPUT), { get: (all, k) => all[k] || '' }) }; // GitHub reads an output that is not there as ''
      }
      if (s.name) got.steps[s.name] = ok ? 'success' : 'failure';
      if (!ok && s['continue-on-error'] !== 'true') got.result = 'failure';
    }
    // The machine is gone with its job: what a step left running ends here.
    for (const p of fs.readdirSync('/proc').filter((x) => /^\d+$/.test(x))) {
      try { if (fs.readFileSync(`/proc/${p}/environ`, 'utf8').split('\0').includes(`HOME=${machine}`)) process.kill(Number(p), 'SIGKILL'); } catch (e) { /* gone, or not ours */ }
    }
    if (!beside && job.permissions.contents !== 'write' && sh(['for-each-ref'], world.git) !== before) throw new Error(`the job ${id} pushed, and its permissions do not let it`);
    got.outputs = texts(job.outputs);
    run.jobs[id] = got;
  }
  run.looks = fs.existsSync(looks) ? fs.readFileSync(looks, 'utf8').split('\n').length - 1 : 0;
  return run;
}

module.exports = { parse, names, github, runFlow, sh, OWN };

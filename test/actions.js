// GitHub Actions and GitHub on this machine, as far as the runner's workflow uses them (test/split.test.js): it runs a
// workflow's text, job by job. Each job has a workspace, a home and a token of its own (GitHub's pages: a new machine
// for each job, and a token with the job's permissions). The token opens on the fake GitHub only what the job's
// `permissions:` name. Nothing here reaches the network: `curl`, `npm` and `claude` are stubs on the PATH, and node's https goes to a server
// of the test.
'use strict';
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { CLAUDE_CODE } = require('../src/node/runner/agent.js');

const FLOW_HTML = path.join(__dirname, '..', 'flow.html');
const made = [];
const tmp = () => { made.push(fs.mkdtempSync(path.join(os.tmpdir(), 'flow-actions-'))); return made[made.length - 1]; };
// The folders of this process go with it.
process.on('exit', () => { for (const dir of made) fs.rmSync(dir, { recursive: true, force: true }); });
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
const map = (k, n) => Object.fromEntries(Object.entries(k ? keys(k.lines, n) : {}).map(([a, b]) => [a, b.value === '|' ? b.lines.map((l) => l.slice(n + 2)).join('\n').trim() : b.value.replace(/^(["'])(.*)\1$/, '$2')]));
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

const RIGHTS = [[/^issues/, 'issues'], [/^(git|branches|commits|contents)\b/, 'contents'], [/^pulls/, 'pull-requests'], [/^actions/, 'actions']];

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
  const world = { git, issues, tokens: {}, calls: [], refused: [], api: { status: 200, body: { content: [] } } };
  const answer = (method, p, body) => {
    const one = /^issues\/(\d+)(?:\/(comments|labels|events|dependencies)(?:\/([^?]+))?)?/.exec(p);
    if (one) {
      const i = issues[one[1]];
      if (!i) return [404, { message: 'Not Found' }];
      if (method === 'GET') return [200, one[2] === 'comments' ? i.notes : one[2] ? [] : { ...i, comments: i.notes.length }];
      if (one[2] === 'comments') i.notes.push({ id: i.notes.length + 1, body: body.body, author_association: 'NONE', user: { login: 'github-actions[bot]' }, created_at: new Date().toISOString() });
      else if (one[2] === 'labels' && method === 'POST') i.labels.push(...body.labels.map((name) => ({ name })));
      else if (one[2] === 'labels') i.labels = i.labels.filter((l) => l.name !== decodeURIComponent(one[3]));
      else Object.assign(i, body);
      return [200, {}];
    }
    if (/^issues\?/.test(p)) return [200, /package/.test(p) ? Object.values(issues).map((i) => ({ ...i, comments: i.notes.length })) : []];
    const branch = /^branches\/(.*)/.exec(p);
    if (branch) return spawnSync('git', ['rev-parse', '-q', '--verify', `refs/heads/${branch[1]}`], { cwd: git }).status === 0 ? [200, { name: branch[1] }] : [404, { message: 'Branch not found' }];
    if (method === 'POST' && p === 'pulls') return [201, { number: 31, html_url: 'https://github.com/o/r/pull/31' }];
    return [200, []];
  };
  const server = http.createServer((req, res) => {
    let text = '';
    req.on('data', (d) => { text += d; });
    req.on('end', () => {
      const say = ([status, body]) => { res.writeHead(status); res.end(JSON.stringify(body)); };
      const host = req.headers['x-host'];
      if (host === 'api.anthropic.com') { say(/oauth/.test(req.url) ? [200, { access_token: 'sk-ant-oat01-x', expires_in: 600 }] : [world.api.status, world.api.body]); return; }
      if (host === 'identity') { say([200, { value: 'jwt' }]); return; }
      const p = req.url.replace('/repos/o/r/', '');
      const token = String(req.headers.authorization || '').replace(/^\w+ /, '');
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
// results of an earlier attempt }. Answers { jobs: { <id>: { result, outputs, steps, log } }, artifacts, looks }.
async function runFlow(text, o) {
  const { world, inputs = {}, secrets = { ANTHROPIC_API_KEY: 'sk-key' }, vars = {}, agent = 'true', dies = () => false, lost = () => false, attempt = 1, given = { jobs: {}, artifacts: {} }, only = null } = o;
  const flow = parse(text);
  const bin = tmp();
  const looks = path.join(bin, 'looks');
  script(path.join(bin, 'curl'), `#!/bin/bash\nwhile [ $# -gt 0 ]; do [ "$1" = -o ] && { cp ${FLOW_HTML} "$2"; exit; }; shift; done; echo look >> ${looks}\n`);
  script(path.join(bin, 'npm'), '#!/bin/bash\nexit 1\n');
  // The agent acknowledges first (one word); its work is the second call.
  script(path.join(bin, 'claude'), `#!/bin/bash\n[ "$1" = --version ] && { echo '${CLAUDE_CODE.version} (Claude Code)'; exit; }\nif [ "$2" != 'Answer with the one word: ready' ]; then export OUT="$PWD/.flow-runner/out"\n${agent}\nfi\necho '{"type":"result","subtype":"success","is_error":false,"num_turns":1,"total_cost_usd":0.1,"duration_ms":1,"result":"ready"}'\n`);
  script(path.join(bin, 'shim.js'), `const http = require('http');\nrequire('https').request = (u, init, done) => { const url = new URL(u); return http.request({ host: '127.0.0.1', port: ${world.port}, path: url.pathname + url.search, method: init.method, headers: { ...init.headers, 'x-host': url.host } }, done); };\n`);
  fs.writeFileSync(path.join(bin, 'event.json'), JSON.stringify({ inputs }));
  const run = { jobs: { ...given.jobs }, artifacts: { ...given.artifacts } };
  for (const [id, job] of Object.entries(flow.jobs)) {
    if (only && !only.includes(id)) continue;
    const at = { always: () => true, needs: Object.fromEntries(job.needs.map((n) => [n, run.jobs[n]])), inputs, secrets, vars, github: { token: `ghs_${id}${attempt}` }, runner: {}, steps: new Proxy({}, { get: (all, k) => all[k] || { outputs: {} } }), toJSON: JSON.stringify };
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
      GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: 'o/r', GITHUB_REF_NAME: 'main', GITHUB_RUN_ID: '1234567', GITHUB_RUN_ATTEMPT: String(attempt), GITHUB_API_URL: 'https://api.github.com', GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_EVENT_PATH: path.join(bin, 'event.json'), ...files,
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
    if (job.permissions.contents !== 'write' && sh(['for-each-ref'], world.git) !== before) throw new Error(`the job ${id} pushed, and its permissions do not let it`);
    got.outputs = texts(job.outputs);
    run.jobs[id] = got;
  }
  run.looks = fs.existsSync(looks) ? fs.readFileSync(looks, 'utf8').split('\n').length - 1 : 0;
  return run;
}

module.exports = { parse, github, runFlow, sh, tmp };

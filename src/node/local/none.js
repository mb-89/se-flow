// The connection outward "none" (SPEC R10.f): git and the project's own test command on this machine take the place of GitHub's branches,
// checks and merge. It answers the questions of the acts and of the merge in the words of GitHub's REST API, as src/store/door.js passes them on.
// Nothing here asks the network, a token or a remote of the project.
//
//   none({ dir, name })                    for the acts: they read and make branches in the project's own Git repository
//   none({ dir, name, folder, check })     for the merge: it works in a Git repository of its own (`tree`, <folder>/merge.git), which `sync` brings
//                                          up to date. Only a merge goes back, and only where it moves the base branch forward
//   -> { repo, request, tree, sync(), quiet(): when no check runs, close() }
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { git } = require('../runner/git.js');

const OWN = ['se-flow', 'se-flow@users.noreply.github.com'];
// The longest that a check may run, and how much of its output counts.
const CHECK_MS = 60 * 60000;
const MOST_LOG = 4 * 1024 * 1024;

const refuse = (cause, expected, remedy, status) => Object.assign(new Error(`${cause}; expected ${expected}; remedy: ${remedy}`), status ? { status } : {});
const missing = (what) => refuse(`${what} is not there`, 'one of this project', 'check its name', 404);

// Git of this machine alone: no hook of the project runs, and neither a submodule nor an object that a partial clone lacks is fetched.
const ALONE = ['core.hooksPath=/dev/null', 'gc.auto=0', 'maintenance.auto=false', 'submodule.recurse=false', 'fetch.recurseSubmodules=false'].flatMap((x) => ['-c', x]);
function gitIn(cwd) {
  const env = { ...process.env, GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0', GIT_AUTHOR_NAME: OWN[0], GIT_AUTHOR_EMAIL: OWN[1], GIT_COMMITTER_NAME: OWN[0], GIT_COMMITTER_EMAIL: OWN[1] };
  for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR']) delete env[k];
  const run = (...args) => git([...ALONE, ...args], { cwd, env });
  const quiet = (...args) => { try { return run(...args); } catch (e) { if (e.fault) throw e; return ''; } };
  return { run, quiet, at: (ref) => quiet('rev-parse', '-q', '--verify', '--end-of-options', `${ref}^{commit}`) };
}
const commitOf = (g, ref) => (/^[0-9a-f]{40}$/.test(ref) ? g.at(ref) : g.at(`refs/heads/${ref}`));

// Moves a branch of the project forward to the commit `sha`, which the repository `from` has. Where the branch is checked out, its files move too, and git
// refuses where that would lose a change that is not committed. `was`: where the branch must be, '' for a new one.
function forward(project, from, branch, sha, was) {
  const ref = `refs/heads/${branch}`;
  if (from !== project) {
    from.run('update-ref', 'refs/flow/out', sha);
    project.run('fetch', '-q', '--no-tags', '--no-write-fetch-head', from.dir, 'refs/flow/out');
  }
  if (was && project.quiet('merge-base', was, sha) !== was) throw refuse(`${branch} would not move forward`, 'a commit on top of it', 'bring the work up to date with it', 422);
  let at = '', tree = '';
  for (const l of project.run('worktree', 'list', '--porcelain').split('\n')) { if (l.startsWith('worktree ')) at = l.slice(9); if (l === `branch ${ref}`) tree = at; }
  if (project.at(ref) !== was) throw refuse(`${branch} has moved in the same moment`, 'the branch as it was read', 'the next look tries again', 409);
  if (!tree) { project.run('update-ref', ref, sha, was || '0'.repeat(40)); return; }
  try { gitIn(tree).run('merge', '-q', '--ff-only', '--no-verify-signatures', sha); } catch (e) {
    if (project.at(ref) !== was) throw refuse(`${branch} has moved in the same moment`, 'the branch as it was read', 'the next look tries again', 409);
    // No status: that is no answer to the merge, and the yes of the person stands until it goes.
    throw refuse(`${branch} is checked out in ${tree}, and git does not move its files (${e.message.split('\n').slice(0, 4).join(' ')})`, 'no change there that is not committed', 'commit it or put it away (git stash); the next look tries again');
  }
}

// ---------- the check ----------

// Runs the command on a commit, in a fresh copy of it with no remote. Answers when it has ended: { green, log }.
function runCheck(tree, commit, command, ended) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-check-'));
  const clean = () => { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch (e) { /* a program of the check holds a file; the folder is one of the system's own */ } };
  const g = gitIn(dir);
  try {
    g.run('clone', '-q', '--no-checkout', '--no-tags', tree, '.');
    g.run('remote', 'remove', 'origin');
    g.run('checkout', '-q', '--detach', commit);
  } catch (e) { clean(); throw e; }
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^GIT_|^NODE_TEST_CONTEXT$/.test(k)) delete env[k];
  const child = spawn(command, { shell: true, cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
  let log = '', late = false;
  const kill = () => { try { if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); else process.kill(-child.pid, 'SIGKILL'); } catch (e) { /* it has ended */ } };
  const timer = setTimeout(() => { late = true; kill(); }, CHECK_MS);
  const keep = (d) => { log = (log + d).slice(-MOST_LOG); };
  child.stdout.on('data', keep);
  child.stderr.on('data', keep);
  // What the command left running holds its output open: it goes with the command.
  child.on('exit', kill);
  let over = false;
  const end = (green, more = '') => { if (over) return; over = true; clearTimeout(timer); clean(); ended({ green, log: log + more }); };
  child.on('error', (e) => end(false, `\nThe command did not start: ${e.message}\n`));
  child.on('close', (code) => end(code === 0, late ? `\nIt was ended after ${CHECK_MS / 60000} minutes.\n` : code === 0 ? '' : `\nThe command ended with ${code}.\n`));
  return () => { kill(); clean(); };
}

// ---------- the connection ----------

function none({ dir, name, folder = '', check = '', base = 'main' }) {
  const top = gitIn(dir).run('rev-parse', '--show-toplevel');
  const project = Object.assign(gitIn(top), { dir: top });
  const repo = { owner: 'local', name: String(name || path.basename(top)).replace(/[^\w.-]+/g, '-') };
  repo.full = `${repo.owner}/${repo.name}`;
  const tree = folder && path.join(path.resolve(folder), 'merge.git'), logs = folder && path.join(path.resolve(folder), 'checks');
  let g = project;
  if (tree) {
    if (!fs.existsSync(path.join(tree, 'HEAD'))) {
      fs.mkdirSync(tree, { recursive: true });
      gitIn(tree).run('init', '-q', '--bare');
      // The merge fetches from `origin` and pushes to it: here that is this repository itself.
      gitIn(tree).run('config', 'remote.origin.url', '.');
    }
    g = Object.assign(gitIn(tree), { dir: tree });
  }
  // The branches of the project, as they are now. What the merge joined into a branch before is made again.
  const sync = () => { if (tree) g.run('fetch', '-q', '--prune', '--no-tags', '--no-write-fetch-head', top, `+refs/heads/${base}:refs/heads/${base}`, '+refs/heads/work/*:refs/heads/work/*'); };

  const runs = new Map(), stops = new Set(), waits = new Set();
  function start(run) {
    fs.mkdirSync(logs, { recursive: true });
    Object.assign(run, { status: 'in_progress', conclusion: null });
    const stop = runCheck(tree, run.head_sha, check, ({ green, log }) => {
      stops.delete(stop);
      fs.writeFileSync(path.join(logs, `${run.id}.log`), log);
      Object.assign(run, { status: 'completed', conclusion: green ? 'success' : 'failure' });
      if (!stops.size) { for (const w of waits) w(); waits.clear(); }
    });
    stops.add(stop);
  }
  function checks(method, p, body) {
    const [, id, what] = /^actions\/(?:runs|jobs)\/(\d+)(?:\/([\w-]+))?/.exec(p) || [];
    if (!id) {
      if (method !== 'POST' || !/\/dispatches$/.test(p)) return undefined;
      const head = commitOf(g, body.ref);
      if (!head) throw missing(`the branch ${body.ref}`);
      fs.mkdirSync(logs, { recursive: true });
      const n = Math.max(0, ...fs.readdirSync(logs).map((f) => parseInt(f, 10) || 0), ...runs.keys()) + 1;
      const run = { id: n, head_sha: head, run_attempt: 1, html_url: `checks/${n}.log` };
      runs.set(n, run);
      start(run);
      return { workflow_run_id: n };
    }
    const run = runs.get(Number(id));
    if (!run) throw missing(`the check ${id}`);
    if (what === 'rerun-failed-jobs') { run.run_attempt += 1; start(run); return {}; }
    if (what === 'logs') return fs.readFileSync(path.join(logs, `${id}.log`), 'utf8');
    if (what === 'jobs') return { jobs: [{ id: run.id, name: 'check', status: run.status, conclusion: run.conclusion, steps: [{ name: check, conclusion: run.conclusion }] }] };
    return { ...run };
  }

  // The merge: one commit on the base with the branch as its second parent, made only from the commit that was checked.
  function merge(branch, body) {
    const head = commitOf(g, branch), at = commitOf(g, base);
    if (!head) throw missing(`the branch ${branch}`);
    if (body.sha !== head) throw refuse(`${branch} is at another commit than the one that was checked`, 'the checked one', 'the next look tries again', 409);
    if (project.at(`refs/heads/${base}`) !== at) { sync(); throw refuse(`${base} has moved while the check ran`, 'the base that was checked', 'the next look tries again', 409); }
    if (g.quiet('merge-base', at, head) !== at) throw refuse(`${branch} does not hold the newest ${base}`, 'one that does, for only that was checked', 'the next look tries again', 409);
    const sha = g.run('commit-tree', `${head}^{tree}`, '-p', at, '-p', head, '-m', `${body.commit_title}\n\n${body.commit_message}`);
    forward(project, g, base, sha, at);
    g.run('update-ref', `refs/heads/${base}`, sha);
    return { sha, merged: true };
  }

  const STATUS = { A: 'added', D: 'removed', M: 'modified', R: 'renamed', T: 'changed' };
  // The files that a comparison or a commit changes, with the moves that git sees.
  function filesOf(...args) {
    const list = (o) => g.run(...args, '-M', '-z', o).split('\0');
    const out = [], a = list('--name-status');
    for (let k = 0; k < a.length && a[k]; k += 1) {
      const status = STATUS[a[k][0]] || 'modified', moved = status === 'renamed';
      out.push({ status, ...(moved ? { previous_filename: a[k += 1] } : {}), filename: a[k += 1] });
    }
    const n = list('--numstat');
    for (let k = 0, i = 0; k < n.length && n[k]; k += 1, i += 1) {
      const [plus, minus, file] = n[k].split('\t');
      Object.assign(out[i], { additions: Number(plus) || 0, deletions: Number(minus) || 0 });
      if (!file) k += 2;
    }
    return out;
  }
  const pull = (branch) => ({ number: branch, state: 'open', head: { ref: branch, sha: commitOf(g, branch) }, merged_at: null, html_url: `the branch ${branch}` });

  function answer(method, whole, body) {
    const [p, query = ''] = whole.split('?');
    const q = new URLSearchParams(query), named = (re) => { const m = re.exec(p); return m && m.slice(1).map(decodeURIComponent); };
    if (!p) return { default_branch: base, allow_merge_commit: true, allow_squash_merge: false, allow_rebase_merge: false };
    let m;
    if (tree && /^actions\//.test(p)) { const a = checks(method, p, body); if (a !== undefined) return a; }
    if ((m = named(/^branches\/(.+)$/))) { const sha = commitOf(g, m[0]); if (!sha) throw missing(`the branch ${m[0]}`); return { name: m[0], commit: { sha } }; }
    if (method === 'GET' && (m = named(/^git\/ref\/heads\/(.+)$/))) { const sha = commitOf(g, m[0]); if (!sha) throw missing(`the branch ${m[0]}`); return { ref: `refs/heads/${m[0]}`, object: { sha } }; }
    if (method === 'GET' && (m = named(/^git\/commits\/(\w+)$/))) return { sha: m[0], tree: { sha: g.run('rev-parse', `${m[0]}^{tree}`) } };
    if (method === 'POST' && p === 'git/commits') return { sha: g.run('commit-tree', body.tree, ...body.parents.flatMap((x) => ['-p', x]), '-m', body.message) };
    if (method === 'POST' && p === 'git/refs') { forward(project, g, body.ref.replace(/^refs\/heads\//, ''), body.sha, ''); return { ref: body.ref, object: { sha: body.sha } }; }
    if (method === 'PATCH' && (m = named(/^git\/refs\/heads\/(.+)$/))) { forward(project, g, m[0], body.sha, project.at(`refs/heads/${m[0]}`)); return { object: { sha: body.sha } }; }
    if (method === 'GET' && (m = named(/^compare\/(.+?)\.\.\.(.+)$/))) {
      const [from, to] = m.map((x) => { const sha = commitOf(g, decodeURIComponent(x)); if (!sha) throw missing(x); return sha; });
      return { merge_base_commit: { sha: g.run('merge-base', from, to) }, files: filesOf('diff', `${from}...${to}`) };
    }
    if (method === 'GET' && (m = named(/^commits\/(\w+)$/))) return { sha: m[0], files: q.get('page') > 1 ? [] : filesOf('show', '--format=', '--first-parent', m[0]) };
    if (method === 'GET' && p === 'commits') {
      const at = commitOf(g, q.get('sha')), file = q.get('path'), since = q.get('since');
      if (!at) throw missing(q.get('sha'));
      return g.run('log', '-z', `-${q.get('per_page') || 30}`, '--format=%H%n%B', ...(since ? [`--since=${since}`] : []), at, ...(file ? ['--', file] : [])).split('\0').filter(Boolean).map((t) => ({ sha: t.slice(0, 40), commit: { message: t.slice(41) } }));
    }
    if (method === 'GET' && (m = named(/^contents\/(.+)$/))) {
      const sha = commitOf(g, q.get('ref'));
      if (!sha || g.quiet('cat-file', '-t', `${sha}:${m[0]}`) !== 'blob') throw missing(m[0]);
      return { encoding: 'base64', content: Buffer.from(git(['cat-file', 'blob', `${sha}:${m[0]}`], { cwd: g.dir, whole: true })).toString('base64') };
    }
    // A pull request is the branch itself: it is open while the branch has work that the base has not.
    if (method === 'GET' && p === 'pulls') { const b = String(q.get('head') || '').replace(/^[^:]*:/, ''); return q.get('state') !== 'closed' && commitOf(g, b) ? [pull(b)] : []; }
    if (method === 'POST' && p === 'pulls') return pull(body.head);
    if (method === 'PUT' && tree && (m = named(/^pulls\/(.+)\/merge$/))) return merge(m[0], body);
    if (/^rules\//.test(p)) return [];
    if (/^statuses\//.test(p)) return {};
    throw new Error(`a project with no connection has no ${method} ${whole}; expected a question about its branches, its check or its merge; remedy: tell whoever keeps se-flow`);
  }
  return {
    repo, tree, sync, base, request: async (method, p, body) => answer(method, p, body),
    quiet: () => (stops.size ? new Promise((ok) => { waits.add(ok); }) : Promise.resolve()),
    close() { for (const s of [...stops]) s(); stops.clear(); for (const w of waits) w(); waits.clear(); },
  };
}

module.exports = { none };

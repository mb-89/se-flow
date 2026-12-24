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
const { OWN } = require('../repository.js');

// The longest that a check may run, and how much of its output counts.
const CHECK_MS = 60 * 60000;
// What a check left running may hold its output open for this long after its end.
const GRACE_MS = 1000;
const MOST_LOG = 4 * 1024 * 1024;

// The name by which the merge asks for the project's own check.
const CHECK = 'check';
const refuse = (cause, expected, remedy, status) => Object.assign(new Error(`${cause}; expected ${expected}; remedy: ${remedy}`), status ? { status } : {});
const missing = (what) => refuse(`${what} is not there`, 'one of this project', 'check its name', 404);

// Git of this machine alone: no hook of the project runs, and neither a submodule nor an object that a partial clone lacks is fetched.
const ALONE = ['core.hooksPath=/dev/null', 'gc.auto=0', 'maintenance.auto=false', 'submodule.recurse=false', 'fetch.recurseSubmodules=false', 'core.fsmonitor=false'].flatMap((x) => ['-c', x]);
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
  for (const l of project.run('worktree', 'list', '--porcelain').split('\n')) {
    if (l.startsWith('worktree ')) at = l.slice(9);
    // One whose folder is gone holds nothing.
    if (!l.startsWith('worktree ') || !fs.existsSync(at)) { if (l === `branch ${ref}` && fs.existsSync(at)) tree = at; continue; }
    // A rebase writes its branch at its end, from where that was at its start.
    const here = gitIn(at);
    for (const f of ['rebase-merge/head-name', 'rebase-apply/head-name']) {
      let name = '';
      try { name = fs.readFileSync(path.resolve(at, here.quiet('rev-parse', '--git-path', f)), 'utf8').trim(); } catch (e) { /* no rebase there */ }
      if (name === ref) throw refuse(`${branch} is being rebased in ${at}`, 'no rebase of it under way', 'end the rebase; the next look tries again');
    }
  }
  if (project.at(ref) !== was) throw refuse(`${branch} has moved in the same moment`, 'the branch as it was read', 'the next look tries again', 409);
  if (!tree) { project.run('update-ref', ref, sha, was || '0'.repeat(40)); return; }
  // Neither a file that git ignores nor a change that is not committed is written over, whatever the settings of the person say.
  try { gitIn(tree).run('-c', `branch.${branch}.mergeoptions=`, 'merge', '-q', '--ff-only', '--no-squash', '--no-autostash', '--no-overwrite-ignore', '--no-verify-signatures', sha); } catch (e) {
    if (project.at(ref) !== was) throw refuse(`${branch} has moved in the same moment`, 'the branch as it was read', 'the next look tries again', 409);
    // No status: that is no answer to the merge, and the yes of the person stands until it goes.
    throw refuse(`${branch} is checked out in ${tree}, and git does not move its files (${e.message.split('\n').slice(0, 4).join(' ')})`, 'no change there that is not committed, and no file of yours where the work brings one', 'commit it or put it away (git stash); the next look tries again');
  }
  if (project.at(ref) !== sha) throw refuse(`git did not move ${branch} to the merge`, `it at ${sha.slice(0, 7)}`, `look at the settings of git in ${tree}`);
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
  let over = false;
  // What the command left running goes with it. What hides from that holds the output open, and is waited for no longer.
  child.on('exit', (code) => { kill(); setTimeout(() => { for (const x of [child.stdout, child.stderr]) x.destroy(); done(code); }, GRACE_MS).unref(); });
  const done = (code) => end(code === 0, late ? `\nIt was ended after ${CHECK_MS / 60000} minutes.\n` : code === 0 ? '' : `\nThe command ended with ${code}.\n`);
  const end = (green, more = '') => { if (over) return; over = true; clearTimeout(timer); clean(); ended({ green, log: log + more }); };
  child.on('error', (e) => end(false, `\nThe command did not start: ${e.message}\n`));
  child.on('close', done);
  return () => { over = true; clearTimeout(timer); kill(); clean(); };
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
  // Takes over the branches of the project as they are now: the base always, and a work branch where it changed there since the last time, so that what
  // the merge joined into it lives as long as its look. With `all` each of them, at the start of a look.
  function sync(all = false) {
    if (!project.at(`refs/heads/${base}`)) throw refuse(`the project has no branch ${base}`, 'the branch that the work goes into', 'make it, or name another one as runner_base in the project\'s settings');
    if (project.run('rev-parse', '--is-shallow-repository') === 'true') throw refuse('the project holds only the newest commits', 'its whole history, for a merge needs the point where two branches parted', 'git fetch --unshallow in the project');
    const refs = (under) => new Map(g.run('for-each-ref', '--format=%(refname) %(objectname)', under).split('\n').filter(Boolean).map((l) => l.split(' ')).map(([r, sha]) => [r.slice(under.length + 1), sha]));
    const was = refs('refs/project');
    g.run('fetch', '-q', '--prune', '--no-tags', '--no-write-fetch-head', top, `+refs/heads/${base}:refs/project/${base}`, '+refs/heads/work/*:refs/project/work/*');
    const now = refs('refs/project'), own = refs('refs/heads');
    // What is gone goes first: git has no branch beside one whose name goes on with it.
    for (const b of own.keys()) if (!now.has(b)) g.run('update-ref', '-d', `refs/heads/${b}`);
    for (const [b, sha] of now) if (all || b === base || was.get(b) !== sha || !own.has(b)) g.run('update-ref', `refs/heads/${b}`, sha);
  }

  const runs = new Map(), stops = new Set(), waits = new Set();
  let closed = false;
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
      // The same files from the same commits, and they were green: such as where only a file of the person held up the merge.
      const what = g.run('rev-parse', `${head}^{tree}`, `${head}^@`), had = [...runs.values()].find((r) => r.what === what && r.conclusion === 'success');
      if (had) { had.head_sha = head; return { workflow_run_id: had.id }; }
      fs.mkdirSync(logs, { recursive: true });
      const n = Math.max(0, ...fs.readdirSync(logs).map((f) => parseInt(f, 10) || 0), ...runs.keys()) + 1;
      const run = { id: n, what, event: 'workflow_dispatch', actor: { type: 'Bot' }, created_at: new Date().toISOString(), head_sha: head, run_attempt: 1, html_url: `checks/${n}.log` };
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
    // None of these has a status: it is no answer to the merge, so the yes stands and the next look judges what is there then.
    if (body.sha !== head) throw refuse(`${branch} ${head ? 'changed' : 'went away'} while the check ran`, 'the commit that was checked', 'the next look tries again');
    if (project.at(`refs/heads/${base}`) !== at) { sync(); throw refuse(`${base} has moved while the check ran`, 'the base that was checked', 'the next look tries again', 409); }
    if (g.quiet('merge-base', at, head) !== at) throw refuse(`${branch} does not hold the newest ${base}`, 'one that does, for only that was checked', 'the next look tries again', 409);
    // The checked commit may hold what was in the base then and was taken out since.
    if (g.run('rev-list', '--no-merges', '-1', head, '--not', at, `refs/project/${branch}`)) throw refuse(`${base} lost a commit while the check ran`, 'the base that was checked', 'the next look tries again');
    const sha = g.run('commit-tree', `${head}^{tree}`, '-p', at, '-p', head, '-m', `${body.commit_title}\n\n${body.commit_message}`);
    try { forward(project, g, base, sha, at); } catch (e) { if (e.status === 409) sync(); throw e; }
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
    if (method === 'GET' && (m = named(/^actions\/workflows\/([^/]+)\/runs$/))) {
      // The checks, the newest first. Of the merge: the program of this machine looks at the outputs all the time, so no agent has work with them.
      if (m[0] === CHECK) return { workflow_runs: [...runs.values()].reverse().map((r) => ({ ...r })) };
      return { workflow_runs: [{ id: 0, status: 'in_progress', created_at: new Date().toISOString() }] };
    }
    if (tree && /^actions\//.test(p)) { const a = checks(method, p, body); if (a !== undefined) return a; }
    if ((m = named(/^branches\/(.+)$/))) { const sha = commitOf(g, m[0]); if (!sha) throw missing(`the branch ${m[0]}`); return { name: m[0], commit: { sha } }; }
    if (method === 'GET' && (m = named(/^git\/ref\/heads\/(.+)$/))) { const sha = commitOf(g, m[0]); if (!sha) throw missing(`the branch ${m[0]}`); return { ref: `refs/heads/${m[0]}`, object: { sha } }; }
    if (method === 'GET' && (m = named(/^git\/commits\/(\w+)$/))) return { sha: m[0], tree: { sha: g.run('rev-parse', `${m[0]}^{tree}`) } };
    if (method === 'POST' && p === 'git/commits') return { sha: g.run('commit-tree', body.tree, ...body.parents.flatMap((x) => ['-p', x]), '-m', body.message) };
    if (method === 'POST' && p === 'git/refs') { forward(project, g, body.ref.replace(/^refs\/heads\//, ''), body.sha, ''); return { ref: body.ref, object: { sha: body.sha } }; }
    if (method === 'PATCH' && (m = named(/^git\/refs\/heads\/(.+)$/))) { forward(project, g, m[0], body.sha, project.at(`refs/heads/${m[0]}`)); return { object: { sha: body.sha } }; }
    if (method === 'GET' && (m = named(/^compare\/(.+?)\.\.\.(.+)$/))) {
      const [from, to] = m.map((x) => { const sha = commitOf(g, x); if (!sha) throw missing(x); return sha; });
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
    repo, tree, sync, base, request: async (method, p, body) => { if (closed) throw refuse('the program is ending', 'it at work', 'start it again, and it goes on'); return answer(method, p, body); },
    quiet: () => (stops.size ? new Promise((ok) => { waits.add(ok); }) : Promise.resolve()),
    close() { closed = true; for (const s of [...stops]) s(); stops.clear(); for (const w of waits) w(); waits.clear(); },
  };
}

module.exports = { none, CHECK };

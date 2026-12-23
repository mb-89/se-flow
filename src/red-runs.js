// The runs of the workflows on main that are red (SPEC R5.q, R6.g): the page, the round and `waiting` read them here. Shared: runs in
// node and in the browser, and holds no token: the caller gives the function that asks GitHub.
//
//   read({ ask, waits, now })   { red: [entry], stands: { 'check.yml': 'green' or 'red' } }, or { unread: true } where GitHub refuses the runs to the token
//     ask(path, pick, opts)   the answer below the repository, through pick (the few fields that are used, so a caller can
//                             keep it). opts.done: the run has ended, so its answer never changes; opts.open: a refusal to the token may be asked again without it
//     waits(error)            whether GitHub asks to wait, which says nothing of a right
//   redRuns(workflows, runs, now)     pure: which workflows are red, from each one's newest finished runs
//   ownerTask(messages)               pure: what only the owner can repair, or ''
//   sentence(entry, now)              "red for 2 d, 5 runs in a row. No artifact was found."
//
// An entry: { id, name, href, count, since (ms), atLeast, run, reason, task }, or { id, name, href, off: true } where GitHub switched the
// workflow off. Its runs are asked only where one of the last failed runs is of it: one list of all runs is full of flow-gate.
'use strict';
const { WORKFLOWS } = require('./parts.js');

const RED = ['failure', 'timed_out', 'startup_failure'];
const PASSED_OVER = ['cancelled', 'skipped'];
const LAST = 20;
const LOOK_MS = 5 * 60 * 1000; // how often a repository is asked
const MOST = 200; // signs of a reason
// One red run of these is about one card, and the round starts it again (src/node/runner/tries.js).
const AGAIN = [WORKFLOWS.runner.file, WORKFLOWS.sweep.file];
const fileOf = (w) => String(w.path).split('/').pop();
// GitHub makes some workflows itself: they have no file.
const isGitHubs = (w) => String(w.path).startsWith('dynamic/');

// workflows: [{ id, name, path, state, html_url }]; runs: Map id -> its finished runs on the base, newest first.
function redRuns(workflows, runs, now = Date.now()) {
  const out = [];
  for (const w of workflows) {
    const one = { id: w.id, name: w.name, href: w.html_url };
    if (w.state === 'disabled_inactivity') { out.push({ ...one, off: true }); continue; }
    if (w.state !== 'active') continue;
    const all = (runs.get(w.id) || []).filter((r) => !PASSED_OVER.includes(r.conclusion));
    const end = all.findIndex((r) => !RED.includes(r.conclusion));
    const row = end < 0 ? all : all.slice(0, end);
    if (row.length < (AGAIN.includes(fileOf(w)) ? 2 : 1)) continue;
    out.push({ ...one, href: row[0].html_url, run: row[0].id, count: row.length, since: Date.parse(row[row.length - 1].created_at) || now, atLeast: end < 0 && (runs.get(w.id) || []).length >= LAST });
  }
  return out;
}

const TASKS = [
  [/bad credentials|HTTP 401/i, 'Renew the token in the repository\'s secrets. Then run it again.'],
  [/resource not accessible by (integration|personal access token)|HTTP 403|permission to .* denied|without .* permission/i, 'Give this workflow the right it lacks: in its permissions block, or in its secret. Then run it again.'],
];
const ownerTask = (messages) => (TASKS.find(([re]) => messages.some((m) => re.test(m))) || [])[1] || '';

function age(ms) {
  const min = Math.max(0, Math.round(ms / 60000));
  return min < 60 ? `${min} min` : min < 48 * 60 ? `${Math.floor(min / 60)} h` : `${Math.floor(min / 1440)} d`;
}
const stop = (t) => (/[.!?]$/.test(t) ? t : `${t}.`);
const UNKNOWN = 'reason not read';
const sentence = (x, now = Date.now()) => (x.off ? 'GitHub has switched it off.'
  : `red for ${x.atLeast ? 'at least ' : ''}${age(now - x.since)}, ${x.atLeast ? 'at least ' : ''}${x.count} ${x.count === 1 ? 'run' : 'runs in a row'}. ${stop(x.reason ? x.reason : UNKNOWN[0].toUpperCase() + UNKNOWN.slice(1))}`);

const oneLine = (t) => { const s = String(t).replace(/\s+/g, ' ').replace(/^ ?Error: /, '').trim(); return s.length > MOST ? `${s.slice(0, MOST - 1).trimEnd()}…` : s; };
// What each step says when it fails, whatever the fault was: it is a reason only where nothing else is there.
const EMPTY = /^Process completed with exit code \d+\.?$/;

// The failure messages of a run, those that say something first; null where GitHub does not show them.
async function messagesOf(ask, run, waits) {
  try {
    const jobs = await ask(`/actions/runs/${run}/jobs?per_page=100`, (d) => d.jobs.filter((j) => RED.includes(j.conclusion)).map((j) => j.id), { done: true });
    const out = [];
    for (const id of jobs.slice(0, 3)) out.push(...await ask(`/check-runs/${id}/annotations?per_page=100`, (l) => l.filter((a) => a.annotation_level === 'failure').map((a) => oneLine(a.message)), { done: true, open: true }));
    return [...out.filter((m) => !EMPTY.test(m)), ...out.filter((m) => EMPTY.test(m))];
  } catch (e) {
    if (![401, 403, 404].includes(e.status) || waits(e)) throw e;
    return null;
  }
}

async function read({ ask, waits = () => false, now = Date.now() }) {
  let workflows, base, branch, failed;
  try {
    workflows = await ask('/actions/workflows?per_page=100', (d) => d.workflows.map(({ id, name, path, state, html_url }) => ({ id, name, path, state, html_url })));
    if (!workflows.length) return { red: [], stands: {} };
    base = await ask('', (d) => d.default_branch);
    branch = `branch=${encodeURIComponent(base)}`;
    failed = await Promise.all(RED.map((s) => ask(`/actions/runs?${branch}&status=${s}&per_page=100`, (d) => [...new Set(d.workflow_runs.map((r) => r.workflow_id))])));
  } catch (e) {
    if (![401, 403, 404].includes(e.status) || waits(e)) throw e;
    return { unread: true };
  }
  const ids = new Set(failed.flat());
  let may = workflows.filter((w) => w.state === 'disabled_inactivity' || (w.state === 'active' && ids.has(w.id)));
  // GitHub lists a workflow whose file is gone, with its old red runs: the file on the base decides.
  if (may.some((w) => !isGitHubs(w))) {
    const files = await ask(`/contents/.github/workflows?ref=${encodeURIComponent(base)}`, (l) => l.map((f) => f.name)).catch((e) => { if (e.status === 404) return []; if (![401, 403].includes(e.status) || waits(e)) throw e; return null; });
    if (files) may = may.filter((w) => isGitHubs(w) || files.includes(fileOf(w)));
  }
  const runs = new Map(await Promise.all(may.filter((w) => w.state === 'active').map(async (w) => [w.id, await ask(`/actions/workflows/${w.id}/runs?${branch}&status=completed&per_page=${LAST}`,
    (d) => d.workflow_runs.map(({ id, conclusion, created_at, html_url }) => ({ id, conclusion, created_at, html_url })))])));
  const red = redRuns(may, runs, now);
  for (const x of red.filter((y) => !y.off)) {
    const said = await messagesOf(ask, x.run, waits);
    Object.assign(x, { reason: (said || [])[0] || '', task: ownerTask(said || []) });
  }
  return { red, stands: Object.fromEntries(workflows.filter((w) => w.state === 'active').map((w) => [fileOf(w), red.some((x) => x.id === w.id) ? 'red' : 'green'])) };
}

// The sentence where GitHub does not show the runs, and the word of a session for one entry.
const NOT_READ = 'The runs on main were not read. The token needs "Actions: Read-only".';
const told = (x) => (x.off ? `\`${x.name}\`: ${sentence(x)} ${x.href}` : `\`${x.name}\` is red on main: ${stop(x.reason || UNKNOWN)}${x.task ? ` ${x.task}` : ''} ${x.href}`);

module.exports = { LOOK_MS, read, redRuns, ownerTask, sentence, told, age, NOT_READ, LAST };

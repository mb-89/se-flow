// Whether the runs of a project have a Claude sign-in (SPEC R7.d). GitHub gives the names of the secrets to an administrator
// only, so the integrator's round asks what it can read, in this order: the names; the newest of what the runs said (each says in a
// sign of its claim whether it found one) and what `setup` wrote into the project. Nobody knows: the round starts one check, a
// dry run of the runner, which takes no card and costs nothing.
'use strict';
const fs = require('fs');
const path = require('path');
const { look, NONE } = require('./watch.js');

// What setup wrote, in the project: { sign_in: true | false, at }.
const FILE = '.flow/setup.json';
// The ask of the check: the run's name carries it.
const ASK = 'sign-in';
// How many of the newest runs are asked. One that was cancelled, or is of a version before, says nothing.
const LAST = 5;

const at = (x) => Date.parse(x || '') || 0;

function read(root) {
  try {
    const x = JSON.parse(fs.readFileSync(path.join(root, FILE), 'utf8'));
    return typeof x.sign_in === 'boolean' ? { sign_in: x.sign_in, at: x.at } : null;
  } catch (e) { return null; }
}
function write(root, yes, now = new Date()) {
  fs.mkdirSync(path.dirname(path.join(root, FILE)), { recursive: true });
  fs.writeFileSync(path.join(root, FILE), `${JSON.stringify({ sign_in: yes, at: now.toISOString() }, null, 2)}\n`);
}

// { ok: true | false | null, why, seen }. It never throws: a question about the sign-in ends no round. With `ok` null and a
// `why`, this token may not read what the runs say, so a dry run would tell it nothing either. `runs`: the runs GitHub lists of the runner and the sweep; `wrote`: what `read` gave;
// `seen`: what the runs said at the round before, by id, so each is read once.
async function known({ gh, runs, wrote = null, seen = {} }) {
  const names = await gh.signedIn().catch(() => null);
  if (names !== null) return { ok: names, why: names ? '' : 'it has no sign-in (node flow.html setup)', seen };
  const now = {};
  const ended = runs.filter((r) => r.status === 'completed' && (!wrote || at(r.created_at) > at(wrote.at))).sort((a, b) => at(b.created_at) - at(a.created_at));
  let deaf = '';
  for (const r of ended.slice(0, LAST)) {
    if (r.id in seen) now[r.id] = seen[r.id];
    else try { now[r.id] = (await look(gh, r)).signedIn; } catch (e) { deaf = e.message; continue; }
    if (now[r.id] !== null) return { ok: now[r.id], why: now[r.id] ? '' : because(r.id), seen: now };
  }
  if (!wrote && deaf) return { ok: null, why: `nobody knows whether it has a sign-in, for this token may not read what the runs say (${deaf.split('\n')[0].slice(0, 200)}); remedy: node flow.html setup --write --sign-in yes, or no`, seen: now };
  return { ok: wrote ? wrote.sign_in : null, why: wrote && !wrote.sign_in ? `setup wrote into ${FILE} that it has no sign-in; remedy: give it one, then node flow.html setup --write --sign-in yes` : '', seen: now };
}
const because = (run) => `run ${run}: ${NONE}; remedy: give the project a sign-in (node flow.html setup), then start flow-runner once with dry_run ticked`;

module.exports = { FILE, ASK, NONE, read, write, known, because };

// Node runs an act (SPEC R4, R5): reads the card and its comments, asks src/acts.js for the writes, and makes them
// with src/node/github-write.js. The commands new, push, bless, send-back, park and urgent use it, and so do
// `pull` (the claim) and the runner.
//
//   run(number, act, opts, io) -> { number, from, to, steps, results, dry }
//   parse(args, flags)          -> { _: [positional], <flag>: value }
//   roleOf(args, env)           -> the caller's role; a refusal when an agent claims to be a person
//   ownerHere(env)              -> the owner a claim made here names
//   gate(event, io)             -> the gate's problems for one issue event (workflows/gate.yml)
'use strict';
const fs = require('fs');
const { byId } = require('../named.js');
const def = require('../definition.js');
const answers = require('../answers.js');
const { trusted } = answers;
const acts = require('../acts.js');
const template = require('../template/index.js');
const kept = require('../template/kept.js');
const edited = require('../template/edited.js');
const bless = require('../template/bless.js');
const processSteps = require('../steps.js');
const privates = require('../private.js');
const forwards = require('../forward.js');
const travel = require('../travel.js');
const github = require('./github-write.js');
const { paged } = require('./github.js');
const provisional = require('../provisional.js');
const engine = require('../engine.js');
const { here } = require('./local/here.js');
const { fromComments, sortRefs } = require('../card.js');
const R = require('../ref.js');

// Flags: name -> true for a switch, 'value' for one with a value.
function parse(args, flags) {
  const out = { _: [] };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (!a.startsWith('--')) { out._.push(a); continue; }
    const [k, inline] = a.slice(2).split(/=(.*)/s);
    if (!(k in flags)) {
      throw new Error(`unknown flag --${k}; expected one of ${Object.keys(flags).map((f) => '--' + f).join(', ')}; remedy: node flow.html help`);
    }
    if (flags[k] === true) out[k] = true;
    else {
      const v = inline !== undefined ? inline : args[++i];
      if (v === undefined) throw new Error(`--${k} has no value; expected --${k} <${flags[k]}>; remedy: give it one`);
      out[k] = v;
    }
  }
  return out;
}

// An agent session or a workflow is no person (SPEC R5.a). Claude Code gives its session to each command, hook and MCP server that it starts, and marks the
// first two as its children. CLAUDECODE says nothing: an extension of an IDE sets it in the terminals of the person too (code.claude.com/docs/en/env-vars).
const inSession = (env) => !!(env.CLAUDE_CODE_SESSION_ID || env.CLAUDE_CODE_CHILD_SESSION);
const notAPerson = (env) => (inSession(env) ? 'a Claude Code session' : env.GITHUB_ACTIONS === 'true' ? 'a GitHub Actions run' : null);

function roleOf(a, env = process.env) {
  // The person answers on the page: no environment tells their shell from that of an agent for sure.
  if (here(undefined, env)) {
    if (a.as && a.as !== 'agent') throw new Error(`this comes from a command, and a command is no ${a.as} here (connection: none); expected the agent; remedy: ${a.as === 'person' ? 'the person makes the move on the page' : 'leave --as out'}`);
    return 'agent';
  }
  const who = notAPerson(env);
  const role = a.as || (who ? 'agent' : 'person');
  if (!def.roles[role]) throw new Error(`no role "${role}"; expected one of ${Object.keys(def.roles).join(', ')}; remedy: --as <role>`);
  if (role === 'person' && who) {
    throw new Error(`this runs in ${who}, and a person's acts are the person's (SPEC R5.a); expected a person at their own terminal or in the page; remedy: ask the person to make the move`);
  }
  return role;
}

// The owner a claim made here names (src/owner.js): this run of a workflow, else this Claude session, else nobody. A
// cloud session's variable holds its id with another first word than the session tools use.
function ownerHere(env = process.env) {
  // One agent works where there is no GitHub, with a new session each day, or in a program that gives it no name.
  if (here(undefined, env)) return 'session:local';
  if (env.GITHUB_ACTIONS === 'true' && env.GITHUB_RUN_ID) return `run:${env.GITHUB_RUN_ID}/${env.GITHUB_RUN_ATTEMPT || 1}`;
  const id = String(env.CLAUDE_CODE_REMOTE_SESSION_ID || '').replace(/^cse_/, 'session_') || env.CLAUDE_CODE_SESSION_ID;
  return id ? `session:${id}` : '';
}

function readFile(file) {
  if (!file) throw new Error('no file given; expected the path of the body, or - for standard input; remedy: write the body to a file and name it');
  try {
    return fs.readFileSync(file === '-' ? 0 : file, 'utf8');
  } catch (e) {
    throw new Error(`cannot read ${file} (${e.code || e.message}); expected a readable file; remedy: check the path`);
  }
}

function numberOf(x) {
  const n = Number(String(x || '').replace(/^#/, ''));
  if (!Number.isInteger(n) || n <= 0) throw new Error(`"${x}" is no card number; expected a number such as 12; remedy: give the issue number`);
  return n;
}

const comments = (request, n) => paged(request, `issues/${n}/comments`);

function io(opts) {
  if (opts.request) return { request: opts.request, repo: opts.repo || { owner: 'owner', name: 'repo', full: 'owner/repo' } };
  return github.client({ repo: opts.repoName, env: opts.env });
}

// A card as its worker reads it. A comment of somebody the repository does not trust is no word for a worker.
const read = (card, notes) => ({ text: card.body, comments: notes.filter(trusted).map((c) => ({ by: (c.user || {}).login || '', at: c.created_at, text: c.body })) });

// Refuses a text that somebody typed and that holds private data (SPEC R4.a), before anything is written. The text of a card has its
// own check (src/acts.js), and the door reads everything once more (door.js).
function mayGoOut(...texts) {
  const found = texts.flatMap((t) => privates.gaps(t));
  if (found.length) throw new Error(`the text holds private data; expected one that everybody may read: ${found.join('; ')}`);
}

// What an act must know of the cards around its own (SPEC R5.y): a build, the handed-in work of its open blockers that it stands on; an
// output that is sent back, the provisional issues that stand on it.
async function around(card, act, opts, notes, request, open) {
  const read = async (end) => (await request('GET', `issues/${card.number}/dependencies/${end}?per_page=100`)).map(acts.cardOf).filter((c) => c.open && c.kind === 'card');
  const setting = opts.provisional;
  if (act === 'send back' && card.state === 'wait-output') {
    if (!setting || setting === 'off') return {};
    const built = (await read('blocking')).filter((c) => c.marks.provisional);
    return built.length ? { built: sortRefs(built.map((c) => c.ref)).map((r) => R.short(r, card.repo)) } : {};
  }
  const builds = ['wait-input', 'input-blessed'].includes(card.state) || (card.state === 'sent-back' && engine.reworkPhase({ ...card, ...fromComments(notes) }) === 'build');
  if (act !== 'pull' || !builds || !setting || setting === 'off') return {};
  const waits = await read('blocked_by');
  const name = (c) => R.short(c.ref, card.repo);
  if (!provisional.onto(card, waits, setting) && waits.length) throw new Error(`#${card.number} is a build with open blockers ${waits.map(name).join(', ')}; expected each one merged, or handed in where the setting provisional lets a build stand on it; remedy: take another card`);
  const ahead = waits.length || card.marks.provisional || card.state === 'wait-input';
  if (!ahead || (card.state === 'wait-input' && provisional.off(card, setting))) return {};
  // It starts from the shared branch, with all provisional work that is there.
  const S = open();
  const { on, note } = await require('./provisional.js').start(S, card, waits, opts.dry);
  return { on: on.map((c) => byId(name(c), [c])), branch: S.branch, startsWith: note };
}

// Runs one act on card `number` (null for create). opts are the act's (src/acts.js), plus dry.
async function run(number, act, opts, how = {}) {
  if (['agent', 'person'].includes(opts.role)) mayGoOut(opts.title, opts.text, ...Object.values(opts.notes || {}));
  const { request, repo, base, send, then } = io(how);
  if (base && opts.base && opts.base !== base) throw new Error(`the base is ${opts.base}, and the program merges into ${base}; expected one base; remedy: leave --base out, or set runner_base in the project's settings`);
  // A hand-in says how the commits get to where it looks.
  if (send && opts.built) opts = { ...opts, built: { ...opts.built, send } };
  const open = () => (how.shared || require('./provisional.js').here)(repo.full, opts);
  let card = null;
  let notes = [];
  if (number != null) {
    const issue = await request('GET', `issues/${number}`);
    if (issue.pull_request) throw new Error(`#${number} is a pull request; expected a card; remedy: give the issue's number`);
    card = acts.cardOf(issue);
    notes = await comments(request, number);
  }
  // The lines of a bless that go to a later issue are no change of this one (src/forward.js).
  const fix = act === 'bless' ? forwards.split(opts.text) : { lines: [] };
  if (fix.lines.length) opts = { ...opts, text: fix.text, forwards: fix.lines };
  // A result that goes back names what waits for it (src/travel.js).
  if (act === 'send back' && card.state === 'wait-output') opts = { ...opts, waiting: await travel.waiting(request, card) };
  // A build in a session gets the part of its Field report that says where the time went; the runner's has it from its own run.
  if (act === 'push' && opts.measured && card.state === 'build') opts = { ...opts, body: opts.measured(opts.body, { number, repo: repo.full, notes, dry: opts.dry }) };
  // The tests of a design run before anything is written (SPEC R4.e).
  if (opts.prove) opts = { ...opts, red: await opts.prove(card) };
  if (act === 'create') opts = { ...opts, after: await processSteps.before(opts.body, request) };
  const near = card && card.open ? await around(card, act, opts, notes, request, open) : {};
  const asked = Object.assign({ comments: notes, owner: ownerHere(how.env) }, opts, near);
  // A refused hand-in leaves its points on the card, so the next one cannot drop them unseen (SPEC R4.d).
  const refused = async (e) => {
    const text = act === 'push' && e.gaps && !opts.dry ? kept.record([opts.body || '']) : '';
    if (text && !notes.some((c) => String(c.body || '').includes(text))) {
      await request('POST', `issues/${number}/comments`, { body: answers.marked(text) }).catch((x) => { e.message += `\nIts points are not kept on the card (${x.message}): keep them in the next push`; });
    }
    throw e;
  };
  let plan;
  // What was read and judged before the work of a provisional build joins the shared branch.
  let known = { repo };
  try {
    const ahead = act === 'push' && card.marks.provisional && card.state === 'build';
    const S = ahead ? open() : null;
    if (S) asked.branch = S.branch;
    plan = acts.steps(card, act, asked);
    if (S && !opts.dry) {
      // What is read compares with the shared branch: where somebody took that away, it comes back first.
      await require('./provisional.js').there(S);
      // It joins first, and only what may be handed in joins: after that a comparison with the branch would say nothing.
      const reads = plan.steps.slice(0, plan.steps.findIndex((s) => s.method !== 'GET'));
      known = await acts.perform(reads, request, known);
      plan = acts.steps(card, act, { ...asked, ...await require('./provisional.js').handIn(S, card, opts.body, plan.branch, opts.built) });
      plan.steps = plan.steps.slice(reads.length);
    }
  } catch (e) { await refused(e); }
  const out = { number, from: plan.from, to: plan.to, branch: plan.branch || null, ...(plan.behind && plan.behind.length ? { behind: plan.behind } : {}), steps: plan.steps.map((s) => `${s.method} ${s.path}`), dry: !!opts.dry };
  // What a worker reads first, so that it asks GitHub for nothing again.
  if (plan.note) out.provisional = [plan.note, near.startsWith].filter(Boolean).join(' ');
  if (opts.give) Object.assign(out, { chapters: opts.give(card, plan.to), ...read(card, notes) });
  // Before the answer: a refusal stops the bless with nothing written.
  if (fix.lines.length) out.forwarded = await forwards.forward(request, card, fix.lines, { write: !opts.dry });
  if (opts.dry) return out;
  // The writes in the words of GitHub are nothing to somebody who has none.
  if (then) delete out.steps;
  const results = await acts.perform(plan.steps, request, known).catch(refused);
  if (results.new) out.number = results.new.number;
  if (results.pull) out.pull = results.pull.html_url || results.pull.number;
  const next = then && then(act, out, opts.kind || template.kindOf(opts.body), notes);
  if (next) out.then = next;
  return out;
}

function report(out, json, verb) {
  if (json) console.log(JSON.stringify(out, null, 2));
  else if (out.dry) console.log(`Passes; nothing written (--dry-run). It would write:\n${out.steps.map((s) => '  ' + s).join('\n')}`);
  else console.log(`${verb}: #${out.number}${out.to ? ` is ${out.to}` : ''}${out.behind ? `, blocked by ${out.behind.join(', ')}` : ''}${out.pull ? `; pull request ${out.pull}` : ''}${out.branch ? `; branch ${out.branch}` : ''}${out.forwarded ? `; forwarded to ${[...new Set(out.forwarded.map((f) => f.to))].join(', ')}` : ''}.${[out.provisional, out.then].filter(Boolean).map((t) => `\n${t}`).join('')}`);
  return 0;
}

// ---------- the gate (ported from SE's tools/card_gate.py) ----------

const HEAD = 'Template check';
const REMEDY = 'Write a card only through se-flow: `node flow.html new <kind> <file>`, `node flow.html push <card> <file>`, or the page. They check it first and write nothing while a check fails.';

function gateText(problems, did) {
  if (!problems.length) return `${HEAD}: the body passes.`;
  return [`${HEAD}: the body breaks its template. ${did || ''}`.trimEnd(), '', ...problems.map((p) => `- ${p}`), '', REMEDY].join('\n');
}

const problemsOf = (body, state) => template.gaps(body, state || 'backlog');

// The gate on writes from outside (a person on the web, a tool se-flow does not guard). An edit of a blessed design is undone, too. For
// one issue event: a failing new card is closed as not planned; a failing edit of the body goes back to the body before it, where
// that one passed; one comment of the gate names the problems, and says so once the body passes again.
// Events wait in a queue: the gate judges the card as it is now, and leaves a text newer than its event to that text's
// own event. New is an issue that opens, or one that gets the label of a card; any other label moves a card that was there.
async function gate(event, how = {}) {
  const { request } = io(how);
  const seen = event.issue || {};
  const ours = (i) => i.state === 'open' && !i.pull_request && (acts.cardOf(i).state != null || template.kindOf(i.body) != null);
  if (!ours(seen)) return [];
  const n = seen.number;
  const issue = await request('GET', `issues/${n}`);
  if (!ours(issue) || issue.body !== seen.body) return [];
  const card = acts.cardOf(issue);
  const problems = problemsOf(issue.body, card.state);
  const said = await comments(request, n);
  let did = '';
  const labelled = event.action === 'labeled' && [def.github.card, def.github.milestone].includes((event.label || {}).name);
  if (problems.length && (event.action === 'opened' || labelled)) {
    await request('PATCH', `issues/${n}`, { state: 'closed', state_reason: 'not_planned' });
    did = 'The new card is closed as not planned: fix it and write it again.';
  } else if (problems.length && event.action === 'edited' && event.changes && event.changes.body) {
    const before = event.changes.body.from || '';
    if (privates.gaps(before, issue.body).length) did = 'The edit stays: the body before it holds private data.';
    else if (!problemsOf(before, card.state).length) {
      await request('PATCH', `issues/${n}`, { body: before });
      did = 'The edit is undone: the body is back to the one before it, which passed.';
    } else did = 'The body before the edit failed too, so it stays.';
  } else if (event.action === 'edited' && event.changes && event.changes.body) {
    await outside(request, card, event.changes.body.from || '', said);
  }
  const mine = said.filter((c) => trusted(c) && String(c.body || '').startsWith(HEAD + ':'));
  const text = gateText(problems, did);
  if (mine.length && mine[mine.length - 1].body !== text) await request('PATCH', `issues/comments/${mine[mine.length - 1].id}`, { body: text });
  else if (!mine.length && problems.length) await request('POST', `issues/${n}/comments`, { body: text });
  return problems;
}

// An edit that passes the template: one of the blessed text goes back, and one of a text that somebody works on is kept in a comment, so
// that the hand-in cannot lose it unseen (src/template/edited.js). The gate's own writes start no workflow.
async function outside(request, card, before, said) {
  const write = (body) => request('POST', `issues/${card.number}/comments`, { body: answers.marked(body) });
  const frozen = bless.frozenChange(before, card.body, said, card.state);
  const hides = privates.gaps(before, card.body).length;
  if (frozen && !hides) {
    await request('PATCH', `issues/${card.number}`, { body: before });
    await write(`The edit is undone: ${frozen}`);
  } else if (['design', 'build'].includes(card.state) || frozen) {
    const text = edited.note(before, card.body);
    if (text) await write(text);
  }
}

module.exports = { read, mayGoOut, parse, roleOf, inSession, notAPerson, ownerHere, comments, readFile, numberOf, run, report, gate, gateText };

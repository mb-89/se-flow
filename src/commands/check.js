// `check <file> | --issue <n>`: the page's own item checks on one card, before anyone writes it (SPEC R2.a, R4.a).
//
//   node flow.html check <file> [--comments <file>] [--state <id>] [--was <file>] [--trace <file>] [--records <file>] [--json]
//   node flow.html check <file> --card <n> [--repo <owner/name>] [--json]
//   node flow.html check --issue <n> [--repo <owner/name>] [--trace <file>] [--json]
//
// <file>: the issue as it will be after the write, as GitHub's issue JSON (title, state, labels, body); or a list of
// issues (each is checked, no comments then); or a Markdown body (its state from --state; none: ready). "-" reads
// standard input. --comments: its comments as GitHub lists them, the new one included; an answered state needs them.
// --was: the body before this hand-in; with it, the check names the points the hand-in dropped, and the records that a design does not name, as push does.
// --records: a file of decision records; without it, the project's (the setting records).
// --issue reads the issue and its comments from GitHub, and names each blocker of its text that GitHub has no link to (the token as every command finds it). --trace: a trace file, see
// src/template/checks.js; without it, the project's (the setting trace).
// --card: the file is the new text of that card: everything that push would refuse, from the same function
// (src/acts.js refusals). It runs no test of a design: `red` does.
// Exit 0: no problem. Exit 1: problems, one per line; do not write. Exit 2: bad input.
'use strict';
const C = require('../template/checks.js');
const kept = require('../template/kept.js');
const records = require('../template/records.js');
const template = require('../template/index.js');
const acts = require('../acts.js');
const R = require('../ref.js');
const blockers = require('../blockers.js');
const { isOpen } = require('../node/github.js');
const { CARD, FILE } = require('../node/cli-args.js');
const { here } = require('../node/local/here.js');
const { said } = require('../node/local/words.js');

const USAGE = 'node flow.html check <file|-> [--comments <file>] [--state <id>] [--was <file>] [--trace <file>] [--records <file>] [--json] | check <file> --card <n> [--json] | check --issue <n> [--repo <owner/name>]';

function parse(args) {
  const o = { files: [] };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const val = () => {
      if (i + 1 >= args.length) throw new Error(a + ' has no value; expected ' + a + ' <value>; remedy: ' + USAGE);
      return args[++i];
    };
    if (a === '--json') o.json = true;
    else if (a === '--comments') o.comments = val();
    else if (a === '--state') o.state = val();
    else if (a === '--was') o.was = val();
    else if (a === '--trace') o.trace = val();
    else if (a === '--records') o.records = val();
    else if (a === '--issue') o.issue = val();
    else if (a === '--card') o.card = val();
    else if (a === '--repo') o.repo = val();
    else if (a.startsWith('--')) throw new Error('unknown option ' + a + '; remedy: ' + USAGE);
    else o.files.push(a);
  }
  return o;
}

function readText(fs, f) {
  return f === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(f, 'utf8');
}

// The blockers that the text of an issue names and GitHub has no link to, as problems.
async function links(issue, home, request) {
  const card = { body: issue.body, repo: home.toLowerCase() };
  const { refs } = blockers.named(card.body, card.repo);
  if (!C.isOpen(issue)) return [];
  const linked = refs.length ? (await request('GET', `issues/${issue.number}/dependencies/blocked_by?per_page=100`)).map((i) => R.make(R.repoOfIssue(i) || card.repo, i.number)) : [];
  const none = await blockers.unlinked(card, linked, (r) => isOpen((m, p) => request(m, `/${p}`), r));
  return [none.open.length && `its text names ${none.open.join(', ')} as a blocker, and GitHub has no link to it, so the card does not wait for it; remedy: ${blockers.LINK}`,
    none.loose.length && `its blocked_by holds text that names no issue: ${none.loose.map((x) => `"${x}"`).join(', ')}; expected #n or owner/name#n; remedy: name the issue, or leave it empty`].filter(Boolean);
}

// The inputs: a list of [issue, comments or null, problems beside its text].
async function inputs(o) {
  const fs = require('fs');
  if (o.issue != null) {
    if (o.files.length) throw new Error('give a file or --issue, not both; remedy: ' + USAGE);
    if (!/^\d+$/.test(o.issue)) throw new Error('--issue ' + o.issue + ' is no issue number; remedy: --issue 12');
    const { request, repo } = require('../node/github-write.js').client({ repo: o.repo });
    const issue = await request('GET', `issues/${o.issue}`);
    return [[issue, await require('../node/act.js').comments(request, o.issue), await links(issue, repo.full, request)]];
  }
  if (o.files.length !== 1) throw new Error('give one file; remedy: ' + USAGE);
  const text = readText(fs, o.files[0]);
  const comments = o.comments ? JSON.parse(readText(fs, o.comments)) : null;
  if (comments !== null && !Array.isArray(comments)) throw new Error('--comments holds no list; expected GitHub\'s list of comments; remedy: give a JSON list');
  let v;
  try { v = JSON.parse(text); } catch (e) { v = undefined; }
  if (v === undefined) {
    // A Markdown body.
    if (o.state && !C.STATE_IDS.includes(o.state)) throw new Error('--state ' + o.state + ' is no state of flow.json; remedy: one of ' + C.STATE_IDS.join(', '));
    return [[{ number: null, title: null, open: true, state: o.state || null, labels: [], body: text }, comments]];
  }
  const isIssue = (i) => i && typeof i === 'object' && Array.isArray(i.labels) && (typeof i.state === 'string' || typeof i.open === 'boolean');
  if (Array.isArray(v)) {
    if (!v.every(isIssue) || comments !== null) throw new Error('a list holds issues only, with no comments; expected issue objects with state and labels; remedy: check one issue with its comments');
    return v.map((i) => [i, null]);
  }
  if (!isIssue(v)) throw new Error('the file is no issue; expected an object with state and labels, a list of them, or a Markdown body; remedy: ' + USAGE);
  return [[v, comments]];
}

// The problems of a hand-in: the file against the card on GitHub, as push looks at it.
async function handIn(o) {
  const n = Number(String(o.card).replace(/^#/, ''));
  if (!Number.isInteger(n) || n <= 0 || o.files.length !== 1) throw new Error('--card takes one file and a card number; remedy: ' + USAGE);
  const { request } = require('../node/github-write.js').client({ repo: o.repo });
  const card = acts.cardOf(await request('GET', `issues/${n}`));
  const { to } = acts.transition(card.state, 'push', 'agent');
  return { number: n, title: card.title, problems: acts.refusals(card, readText(require('fs'), o.files[0]), to, { tests: require('../node/project.js').effective().values.red_tests === 'on', comments: await require('../node/act.js').comments(request, n) }) };
}

// The files of `where` that are not there, as `new` refuses them; a folder with no repository says nothing.
function missing(body, o) {
  const write = require('../node/github-write.js');
  let repo;
  try { repo = write.repoOf(o.repo).full; } catch (e) { return []; }
  return require('../node/where.js').whereGaps(body, repo, require('../node/project.js').effective().values.runner_base);
}

module.exports = {
  name: 'check',
  tool: {
    input: { file: FILE, card: { ...CARD, description: 'The number of the card the text is for: then the answer is everything that push would refuse. Leave it out for a new card.' } },
    needs: ['file'],
    args: (i) => [i.file, ...(i.card ? ['--card', i.card] : ['--state', 'backlog'])],
  },
  async run(args) {
    let o, list, was, hand, trace = null;
    try {
      o = parse(args);
      if (o.records) { const given = { files: [o.records], records: records.recordsOf(readText(require('fs'), o.records)) }; template.useRecords(() => given); }
      if (o.card != null) hand = await handIn(o);
      else list = await inputs(o);
      if (o.was) was = { body: readText(require('fs'), o.was) };
      // --trace, else the project's trace (the setting trace), else none.
      trace = o.trace ? JSON.parse(require('fs').readFileSync(o.trace, 'utf8')) : require('../node/project.js').trace();
    } catch (e) {
      console.error('flow: check: ' + e.message);
      return 2;
    }
    const one = hand || list.length === 1, none = here();
    const results = hand ? [hand] : list.map(([issue, comments, more = []]) => {
      // A milestone has a form of its own, and is no issue with an estimate. (With GitHub this answer stays as it is until somebody changes it on purpose.)
      const milestone = none && issue.number == null && template.kindOf(issue.body) === 'milestone';
      const out = (milestone ? template.gaps(issue.body, 'backlog', { kind: 'milestone' }) : C.problems(issue, comments, trace)).concat(more);
      // A new card: what `new` refuses beside.
      if (issue.number == null && !was && [null, 'backlog'].includes(issue.state)) out.push(...acts.newGaps(issue.body, require('../node/act.js').roleOf({})), ...missing(issue.body, o));
      if (was) out.push(...kept.gaps(was, issue.body, { comments }), ...acts.ofRecords(issue, issue.body, C.stateIdsOf(issue)[0]));
      const st = C.stateIdsOf(issue)[0];
      if (one && C.isOpen(issue) && C.ANSWERED[st] && comments === null) out.push('state ' + st + ' needs its comments to check its answer record; remedy: give --comments <file>');
      return { number: issue.number == null ? null : issue.number, title: issue.title || null, problems: out };
    });
    if (none) for (const r of results) r.problems = r.problems.map(said);
    if (o.json) console.log(JSON.stringify(one ? results[0] : results, null, 2));
    else {
      for (const r of results) {
        const name = r.number == null && !r.title ? '' : '#' + (r.number != null ? r.number : '?') + (r.title ? ' ' + r.title : '') + ': ';
        for (const p of r.problems) console.log(name + p);
      }
      // Only a text that is no issue yet is one to put in.
      const fresh = !hand && one && results[0].number == null && !results[0].title && !o.was && !o.state;
      if (none && !results.some((r) => r.problems.length)) console.log(`It fits.${hand ? ` Next: node flow.html push ${hand.number} ${o.files[0]}` : fresh ? ' Next: node flow.html new <kind> <file>' : ''}`);
    }
    return results.some((r) => r.problems.length) ? 1 : 0;
  },
};

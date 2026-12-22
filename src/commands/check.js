// `check <file> | --issue <n>`: the page's own item checks on one card, before anyone writes it (SPEC R2.a, R4.a).
//
//   node flow.html check <file> [--comments <file>] [--state <id>] [--was <file>] [--trace <file>] [--json]
//   node flow.html check --issue <n> [--repo <owner/name>] [--trace <file>] [--json]
//
// <file>: the issue as it will be after the write, as GitHub's issue JSON (title, state, labels, body); or a list of
// issues (each is checked, no comments then); or a Markdown body (its state from --state; none: ready). "-" reads
// standard input. --comments: its comments as GitHub lists them, the new one included; an answered state needs them.
// --was: the body before this hand-in; with it, the check names the points the hand-in dropped, as push does.
// --issue reads the issue and its comments from GitHub (the token as every command finds it). --trace: a trace file, see
// src/template/checks.js; without it, the project's (the setting trace).
// Exit 0: no problem. Exit 1: problems, one per line; do not write. Exit 2: bad input.
'use strict';
const C = require('../template/checks.js');
const kept = require('../template/kept.js');
const { FILE } = require('../node/cli-args.js');

const USAGE = 'node flow.html check <file|-> [--comments <file>] [--state <id>] [--was <file>] [--trace <file>] [--json] | check --issue <n> [--repo <owner/name>]';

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
    else if (a === '--issue') o.issue = val();
    else if (a === '--repo') o.repo = val();
    else if (a.startsWith('--')) throw new Error('unknown option ' + a + '; remedy: ' + USAGE);
    else o.files.push(a);
  }
  return o;
}

function readText(fs, f) {
  return f === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(f, 'utf8');
}

// The inputs: a list of [issue, comments or null].
async function inputs(o) {
  const fs = require('fs');
  if (o.issue != null) {
    if (o.files.length) throw new Error('give a file or --issue, not both; remedy: ' + USAGE);
    if (!/^\d+$/.test(o.issue)) throw new Error('--issue ' + o.issue + ' is no issue number; remedy: --issue 12');
    const { request } = require('../node/github-write.js').client({ repo: o.repo });
    return [[await request('GET', `issues/${o.issue}`), await require('../node/act.js').comments(request, o.issue)]];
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

module.exports = {
  name: 'check',
  tool: {
    input: {
      file: FILE, state: { type: 'string', enum: C.STATE_IDS, description: 'The state the text is checked for: the one your hand-in goes to.' },
      was: { type: 'string', format: 'path', description: 'A file with the text before this hand-in: names the points that are gone.' },
    },
    needs: ['file'],
    args: (i) => [i.file, ...(i.state ? ['--state', i.state] : []), ...(i.was ? ['--was', i.was] : [])],
  },
  async run(args) {
    let o, list, was, trace = null;
    try {
      o = parse(args);
      list = await inputs(o);
      if (o.was) was = { body: readText(require('fs'), o.was) };
      // --trace, else the project's trace (the setting trace), else none.
      trace = o.trace ? JSON.parse(require('fs').readFileSync(o.trace, 'utf8')) : require('../node/project.js').trace();
    } catch (e) {
      console.error('flow: check: ' + e.message);
      return 2;
    }
    const one = list.length === 1;
    const results = list.map(([issue, comments]) => {
      const out = C.problems(issue, comments, trace).slice();
      if (was) out.push(...kept.gaps(was, issue.body, { comments }));
      const st = C.stateIdsOf(issue)[0];
      if (one && C.isOpen(issue) && C.ANSWERED[st] && comments === null) out.push('state ' + st + ' needs its comments to check its answer record; remedy: give --comments <file>');
      return { number: issue.number == null ? null : issue.number, title: issue.title || null, problems: out };
    });
    if (o.json) console.log(JSON.stringify(one ? results[0] : results, null, 2));
    else {
      for (const r of results) {
        const name = r.number == null && !r.title ? '' : '#' + (r.number != null ? r.number : '?') + (r.title ? ' ' + r.title : '') + ': ';
        for (const p of r.problems) console.log(name + p);
      }
    }
    return results.some((r) => r.problems.length) ? 1 : 0;
  },
};

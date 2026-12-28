// The trailer by which a release is written from Git (SPEC R5.ac): `Release-Note: <one sentence, what changes> (<ID>)` in the message of the commit
// that brings a card's work into the base, only where a person notices the change. The sentence is the card's Outcome. Shared.
'use strict';
const B = require('./body.js');
const { giver } = require('./answers.js');
const { isStep } = require('./template/checks.js');

const KEY = 'Release-Note';
// A name of a step that stands in one line of a message.
const STEP = /^[A-Za-z0-9][\w.-]*$/;

// The Outcome of a card in one line: its first sentence, whole, without the full stop; '' where it has none.
function outcome(body) {
  const lines = B.lines((B.chapter(body, 'Overview') || {}).inner || '');
  const i = lines.findIndex((l) => !l.inert && /^\s*Outcome:/.test(l.text));
  if (i < 0) return '';
  const end = lines.findIndex((l, k) => k > i && (!l.text.trim() || l.row || l.level));
  const text = lines.slice(i, end < 0 ? undefined : end).map((l) => l.text.trim()).join(' ').replace(/^Outcome:\s*/, '').replace(/\s+/g, ' ').trim();
  // A stop ends a sentence where the next word begins with a capital letter, and where it is no abbreviation.
  const m = /^.*?(?<!\b(?:e\.g|i\.e|etc|vs|z\.B|\p{Lu}))[.!?](?=\s+["'`(]?\p{Lu}|$)/u.exec(text);
  return (m ? m[0] : text).replace(/\.$/, '');
}

// A checkpoint as the lines of a message.
const mark = (s) => [`SE-Step: ${s.step}`, `SE-Inputs: ${s.inputs}`, `SE-Output: ${s.output}`];

// The last paragraph of a merge's message: the note, the bless, and the authors of the branch, with no empty line between them, or Git reads neither.
// `yes`: the answer that let it in, with its comment, and `issue`: owner/name#n. Only a person's yes writes who blessed it and when, so that
// another tool reads it from Git (R5.w). A step says too whether the person or a session wrote that yes down, and names itself, with the evidence of its checkpoint on the branch.
// `pressed`: the person pressed for the whole text of today (src/merge.js notPressed): only then the message says that the yes is theirs, also of a step that needs none.
// `at`: the checkpoints up to the commit that the person said yes to, for the evidence of the step itself: what came to the branch after it, or from another issue, is none.
// `steps`: the checkpoints of the branch (`checkpoints`). `squash`: the commits of the branch go, so the message keeps the others.
function trailers({ body, id, seen, authors = [], yes = null, issue = '', steps = [], at = steps, squash = false, pressed = false }) {
  const said = seen && outcome(body);
  const step = String(B.front(body).fields.step || '');
  const who = yes && yes.by !== 'tool' && !yes.integrator && yes.c && (yes.c.user || {}).login;
  const named = who && isStep(body) && STEP.test(step);
  const own = named && at.find((s) => s.step === step);
  const blessed = who ? [`SE-Issue: ${issue}`, `SE-Blessed: ${who} ${yes.c.created_at}`, ...(named && (pressed || giver(yes) !== 'person') ? [`SE-Blessed-By: ${giver(yes)}`] : []), ...(own ? mark(own) : named ? [`SE-Step: ${step}`] : [])] : [];
  // The reader takes the last one as the newest. The checkpoints stand before the bless, for they hold none.
  const kept = squash ? steps.filter((s) => !named || s.step !== step).reverse().flatMap((s) => [...mark(s), ...(s.review ? [`SE-Review: ${s.review}`] : [])]) : [];
  return [...(said ? [`${KEY}: ${said} (${id})`] : []), ...kept, ...blessed, ...new Set(authors.map((a) => `Co-authored-by: ${a}`))].join('\n');
}

// The newest checkpoint of each step in `log`, newest first: the trailers of each commit, with \x1e after each. One that does not name the hash
// of its output is left out, for nobody could tell whether the text that comes in is the one it was made for. A no (src/node/sent-back.js) names the checkpoint that it is about, and is none.
function checkpoints(log) {
  const out = [];
  for (const text of log.split('\x1e')) {
    const value = (key) => (new RegExp(`^${key}: *(.*)$`, 'm').exec(text) || ['', ''])[1].trim();
    const s = { step: value('SE-Step'), inputs: value('SE-Inputs'), output: value('SE-Output'), review: value('SE-Review') };
    if (!value('SE-Failed') && STEP.test(s.step) && s.inputs && s.output && !out.some((x) => x.step === s.step)) out.push(s);
  }
  return out;
}

module.exports = { checkpoints, mark, STEP, KEY, outcome, trailers };

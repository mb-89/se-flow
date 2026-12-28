// The no of a person to the result of a step stands in Git too (SPEC R5.ai): one commit with no file on the branch of the issue, above its tip, whose
// last paragraph another tool reads. The round writes it before it starts a worker, and a claim does, for a session with the person takes a step with no round.
//
//   noOf(card)                    the answer that says no to the result of a step, where nothing was handed in since; or null
//   message(repo, card, no, steps)  the commit's text. steps: the checkpoints of the branch (src/release-note.js)
//   write(repo, cards, o)         writes what is missing; answers { said: { card: comment id }, held: Set of cards }. held: those whose no could not be written, so nobody starts on them
//       o: { base, had: the last `said`, say(line), git? }
'use strict';
const acts = require('../acts.js');
const answers = require('../answers.js');
const B = require('../body.js');
const { isStep } = require('../steps.js');
const { clean } = require('../private.js');
const { STEP, mark } = require('../release-note.js');
const { ofCheckout } = require('./github-write.js');
const { repository } = require('./repository.js');

// The tool's own no is none: it takes that one back when the check is green again.
function noOf(card) {
  if (!card.open || !isStep(card.body)) return null;
  const all = (card.comments || []).filter(answers.trusted), no = answers.records(all).filter((r) => !r.bad).pop();
  if (!no || !answers.isNo(no) || no.tab !== 'output' || no.integrator || answers.giver(no) === 'tool') return null;
  return all.slice(all.indexOf(no.c) + 1).some(answers.handedIn) ? null : no;
}

// What they typed, on one line: no end of a line that Git or a reader of its log knows stays in it, so it makes no line of its own. A word such as "fixes #12" would close
// that issue once the commit is in the base.
function wordsOf(no) {
  const lines = Object.entries(no.lines || {}).filter(([, act]) => act === 'send-back').map(([id]) => `${id} sent back${(no.notes || {})[id] ? `: ${no.notes[id]}` : ''}`);
  const text = [String(no.text || '').replace(/\n\nBuilt on it, and waiting: [^\n]*\.\s*$/, ''), ...lines].filter((x) => x.trim()).join(' ');
  const one = (t) => t.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, ' ').trim();
  const kept = one(clean(text)).replace(/\b((?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):?) (?=(?:[\w.-]+\/[\w.-]+)?#\d|GH-\d|https?:\/\/\S+\/issues\/\d)/gi, '$1 issue ');
  return kept === one(text) ? kept : `${kept} (the tool changed these words; the issue has them as typed)`;
}

function message(repo, card, no, steps) {
  const step = String(B.front(card.body).fields.step || ''), who = answers.giver(no), own = steps.find((s) => s.step === step);
  const changed = no.c.updated_at && no.c.updated_at !== no.c.created_at;
  const said = wordsOf(no);
  return [`Sent back: ${acts.idOf(card)}`, '', `SE-Issue: ${repo}#${card.number}`, `SE-Failed: ${(no.c.user || {}).login} ${no.c.created_at}`,
    // A session can change the comment of the person, so one that was changed is nobody's for sure.
    ...(changed ? [] : [`SE-Blessed-By: ${who}`]), ...(said ? [`SE-Said: ${said}`] : []), ...(own ? mark(own) : STEP.test(step) ? [`SE-Step: ${step}`] : [])].join('\n');
}

async function write(repo, cards, { base = 'main', had = {}, say, git = null }) {
  const said = {}, held = new Set(), due = [];
  for (const card of cards) {
    const no = noOf(card);
    if (no && had[card.number] === no.c.id) said[card.number] = no.c.id; else if (no) due.push({ card, no });
  }
  if (!due.length) return { said, held };
  const hold = (n, why, remedy) => { held.add(n); say(`#${n}: the no of the person is not in Git yet (${why}), so nobody starts on it; expected one commit on its branch that says so; remedy: ${remedy}`); };
  if (!git && !ofCheckout(repo, process.env)) { for (const { card } of due) hold(card.number, `this is no checkout of ${repo}`, 'run the round in the checkout of the project'); return { said, held }; }
  const g = git || repository({ tree: process.env.FLOW_PROJECT || '.', repo });
  try { await g.fetch(); } catch (e) { for (const { card } of due) hold(card.number, e.message, 'the next round tries again'); return { said, held }; }
  for (const { card, no } of due) {
    const branch = acts.branchOf(card), tip = g.tip(branch);
    try {
      if (!tip) say(`#${card.number}: it was sent back, and ${branch} is not on GitHub, so Git does not say so.`);
      else if (!g.failed(g.tip(base), tip).includes(`${(no.c.user || {}).login} ${no.c.created_at}`)) {
        await g.push(g.commit(g.tree(tip), [tip], message(repo, card, no, g.steps(g.tip(base), tip))), branch);
        say(`#${card.number}: Git says now on ${branch} that it was sent back.`);
      }
      said[card.number] = no.c.id;
    } catch (e) { hold(card.number, e.message, 'the next round tries again'); }
  }
  return { said, held };
}

module.exports = { noOf, message, write };

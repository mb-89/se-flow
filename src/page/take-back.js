// The window "Take back a yes" (SPEC R5.ah): each issue that has a yes of the person, given with a tap or in the chat. Before the merge one tap ends the yes.
// After it the first tap shows what goes out and what was built on it, and the second one writes the issue that takes it out. It reads the issue right before
// it writes, and keeps nothing for later: with no network it says so, and the person taps again.
'use strict';
const ACTS = require('../acts.js');
const MERGE = require('../merge.js');
const R = require('../ref.js');
const bless = require('../template/bless.js');
const { front } = require('../body.js');
const { outcome } = require('../release-note.js');
const { PACKAGE } = require('./labels.js');

// In this order: what goes in next comes first.
const STATES = { done: 'The result has your yes, and is not in yet.', 'wait-output': 'Its result waits for you. This ends your yes to the design.', build: 'It is being built.', 'input-blessed': 'The design has your yes. Nobody builds it yet.', 'sent-back': 'It goes back to a worker. This opens its design again.' };
// How many of the finished issues it shows: a later one is taken out by an issue of its own.
const LATEST = 15;

// o: { el, box: the dialog, gh, repoPath, nextLink, repos(), open(): the open issues, cardOf(issue), commentsOf(issue), waits(k): whether an answer is on its way,
//      wrote(repo, issue): GitHub holds something new }
function takeBack(o) {
  const { el, box } = o, list = box.querySelector('ul'), msg = box.querySelector('.msg');
  const path = (repo, n) => `${o.repoPath(repo)}/issues/${n}`;
  const all = async (p) => { const out = []; while (p) { const r = await o.gh(p); out.push(...r.data); p = o.nextLink(r.link); } return out; };
  const asker = (repo) => async (method, to, body) => (await o.gh(to.startsWith('/') ? to : `${o.repoPath(repo)}/${to}`, { method, body })).data;
  // The issue as GitHub holds it now, with its comments.
  const fresh = async (repo, n) => { const issue = (await o.gh(path(repo, n))).data; return { issue, card: { ...ACTS.cardOf(issue), comments: await all(`${path(repo, n)}/comments?per_page=100`) } }; };
  const told = async (repo, n) => o.wrote(repo, (await o.gh(path(repo, n), { media: 'application/vnd.github.full+json' })).data);

  // The one tap before the merge. Answers what the person reads.
  async function back(repo, n) {
    if (o.waits(R.make(repo, n))) return 'Your answer to it is still on its way. Try again in a moment.';
    const { card } = await fresh(repo, n);
    if (!card.open) return 'It is in already: take it out under "In already".';
    const { steps, to } = ACTS.steps(card, 'take back', { role: 'person', comments: card.comments });
    await ACTS.perform(steps, asker(repo));
    await told(repo, n);
    return to === 'wait-input' ? 'Taken back. The design waits for you again.' : 'Taken back. Nothing of it goes in, and it waits for you again.';
  }
  // A tap that works: its button is off meanwhile, and the line says what came of it.
  const tap = (text, says, f) => { const b = el('button', { type: 'button', text }); b.addEventListener('click', async () => {
    b.disabled = true;
    try { const done = await f(b); if (done) { says.textContent = done; b.remove(); } } catch (e) { says.textContent = `Not done: ${e.message.split('; expected')[0]}. Tap again.`; b.disabled = false; }
  }); return b; };
  const button = (repo, n, says) => tap('Take back', says, () => back(repo, n));
  // The line and the button in the opened row of an issue whose design has a yes, else nothing (SPEC R4.g): the one way in which the person opens it again.
  function inRow(i, comments) {
    const { state } = o.cardOf(i);
    if (i.state !== 'open' || !ACTS.movesFrom(state).some((t) => t.act === 'take back' && t.to === 'wait-input')) return [];
    // A tap that broke off after its word lacks its labels: the next tap writes them.
    if (!bless.heldYes(comments, state) && !bless.takenBack(comments)) return [];
    const says = el('p', { class: 'reply-meta', role: 'status', text: 'The design has its yes, so its text stays as it is. To change it, take the yes back: the design then waits for you again. What is built stays on its branch.' });
    return [el('section', { class: 'take-back', 'data-take-back': '1' }, says, el('span', { class: 'buttons' }, tap('Take back the yes', says, () => back(i._repo, i.number))))];
  }

  // After the merge: the first tap.
  async function out(repo, i, li, says) {
    const { card } = await fresh(repo, i.number);
    if (!MERGE.standingYes({ ...card, state: 'done' })) return 'It went in without your yes, so there is none to take back. Say in a new issue what goes out.';
    const on = (await all(`${path(repo, i.number)}/dependencies/blocking?per_page=100`)).filter((x) => x.state === 'closed' && x.state_reason !== 'not_planned' && String(x.repository_url || '').toLowerCase().endsWith(`/${repo.toLowerCase()}`)).map((x) => `#${x.number} ${x.title}`);
    const refs = on.map((x) => x.split(' ')[0]);
    const go = (text, along) => tap(text, says, async () => {
      const made = await ACTS.perform(ACTS.steps(card, 'take out', { role: 'person', comments: card.comments, on: refs, with: along }).steps, asker(repo));
      li.querySelector('.sure').remove();
      await told(repo, made.new.number);
      return `#${made.new.number} takes it out. It goes first, and its result comes to you.`;
    });
    li.append(el('div', { class: 'sure' }, el('p', { text: `This goes out: ${outcome(card.body) || i.title}. A version that is out already stays as it is.` }),
      on.length ? el('p', { text: `Built on it: ${on.join('; ')}.` }) : '', ...(on.length ? [go('Take all of it out', true), go('Take only this out, and repair the rest', false)] : [go('Take it out', false)])));
    return ' ';
  }

  const row = (repo, i, state, make) => { const says = el('p', { role: 'status', text: state }), li = el('li', { 'data-take': R.make(repo, i.number) }, el('b', { text: `${i.title} (#${i.number})` }), says); li.append(make(says, li)); return li; };
  let turn = 0;
  async function show() {
    const mine = turn += 1, here = () => mine === turn && box.open;
    list.replaceChildren();
    msg.textContent = 'Reading…';
    if (!box.open) box.showModal();
    let n = 0;
    const put = (x) => { n += 1; list.append(x); };
    try {
      const order = Object.keys(STATES), its = o.open().map((i) => ({ i, card: o.cardOf(i) })).filter((x) => STATES[x.card.state]);
      for (const { i, card } of its.sort((a, b) => order.indexOf(a.card.state) - order.indexOf(b.card.state))) {
        const comments = await o.commentsOf(i);
        if (!here()) return;
        if (MERGE.standingYes({ ...card, comments }) || (card.state === 'sent-back' && bless.heldYes(comments, card.state)) || (card.state === 'done' && bless.takenBack(comments))) put(row(i._repo, i, STATES[card.state], (says) => button(i._repo, i.number, says)));
      }
      const outs = new Set(o.open().filter((i) => /^Take out #/.test(i.title)).map((i) => R.make(i._repo, front(i.body).fields.corrects || 0)));
      for (const repo of o.repos()) {
        const { data } = await o.gh(`${o.repoPath(repo)}/issues?state=closed&labels=${encodeURIComponent(PACKAGE)}&sort=updated&direction=desc&per_page=50`);
        if (!here()) return;
        for (const i of data.filter((x) => !x.pull_request && ACTS.cardOf(x).labels.some((l) => ACTS.labelOf('done') === l)).slice(0, LATEST)) {
          if (outs.has(R.make(repo, i.number))) put(row(repo, i, 'In already. An issue that takes it out is under way.', () => ''));
          else put(row(repo, i, 'In already.', (says, li) => tap('Take out…', says, () => out(repo, i, li, says))));
        }
      }
      msg.textContent = n ? '' : 'No yes of yours stands on an issue that is open or was finished lately.';
    } catch (e) { if (here()) msg.textContent = `Not all could be read: ${e.message}.`; }
  }
  return { show, inRow };
}

module.exports = { takeBack };

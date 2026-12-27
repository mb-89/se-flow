// "Take back the yes" in the opened row of an issue (SPEC R4.g): the one way in which the person opens a blessed design again. It reads the issue right before it
// writes, and keeps nothing for later: with no network it says so, and the person taps again.
'use strict';
const ACTS = require('../acts.js');
const R = require('../ref.js');
const bless = require('../template/bless.js');

// o: { el, gh, repoPath, nextLink, cardOf(issue), waits(k): whether an answer to it is on its way, wrote(repo, issue): GitHub holds something new }
function takeBack(o) {
  const { el } = o;
  const path = (repo, n) => `${o.repoPath(repo)}/issues/${n}`;
  const all = async (p) => { const out = []; while (p) { const r = await o.gh(p); out.push(...r.data); p = o.nextLink(r.link); } return out; };
  const asker = (repo) => async (method, to, body) => (await o.gh(to.startsWith('/') ? to : `${o.repoPath(repo)}/${to}`, { method, body })).data;
  const told = async (repo, n) => o.wrote(repo, (await o.gh(path(repo, n), { media: 'application/vnd.github.full+json' })).data);

  async function back(repo, n) {
    if (o.waits(R.make(repo, n))) return 'Your answer to it is still on its way. Try again in a moment.';
    const card = ACTS.cardOf((await o.gh(path(repo, n))).data), comments = await all(`${path(repo, n)}/comments?per_page=100`);
    await ACTS.perform(ACTS.steps(card, 'take back', { role: 'person', comments }).steps, asker(repo));
    await told(repo, n);
    return 'Taken back. The design waits for you again.';
  }
  // The line and the button for the row of an issue whose design has a yes, else nothing.
  function inRow(i, comments) {
    const { state } = o.cardOf(i);
    if (i.state !== 'open' || !ACTS.movesFrom(state).some((t) => t.act === 'take back')) return [];
    // A tap that broke off after its word lacks its labels: the next tap writes them.
    if (!bless.heldYes(comments, state) && !bless.takenBack(comments)) return [];
    const says = el('p', { class: 'reply-meta', role: 'status', text: 'The design has its yes, so its text stays as it is. To change it, take the yes back: the design then waits for you again. What is built stays on its branch.' });
    const b = el('button', { type: 'button', text: 'Take back the yes' });
    b.addEventListener('click', async () => {
      b.disabled = true;
      try { says.textContent = await back(i._repo, i.number); b.remove(); } catch (e) { says.textContent = `Not done: ${e.message.split('; expected')[0]}. Tap again.`; b.disabled = false; }
    });
    return [el('section', { class: 'take-back', 'data-take-back': '1' }, says, el('span', { class: 'buttons' }, b))];
  }
  return { inRow };
}

module.exports = { takeBack };

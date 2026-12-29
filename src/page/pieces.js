// "Done without you" (SPEC R5.ah): what stands on the shared branch of provisional work, as a list that the person walks through. The page reads the
// commits of the branch, and nothing here asks for a yes: what they do not like goes to the issue as their comment. It writes no label and no answer.
'use strict';
const provisional = require('../provisional.js');
const REPLIES = require('./replies.js');
const { trusted, sealed } = require('../answers.js');

const ABOUT = 'About the provisional work';
// The branch on which people and agents join work by hand; where there is none, the one of the setting provisional_branch.
const BY_HAND = 'provisional/all';
// A read has 100 commits, and of the branch's own line only some: the others came in with its merges.
const PER = 100, READS = 40;
// How long the page leaves the branch alone after a look.
const EVERY_MS = 300000, SOON_MS = 60000;

// o: { el, gh, repoPath, repos(), load() -> { repo: { sha, branch, all } }, store(it), seen() -> [shas], see(shas), made() -> { piece: issue }, make(it), title(repo, n), wrote(), changed(),
//      walk(): the list is opened, writable() -> why the token cannot write, or '' }
function pieces(o) {
  const { el } = o;
  const root = el('details', { id: 'pieces', class: 'pieces', open: '' }), rows = new Map(), at = new Map();
  const link = el('button', { type: 'button', id: 'to-pieces', hidden: '' });
  link.addEventListener('click', () => { o.walk(); root.open = true; root.scrollIntoView(); });
  const path = (repo, more) => `${o.repoPath(repo)}${more}`;
  const nameOf = (p) => (p.number ? `#${p.number}` : p.id), keyOf = (p) => `${p.repo}${p.number ? '' : ' '}${nameOf(p)}`;
  // The issue of a piece. One that has none gets it with their first word, by their own tap; this device keeps its number.
  const issueOf = (p) => p.number || (o.made() || {})[keyOf(p)] || 0;
  const kept = () => o.load();
  // The branch of each repository, read again only where it moved.
  async function read(repo, { provisional_branch: branch }) {
    const ask = `${repo} ${branch}`;
    if (at.get(ask) && Date.now() - at.get(ask) < EVERY_MS) return;
    at.set(ask, Date.now());
    const was = kept()[repo] || {};
    let sha = '', name = '';
    for (name of new Set([BY_HAND, branch])) {
      try { sha = (await o.gh(path(repo, `/git/ref/heads/${name.split('/').map(encodeURIComponent).join('/')}`), { once: true })).data.object.sha; break; } catch (e) { if (e.status !== 404 && e.status !== 409) throw e; }
    }
    if (sha === (was.sha || '')) return;
    // The line of the first parents: each read starts at the commit that the last one led to. `next`: there is more below, and the page stopped.
    const line = [];
    let next = sha;
    for (let n = 0; next && n < READS && (!n || provisional.pieces(line).more); n += 1) {
      const by = new Map((await o.gh(path(repo, `/commits?sha=${next}&per_page=${PER}`), { once: true })).data.map((c) => [c.sha, c]));
      // An answer without the commit that was asked for is no end of the branch: the list of before stays, and the page asks again soon.
      if (!by.has(next)) { at.set(ask, Date.now() - EVERY_MS + SOON_MS); throw new Error(`GitHub gave the commits of ${repo} without ${next}; expected it first; remedy: the page asks again in a minute`); }
      while (by.has(next)) { const c = by.get(next); line.push({ sha: c.sha, message: c.commit.message }); next = (c.parents[0] || {}).sha; }
    }
    const all = kept(), got = provisional.pieces(line);
    if (sha) all[repo] = { sha, branch: name, all: got.pieces, ...(next && got.more ? { cut: line.length } : {}) }; else delete all[repo];
    o.store(all);
    o.changed();
  }
  const list = () => { const all = kept(); return o.repos().flatMap((repo) => ((all[repo] || {}).all || []).map((p) => ({ ...p, repo, branch: all[repo].branch }))); };
  const has = (repo, n) => ((kept()[repo] || {}).all || []).some((p) => p.number === n);

  // One word of theirs: about a decision, or about the whole piece.
  function box(p, d, said) {
    const says = el('p', { class: 'msg', role: 'status' });
    const text = el('textarea', { class: 'answer-text', rows: '3', 'aria-label': 'What you do not like', placeholder: 'What is wrong, or what you want instead' });
    const send = el('button', { type: 'button', 'data-send': '1', text: 'Send' });
    const area = el('div', { class: 'dislike', hidden: '' }, text, issueOf(p) ? null : el('p', { class: 'meta', text: 'It has no issue yet. Your first word makes one.' }), send);
    const open = el('button', { type: 'button', 'data-dislike': '1', 'aria-expanded': 'false', text: d || !p.decisions.length ? 'I don\'t like this' : 'Something else is wrong' });
    open.addEventListener('click', () => { area.hidden = !area.hidden; open.setAttribute('aria-expanded', String(!area.hidden)); if (!area.hidden) text.focus(); });
    let tried = '';
    send.addEventListener('click', async () => {
      const words = text.value.trim();
      if (!words) { says.textContent = 'Write a word first: the agents need to know what to change.'; text.focus(); return; }
      const why = o.writable();
      if (why) { says.textContent = why; return; }
      send.disabled = true;
      says.textContent = 'Sending…';
      const where = `${ABOUT} \`${p.sha.slice(0, 7)}\` on \`${p.branch}\`${d ? `, the decision "${d.choice}"` : ''}: I don't like this.`;
      try {
        const note = `${where}\n\n${words}`, body = sealed(note), title = `About ${p.id}: ${short(p)}`, make = (i) => o.make({ ...o.made(), [keyOf(p)]: i.number });
        // Only the reply of the last try may be lost: what GitHub has already goes out no second time.
        let there = false;
        if (tried && issueOf(p)) there = (await o.gh(path(p.repo, `/issues/${issueOf(p)}/comments?since=${tried}&per_page=${PER}`))).data.some((c) => c.body === body);
        else if (tried) {
          const had = (await o.gh(path(p.repo, `/issues?state=all&sort=created&direction=desc&per_page=${PER}`))).data.find((i) => i.title === title && trusted(i) && i.body.startsWith(ABOUT));
          if (had) { make(had); there = had.body === body; }
        }
        // An hour back, for the clock of this device may be wrong.
        tried = tried || new Date(Date.now() - 3600000).toISOString();
        if (!there && issueOf(p)) await o.gh(path(p.repo, `/issues/${issueOf(p)}/comments`), { method: 'POST', body: { body: sealed(note) } });
        else if (!there) make((await o.gh(path(p.repo, '/issues'), { method: 'POST', body: { title, body: sealed(note) } })).data);
        tried = '';
        text.value = '';
        area.hidden = true;
        open.setAttribute('aria-expanded', 'false');
        says.textContent = 'Sent. An agent takes it up; you need to do nothing more.';
        said([{ mine: true, text: words }]);
        o.wrote();
      } catch (e) { says.textContent = `Not sent: ${e.message.split('; expected')[0]}. Your words are still here: tap Send again.`; }
      send.disabled = false;
    });
    return el('div', { class: 'word' }, open, area, says);
  }
  const words = (c) => c.body.replace(/\r\n/g, '\n').replace(/<!--[\s\S]*?-{2}>/g, '').replace(/\n+-{3,}\s*\n+_Generated by [^\n]*\s*$/, '').trim();
  // What they said about it before, and what an agent answered since.
  async function talk(p) {
    if (!issueOf(p)) return [];
    const all = (await o.gh(path(p.repo, `/issues/${issueOf(p)}/comments?per_page=${PER}`))).data.filter(trusted), first = all.findIndex((c) => c.body.startsWith(ABOUT));
    return first < 0 ? [] : all.slice(first).filter((c) => c.body.startsWith(ABOUT) || REPLIES.speaks(c)).map((c) => (c.body.startsWith(ABOUT) ? { mine: true, text: words(c).split('\n').slice(1).join('\n').trim() } : { text: words(c) }));
  }
  // A commit marks a word with signs that mean nothing here, and starts its sentences small.
  const plain = (t) => { const x = t.replace(/`/g, '').replace(/^OP\d+: /, ''); return `${x[0].toUpperCase()}${x.slice(1)}.`; };
  // The one short sentence of a row: what it is, else the first sentence of what they see, else the name of its issue.
  const short = (p) => (p.what ? plain(p.what) : p.sees ? plain(p.sees.split(/[.;:] /)[0]) : o.title(p.repo, p.number) || nameOf(p)).replace(/\.$/, '');
  const line = (label, text) => el('p', { class: 'meta' }, el('b', { text: `${label} ` }), text);

  // The reason, and what follows where they say no.
  function why(x) {
    const [most, no] = x.why === provisional.NOT_SAID ? ['', ''] : x.why.split(/(?:^|\. )If no: /);
    return [most ? line('Why:', plain(most)) : null, no ? line('If you don\'t like it:', plain(no)) : null];
  }
  function fill(d, p) {
    const chat = el('div', { class: 'said' });
    const said = (l) => { for (const x of l) chat.append(el('p', { class: x.mine ? 'mine' : 'theirs' }, el('b', { text: x.mine ? 'You: ' : 'An agent: ' }), x.text)); };
    const next = el('button', { type: 'button', 'data-next': '1', text: 'Next' });
    next.addEventListener('click', () => {
      const all = [...root.querySelectorAll('.piece')], to = all.slice(all.indexOf(d) + 1).concat(all).find((x) => x !== d && !x.closest('.looked') && !x.classList.contains('seen'));
      d.open = false;
      if (!to) { root.scrollIntoView(); root.querySelector('summary').focus(); return; }
      if (to.parentNode !== root) to.parentNode.open = true;
      to.open = true; to.scrollIntoView(); to.querySelector('summary').focus();
    });
    d.append(el('div', { class: 'piece-body' },
      el('p', { class: 'sees', text: p.sees ? plain(p.sees) : 'Its commit does not say what you will see.' }),
      ...(p.more || []).map((x) => el('p', { text: x.replace(/`/g, '') })),
      el('h4', { text: p.decisions.length ? 'Decided for you. It stays so if you say nothing.' : 'No decision is written down.' }),
      ...p.decisions.map((x) => el('section', { class: 'decision' }, el('p', { class: 'choice', text: plain(x.choice) }),
        x.instead === provisional.NOT_SAID ? null : line('Instead of:', plain(x.instead)), ...why(x), box(p, x, said))),
      box(p, null, said), chat,
      el('p', { class: 'meta' }, `${p.id} `, issueOf(p) ? el('a', { href: `https://github.com/${p.repo}/issues/${issueOf(p)}`, target: '_blank', rel: 'noopener noreferrer', text: `Issue #${issueOf(p)}` }) : 'No issue yet', ' · ', el('a', { href: `https://github.com/${p.repo}/commit/${p.sha}`, target: '_blank', rel: 'noopener noreferrer', text: 'The change' })),
      el('span', { class: 'buttons' }, next)));
    talk(p).then(said, () => { chat.append(el('p', { class: 'meta', text: 'What was said about it could not be read.' })); });
  }
  function row(p) {
    const n = p.decisions.length;
    const d = el('details', { class: 'piece', 'data-piece': keyOf(p), 'data-sha': p.sha }, el('summary', {}, el('span', { class: 'name', text: short(p) }), el('span', { class: 'meta', text: n ? `${n} decision${n === 1 ? '' : 's'}` : 'no decision' })));
    d.addEventListener('toggle', () => {
      if (d.open && !d.querySelector('.piece-body')) fill(d, p);
      if (d.open && !o.seen().includes(p.sha)) o.see([...new Set([...o.seen(), p.sha])].filter((x) => list().some((q) => q.sha === x)));
      draw();
    });
    return d;
  }
  const headText = el('span', { class: 'name' });
  const headSays = el('p', { class: 'meta' });
  root.append(el('summary', {}, headText), headSays);
  // A fold in the list: a theme, or what they have looked at.
  const folds = new Map();
  function fold(name, cls) {
    if (!folds.has(cls + name)) folds.set(cls + name, el('details', { class: cls }, el('summary', {}, el('span', { class: 'name' }))));
    return folds.get(cls + name);
  }
  // A row that did not change stays as it is, with the words in it.
  function draw() {
    const all = list(), seen = o.seen(), fresh = all.filter((p) => !seen.includes(p.sha)).length, keys = new Set();
    root.hidden = !all.length;
    link.hidden = !fresh;
    headText.textContent = `Done without you (${fresh ? `${fresh} new` : 'all looked at'})`;
    headSays.textContent = `Provisional: the agents did this and go on with it. Nothing in this list waits for you. From the branch ${[...new Set(all.map((p) => p.branch))].join(' and ')}.${o.repos().map((repo) => (kept()[repo] || {}).cut).filter(Boolean).map((n) => ` The page read the newest ${n} steps of the branch. Older pieces may not be shown.`).join('')}`;
    link.textContent = `${fresh} done without you: look through`;
    // The pieces of no theme first, then the themes, the one with the newest piece on top; what they have looked at goes out of sight, at the end.
    const looked = fold('', 'looked'), places = new Map([[root, []]]);
    for (const p of all) {
      const k = keyOf(p), sig = `${p.sha} ${short(p)}`, had = rows.get(k), typed = !!had && [...had.d.querySelectorAll('textarea')].some((t) => t.value.trim());
      if (!had || (had.sig !== sig && !typed)) {
        const d = row(p);
        if (had) { had.d.remove(); if (had.d.open) d.open = true; }
        rows.set(k, { d, sig });
      }
      const { d } = rows.get(k), known = seen.includes(p.sha);
      keys.add(k);
      d.classList.toggle('seen', known);
      // One that is open stays where it is until they close it, and one with words that are not sent stays in sight.
      const to = (d.open || typed) && d.parentNode ? d.parentNode : known ? looked : p.theme ? fold(p.theme, 'theme') : root;
      places.set(to, (places.get(to) || []).concat(d));
    }
    for (const [k, { d }] of rows) if (!keys.has(k)) { d.remove(); rows.delete(k); }
    const old = places.get(looked);
    places.delete(looked);
    if (old) places.set(looked, old);
    const put = (box, kids) => { let last = null; for (const d of kids) { const next = last ? last.nextElementSibling : [...box.children].find((x) => x.localName === 'details'); if (next !== d) { if (last) last.after(d); else box.insertBefore(d, next || null); } last = d; } };
    for (const [box, kids] of places) if (box !== root) { put(box, kids); box.querySelector('.name').textContent = box === looked ? `Looked at (${kids.length})` : `${[...folds].find(([, x]) => x === box)[0].slice(5)} (${kids.length})`; }
    for (const box of folds.values()) if (!places.has(box)) box.remove();
    put(root, [...places.get(root), ...[...places.keys()].filter((x) => x !== root)]);
  }
  return { root, link, read, has, draw };
}

module.exports = { pieces, ABOUT };

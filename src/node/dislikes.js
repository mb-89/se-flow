// What the person wrote under "Done without you" (SPEC R5.ah), and nobody has answered: on an issue in any state, also a closed one, and on one that the page
// made for it, which has no label. The lists of the flow hold neither, so the comments of the whole repository are read, and later only the new ones.
//
//   read({ repo, api, was, now })   { at, said, wrote }, to keep and to give back as `was`; said: { <issue>: { title, body, state, notes } }; wrote: the numbers of
//                                   the issues with a plain comment of the person, which may have its answer by now
//   told(x)                         one of these in a line
//   open(kept)                      [{ number, at, title, state, words: [{ words, about }] }], the oldest first
'use strict';
const { ABOUT, ANSWER, WORDS_DAYS, disliked, isPlain } = require('../said.js');
const { trusted } = require('../answers.js');
const github = require('./github.js');

// The hour is for a clock that is wrong.
const DAY = 86400000, HOUR = 3600000;
const about = (text) => String(text || '').startsWith(ABOUT);
const open = ({ said = {} } = {}) => Object.entries(said).map(([n, x]) => ({ number: Number(n), at: x.notes.filter((c) => about(c.body)).map((c) => c.created_at).pop() || x.at || '', title: x.title, state: x.state, words: disliked({ body: x.body, comments: x.notes }) })).filter((x) => x.words.length).sort((a, b) => a.number - b.number);

async function read({ repo, api, was = null, now = Date.now() }) {
  const since = new Date(was && was.at ? was.at - HOUR : now - WORDS_DAYS * DAY).toISOString();
  const [comments, issues] = await Promise.all([`comments?sort=created&direction=asc&since=${since}`, `?state=all&sort=created&direction=desc&since=${since}`].map((q) => github.paged(api, `repos/${repo}/issues${q[0] === '?' ? '' : '/'}${q}`)));
  const said = { ...((was || {}).said || {}) };
  const wrote = new Set((was || {}).wrote);
  const at = (n) => said[n] || (said[n] = { title: '', body: '', state: 'open', notes: [] });
  for (const c of comments) {
    const n = Number(String(c.issue_url || '').split('/').pop());
    if (n && trusted(c) && isPlain(c) && !about(c.body)) wrote.add(n);
    if (!n || !trusted(c) || !(about(c.body) || String(c.body || '').startsWith(ANSWER)) || at(n).notes.some((x) => x.id === c.id)) continue;
    at(n).notes.push({ id: c.id, body: c.body, created_at: c.created_at, author_association: c.author_association, user: { login: (c.user || {}).login } });
  }
  for (const i of issues) if (!i.pull_request && (said[i.number] || (trusted(i) && about(i.body)))) Object.assign(at(i.number), { title: i.title, state: i.state, at: i.created_at, body: about(i.body) ? i.body : '' });
  const kept = { at: now, said, wrote: [...wrote] };
  const left = new Set(open(kept).map((x) => String(x.number)));
  for (const n of Object.keys(said)) if (!left.has(n)) delete said[n];
  return kept;
}

const told = (x) => x.words.map((w) => `${w.about ? `on "${w.about.slice(0, 120)}", ` : ''}"${w.words.slice(0, 300)}"`).join('; ');

module.exports = { read, open, told };

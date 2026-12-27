// What went in without the person since yesterday (SPEC R5.o): one folded line on top of the list. Only where the project has the setting judgement
// on: without it nothing is asked and nothing is drawn. It reads the comments of the last 24 hours, for no issue in a list says who let it in.
//
//   went(comments, now)   [{ number, says, href }], the newest first: results that the tool let in and that nobody sent back since, one sentence each
//   p: { el, gh, repoPath, nextLink, box: where the line goes, every: ms between two reads, on(repo), title(repo, n), failed(error) }
//   draw(repos)           draws what is known, and reads what is due
'use strict';
const ANSWERS = require('../answers.js');

const DAY = 86400000;
const first = (t) => (/^[\s\S]*?[.?!](?=\s|$)/.exec(t.replace(/\s+/g, ' ').trim()) || [t.trim()])[0].slice(0, 240);

function went(comments, now = Date.now()) {
  const by = new Map();
  for (const c of comments) {
    const [r] = ANSWERS.records([c]);
    const number = Number((/\/issues\/(\d+)$/.exec(c.issue_url || '') || [])[1]);
    if (!r || r.bad || r.tab !== 'output' || !number) continue;
    // A yes of the person that only stood over a join is theirs, unless a second agent read what changed.
    if (r.by === 'tool' && /^bless/.test(r.act) && (!r.stands || r.reader)) {
      if (Date.parse(c.created_at) > now - DAY) by.set(number, { number, says: first(r.reader && !r.stands ? r.text.split('\n\n')[1] || r.text : r.text), href: c.html_url || '' });
    } else by.delete(number);
  }
  return [...by.values()].reverse();
}

function withoutYou(p) {
  const known = new Map();         // repo -> { at, etag, from, list }
  let open = false;
  async function read(repo) {
    const was = known.get(repo) || { at: 0, list: [] };
    if (Date.now() - was.at < p.every) return;
    known.set(repo, { ...was, at: Date.now() });
    const from = new Date(Date.now() - DAY).toISOString().slice(0, 13) + ':00:00Z', all = [];
    let etag = null;
    for (let path = `${p.repoPath(repo)}/issues/comments?since=${encodeURIComponent(from)}&sort=created&direction=asc&per_page=100`, n = 0; path; n += 1) {
      const r = await p.gh(path, { etag: !n && was.from === from && was.etag });
      if (r.status === 304) return;
      if (!n) etag = r.etag;
      all.push(...r.data);
      path = p.nextLink(r.link);
    }
    // Only one page tells by its tag that nothing changed.
    known.set(repo, { at: Date.now(), from, etag: all.length < 100 ? etag : null, list: went(all) });
    show();
  }
  let list = [];
  function show() {
    const rows = list.flatMap((repo) => (known.get(repo) || { list: [] }).list.map((x) => ({ ...x, repo })));
    p.box.textContent = '';
    p.box.hidden = !rows.length;
    if (!rows.length) return;
    const d = p.el('details', {}, p.el('summary', { text: `${rows.length} went in without you since yesterday` }), p.el('ul', {}, ...rows.map((x) => p.el('li', {}, p.el('a', { href: x.href || `https://github.com/${x.repo}/issues/${x.number}`, target: '_blank', rel: 'noopener', text: `${list.length > 1 ? x.repo : ''}#${x.number}` }), ` ${p.title(x.repo, x.number)}: ${x.says}`.replace(/^ : /, ': ')))));
    d.open = open;
    d.addEventListener('toggle', () => { open = d.open; });
    p.box.append(d);
  }
  return {
    draw(repos) {
      list = repos.filter(p.on);
      show();
      for (const repo of list) read(repo).catch(p.failed);
    },
  };
}

module.exports = { went, withoutYou };

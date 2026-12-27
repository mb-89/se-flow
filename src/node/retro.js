// The count for the retro (SPEC R5.ab; the person, 22 Dec: "if we see too often in retros that we need to change decisions that the agent
// made, then we need to let the agents make less decisions"): what went in by the rule, and which of it the person changed afterwards.
// It names no threshold: the person reads the number and the cases, and decides. All from GitHub, so no state is kept.
const answers = require('../answers.js');
const def = require('../definition.js');
const B = require('../body.js');
const { resultLooks } = require('../design-rule.js');

const DAY = 86400000;
const KIND = { CH: 'a choice', DV: 'a deviation', OP: 'an open point', O: 'the overview', D: 'the design', M: 'the build', F: 'the field report' };
const kindOf = (lines, went) => [...new Set(Object.entries(lines || {}).filter(([, act]) => act === 'send-back').map(([id]) => `${KIND[/^[A-Z]+/.exec(id)] || 'a line'} (${id})`))].join(', ') || `the whole ${went}`;

async function pages(api, path) {
  const out = [];
  for (let page = 1; ; page += 1) {
    const got = (await api('GET', `${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`)) || [];
    out.push(...got);
    if (got.length < 100) return out;
  }
}
const numberOf = (c) => Number(/\/issues\/(\d+)$/.exec(c.issue_url || '')[1]);

// `read`: the results that went in because a second agent read them (the setting judgement); `stood`: the yeses of the person that stood over a join; `words`: what
// the readers found, and `shown`: three of their `nothing` by chance, in full.
// { days, designs, builds, read, stood, words, shown, fixes: how often a second agent sent a design back to a worker, changed: [{ card, went: 'design' | 'build', how, kind, at }] }.
async function count(api, repo, { days = 14, now = Date.now(), random = Math.random } = {}) {
  const from = now - days * DAY;
  const since = new Date(from).toISOString().slice(0, 19) + 'Z';
  const [comments, issues] = await Promise.all([
    pages(api, `repos/${repo}/issues/comments?since=${since}&sort=created&direction=asc`),
    pages(api, `repos/${repo}/issues?state=all&since=${since}&labels=${encodeURIComponent(def.github.card)}`),
  ]);
  const said = answers.records(comments.filter((c) => /\/issues\/\d+$/.test(c.issue_url || ''))).filter((r) => !r.bad).map((r) => ({ ...r, card: numberOf(r.c), at: Date.parse(r.c.created_at) }));
  // A yes of the person that stood over a join is no word of the rule: it is counted by itself. One that a second agent read counts with the results that it read.
  const all = said.filter((r) => r.by === 'tool' && r.act === 'bless' && r.at >= from).map((r) => ({ card: r.card, went: r.tab === 'input' ? 'design' : 'build', at: r.at, stands: !!r.stands && !r.reader, read: !!r.reader }));
  const passes = all.filter((p) => !p.stands || p.went === 'build');
  const words = resultLooks({ comments }).filter((l) => /\/issues\/\d+$/.test(l.c.issue_url || '') && Date.parse(l.c.created_at) >= from);
  // A card that went in twice counts for each; what came after belongs to the newest one before it.
  const before = (card, at) => passes.filter((p) => p.card === card && p.at < at).pop();
  const changed = [];
  const note = (p, how, kind, at) => { if (p) changed.push({ card: p.card, went: p.went, how, kind, at: new Date(at).toISOString() }); };
  for (const r of said.filter((x) => x.by !== 'tool' && !x.integrator && x.act === 'send-back')) { const p = before(r.card, r.at); note(p, r.by === 'session' ? 'sent back, entered by a session for you,' : 'sent back', p && kindOf(r.lines, p.went), r.at); }
  for (const i of issues) {
    const m = /^(?:#)?(\d+)$/.exec(String(B.front(i.body).fields.corrects || '').trim());
    if (m) { const p = before(Number(m[1]), Date.parse(i.created_at)); note(p, `corrected by #${i.number}`, i.title, i.created_at); }
  }
  // Only a card that went in and is open now, or was changed since, can have been reopened.
  for (const n of new Set(passes.map((p) => p.card))) {
    const i = issues.find((x) => x.number === n);
    if (!i || i.state !== 'open' || !i.state_reason) continue;
    for (const e of await pages(api, `repos/${repo}/issues/${n}/events`)) if (e.event === 'reopened' && !def.github.bots.includes((e.actor || {}).login)) { const p = before(n, Date.parse(e.created_at)); note(p, 'reopened', p && `the whole ${p.went}`, e.created_at); }
  }
  const by = (found) => words.filter((l) => l.found === found);
  // Three by chance, in full: the person sees good ones and bad ones, and not only those that they changed.
  const shown = by('nothing').map((l) => [random(), l]).sort((a, b) => a[0] - b[0]).slice(0, 3).map(([, l]) => ({ card: numberOf(l.c), by: l.by, text: String(l.c.body).replace(/<!--[\s\S]*?-{2}>/g, '').trim() }));
  return { days, designs: passes.filter((p) => p.went === 'design').length, builds: passes.filter((p) => p.went === 'build' && !p.stands && !p.read).length, read: passes.filter((p) => p.read).length, stood: passes.filter((p) => p.stands).length, words: { nothing: by('nothing').length, seen: by('seen').length, fix: by('fix').length }, shown, fixes: said.filter((r) => r.by === 'tool' && r.tab === 'input' && r.act === 'send-back' && r.at >= from).length, changed: changed.sort((a, b) => a.at.localeCompare(b.at)) };
}

module.exports = { count };

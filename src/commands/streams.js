// `streams` (SPEC R2.e): for each stream how much is left, when it probably ends, and whether that is before the deadline. It only reads.
const args = require('../node/cli-args.js');
const source = require('../node/cards-source.js');
const github = require('../node/github.js');
const project = require('../node/project.js');
const S = require('../streams.js');

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function said(day, now) {
  const [y, m, d] = day.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]}${y === new Date(now).getFullYear() ? '' : ` ${y}`}`;
}
const days = (n) => `${n} day${n === 1 ? '' : 's'}`;

// One stream in one line, like "Checks: 12 left, about 14 January, 46 days to spare."
function line(s, now) {
  const out = [`${s.title}: ${s.left ? `${s.left} left` : 'nothing left'}`];
  if (s.left && s.end) out.push(`about ${said(s.end, now)}${s.held.length ? `, without ${s.held.length} that ${s.held.length === 1 ? 'is' : 'are'} held` : ''}`);
  else if (s.held.length) out.push(`${s.held.length === s.left ? 'all' : s.held.length} held`);
  if (s.left && s.spare != null) out.push(s.spare < 0 ? `${days(-s.spare)} late` : `${days(s.spare)} to spare`);
  return `${out.join(', ')}.`;
}

function lines(r, short, now) {
  const title = new Map(r.streams.map((s) => [s.id, s.title]));
  return [
    ...r.streams.map((s) => line(s, now)),
    ...(r.note ? [r.note] : []),
    ...(r.each == null ? [] : [`One issue takes a worker ${r.each.toFixed(1)} days, with all its waiting: ${r.count} were finished since ${said(r.from, now)}.${r.deadline ? ` The deadline is ${said(r.deadline, now)}.` : ''}`]),
    ...(r.unplanned ? [`${r.unplanned} open issue(s) are in no iteration, so they do not count here.`] : []),
    // One line for each two streams.
    ...r.streams.flatMap((s) => [...new Set(s.waits.map((w) => w.stream))].map((to) => `${s.title} waits for ${title.get(to)}: ${s.waits.filter((w) => w.stream === to).map((w) => `${short(w.ref)} comes after ${short(w.for)}`).join(', ')}.`)),
    ...r.streams.flatMap((s) => s.held.map((h) => `Held in ${s.title}: ${short(h.ref)}, because ${h.why}.`)),
    ...r.refused.map((x) => `Refused in ${title.get(x.stream)}: ${x.cause}; expected ${x.expectation}; remedy: ${x.remedy}.`),
  ];
}

module.exports = {
  name: 'streams',
  tool: { input: { all: { type: 'boolean', description: 'Each issue of each stream too, with its round and its day.' } }, args: (i) => (i.all ? ['--all'] : []) },
  lines,
  async run(argv) {
    const o = args.parse(argv, ['repo', 'fixture', 'dir', 'json', 'all', 'now'], ['json', 'all', 'now']);
    const now = Date.now();
    const { values } = project.load(o.dir);
    const file = project.streams(o.dir);
    const src = await source.cardsFor(o);
    const closed = await github.finished(src.repo, src.api, now);
    if (src.save) src.save();
    const r = S.project({ plan: src.plan, file, workers: values.max_workers, finished: S.finished(closed, now), deadline: values.deadline, now });
    if (o.json) {
      console.log(JSON.stringify({ repo: src.repo, ...r, streams: o.all ? r.streams : r.streams.map(({ issues, ...s }) => s), ...source.gaps(src) }, null, 2));
      return 0;
    }
    const issues = o.all ? r.streams.flatMap((s) => s.issues.map((i) => `${s.title}: ${src.plan.short(i.ref)} ${src.plan.card(i.ref).title}: ${i.round ? `round ${i.round}${i.end ? `, about ${said(i.end, now)}` : ''}` : 'held'}`)) : [];
    console.log([...lines(r, src.plan.short, now), ...issues, ...source.incomplete(src)].join('\n'));
    return 0;
  },
};

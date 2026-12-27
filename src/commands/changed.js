// `changed <id>...` (SPEC R5.ae): after a change is written in, tells each open issue that rests on what changed (src/travel.js).
const { called } = require('../named.js');
const act = require('../node/act.js');
const acts = require('../acts.js');
const travel = require('../travel.js');
const { pages } = require('../forward.js');
const template = require('../template/index.js');
const def = require('../definition.js');
const { client } = require('../node/github-write.js');

const FORM = 'node flow.html changed F12 --what "<what it says now>", or --wording "<text>"';
const refuse = (cause, expected, remedy) => new Error(`${cause}; expected ${expected}; remedy: ${remedy}`);

// opts: { ids, what?, wording?, by, dry? } -> [{ number, title, state, uses, did }], in the order of their numbers.
async function changed(request, opts) {
  const listed = await pages((m, p) => request(m, p.replace('?', `?state=open&labels=${encodeURIComponent(def.github.card)}&`)), 'issues');
  const out = [];
  for (const issue of listed.filter((i) => !i.pull_request).sort((a, b) => a.number - b.number)) {
    const seen = acts.cardOf(issue), ids = travel.uses(seen, opts.ids);
    if (!ids.length || template.kindOf(seen.body) !== 'work-item') continue;
    const one = { number: seen.number, title: seen.title, state: seen.state, uses: ids };
    out.push(one);
    if (!opts.what && !opts.wording) continue;
    // A worker may write the issue at the same moment: it is read again right before the write.
    const card = acts.cardOf(await request('GET', `issues/${seen.number}`));
    if (!card.open || !card.state) { one.did = 'left: it is closed, or in no one state'; continue; }
    one.did = await travel.travel(request, card, { ...opts, ids });
  }
  return out;
}

module.exports = {
  name: 'changed',
  changed,
  tool: {
    writes: 'with what, one open point, an entry of the inherited points or a comment on each open issue that rests on the change; a blessed design stays blessed and gets the comment; with wording, one row in the Versions of each',
    input: {
      ids: { type: 'string', description: 'The IDs of what changed, separated by spaces, such as F12 D7.', sample: 'F12' },
      what: { type: 'string', description: 'What a changed requirement, decision, goal or test says now, in one sentence.' },
      wording: { type: 'string', description: 'What was reworded, where nothing means something else.' },
    },
    needs: ['ids'],
    args: (i) => [...i.ids.split(/[\s,]+/).filter(Boolean), ...['what', 'wording'].filter((k) => i[k]).map((k) => `--${k}=${i[k]}`)],
  },
  async run(args) {
    const a = act.parse(args, { what: 'text', wording: 'text', repo: 'owner/name', as: 'role', 'dry-run': true, json: true });
    if (!a._.length) throw refuse('no ID is named', 'the IDs of what changed', FORM);
    for (const id of a._) if (!/^[A-Z][\w-]*\d[\w.-]*$/i.test(id)) throw refuse(`"${id}" is no ID`, 'an ID such as F12 or F12.b', FORM);
    if (a.what && a.wording) throw refuse('both --what and --wording are given', 'one of them: a new meaning, or new words only', FORM);
    for (const k of ['what', 'wording']) if (k in a && !String(a[k]).trim()) throw refuse(`--${k} is empty`, 'one sentence', FORM);
    act.mayGoOut(a.what, a.wording);
    const by = act.ownerHere() || act.roleOf(a);
    const { request } = client({ repo: a.repo });
    const out = await changed(request, { ids: a._, what: a.what, wording: a.wording, by, dry: a['dry-run'] });
    if (a.json) console.log(JSON.stringify({ ids: a._, issues: out, dry: !!a['dry-run'] }, null, 2));
    else console.log([`${out.length} open issue(s) rest on ${a._.join(', ')}${a['dry-run'] ? ' (--dry-run: nothing written)' : ''}.`, ...out.map((x) => `  ${called(x)} (${x.state}, ${x.uses.join(', ')})${x.did ? ': ' + x.did : ''}`)].join('\n'));
    return 0;
  },
};

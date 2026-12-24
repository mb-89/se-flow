// `help`: the commands, drawn from flow.json (SPEC R1.d). A command flow.json names that is not built yet says so.
// `help <card>` (SPEC R8.a): which filter, guard or key keeps the card from being pulled now. A filter or a guard needs the
// card and its blockers; the place of a card that nothing holds, and the depth, need the whole plan (pull.needsWhole).
const def = require('../definition.js');
const args = require('../node/cli-args.js');
const { said } = require('../node/local/words.js');

function list() {
  const { version, build } = require('../version.js');
  const built = new Set(require('./index.js').map((c) => c.name));
  const lines = [`se-flow ${version}, build ${build}: node flow.html <command>`, ''];
  // The list is there for everybody, also where the project is in doubt.
  let none = false;
  try { none = !!require('../node/local/here.js').here(); } catch (e) { /* each command that needs to know says it */ }
  if (none) lines.push('This project has no GitHub issues (connection: none). An agent starts with: node flow.html how agent', '');
  const { WITHOUT } = require('./index.js'), away = [];
  for (const c of def.commands) {
    const name = c.cmd.split(' ')[0];
    if (none && !WITHOUT.includes(name)) { away.push(name); continue; }
    lines.push(`  ${c.cmd.padEnd(22)} ${none ? said(c.says) : c.says}${built.has(name) ? '' : ' (not built yet)'}`);
  }
  if (none) lines.push('', `Not here: the person blesses, sends back and marks on the page. These need GitHub: ${away.filter((n) => !['bless', 'send-back', 'park', 'urgent'].includes(n)).join(', ')}.`);
  else lines.push('', 'Into the backlog: a person does it on GitHub, with a label and a comment; node flow.html how person says which.',
    'Into a project: node flow.html setup in its checkout lists each step; setup --write writes the workflows, the labels and the files of the agents.');
  console.log(lines.join('\n'));
  return 0;
}

module.exports = {
  name: 'help',
  tool: { input: { card: args.CARD }, needs: ['card'], args: (i) => [i.card] },
  async run(argv = []) {
    const o = args.parse(argv, ['as', 'queue', 'repo', 'fixture', 'dir', 'json', 'deeper'], ['json', 'deeper']);
    if (!o._.length) return list();
    const source = require('../node/cards-source.js');
    const pull = require('../pull.js');
    const n = args.number(o._[0]);
    const { values } = require('../node/project.js').load(o.dir);
    const one = await source.cardFor(o, n);
    const deeper = o.deeper === true ? 1 : Number(o.deeper || 0);
    const why = ({ plan }) => pull.why(n, { role: o.as || 'agent', queue: o.queue, plan, settings: values, deeper });
    let src = one;
    let r = why(one);
    if (pull.needsWhole(r.held)) {
      src = await one.whole();
      r = why(src);
    }
    if (o.json) console.log(JSON.stringify(Object.assign(r, source.gaps(src)), null, 2));
    else console.log([r.held ? `${one.plan.short(r.ref)} is held back by ${r.held.by} ${r.held.id}: ${r.why}` : r.why, ...source.incomplete(src)].join('\n'));
    return 0;
  },
};

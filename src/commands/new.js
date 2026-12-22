// `new <kind> <file>`: puts work in (SPEC R2.a, R2.b). Checks the body against its template and refuses with every
// gap at once. A card with --plan <milestone> is planned: ready, and the milestone depends on it. Else: backlog.
const act = require('../node/act.js');
const { FILE } = require('../node/cli-args.js');
const template = require('../template/index.js');

module.exports = {
  name: 'new',
  tool: {
    writes: 'one new issue, the card, in the backlog or, with plan, as a blocker of that milestone; and a link to each issue that blocked_by names',
    input: {
      kind: { type: 'string', enum: template.kinds(), description: 'The template the card follows.', sample: '<kind>' }, file: FILE,
      title: { type: 'string', description: 'The issue\'s title; without it the title of the text.' }, plan: { type: 'string', description: 'The number of the milestone the card belongs to.' },
    },
    needs: ['kind', 'file'],
    args: (i) => [i.kind, i.file, '--as', 'agent', ...['title', 'plan'].filter((k) => i[k]).map((k) => `--${k}=${i[k]}`)],
  },
  async run(args) {
    const a = act.parse(args, { title: 'title', plan: 'milestone', as: 'role', repo: 'owner/name', 'dry-run': true, json: true });
    const [kind, file] = a._;
    template.get(kind || '');
    const body = act.readFile(file);
    const named = template.kindOf(body);
    if (named && named !== kind) throw new Error(`the body names template ${named}, not ${kind}; expected the two to agree; remedy: node flow.html new ${named} ${file}`);
    const out = await act.run(null, 'create', { body, kind, title: a.title, plan: a.plan, role: act.roleOf(a), dry: a['dry-run'] }, { repoName: a.repo });
    return act.report(out, a.json, 'Written');
  },
};

// `new <kind> <file>`: puts work in (SPEC R2.a, R2.b). Checks the body against its template and refuses with every
// gap at once. A card with --plan <milestone> is planned: ready, and the milestone depends on it. Else: backlog.
const act = require('../node/act.js');
const template = require('../template/index.js');

module.exports = {
  name: 'new',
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

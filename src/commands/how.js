// `how <role>` (SPEC R6, R8.a): the role's steps, drawn from flow.json.
const args = require('../node/cli-args.js');
const project = require('../node/project.js');
const roles = require('../roles.js');
const def = require('../definition.js');

module.exports = {
  name: 'how',
  run(argv) {
    const o = args.parse(argv, ['dir', 'json', 'repo'], ['json']);
    const role = o._[0];
    if (!role) throw new Error(`no role named; expected one of ${Object.keys(def.roles).join(', ')}; remedy: node flow.html how <role>`);
    if (o.repo && !/^[\w.-]+\/[\w.-]+$/.test(o.repo)) throw new Error(`--repo is "${o.repo}"; expected owner/name; remedy: --repo mb-89/SE`);
    const h = roles.how(role, project.load(o.dir).values, o.repo || undefined);
    console.log(o.json ? JSON.stringify(h, null, 2) : roles.text(h));
    return 0;
  },
};

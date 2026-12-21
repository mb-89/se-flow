// `how <role>` (SPEC R6, R8.a): the role's steps, drawn from flow.json.
const args = require('../node/cli-args.js');
const project = require('../node/project.js');
const roles = require('../roles.js');
const def = require('../definition.js');

module.exports = {
  name: 'how',
  run(argv) {
    const o = args.parse(argv, ['dir', 'json'], ['json']);
    const role = o._[0];
    if (!role) throw new Error(`no role named; expected one of ${Object.keys(def.roles).join(', ')}; remedy: node flow.html how <role>`);
    const h = roles.how(role, project.load(o.dir).values);
    console.log(o.json ? JSON.stringify(h, null, 2) : roles.text(h));
    return 0;
  },
};

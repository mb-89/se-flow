// `how <role>` (SPEC R6, R8.a): the role's steps, drawn from flow.json.
const args = require('../node/cli-args.js');
const project = require('../node/project.js');
const roles = require('../roles.js');
const tools = require('../node/tools.js');
const { toolName } = require('../manifest.js');
const { repoOf } = require('../node/github-write.js');
const { self } = require('../node/calls.js');
const def = require('../definition.js');
const { said } = require('../node/local/words.js');

module.exports = {
  name: 'how',
  tool: { text: true, input: { role: { type: 'string', enum: ['dispatcher', 'integrator', 'agent'], description: 'Your role; a worker is agent.', instead: { worker: 'agent' }, sample: '<role>' } }, needs: ['role'], args: (i) => [i.role] },
  run(argv) {
    const o = args.parse(argv, ['dir', 'json', 'repo'], ['json']);
    const role = o._[0];
    if (!role) throw new Error(`no role named; expected one of ${Object.keys(def.roles).join(', ')}; remedy: node flow.html how <role>`);
    if (o.repo && !/^[\w.-]+\/[\w.-]+$/.test(o.repo)) throw new Error(`--repo is "${o.repo}"; expected owner/name; remedy: --repo mb-89/SE`);
    // The project's own name, where it has one: a session copies what it reads here.
    let repo = o.repo;
    if (!repo) try { repo = repoOf('', process.env, o.dir).full; } catch (e) { /* outside a project */ }
    const { values } = project.load(o.dir);
    const h = roles.how(role, values, repo || undefined);
    // The tools the text names, each as the command it is: for a worker, and for a dispatcher that asks from a shell.
    const none = values.connection === 'none';
    const shell = role === 'agent' || (role === 'dispatcher' && self.door !== 'mcp');
    h.commands = none ? [] : !shell ? [] : tools.lines([...new Set(roles.text(h).match(new RegExp(`${toolName('')}\\w+`, 'g')))], h.role);
    if (shell && role !== 'agent') h.commands.push('A further input of a tool is an option of its command: "repos" is --repos="<owner>/<name> <owner>/<name>", "attach" is --attach=<n>.');
    const out = o.json ? JSON.stringify(h, null, 2) : roles.text(h);
    console.log(none ? said(out) : out);
    return 0;
  },
};

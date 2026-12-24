// Every command, one line each. A command module exports { name, run(args) -> exit code }.
const all = [
  require('./help.js'),
  require('./flow.js'),
  require('./pull.js'),
  require('./waiting.js'),
  require('./streams.js'),
  require('./claim.js'),
  require('./release.js'),
  require('./close.js'),
  require('./words.js'),
  require('./look.js'),
  require('./reply.js'),
  require('./retro.js'),
  require('./end-dead-claims.js'),
  require('./moves.js'),
  require('./how.js'),
  require('./settings.js'),
  require('./calls.js'),
  require('./check.js'),
  require('./template.js'),
  require('./new.js'),
  require('./red.js'),
  require('./changed.js'),
  require('./push.js'),
  require('./joined.js'),
  require('./provisional.js'),
  require('./bless.js'),
  require('./send-back.js'),
  require('./park.js'),
  require('./urgent.js'),
  require('./gate.js'),
  require('./run.js'),
  require('./sweep.js'),
  require('./setup.js'),
  require('./platform.js'),
  require('./manifest.js'),
  require('./serve.js'),
  require('./mcp.js'),
  require('./propose.js'),
  require('./round.js'),
  require('./watch.js').watch,
  require('./watch.js').start,
  require('./local.js'),
];

// The commands that work in a project with no connection to GitHub (SPEC R10.f), and those that are the person's, who answers on the page there.
const WITHOUT = ['help', 'flow', 'pull', 'waiting', 'claim', 'release', 'reply', 'moves', 'how', 'settings', 'check', 'template', 'new', 'red', 'push', 'manifest', 'serve', 'local', 'setup'];
const PERSONS = ['bless', 'send-back', 'park', 'urgent'];
const guarded = (cmd) => ({
  ...cmd,
  run(...a) {
    const { here, needs } = require('../node/local/here.js');
    if (!WITHOUT.includes(cmd.name) && here()) throw PERSONS.includes(cmd.name) ? new Error(`${cmd.name} is an act of the person, and this comes from a command; expected it from the page, for no command counts as their yes here (connection: none); remedy: the person does it on the page, whose address node flow.html local prints`) : needs(cmd.name);
    return cmd.run(...a);
  },
});
module.exports = Object.assign(all.map(guarded), { WITHOUT });

// Every command, one line each. A command module exports { name, run(args) -> exit code }.
module.exports = [
  require('./help.js'),
  require('./flow.js'),
  require('./pull.js'),
  require('./moves.js'),
  require('./why.js'),
  require('./how.js'),
  require('./settings.js'),
  require('./check.js'),
  require('./template.js'),
  require('./new.js'),
  require('./push.js'),
  require('./bless.js'),
  require('./send-back.js'),
  require('./park.js'),
  require('./urgent.js'),
  require('./gate.js'),
];

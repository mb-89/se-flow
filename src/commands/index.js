// Every command, one line each. A command module exports { name, run(args) -> exit code }.
module.exports = [
  require('./help.js'),
  require('./flow.js'),
  require('./check.js'),
];

// What a person starts themselves in a project without GitHub (SPEC R10.d, R10.j): `local` and `setup`. Refuses the shell of an agent that shows itself as one.
// It is a hurdle and no lock: whoever starts programs as the person can start these too.
'use strict';
const { notAPerson } = require('../act.js');

// The variables by which other agents than Claude Code show themselves.
const AGENTS = ['COPILOT_CLI', 'COPILOT_AGENT_SESSION_ID', 'AI_AGENT'];
function byPerson(why, env = process.env) {
  const who = notAPerson(env) || (AGENTS.some((k) => env[k]) ? 'the shell of an agent' : null);
  if (who) throw new Error(`this runs in ${who}, and ${why}; expected a person at their own terminal; remedy: ask the person to start it`);
}

module.exports = { byPerson };

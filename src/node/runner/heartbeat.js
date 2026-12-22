// The heartbeat (SPEC R7): while the job that works a card lives, it keeps one comment on the card with the agent's
// last steps. The step that claims the card starts it, for that one holds the token. It holds nothing: the claim ends with its run (SPEC R3.f).
const fs = require('fs');

const HEARTBEAT = 'Heartbeat of the runner';

function lastSteps(log, n = 15) {
  let lines = [];
  try { lines = fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).slice(-n); } catch (e) { /* no log yet */ }
  return lines.map((x) => x.slice(0, 200)).join('\n').replace(/`/g, "'") || 'none yet';
}

// One beat. False once the card is no longer held: the hand-in is done. No comment before the agent's first step. `state.id` keeps the comment's id.
async function beat({ gh, deps, repo, number, log, runUrl, state, now = new Date() }) {
  if (!(await deps.held(repo, number))) return false;
  if (!fs.existsSync(log)) return true;
  const body = `${HEARTBEAT}: ${runUrl}, at ${now.toISOString().slice(11, 16)} UTC. The agent's last steps, newest last:\n\n\`\`\`\n${lastSteps(log)}\n\`\`\``;
  if (state.id) await gh.editComment(state.id, body);
  else state.id = ((await gh.comment(number, body)) || {}).id;
  return true;
}

// Beats every `every` seconds while the card is held. A passing error of GitHub: the next beat tries again.
async function loop(opts, every, sleep = (s) => new Promise((r) => setTimeout(r, s * 1000))) {
  const state = {};
  for (;;) {
    try {
      if (!(await beat({ ...opts, state }))) return 0;
    } catch (e) {
      process.stderr.write(`heartbeat: ${e.message}\n`);
    }
    if (every <= 0) return 0;
    await sleep(every);
  }
}

module.exports = { beat, loop, HEARTBEAT, lastSteps };

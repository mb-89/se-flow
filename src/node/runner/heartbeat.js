// The heartbeat (SPEC R3.f, R7): while the job that works a card lives, it renews the card's lease (card A3's
// act.renew) and keeps one comment on the card with the agent's last steps. A lease nobody renews ends at the
// watchdog, and the card goes back to its queue.
const fs = require('fs');

const HEARTBEAT = 'Heartbeat of the runner';

function lastSteps(log, n = 15) {
  let lines = [];
  try { lines = fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).slice(-n); } catch (e) { /* no log yet */ }
  return lines.map((x) => x.slice(0, 200)).join('\n').replace(/`/g, "'") || 'none yet';
}

// One beat. False once the card is no longer held: the hand-in is done. `state.id` keeps the comment's id.
async function beat({ gh, deps, repo, number, log, runUrl, state, now = new Date() }) {
  const held = await deps.renew(repo, number);
  if (held === false) return false;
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

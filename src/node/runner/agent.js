// The agent run (SPEC R7; SE's card_runner.py run_agent): Claude Code, signed in to the Claude API by the workflow,
// works one card in the checkout. Its process gets no GitHub token: it commits, and never pushes or writes an
// issue. It runs to its end within the budget; `log` takes each of its steps (the job's log shows them while it works), and
// its result gives the numbers the hand-in needs.
const { spawn } = require('child_process');

// The agent program and the one version the runner installs and was tried with (SPEC R7.f). The workflow `platform`
// tries the newest one; raise the version here when that holds.
const CLAUDE_CODE = { name: '@anthropic-ai/claude-code', version: '2.1.354' };

// The process's environment without the job's tokens.
function agentEnv(env = process.env) {
  const out = { ...env };
  // The job's own sign-ins stay with the job: GitHub's tokens, the identity token request (the job refreshes the
  // identity token's file) and the batch's key.
  for (const k of ['GH_TOKEN', 'GITHUB_TOKEN', 'ACTIONS_RUNTIME_TOKEN', 'ACTIONS_ID_TOKEN_REQUEST_TOKEN', 'ACTIONS_ID_TOKEN_REQUEST_URL', 'FLOW_BATCH_KEY']) delete out[k];
  // The program stays at the version the runner installed.
  out.DISABLE_AUTOUPDATER = '1';
  return out;
}

function args({ prompt, model, effort, budget, settings, turns }) {
  const a = ['-p', prompt, '--model', model, '--output-format', 'stream-json', '--verbose',
    '--permission-mode', 'bypassPermissions', '--max-budget-usd', String(budget),
    '--setting-sources', settings === 'off' ? '' : 'user,project'];
  if (effort) a.push('--effort', effort);
  if (turns) a.push('--max-turns', String(turns));
  return a;
}

// Reads the agent's stream, line by line, into the report the hand-in needs. The stream says no times: each line gets the time at which it came,
// and `record` takes what src/template/run-part.js measures. `alive` says in the log which step still runs.
function reader(log, record = []) {
  const report = { ended: false };
  const open = new Map();
  const note = (text) => {
    if (!log) return;
    const t = new Date().toISOString().slice(11, 19);
    log(`${t} ${String(text).split(/\s+/).join(' ').slice(0, 300)}`);
  };
  function line(text) {
    let m;
    try { m = JSON.parse(text); } catch (e) { return; }
    if (m.type === 'system' && m.subtype === 'init') {
      report.model = m.model;
      report.plugins = (m.plugins || []).map((p) => p.name);
    } else if (m.type === 'user' && m.message) {
      record.push({ at: Date.now(), type: m.type, message: m.message });
      for (const b of Array.isArray(m.message.content) ? m.message.content : []) if (b.type === 'tool_result') open.delete(b.tool_use_id);
    } else if (m.type === 'assistant' && m.message) {
      record.push({ at: Date.now(), type: m.type, message: m.message });
      for (const b of m.message.content || []) {
        if (b.type === 'text' && b.text.trim()) note(b.text);
        else if (b.type === 'tool_use') {
          const step = `${b.name}: ${(b.input && (b.input.command || b.input.file_path || b.input.pattern)) || ''}`;
          open.set(b.id, step);
          note(step);
        }
      }
    } else if (m.type === 'result') {
      if (m.usage) record.usage = m.usage;
      Object.assign(report, {
        ended: true, is_error: !!m.is_error, subtype: m.subtype, cost_usd: m.total_cost_usd, turns: m.num_turns,
        minutes: Math.round((m.duration_ms || 0) / 60000), api_error_status: m.api_error_status,
        errors: m.errors, result: String(m.result || '').slice(0, 4000),
      });
    }
  }
  const alive = () => note(`still running: ${[...open.values()][0] || 'the agent thinks or writes'}`);
  return { report, line, alive };
}
// A step has no time limit, so it says once a minute that it lives.
const ALIVE_MS = 60000;

// Runs the agent to its end. `run.spawnImpl` replaces child_process.spawn in a test. A program the agent left may hold the
// output open after the agent has ended: `grace` ms after its end nobody waits for it.
function work({ prompt, tree, model, effort, budget, settings, turns, log, command = 'claude', spawnImpl = spawn, grace = 5000, record = [] }) {
  const { report, line, alive } = reader(log, record);
  record.push({ at: Date.now(), type: 'start' });
  return new Promise((resolve) => {
    let child;
    try {
      child = spawnImpl(command, args({ prompt, model, effort, budget, settings, turns }), { cwd: tree, env: agentEnv(), stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) {
      resolve({ ended: false, crash: `${e.name}: ${e.message}`.slice(0, 2000) });
      return;
    }
    // Whole signs only: a part of the output may end inside one.
    const streams = [child.stdout, child.stderr].filter((s) => s && s.setEncoding);
    for (const s of streams) s.setEncoding('utf8');
    let rest = '';
    // What the program says on its error stream goes on to the log; its last words name why it ended without a result.
    let said = '';
    if (child.stderr) child.stderr.on('data', (d) => { process.stderr.write(d); said = (said + d).slice(-2000); });
    child.stdout.on('data', (d) => {
      rest += d;
      const parts = rest.split('\n');
      rest = parts.pop();
      parts.forEach(line);
    });
    const ticks = setInterval(alive, ALIVE_MS);
    ticks.unref();
    child.on('error', (e) => { clearInterval(ticks); resolve({ ...report, ended: false, crash: `${e.name}: ${e.message}`.slice(0, 2000) }); });
    let waits = null;
    const end = (code) => {
      clearTimeout(waits);
      clearInterval(ticks);
      for (const s of streams) s.destroy();
      if (rest) line(rest);
      rest = '';
      if (!report.ended) Object.assign(report, { exit: code, ...(said.trim() ? { said: said.trim().split('\n').pop().slice(0, 300) } : {}), ...(child.outOfTime ? { out_of_time: true } : {}) });
      resolve(report);
    };
    child.on('close', end);
    child.on('exit', (code) => { waits = setTimeout(end, grace, code); });
  });
}

module.exports = { CLAUDE_CODE, work, agentEnv, args, reader };

// `serve` (PLAN.md "How SE takes the file in"): answers requests as JSON lines on standard input and output,
// so a loader runs the file as it is. One request per line: { "id": any, "cmd": "pull", "args": ["--as", "agent"],
// "stdin": "text for an argument -" }. One answer per line, in the order of the requests:
//   { "id", "ok": true,  "exit": 0, "answer": <the --json answer> }   for a command that answers JSON (the manifest's json)
//   { "id", "ok": true,  "exit": 0, "text": "..." }                    for one that answers text
//   { "id", "ok": false, "exit": 1, "error": "cause; expected ...; remedy: ..." }
// `ok` is false when the command refused (exit 1 or 2) or the request is broken. The output of a command goes into its
// answer, never onto the channel.
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');

// Runs one command with its output caught: { exit, out, err }.
async function caught(cmd, args) {
  const out = [];
  const err = [];
  const keep = { log: console.log, error: console.error, warn: console.warn, info: console.info };
  const exitCode = process.exitCode;
  const line = (into) => (...a) => into.push(a.map((x) => (typeof x === 'string' ? x : require('util').inspect(x))).join(' '));
  console.log = line(out);
  console.info = line(out);
  console.error = line(err);
  console.warn = line(err);
  let exit;
  try {
    const code = await cmd.run(args);
    exit = typeof code === 'number' ? code : 0;
  } catch (e) {
    err.push(`flow: ${cmd.name}: ${e.message}`);
    exit = 1;
  } finally {
    Object.assign(console, keep);
    process.exitCode = exitCode;
  }
  let none = true;
  try { none = require('../node/local/here.js').here(); } catch (e) { /* the command said it */ }
  return { exit, out: out.join('\n'), err: none ? require('../node/local/words.js').said(err.join('\n')) : err.join('\n') };
}

// The answer to one line of the channel.
async function answer(line) {
  let req;
  try {
    req = JSON.parse(line);
  } catch (e) {
    return { id: null, ok: false, exit: 2, error: `the line is no JSON (${e.message}); expected one request per line, like {"id":1,"cmd":"pull","args":["--as","agent"]}; remedy: send one JSON object per line` };
  }
  const id = req && req.id !== undefined ? req.id : null;
  if (!req || typeof req !== 'object' || typeof req.cmd !== 'string' || (req.args != null && (!Array.isArray(req.args) || req.args.some((a) => typeof a !== 'string')))) {
    return { id, ok: false, exit: 2, error: 'the request has no "cmd" text or its "args" are no list of texts; expected {"cmd": "<command>", "args": ["..."]}; remedy: fix the request' };
  }
  const def = require('../definition.js');
  const entry = def.commands.find((c) => c.cmd.split(' ')[0] === req.cmd);
  const cmd = require('./index.js').find((c) => c.name === req.cmd);
  if (!cmd || ['serve', 'local'].includes(req.cmd)) {
    return { id, ok: false, exit: 2, error: `the command "${req.cmd}" is not served; expected one of the manifest's commands but serve and local; remedy: node flow.html manifest` };
  }
  let args = (req.args || []).slice();
  let tmp = null;
  if (typeof req.stdin === 'string') {
    if (!args.includes('-')) return { id, ok: false, exit: 2, error: 'the request has "stdin" but no argument "-" to take it; expected "-" where the command reads standard input; remedy: add "-" to args, or drop stdin' };
    tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'flow-serve-')), 'stdin');
    fs.writeFileSync(tmp, req.stdin);
    args = args.map((a) => (a === '-' ? tmp : a));
  } else if (args.includes('-')) {
    return { id, ok: false, exit: 2, error: 'the argument "-" reads standard input, which is the channel; expected the text in the request\'s "stdin"; remedy: add "stdin" to the request' };
  }
  const json = !!(entry && entry.json);
  if (json && req.cmd !== 'flow' && !args.includes('--json')) args.push('--json');
  const r = await caught(cmd, args);
  if (tmp) fs.rmSync(path.dirname(tmp), { recursive: true, force: true });
  const ok = r.exit === 0;
  const out = { id, ok, exit: r.exit };
  if (!ok) out.error = r.err || `the command refused (exit ${r.exit}); its answer says why`;
  if (json && r.out.trim()) {
    try {
      out.answer = JSON.parse(r.out);
    } catch (e) {
      out.text = r.out;
    }
  } else if (r.out) out.text = r.out;
  return out;
}

module.exports = {
  name: 'serve',
  answer,
  caught,
  async run(args) {
    if (args.length) throw new Error(`serve takes no arguments, got ${args.join(' ')}; expected requests on standard input; remedy: node flow.html serve, then one JSON request per line`);
    const write = process.stdout.write.bind(process.stdout);
    const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
    for await (const line of rl) {
      if (!line.trim()) continue;
      write(JSON.stringify(await answer(line)) + '\n');
    }
    return 0;
  },
};

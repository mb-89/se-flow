// A project for the tests of a session's side (mcp.test.js, sessions.test.js): a Git checkout with a GitHub remote, the
// tool at .flow/flow.html, and a GitHub of its own (fixtures/fake-hub.js). Nothing here reaches the network.
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { issue, body } = require('./fixtures/acts/github.js');
const { FILE } = require('../src/manifest.js');

const HTML = path.join(__dirname, '..', 'flow.html');
const SHIM = path.join(__dirname, 'fixtures', 'fake-hub.js');
const made = [];
process.on('exit', () => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }); });

// The cards of the project: 1 may start, 7 is designed by a run that is gone, 8 waits for the person, 9 by session `me`.
const CLAIM = (owner) => [{ id: 1, body: `Claimed by it (design).\n\n<!-- flow:claim ${JSON.stringify({ owner })} --` + '>', user: { login: 'github-actions[bot]' }, author_association: 'NONE', created_at: '2026-12-21T08:00:00Z' }];
const HUB = {
  issues: [issue(1, []), issue(7, ['se:design'], { comments: 1 }), issue(8, ['se:wait-input']), issue(9, ['se:design'], { comments: 1 })],
  comments: { 7: CLAIM('run:5/1'), 9: CLAIM('session:session_me') },
  runs: { 1234567: { id: 1234567, name: 'flow-runner #1 abcd', status: 'completed', conclusion: 'success', html_url: 'https://github.com/o/r/actions/runs/1234567' } },
};

function project({ remote = 'https://github.com/o/r.git', hub = HUB, files = {}, tool = true } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'flow-project-')));
  const beside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'flow-hub-')));
  made.push(root, beside);
  spawnSync('git', ['init', '-q', root]);
  if (remote) spawnSync('git', ['-C', root, 'remote', 'add', 'origin', remote]);
  const at = path.join(beside, 'hub.json');
  fs.writeFileSync(at, JSON.stringify(hub));
  for (const [rel, text] of Object.entries({ 'card.md': body, ...files })) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  }
  if (tool) { fs.mkdirSync(path.join(root, '.flow'), { recursive: true }); fs.copyFileSync(HTML, path.join(root, FILE)); }
  const env = { PATH: process.env.PATH, HOME: beside, GH_TOKEN: 't', FLOW_CACHE: 'off', FAKE_HUB: at, NODE_OPTIONS: `--require ${SHIM}`, CLAUDECODE: '1', CLAUDE_CODE_REMOTE_SESSION_ID: 'cse_me' };
  return {
    root, env, beside,
    read: (rel) => fs.readFileSync(path.join(root, rel), 'utf8'),
    writes: () => (fs.existsSync(`${at}.log`) ? fs.readFileSync(`${at}.log`, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []),
    // One command, as a shell of the project runs it.
    sh: (line, more = {}) => spawnSync('sh', ['-c', line], { cwd: root, encoding: 'utf8', env: { ...env, ...more } }),
    flow: (args, more = {}) => spawnSync(process.execPath, [path.join(root, FILE), ...args], { cwd: root, encoding: 'utf8', env: { ...env, ...more } }),
  };
}

module.exports = { project, HUB };

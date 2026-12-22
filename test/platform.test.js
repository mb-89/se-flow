// The platforms' table (SPEC R7.f): one row for each assumption, a probe or the steps by hand, and the command
// `platform`. No test here reaches the network: the pages are texts, and the agent program is a stub.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { spawnSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const platform = require('../src/node/platform.js');
const { TIERS } = require('../src/model.js');
const { PRICE } = require('../src/node/runner/settings.js');
const { CLAUDE_CODE } = require('../src/node/runner/agent.js');
const door = require('../src/node/door.js');

const answer = (status, text) => ({ status, ok: status < 300, headers: { get: () => null }, text: async () => text });
// A web of texts: the first key an address contains answers it; anything else is a 404.
const web = (pages) => async (url) => {
  const k = Object.keys(pages).find((x) => url.includes(x));
  return k === undefined ? answer(404, 'no such page') : typeof pages[k] === 'string' ? answer(200, pages[k]) : answer(...pages[k]);
};
const one = async (id, pages, extra = {}) => (await platform.run({ only: [id], fetchImpl: web(pages), wait: async () => {}, ...extra }))[0];

test('R7.f: each row says what it assumes, who leans on it, the page that says it, and what to do when it breaks', () => {
  const ids = platform.TABLE.map((r) => r.id);
  assert.strictEqual(new Set(ids).size, ids.length);
  for (const r of platform.TABLE) {
    assert.match(r.id, /^[a-z][a-z0-9-]+$/);
    assert.match(r.says, /\.$/, r.id);
    assert.ok(r.broken, `${r.id} says what to do when it is broken`);
    assert.ok(r.source === null || /^https:\/\//.test(r.source), `${r.id} names its page, or null where no page says it`);
    assert.ok(r.probe || r.byHand, `${r.id} has a probe, or the steps by hand`);
    if (!r.source) assert.ok(r.byHand || r.probe, r.id);
    assert.ok(r.leans.length, r.id);
    for (const f of r.leans) if (!f.startsWith('SE: ')) assert.ok(fs.existsSync(path.join(root, f)), `${r.id} names ${f}, which is not there`);
  }
});

test('R7.f: a model that is no longer active is broken, by the ids of src/model.js', async () => {
  const page = (state) => Object.values(TIERS).map((id) => `| ${id} | ${id === TIERS.sonnet ? state : 'Active'} | N/A | Not sooner than some day |`).join('\n');
  assert.strictEqual((await one('models', { 'model-deprecations': page('Active') })).state, 'holds');
  const r = await one('models', { 'model-deprecations': page('Retired') });
  assert.strictEqual(r.state, 'broken');
  assert.match(r.why, new RegExp(`${TIERS.sonnet} is Retired`));
});

test('R7.f: a price that moved is broken', async () => {
  const row = (out) => `| Claude ${TIERS.opus.replace(/^claude-(\w)(\w+)-(\d+)-(\d+)$/, (_, a, b, c, d) => `${a.toUpperCase()}${b} ${c}.${d}`)} | $${PRICE.input} / MTok | $${PRICE.cache_write} / MTok | $8 / MTok | $${PRICE.cache_read.toFixed(2)} / MTok<sup>2</sup> | $${out} / MTok |\nThe Batch API has a 50 percent discount.`;
  assert.strictEqual((await one('prices', { pricing: row(PRICE.output) })).state, 'holds');
  const r = await one('prices', { pricing: row(PRICE.output + 5) });
  assert.strictEqual(r.state, 'broken');
  assert.match(r.why, /output/);
});

test('R7.f: a page that is gone is broken; a page nobody can reach is not probed', async () => {
  assert.strictEqual((await one('models', {})).state, 'broken');
  assert.strictEqual((await one('models', { 'model-deprecations': [503, 'busy'] })).state, 'not probed');
  assert.strictEqual((await one('models', { 'model-deprecations': [403, 'blocked by the proxy'] })).state, 'not probed');
});

test('R7.f: a page that moved is read where it went', async () => {
  const text = Object.values(TIERS).map((id) => `| ${id} | Active | N/A | later |`).join('\n');
  const fetchImpl = async (url) => (/new-place/.test(url) ? answer(200, text) : { ...answer(307, '/docs/en/new-place.md'), headers: { get: (n) => (n === 'location' ? '/docs/en/new-place.md' : null) } });
  assert.strictEqual((await platform.run({ only: ['models'], fetchImpl }))[0].state, 'holds');
});

test('R7.f: an action on a runtime the runners do not have is broken, one inside a composite action too', async () => {
  const meta = '* Use `node24` for Node.js v24.';
  const all = (yml) => ({ 'metadata-syntax': meta, 'action.yml': yml });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-platform-'));
  assert.strictEqual((await one('actions-runtime', all("runs:\n  using: 'node24'\n"), { dir })).state, 'holds');
  assert.strictEqual((await one('actions-runtime', all('runs:\n  using: node20\n'), { dir })).state, 'broken');
  fs.mkdirSync(path.join(dir, '.github', 'workflows'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.github', 'workflows', 'x.yml'), 'steps:\n  - uses: a/composite@v1\n  - uses: ./local\n');
  const r = await one('actions-runtime', { 'metadata-syntax': meta, 'a/composite': 'runs:\n  using: composite\n  steps:\n    - uses: a/inner@v2\n', 'a/inner': 'runs:\n  using: node20\n', 'action.yml': 'runs:\n  using: node24\n' }, { dir });
  assert.strictEqual(r.state, 'broken');
  assert.match(r.why, /a\/inner@v2 runs on node20/);
});

test('R7.f: the job limit of the page holds the limits of the workflows and of the settings', async () => {
  const page = (h) => `| All GitHub-hosted runners | Job execution time | ${h} hours | text |`;
  assert.strictEqual((await one('job-limit', { limits: page(6) })).state, 'holds');
  assert.strictEqual((await one('job-limit', { limits: page(5) })).state, 'broken');
});

test('R7.f: the version of GitHub\'s API ends on the day its page names', async () => {
  const page = (d) => `| \`${door.GITHUB_VERSION}\` | ${d} |`;
  assert.strictEqual((await one('github-api-version', { 'api-versions': page('Not yet scheduled') })).state, 'holds');
  assert.strictEqual((await one('github-api-version', { 'api-versions': page('March 10, 2028') }, { now: Date.parse('2027-01-01') })).state, 'holds');
  assert.strictEqual((await one('github-api-version', { 'api-versions': page('March 10, 2028') }, { now: Date.parse('2028-02-20') })).state, 'broken');
});

test('R7.f: the pinned Claude Code is on npm and knows the models', async () => {
  const name = `Claude ${TIERS.opus.replace(/^claude-(\w)(\w+)-(\d+)-(\d+)$/, (_, a, b, c, d) => `${a.toUpperCase()}${b} ${c}.${d}`)}`.replace('Claude ', '');
  const pages = (min, pinned) => ({ [`claude-code/${CLAUDE_CODE.version}`]: pinned, 'claude-code/latest': '{"version":"9.9.9"}', 'model-config': `Use Claude Code v${min} or later with ${name}. Run it.` });
  const good = await one('agent-version', pages(CLAUDE_CODE.version, `{"version":"${CLAUDE_CODE.version}"}`));
  assert.deepStrictEqual([good.state, /9\.9\.9/.test(good.why)], ['holds', true]);
  assert.match((await one('agent-version', pages('99.0.0', '{"version":"x"}'))).why, /99\.0\.0/);
  assert.strictEqual((await one('agent-version', pages('1.0.0', '{"version":"x","deprecated":"do not use"}'))).state, 'broken');
});

// A stub of Claude Code: it asks the API it is given, as the program does, and prints its stream.
function fakeClaude({ rules = true, flags = true } = {}) {
  return (cmd, args, opts) => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.kill = () => {};
    const end = (lines, code, err = '') => { child.stderr.emit('data', err); child.stdout.emit('data', lines.map((l) => JSON.stringify(l) + '\n').join('')); child.emit('close', code); };
    setImmediate(() => {
      if (!flags) { end([], 1, "error: unknown option '--max-budget-usd'\n"); return; }
      const model = args[args.indexOf('--model') + 1];
      const body = JSON.stringify({ model, messages: [{ role: 'user', content: rules ? fs.readFileSync(path.join(opts.cwd, 'CLAUDE.md'), 'utf8') : 'x' }] });
      const req = require('node:http').request(`${opts.env.ANTHROPIC_BASE_URL}/v1/messages`, { method: 'POST' }, (res) => {
        res.resume();
        res.on('end', () => {
          const ok = res.statusCode === 200;
          end([{ type: 'system', subtype: 'init', model, tools: ['Bash', 'Read'] }, { type: 'result', subtype: 'success', is_error: !ok, total_cost_usd: ok ? 0.01 : 0, num_turns: 1, duration_ms: 1, result: 'ready', ...(ok ? {} : { api_error_status: res.statusCode }) }], ok ? 0 : 1);
        });
      });
      req.end(body);
    });
    return child;
  };
}

test('R7.f: the agent program is probed against an API of the probe\'s own: its flags, its result, its tools, the project\'s rules', async () => {
  const ids = ['agent-result', 'agent-rules', 'agent-retired-model'];
  const good = await platform.run({ only: ids, spawnImpl: fakeClaude() });
  assert.deepStrictEqual(good.map((r) => r.state), ['holds', 'holds', 'holds'], JSON.stringify(good));
  assert.deepStrictEqual(good[0].tools, ['Bash', 'Read']);
  const flag = await platform.run({ only: ids, spawnImpl: fakeClaude({ flags: false }) });
  assert.strictEqual(flag[0].state, 'broken');
  assert.match(flag[0].why, /unknown option '--max-budget-usd'/);
  const bare = await platform.run({ only: ['agent-rules'], spawnImpl: fakeClaude({ rules: false }) });
  assert.strictEqual(bare[0].state, 'broken');
});

test('R7.f: a machine without the agent program does not probe it', async () => {
  const none = () => { const c = new EventEmitter(); c.stdout = new EventEmitter(); c.stderr = new EventEmitter(); c.kill = () => {}; setImmediate(() => c.emit('error', Object.assign(new Error('spawn claude ENOENT'), { code: 'ENOENT' }))); return c; };
  assert.strictEqual((await platform.run({ only: ['agent-result'], spawnImpl: none }))[0].state, 'not probed');
});

test('R7.f: the agent program of the probe gets no sign-in of the machine, and the probe asks no way round a refusal for root', async () => {
  const kept = { ...process.env };
  Object.assign(process.env, { ANTHROPIC_API_KEY: 'real', GH_TOKEN: 'real', ANTHROPIC_FEDERATION_RULE_ID: 'real' });
  let seen;
  try {
    await platform.run({ only: ['agent-result'], root: true, spawnImpl: (c, a, o) => { seen = { a, env: o.env }; return fakeClaude()(c, a, o); } });
  } finally { for (const k of Object.keys(process.env)) if (!(k in kept)) delete process.env[k]; Object.assign(process.env, kept); }
  assert.ok(!Object.values(seen.env).includes('real'));
  assert.ok(!seen.a.includes('bypassPermissions'));
  assert.ok(!('IS_SANDBOX' in seen.env));
  const r = (await platform.run({ only: ['agent-bypass'], root: true, spawnImpl: fakeClaude() }))[0];
  assert.strictEqual(r.state, 'not probed');
});

test('R7.f: what only a session shows is not probed and names the steps; it is broken where the page no longer says it', async () => {
  const r = platform.TABLE.find((x) => x.id === 'session-several-repositories');
  const ok = await one(r.id, { 'settings.md': 'a session with several repositories starts above the clones and reads only the `enabledPlugins`' });
  assert.deepStrictEqual([ok.state, !!ok.byHand], ['not probed', true]);
  assert.strictEqual((await one(r.id, { 'settings.md': 'something else' })).state, 'broken');
});

test('R7.f: platform ends with an error when a row is broken, and with --strict also when a probe could not run', () => {
  const c = platform.codeOf;
  const holds = { state: 'holds' };
  const hand = { state: 'not probed', hand: true };
  const out = { state: 'not probed' };
  assert.deepStrictEqual([c([holds, hand, out]), c([holds, { state: 'broken' }]), c([holds, hand, out], true), c([holds, hand], true)], [0, 1, 1, 0]);
});

test('R7.f: the command runs from flow.html: --only, --json, and an unknown id refused with the ids', () => {
  const run = (...a) => spawnSync(process.execPath, [path.join(root, 'flow.html'), 'platform', ...a], { encoding: 'utf8' });
  const r = run('--only', 'programs', '--json');
  assert.strictEqual(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout);
  assert.deepStrictEqual([got.broken, got.rows.length, got.rows[0].id, got.rows[0].state], [0, 1, 'programs', 'holds']);
  const bad = run('--only', 'nosuch');
  assert.strictEqual(bad.status, 1);
  assert.match(bad.stderr, /remedy/);
});

test('R7.f: the version of Claude Code stands in one place, and the workflow reads it there', () => {
  const found = [];
  const look = (d) => { for (const f of fs.readdirSync(path.join(root, d), { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) look(p); else if (fs.readFileSync(path.join(root, p), 'utf8').includes(CLAUDE_CODE.version)) found.push(p); } };
  for (const d of ['src', '.github', 'workflows']) look(d);
  assert.deepStrictEqual(found, [path.join('src', 'node', 'runner', 'agent.js')]);
  const wf = fs.readFileSync(path.join(root, '.github', 'workflows', 'platform.yml'), 'utf8');
  assert.doesNotMatch(wf, /schedule:|cron/, 'it runs by hand and on a change of its files');
  assert.match(wf, /CLAUDE_CODE/);
  assert.match(wf, /@latest/);
  assert.doesNotMatch(wf, /issues: write/);
});

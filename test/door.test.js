// The one door to GitHub and the Claude API (src/node/door.js; SPEC R7.e): the time limit, the retry, the fault.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const door = require('../src/node/door.js');
const https = require('../src/node/https.js');

const hang = (code = 'ECONNRESET') => Object.assign(new Error(code === 'ECONNRESET' ? 'socket hang up' : `connect ${code}`), { code });
const answer = (status, text = '{}', headers = {}) => ({ status, ok: status < 300, headers: { get: (n) => headers[n] || null }, text: async () => text });
// A transport that gives the listed answers in turn; an Error is thrown.
function over(...list) {
  const calls = [];
  const waits = [];
  const fetchImpl = async (url, init) => { calls.push([init.method, url]); const a = list.length > 1 ? list.shift() : list[0]; if (a instanceof Error) throw a; return a; };
  const opts = { fetchImpl, wait: async (s) => { waits.push(s); }, say: () => {} };
  return { calls, waits, opts, api: door.github({ token: 't', ...opts }) };
}

test('R7.e: a lost connection and a 5xx go again; the call answers', async () => {
  const t = over(hang(), answer(502), answer(200, '{"a":1}'));
  assert.deepStrictEqual(await t.api('GET', 'x'), { a: 1 });
  assert.deepStrictEqual(t.waits, [5, 20]);
});

test('R7.e: a call that makes something goes again only where nothing was sent; a label always may', async () => {
  const once = over(hang(), answer(201));
  await assert.rejects(once.api('POST', 'repos/o/r/issues', {}), (e) => e.fault === 'platform' && e.passing && /GitHub \(POST repos\/o\/r\/issues\) gave no answer .*remedy: run it again later/.test(e.message));
  assert.strictEqual(once.calls.length, 1);
  const label = over(hang(), answer(201));
  await label.api('POST', 'repos/o/r/issues/7/labels', {});
  assert.strictEqual(label.calls.length, 2);
  const unsent = over(hang('ECONNREFUSED'), answer(201));
  await unsent.api('POST', 'repos/o/r/issues', {});
  assert.strictEqual(unsent.calls.length, 2);
});

test('R7.e: a comment whose answer was lost is looked for first, and written again only where GitHub has none', async () => {
  // A GitHub that keeps the comments; `lose(n)`: the n-th one is lost before (false) or after (true) it is kept.
  const go = async (lose) => {
    const kept = [];
    let n = 0;
    const fetchImpl = async (url, init) => {
      if (init.method === 'GET') return answer(200, JSON.stringify(kept));
      n += 1;
      const when = lose[n - 1];
      if (when !== false) kept.push({ id: n, body: JSON.parse(init.body).body });
      if (when !== undefined) throw hang();
      return answer(201, JSON.stringify(kept[kept.length - 1]));
    };
    const api = door.github({ token: 't', fetchImpl, wait: async () => {}, say: () => {} });
    const got = await api('POST', 'repos/o/r/issues/7/comments', { body: 'Released.' });
    return [kept.length, got.body, n];
  };
  assert.deepStrictEqual(await go([true]), [1, 'Released.', 1]);
  assert.deepStrictEqual(await go([false]), [1, 'Released.', 2]);
  assert.deepStrictEqual(await go([false, true]), [1, 'Released.', 2]);
});

test('R4.a: no private data goes out through the door: a comment has a … in its place, and a card with a new line that holds some is refused', async () => {
  const mail = 'jane.roe' + '@corp.net';
  const sent = [];
  const old = { body: `Ask ${mail}.\r\nOne.`, title: 'T' };
  const fetchImpl = async (url, init) => { if (init.method !== 'GET') sent.push(JSON.parse(init.body)); return answer(200, JSON.stringify(init.method === 'GET' ? old : {})); };
  const api = door.github({ token: 't', fetchImpl, say: () => {} });
  const mark = `<!-- flow:claim {"owner":"run:1/1"} --` + '>';
  await api('POST', 'repos/o/r/issues/7/comments', { body: `It ran in /home/${'jroe'}/x.\n\n${mark}` });
  await api('PATCH', 'repos/o/r/issues/comments/9', { body: `Ask ${mail}.` });
  await api('PUT', 'repos/o/r/pulls/3/merge', { sha: 'x', commit_title: 'Merge', commit_message: `Co-authored-by: J <${mail}>` });
  await api('PATCH', 'repos/o/r/issues/7', { body: `Ask ${mail}.\nTwo.` });
  await api('PATCH', 'repos/o/r/issues/7', { state: 'closed' });
  await api('POST', 'repos/o/r/issues/7/labels', { labels: ['a'] });
  assert.deepStrictEqual(sent, [{ body: `It ran in /home/…/x.\n\n${mark}` }, { body: 'Ask ….' }, { sha: 'x', commit_title: 'Merge', commit_message: `Co-authored-by: J <${mail}>` }, { body: `Ask ${mail}.\nTwo.` }, { state: 'closed' }, { labels: ['a'] }]);
  const says = (e) => /line 2 holds an email address.*remedy: /.test(e.message) && !e.message.includes(mail) && !e.fault;
  await assert.rejects(api('PATCH', 'repos/o/r/issues/7', { body: `One.\nAnd ${mail}.` }), says);
  await assert.rejects(api('POST', 'repos/o/r/issues', { title: 'T', body: `One.\nAsk ${mail}.` }), says);
  await assert.rejects(api('POST', 'repos/o/r/issues', { title: `Ask ${mail}`, body: 'One.' }), /title: line 1 holds/);
  assert.strictEqual(sent.length, 6);
});

test('R7.e: an answer that judges the content is no fault of the platform; a refused token and a used-up limit are', async () => {
  const fault = async (a) => { const t = over(a); let got; await t.api('GET', 'x').catch((e) => { got = e; }); return [got.status, got.fault, got.passing, t.calls.length]; };
  assert.deepStrictEqual(await fault(answer(422)), [422, undefined, false, 1]);
  assert.deepStrictEqual(await fault(answer(401)), [401, 'platform', false, 1]);
  assert.deepStrictEqual(await fault(answer(500)), [500, 'platform', true, 4]);
  const reset = String(Math.floor(Date.now() / 1000) + 90000);
  assert.deepStrictEqual(await fault(answer(403, 'API rate limit exceeded', { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': reset })), [403, 'platform', true, 1], 'no wait of a day');
  const soon = over(answer(403, 'secondary rate limit', { 'retry-after': '30' }), answer(200));
  await soon.api('POST', 'repos/o/r/issues', {});
  assert.deepStrictEqual(soon.waits, [30], 'the limit says that nothing was done');
});

test('R8.c: a refusal by the rate limit says so, with the time it ends, or that GitHub does not say', async (t) => {
  const said = async (headers) => { let got; await over(answer(403, '{"message":"API rate limit exceeded for user ID 1."}', headers)).api('GET', 'x').catch((e) => { got = e.message; }); return got; };
  // The end is half a minute past 10:25: the clock it names is not before the end.
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2030, 0, 1, 10, 0, 30) });
  const end = Date.UTC(2030, 0, 1, 10, 25, 30) / 1000;
  const known = await said({ 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(end) });
  assert.match(known, /is over the rate limit until 10:26 UTC, 26 min from now, and answers 403: API rate limit exceeded .*remedy: run it again then/);
  assert.match(await said({}), /over the rate limit, does not say until when, and answers 403: .*remedy: run it again later/);
  assert.doesNotMatch(await said({}), /token/, 'the token is good');
});

test('R7.e: a job on GitHub waits out a limit of a whole hour, and a person at a terminal none', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2030, 0, 1, 10, 0, 0) });
  const over1h = () => over(answer(403, '{"message":"API rate limit exceeded"}', { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Date.UTC(2030, 0, 1, 11, 0, 20) / 1000) }), answer(200, '{"a":1}'));
  const kept = process.env.GITHUB_ACTIONS;
  try {
    process.env.GITHUB_ACTIONS = 'true';
    const job = over1h();
    assert.deepStrictEqual(await job.api('GET', 'x'), { a: 1 });
    assert.deepStrictEqual(job.waits, [3621]);
    delete process.env.GITHUB_ACTIONS;
    await assert.rejects(over1h().api('GET', 'x'), /rate limit/);
  } finally { if (kept === undefined) delete process.env.GITHUB_ACTIONS; else process.env.GITHUB_ACTIONS = kept; }
});

test('R7.e: a spend cap of the API is not waited for: it opens no sooner by asking', async () => {
  let n = 0;
  const said = JSON.stringify({ type: 'error', error: { type: 'rate_limit_error', message: 'You have reached your API usage limits.', details: { error_code: 'enforced_spend_limit_reached' } } });
  await assert.rejects(door.send('the Claude API', 'https://x/y', {}, { wait: async () => {}, say: () => {}, fetchImpl: async () => { n += 1; return answer(429, said); } }), (e) => e.fault === 'platform' && !e.passing && /spend/.test(e.message));
  assert.strictEqual(n, 1);
});

test('R7.e: a connection that gives no sign ends at the time limit', async (t) => {
  const silent = net.createServer(() => {});
  await new Promise((r) => silent.listen(0, '127.0.0.1', r));
  const sockets = new Set();
  silent.on('connection', (s) => { sockets.add(s); s.on('error', () => {}); });
  t.after(() => { for (const s of sockets) s.destroy(); silent.close(); });
  await assert.rejects(https.make({})(`https://127.0.0.1:${silent.address().port}/`, { limitS: 0.2 }), (e) => e.code === 'ETIMEDOUT');
});

test('R7.e: no module of the tool calls GitHub or the Claude API past the door', () => {
  const src = path.join(__dirname, '..', 'src');
  const found = [];
  const look = (dir) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) { if (f.name !== 'page') look(p); } else if (/require\('[^']*https\.js'\)|require\('https'\)|[^.\w]fetch\(|'gh', \['api'/.test(fs.readFileSync(p, 'utf8'))) found.push(path.relative(src, p));
    }
  };
  look(src);
  assert.deepStrictEqual(found.sort(), ['node/door.js', 'node/https.js']);
});

test('R6.g: a call with an end asks and waits no longer than it: while GitHub gives no answer it says so in time', async () => {
  const door = require('../src/node/door.js');
  const waits = [];
  const limits = [];
  const down = async (url, init) => { limits.push(init.limitS); throw Object.assign(new Error('no sign'), { code: 'ETIMEDOUT' }); };
  const ask = () => door.send('GitHub', 'https://x', { method: 'GET' }, { fetchImpl: down, wait: async (s) => { waits.push(s); }, say: () => {} });
  await assert.rejects(door.within(50, ask), (e) => e.passing === true);
  assert.deepStrictEqual(waits, [5, 20], 'the wait of 60 s would go past the end');
  assert.ok(limits.every((s) => s <= 50), limits.join());
  await assert.rejects(ask());
  assert.deepStrictEqual([waits.slice(2), limits.pop()], [[5, 20, 60], undefined], 'without an end as before');
});

test('R3.e: check --issue names a blocker of the text that is open and has no link on GitHub', async () => {
  const [kept, token, log, said] = [https.fetch, process.env.GH_TOKEN, console.log, []];
  const body = '---\nblocked_by: #46, #47, #2, o/other#5\n---\n# T\n';
  const on = { 'a/b/issues/48': { number: 48, state: 'open', labels: [], title: 'T', body }, 'a/b/issues/47': { number: 47, state: 'open' }, 'a/b/issues/2': { number: 2, state: 'closed' }, 'o/other/issues/5': { number: 5, state: 'open' }, 'a/b/issues/48/dependencies/blocked_by?per_page=100': [{ number: 46, repository_url: 'https://api.github.com/repos/a/b' }] };
  https.fetch = async (url) => { const p = url.replace(/^.*\/repos\//, ''); return answer(200, JSON.stringify(/comments/.test(p) ? [] : on[p])); };
  process.env.GH_TOKEN = 't';
  console.log = (t) => said.push(t);
  let code;
  try { code = await require('../src/commands/check.js').run(['--issue', '48', '--repo', 'a/b']); } finally {
    https.fetch = kept;
    console.log = log;
    if (token === undefined) delete process.env.GH_TOKEN; else process.env.GH_TOKEN = token;
  }
  assert.strictEqual(code, 1);
  assert.match(said.join('\n'), /names #47, o\/other#5 as a blocker, and GitHub has no link to it.*remedy: /);
});

test('R7.e: check --issue reads the issue and every page of its comments through the door', async () => {
  const kept = https.fetch;
  const token = process.env.GH_TOKEN;
  const log = console.log;
  const asked = [];
  const said = [];
  https.fetch = async (url) => { asked.push(url.replace(/^.*\/repos\//, '')); return answer(200, JSON.stringify(/comments/.test(url) ? (/page=1$/.test(url) ? Array(100).fill({ body: 'x' }) : []) : { number: 5, state: 'open', labels: [], title: 'T', body: '' })); };
  process.env.GH_TOKEN = 't';
  console.log = (t) => said.push(t);
  try { await require('../src/commands/check.js').run(['--issue', '5', '--repo', 'a/b', '--json']); } finally {
    https.fetch = kept;
    console.log = log;
    if (token === undefined) delete process.env.GH_TOKEN; else process.env.GH_TOKEN = token;
  }
  assert.deepStrictEqual(asked, ['a/b/issues/5', 'a/b/issues/5/comments?per_page=100&page=1', 'a/b/issues/5/comments?per_page=100&page=2']);
  assert.strictEqual(JSON.parse(said[0]).number, 5);
});

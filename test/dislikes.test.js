// The words of the person under "Done without you" (SPEC R5.ah, R5.af): with every session closed they stand on GitHub, and the next session names each.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const said = require('../src/said.js');
const answers = require('../src/answers.js');
const dislikes = require('../src/node/dislikes.js');
const roles = require('../src/roles.js');
const reply = require('../src/commands/reply.js');

const NOW = Date.parse('2026-12-30T08:00:00Z');
const OWNER = { author_association: 'OWNER', user: { login: 'person' } };
const at = (min) => new Date(NOW - min * 60000).toISOString();
const words = (text, about = '') => `${said.ABOUT} \`abcdef1\` on \`provisional/all\`${about ? `, the decision "${about}"` : ''}: I don't like this.\n\n${text}`;
let id = 0;
const note = (n, body, min, more = {}) => ({ ...OWNER, id: (id += 1), body, created_at: at(min), updated_at: at(min), issue_url: `https://api.github.com/repos/o/r/issues/${n}`, ...more });
const answer = (n, text, min) => note(n, answers.marked(`${said.ANSWER}${text}`), min);

// A GitHub with these comments and issues: it gives what changed since the time that is asked for.
function world(comments, issues) {
  const asked = [];
  const api = async (method, p) => {
    const q = new URL(`https://x/${p}`).searchParams, since = Date.parse(q.get('since')), all = /\/comments\?/.test(p) ? comments : issues;
    asked.push([/\/comments\?/.test(p) ? 'comments' : 'issues', Math.round((NOW - since) / 86400000)]);
    const [size, page] = [Number(q.get('per_page')), Number(q.get('page'))];
    return all.filter((x) => Date.parse(x.updated_at) >= since).slice(size * (page - 1), size * page);
  };
  return { api, asked, comments, issues };
}
const issue = (number, state, body = 'x', title = `Part ${number}`, min = 60) => ({ ...OWNER, number, state, title, body, created_at: at(min), updated_at: at(min) });
const open = (kept) => dislikes.open(kept).map((x) => `#${x.number} ${x.state}: ${x.words.map((w) => (w.about ? `[${w.about}] ` : '') + w.words).join(' | ')}`);

test('R5.ah: each word is found, on an issue of any state, and on one that the page made for it; an answer ends it, and a new word waits again', async () => {
  const w = world([note(7, words('Too loud.', 'a "sound" at the end'), 50), note(8, words('Too long.\n\nReally.'), 40), note(8, words('And too red.'), 39), note(9, words('No.'), 45), answer(9, 'It is #12.', 30), note(5, 'A plain comment', 20)],
    [issue(5, 'open'), issue(7, 'open'), issue(8, 'closed'), issue(9, 'closed'), issue(11, 'open', words('What is it for?'), 'About GUARD1: A warning'), { ...issue(12, 'open', words('x')), pull_request: {} }]);
  const kept = await dislikes.read({ repo: 'o/r', api: w.api, now: NOW });
  assert.deepStrictEqual(open(kept), ['#7 open: [a "sound" at the end] Too loud.', '#8 closed: Too long. Really. | And too red.', '#11 open: What is it for?']);
  assert.deepStrictEqual(w.asked.map(([what, days]) => `${what} ${days}`), ['comments 30', 'issues 30'], 'a first look goes far back');
  // The next look asks for what is new alone, and knows the rest.
  w.comments.push({ ...answer(8, 'It is #13.', -10), updated_at: at(-10) }, { ...answer(11, 'For slips.', -10), updated_at: at(-10) }, { ...note(9, words('Still no.'), -12), updated_at: at(-12) });
  const next = await dislikes.read({ repo: 'o/r', api: w.api, was: JSON.parse(JSON.stringify(kept)), now: NOW + 15 * 60000 });
  assert.deepStrictEqual(open(next), ['#7 open: [a "sound" at the end] Too loud.', '#9 closed: Still no.'].map((x) => x.replace('#9 closed', `#9 ${next.said[9].state}`)));
  assert.strictEqual(w.asked[2][1], 0);
});

test('R5.ah: a stranger, a session that signs its words, and other comments are no word of the person', async () => {
  const w = world([note(7, words('x'), 5, { author_association: 'NONE' }), note(7, `He said: ${words('x')}`, 5)], [issue(7, 'open'), { ...issue(11, 'open', words('x')), author_association: 'NONE' }]);
  assert.deepStrictEqual(open(await dislikes.read({ repo: 'o/r', api: w.api, now: NOW })), []);
});

test('R5.af: `reply` gives such words on a closed issue, takes the answer, and then nothing waits', async () => {
  const comments = [note(8, words('Too long.', 'ten lines'), 40)];
  const https = require('../src/node/github-write.js'), was = https.client, log = console.log, out = [];
  https.client = () => ({ request: async (m, p, b) => { if (m === 'POST') { comments.push(note(8, b.body, 0)); return {}; } return /comments/.test(p) ? comments : { ...issue(8, 'closed'), labels: [{ name: 'se:package' }] }; } });
  delete require.cache[require.resolve('../src/commands/reply.js')];
  const run = require('../src/commands/reply.js').run;
  console.log = (t) => out.push(t);
  try {
    await run(['8', '--json']);
    assert.deepStrictEqual(JSON.parse(out[0]).disliked, [{ words: 'Too long.', about: 'ten lines' }]);
    await run(['8', '--text=It gets shorter: #14 has it.']);
    await assert.rejects(run(['8']), /no word of the person waits for an answer on #8/);
  } finally { console.log = log; https.client = was; }
  assert.ok(reply);
});

test('R5.af, R6.e: the prompt of the session that answers, and the dispatcher\'s first step, name these words', () => {
  assert.match(roles.replierPrompt('o/r', { cards: [8], me: 'session_x' }), /Has the card "disliked"\?[\s\S]*the card may be closed[\s\S]*as an issue of its own, which quotes their words/);
  assert.match(JSON.stringify(roles.how('dispatcher', { repo: 'o/r' })), /disliked[\s\S]*Done without you/);
});

test('R5.af: a look names each thing that the person said and no agent has worked in, the newest first, and none that a session or the tool said', async () => {
  const { answered } = require('../src/commands/pull.js');
  const bless = require('../src/template/bless.js');
  const card = (number, state, comments, marks = {}) => ({ number, ref: `o/r#${number}`, title: `Part ${number}`, state, marks, comments, commentCount: comments.length });
  const record = (n, tab, act, min, more = {}) => note(n, bless.record({ tab, act, body: 'x', ...more }), min);
  const list = await answered([
    card(1, 'done', [record(1, 'output', 'bless', 50)]),
    card(2, 'sent-back', [record(2, 'output', 'send-back', 40, { text: 'Too long.' })]),
    card(3, 'sent-back', [record(3, 'output', 'send-back', 30, { text: 'It conflicts.', by: 'tool' })]),
    card(4, 'wait-input', [note(4, 'What does it cost?', 20)]),
    card(5, 'wait-input', [note(5, 'And this?', 20), answer(5, 'Nothing.', 10)]),
    card(6, 'build', [record(6, 'input', 'bless', 5)]),
  ], { repo: 'o/r', api: null, wrote: [4, 5] });
  assert.deepStrictEqual(list.map((x) => [x.ref, x.said, x.words]), [['o/r#4', 'a comment', 'What does it cost?'], ['o/r#2', 'send-back', 'Too long.'], ['o/r#1', 'bless', undefined]]);
  assert.match(roles.text(roles.how('dispatcher', require('../src/settings.js').defaults || {})), /"answered" in its answer[\s\S]*Never ask them for a thing that stands there/);
});

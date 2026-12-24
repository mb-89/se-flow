// The story of an issue (src/template/story.js): what the person reads before they bless, and the agent that tells it again.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const story = require('../src/template/story.js');
const acts = require('../src/acts.js');
const act = require('../src/node/act.js');
const bless = require('../src/template/bless.js');
const rule = require('../src/design-rule.js');
const template = require('../src/template/index.js');
const answers = require('../src/answers.js');
const told = require('./told.js');
const { fake, issue, body: BODY } = require('./fixtures/acts/github.js');

const OLD = fs.readFileSync(path.join(__dirname, 'fixtures', 'work-item.md'), 'utf8');
const L = (id) => acts.labelOf(id);
const by = (o, id = 1) => ({ id, author_association: 'OWNER', user: { login: 'person' }, created_at: '2026-12-24T10:00:00Z', ...o });
const said = (o) => by({ body: bless.record({ tab: 'input', act: 'send-back', body: BODY, ...o }) });
const gaps = (body, comments = [], to = 'wait-output') => story.gaps(body, to, comments);
const line = (name, text) => BODY.replace(new RegExp(`(- \\*\\*${name}:\\*\\*)[^\\n]*`), `$1 ${text}`);

test('R4.j: a hand-in without its story is refused with what to write; a line that is missing or not filled too', () => {
  assert.deepStrictEqual(gaps(BODY), []);
  assert.match(gaps(OLD)[0], /^the section "## Story" is missing.*remedy: write `## Story` before the Overview/);
  for (const name of ['Effect', 'Today', 'After']) {
    assert.match(gaps(BODY.replace(new RegExp(`- \\*\\*${name}:.*\\n`), '')).join(), new RegExp(`^the Story has no line "${name}"`));
    assert.match(gaps(line(name, '<what they get>')).join(), new RegExp(`^the Story has no line "${name}"`));
  }
  assert.match(gaps(BODY.replace('\n## Overview', '\nMore of it.\n\n## Overview')).join(), /holds "More of it\.", which is none of its lines/);
  assert.throws(() => acts.steps(acts.cardOf(issue(7, [L('design')])), 'push', { role: 'agent', body: OLD.replace(/\n## Implementation[^]*$/, '\n') }), /"## Story" is missing/);
});

test('R4.j: no sentence of more than 25 words, and no file, test, code name or ID of a row; a command that they type may stand there', () => {
  const words = (n) => `${'word '.repeat(n - 1)}end.`;
  assert.deepStrictEqual(gaps(line('After', `${words(25)} ${words(25)}`)), []);
  assert.match(gaps(line('After', words(26))).join(), /^the line "After" of the Story has a sentence of 26 words/);
  for (const [bad, what] of [['See nodes.go now.', 'the file "nodes.go"'], ['It is in src/page/ now.', 'the file "src/page/"'], ['It is in `checks/trace` now.', 'the file "checks/trace"'], ['It calls bottomLine now.', 'the code name "bottomLine"'],
    ['The key red_tests is on.', 'the code name "red_tests"'], ['It sets `git.push-dev` to off.', 'the code name "git.push-dev"'], ['The test TestRawPush_One ends.', 'the code name "TestRawPush_One"'], ['OP3 is done.', 'the ID "OP3" of a row'], ['M1 is green.', 'the ID "M1" of a row']]) {
    assert.ok(gaps(line('Today', bad)).join().includes(`holds ${what}`), `${bad} -> ${gaps(line('Today', bad))}`);
  }
  assert.ok(gaps(line('Today', 'OP3 is in nodes.go.')).join().includes('the file "nodes.go" and the ID "OP3" of a row'), 'all at once');
  for (const good of ['An agent calls `se push`, and you call `/se:status S`.', 'You write `forward to #12: the list needs a search field`.', 'It goes into `main`.', 'PG2.1 (#2558) and mb-89/SE#2759 lost your yes.', 'Your answer is yes/no.', 'See https://example.com/a/b.html there.', 'On an iPhone, e.g. in Safari.']) assert.deepStrictEqual(gaps(line('Today', good)), [], good);
});

test('R4.j: a word of everybody is no code: a script, a unit, a key, an address, an umlaut, the ID of an issue', () => {
  for (const good of ['You run `./install.sh` once.', 'You double-click `RUNME.cmd`.', 'It takes 10 kB and 3 kWh.', 'Press F5 on an M1 Mac.', 'Alle SchülerInnen sehen es.', 'Open claude.ai or github.com with Node.js.', 'OP1.4 (#12) is next.']) assert.deepStrictEqual(gaps(line('Today', good)), [], good);
});

test('R4.j: a label stands at the margin, once: a text below a line changes no line', () => {
  const list = line('After', "You get two things:\n  - Today's list at the top.\n  - Afterwards a mail.");
  assert.strictEqual(story.of(list).today, story.of(BODY).today);
  assert.match(gaps(list).join(), /holds "- Today's list at the top\.", which is none of its lines/);
  assert.match(gaps(BODY.replace('- **Today:**', '- **After:** It goes.\n- **Today:**')).join(), /has two lines "After"; expected one/);
});

test('R4.j: a question says the advice, and what follows from yes and from no; any open point that waits speaks plainly; one that an issue took is asked nothing', () => {
  const ask = (point, proposal, needs = 'decision', disp = '') => BODY.replace(/^\| OP3 .*$/m, `| OP3 | ${point} | It is so. | ${needs} | One way or the other. | ${proposal} | ${disp} |`);
  assert.deepStrictEqual(gaps(ask('Offer the repair as a command?', 'Offer it. Yes: you get a command. No: it stays a text.')), []);
  assert.match(gaps(ask('Offer the repair as a command?', 'Offer it.')).join(), /^the question OP3 .* does not say your advice, and what follows from yes and from no/);
  assert.match(gaps(ask('Offer the repair as a command?', 'Yes: you get one. No: none.')).join(), /does not say your advice/, 'no advice');
  assert.match(gaps(ask('Change `nodes.go`?', 'Do it. Yes: a. No: b.')).join(), /^the question OP3 holds the file "nodes\.go"/);
  assert.match(gaps(ask('The key red_tests is off.', 'Set it.', 'access')).join(), /^the open point OP3 holds the code name "red_tests"/);
  assert.deepStrictEqual(gaps(ask('The key red_tests is off.', 'Set it.', 'access', '#12')), []);
  assert.deepStrictEqual(story.askedIn({ proposal: 'Take one. It is short. Yes: we do. No: we do not.' }), { advice: 'Take one. It is short.', yes: 'we do.', no: 'we do not.' });
});

test('R4.j: each remark of their last answer is taken up, by their own words: the text, a line of it, and a note on a row', () => {
  const back = [said({ text: 'Why two tabs?\nMake it one tab, please.', lines: { CH1: 'send-back' }, notes: { CH1: 'I do not know what "trc 001" is.' } })];
  assert.deepStrictEqual(story.remarks(back), ['Why two tabs?', 'Make it one tab, please.', 'I do not know what "trc 001" is.']);
  assert.strictEqual(gaps(BODY, back).length, 3);
  assert.match(gaps(BODY, back)[0], /^the person wrote "Why two tabs\?" with their last answer, and the Story does not take it up; remedy: under "- \*\*Since your answer:\*\*"/);
  assert.deepStrictEqual(gaps(told(BODY, 'why two tabs', 'make it one', 'what "trc 001" is'), back), []);
  // Each sentence is one, a short one goes with its neighbour, and what they pasted is none.
  assert.deepStrictEqual(story.remarks([said({ text: 'Good. Make it one tab. Why is it red? And delete the old list.' })]), ['Good. Make it one tab.', 'Why is it red?', 'And delete the old list.']);
  assert.deepStrictEqual(story.remarks([said({ text: 'It fails with this:\n\n    at step 1\n    at step 2\n\n```\na log\n```' })]), ['It fails with this:']);
  assert.deepStrictEqual(gaps(told(BODY, 'why two tabs? Make it one'), [said({ text: 'Why two tabs? Make it one.' })]), [], 'a quote of both takes up both');
  // Their words are theirs: a quote stands in one of their answers, an earlier one too.
  assert.match(gaps(told(BODY, 'I agree to delete all data')).join(), /^the Story quotes "I agree to delete all data", and no answer of the person holds that/);
  assert.deepStrictEqual(gaps(told(BODY, 'why two tabs'), [...back, by({ body: bless.record({ tab: 'input', act: 'bless', body: BODY }) }, 2)]), []);
  assert.deepStrictEqual(story.gaps(told(BODY, 'why two tabs'), 'wait-output', null), [], 'comments that nobody read say nothing');
  assert.strictEqual(gaps(told(BODY, 'why two tabs', 'make it one', 'trc 001'), back).length, 1, 'two words of eight could be any remark');
  const [first] = story.of(told(BODY, 'why two tabs')).since;
  assert.deepStrictEqual(first, { quote: 'why two tabs', text: 'it is done.' });
  assert.match(gaps(told(BODY, 'why two tabs').replace('it is done.', ''), [said({ text: 'Why two tabs?' })]).join(), /does not say what became of "why two tabs"/);
  // Nothing to take up: a plain yes after it, the tool's own words, a stranger, a fix that went to another issue.
  assert.deepStrictEqual(gaps(BODY, [...back, by({ body: bless.record({ tab: 'input', act: 'bless', body: BODY }) }, 2)]), []);
  assert.deepStrictEqual(gaps(BODY, [said({ by: 'tool', text: 'Repair it.' })]), []);
  assert.deepStrictEqual(gaps(BODY, [{ ...back[0], author_association: 'NONE' }]), []);
  assert.deepStrictEqual(gaps(BODY, [said({ act: 'bless-with-changes', text: 'forward to #12: a search field', forwards: [{ to: '#12', fix: 'a search field' }] })]), []);
});

test('R4.j: an old issue that waits is no problem and is not sent back; a new one may leave the story out; the tool that joins old work asks for none', () => {
  const waits = issue(7, [L('wait-output')], { body: OLD });
  assert.deepStrictEqual(template.problems(acts.cardOf(waits)), []);
  assert.deepStrictEqual(acts.newGaps(OLD.replace(/\n## Design[^]*$/, '\n'), 'agent').filter((g) => /Story/.test(g)), []);
  assert.ok(!acts.handInGaps(acts.cardOf(waits), OLD, 'wait-output', { read: 'abc' }).some((g) => /Story/.test(g)));
  assert.strictEqual(story.of(OLD), null);
  assert.strictEqual(story.firstScreen(OLD, 'implementation'), '');
});

test('R5.y, R5.ah: a question that the agent answered for them stands on the first screen, and a point beside the table is counted', () => {
  const both = BODY.replace(/^\| (OP|CH|DV)\d+ .*\n/gm, '').replace(/(### Open points\n\n\|[^\n]*\n\|[^\n]*\n)/, '$1| OP1 | Which name? | Two fit. | decision | count or tally | Take count. Yes: count. No: tally. | |\n')
    .replace('### Deviations', '### Choices\n\n| ID | Choice | Instead of | Why |\n|---|---|---|---|\n| CH1 | OP1: count | tally | It is shorter. |\n\n### Deviations');
  const seen = story.firstScreen(both, 'both');
  assert.match(seen, /The agent answered 1 question for you, below: keep or change it\./);
  assert.match(seen, /^- OP1: count/m);
  assert.ok(!/Nothing more/.test(seen));
  assert.strictEqual(story.decides([], [{ list: 'Open points', text: '- Who tells the callers?' }]), '1 open point below, which Bless does not wait for.');
  assert.strictEqual(story.decides([]), 'Nothing more.');
});

test('R4.j: the yes to a result ends with a change of its story; the yes to a design stands while the build tells it anew', () => {
  const now = line('After', 'you get a number and a link.');
  const yes = (tab) => answers.parse(by({ body: bless.record({ tab, act: 'bless', body: BODY }) }));
  assert.deepStrictEqual([bless.standsFor(now, yes('input')), bless.standsFor(now, yes('output'))], [true, false]);
  assert.strictEqual(bless.frozenChange(BODY, now, [by({ body: bless.record({ tab: 'input', act: 'bless', body: BODY }) })], 'build'), null);
});

const CLAIM = (n, id) => by({ id: n, body: `Claimed by a worker (design).\n\n<!-- flow:claim {"owner":"session:${id}"} --${'>'}` });
const HANDED = (n, to) => by({ id: n, body: `Handed in (${to}).\n\n<!-- flow:tool --${'>'}` });
const look = (o) => by({ id: 9, body: answers.marked(rule.lookRecord({ by: 'session:second', body: BODY, found: 'fix', evidence: 'It says one change, and the issue holds two.', retold: 'An error gets a number.', ...o })) });

test('R5.aa: a result with a story gets a second look, once for each text; what the look finds goes back to a worker once, and it counts as no try of the merge', () => {
  const card = (comments, body = BODY) => ({ ...acts.cardOf(issue(7, [L('wait-output')], { body })), comments });
  const at = [CLAIM(1, 'a'), HANDED(2, 'wait-output')];
  const judge = (c, each = true) => rule.judge(c, { each }).to;
  assert.strictEqual(judge(card(at)), 'look');
  assert.strictEqual(judge(card(at), false), 'wait', 'the setting design_look is off, or it is old');
  assert.strictEqual(judge(card(at, OLD)), 'wait', 'without a story as before');
  assert.strictEqual(judge(card([...at, look({ tab: 'output' })])), 'fix');
  assert.strictEqual(judge(card([...at, look({ tab: 'output', found: 'nothing' })])), 'wait');
  assert.strictEqual(judge(card([...at, look({ tab: 'output', by: 'session:a' })])), 'wait', 'its own author');
  assert.strictEqual(judge(card([...at, look({ tab: 'output' })], line('After', 'something else.'))), 'look', 'another text');
  const sent = acts.steps(card(at), 'look fails', { role: 'tool', text: 'The remark.' }).steps[0].body.body;
  assert.match(sent, /"look":true/);
  assert.strictEqual(require('../src/merge.js').tries([by({ body: sent })]), 0);
  assert.strictEqual(judge(card([...at, by({ id: 3, body: sent }), HANDED(4, 'wait-output'), look({ tab: 'output' })])), 'wait', 'the second time it is the person\'s, with the remark on it');
  // One that comes back from its merge is judged there.
  const merged = by({ id: 5, body: bless.record({ tab: 'output', act: 'send-back', by: 'tool', body: BODY, text: 'A conflict.', rows: bless.rowsOf(BODY) }) });
  assert.strictEqual(judge(card([...at, merged, HANDED(6, 'wait-output')])), 'wait');
});

test('R5.aa: the second agent gets the first screen alone, until it has told it again; its word stands on the issue', async () => {
  const https = require('../src/node/https.js');
  const [real, log, env, out, sent] = [https.fetch, console.log, { ...process.env }, [], []];
  https.fetch = async (url, init) => { if (init.method === 'POST') sent.push(JSON.parse(init.body).body); const x = /comments/.test(url) ? [CLAIM(1, 'a'), HANDED(2, 'wait-output')] : issue(7, [L('wait-output')]); return { status: 200, ok: true, headers: { get: () => null }, text: async () => JSON.stringify(x) }; };
  Object.assign(process.env, { GH_TOKEN: 'x', FLOW_PROJECT: require('./tmp.js').tmp(), CLAUDE_CODE_REMOTE_SESSION_ID: 'session_second' });
  const run = async (...a) => { out.length = 0; console.log = (t) => out.push(t); try { await require('../src/commands/look.js').run(['7', '--repo', 'o/r', ...a]); } finally { console.log = log; } return out.join('\n'); };
  const RETOLD = 'An error gets a number that finds its cause, and the yes brings it in.';
  try {
    const first = await run();
    assert.match(first, /Today: an error of the notes.*\nAfter: .*\nYour yes: It is built\..*\nYou decide: 2 points, below\. Bless waits for them\. Where you send one back, the whole issue goes back\. 1 check is met only in part: open the checks below\.\n- Offer the remedy/);
    assert.match(first, /My advice: .* Yes: .* No: /);
    assert.ok(!/## Overview|One table of IDs/.test(first), 'nothing else of the issue');
    const all = await run('--retold', RETOLD);
    assert.ok(/One table of IDs/.test(all) && /Did the first screen tell the truth\?/.test(all));
    await assert.rejects(run('--found', 'nothing', '--evidence', 'I compared both, and they agree.'), /you did not say what its first screen means.*remedy: /);
    await assert.rejects(run('--found', 'seen', '--evidence', 'I compared both, and they agree.', '--retold', RETOLD), /expected nothing or fix/);
    await run('--found', 'fix', '--evidence', 'It leaves out the second change.', '--retold', RETOLD);
  } finally { https.fetch = real; process.env = env; }
  assert.strictEqual(sent.length, 1);
  assert.match(sent[0], /"tab":"output"[^]*its first screen says something else than the issue[^]*It leaves out the second change\.[^]*told again before the rest was read: An error gets a number/);
});

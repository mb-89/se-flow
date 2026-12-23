// What the agents finished in the last hour (SPEC R5.s): src/page/done.js.
const test = require('node:test');
const assert = require('node:assert');
const DONE = require('../src/page/done.js');

const NOW = Date.parse('2026-12-23T12:00:00Z'), MIN = 60000;
const ago = (min) => new Date(NOW - min * MIN).toISOString();
const says = (n, min, body, more) => ({ issue_url: 'https://api.github.com/repos/Acme/Proj/issues/' + n, created_at: ago(min), body, author_association: 'OWNER', user: { login: 'a' }, ...more });
const count = (comments, issues = [], now = NOW) => {
  const d = DONE.none();
  DONE.hear(d, 'Acme/Proj', comments, now);
  for (const i of issues) DONE.see(d, 'acme/proj#' + i.number, i);
  return DONE.count([d], now);
};
const closed = (number, min, more) => ({ number, state: 'closed', state_reason: 'completed', closed_at: ago(min), ...more });

test('R5.s: a design or a result that an agent handed in counts, and each issue once', () => {
  assert.strictEqual(count([]), 0);
  assert.strictEqual(count([says(1, 50, 'Handed in (wait-input).\n\nMore.'), says(2, 5, 'Handed in (wait-output).')]), 2);
  assert.strictEqual(count([says(1, 50, 'Handed in (wait-input).'), says(1, 5, 'Handed in (wait-output).')], [closed(1, 1)]), 1, 'handed in twice and closed: one issue');
});

test('R5.s: only the last 60 minutes count, and the number goes down as time passes', () => {
  const c = [says(1, 59, 'Handed in (wait-input).'), says(2, 61, 'Handed in (wait-input).')];
  assert.strictEqual(count(c), 1);
  assert.strictEqual(count(c, [closed(3, 10), closed(4, 70)]), 2);
  const d = DONE.none();
  DONE.hear(d, 'acme/proj', c, NOW);
  assert.strictEqual(DONE.count([d], NOW + 2 * MIN), 0, 'without another read');
  // The newer of two hand-ins stands, in whatever order they come.
  assert.strictEqual(count([says(1, 10, 'Handed in (wait-output).'), says(1, 90, 'Handed in (wait-input).')]), 1);
});

test('R5.s: what the person does, a claim, a word of a stranger and an issue that was dropped count nothing', () => {
  assert.strictEqual(count([
    says(1, 5, '<!-- se:answer {"v":1,"tab":"input","act":"bless"} -->\n**Answer**'),
    says(2, 5, 'Claimed by session:x (design).'),
    says(3, 5, 'I wrote: Handed in (wait-input).'),
    says(4, 5, 'Handed in (wait-input).', { author_association: 'NONE' }),
  ], [closed(5, 5, { state_reason: 'not_planned' }), { number: 6, state: 'open' }]), 0);
});

test('R5.s: an issue that is open again is not closed', () => {
  const d = DONE.none();
  DONE.see(d, 'acme/proj#1', closed(1, 5));
  assert.strictEqual(DONE.count([d], NOW), 1);
  DONE.see(d, 'acme/proj#1', { number: 1, state: 'open' });
  assert.strictEqual(DONE.count([d], NOW), 0);
});

test('R5.s: the count is over all repositories', () => {
  const [a, b] = ['o/a', 'o/b'].map((repo) => { const d = DONE.none(); DONE.hear(d, repo, [says(1, 5, 'Handed in (wait-input).')], NOW); return d; });
  assert.strictEqual(DONE.count([a, b], NOW), 2);
});

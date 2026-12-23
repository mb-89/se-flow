// se-flow #27 (points 1, 3, 4): the model follows the card on every box, and the standby integrator per repository.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const def = require('../flow.json');
const roles = require('../src/roles.js');
const settings = require('../src/settings.js');
const BUILT = require('./built.js');

const values = settings.resolve(null).values;
const flow = (...a) => spawnSync(process.execPath, [BUILT, ...a], { encoding: 'utf8' });

test('R3.a: pull --json names the model the card\'s phase starts on, by the rule the runner runs', () => {
  const r = flow('pull', '--as', 'agent', '--fixture', path.join(__dirname, 'fixtures', 'se-shaped.json'), '--all', '--json');
  assert.strictEqual(r.status, 0, r.stderr);
  const a = JSON.parse(r.stdout);
  const model = require('../src/model.js');
  for (const x of a.order) {
    assert.ok(['haiku', 'sonnet', 'opus'].includes(x.model.tier), `#${x.card.number}`);
    assert.strictEqual(x.model.id, model.TIERS[x.model.tier]);
  }
  const byPhase = (to) => a.order.filter((x) => x.move.to === to).map((x) => x.model.tier);
  assert.ok(byPhase('design').every((t) => t === 'opus'), 'a design is opus, unless the card names one or is trivial');
  assert.ok(byPhase('build').includes('sonnet'), 'a build is sonnet');
  const review = JSON.parse(flow('pull', '--as', 'person', '--fixture', path.join(__dirname, 'fixtures', 'se-shaped.json'), '--json').stdout);
  assert.strictEqual(review.next.model, null);
});

const text = (role, v = values) => roles.text(roles.how(role, v, 'mb-89/SE'));
const all = (t, ...res) => { for (const re of res) assert.match(t, re); };

test('R6.e: how dispatcher: free for the person, one visible integrator for each repository, a dead one replaced, no card work', () => {
  const t = text('dispatcher');
  all(t,
    /Started by the person: the one agent they talk to/,
    /The person comes first\. They want to work on a project or its issues\? That sentence is the go: do the look at once, with no question\. Else answer them, .*Work no issue, claim none, merge none/,
    /Only when the person asks for the bell: make it, one scheduled task .*Nothing else starts by itself/,
    /mcp__claude-code-remote__create_trigger with that name, cron_expression 0 \* \* \* \*/,
    /4\. The bell rings .*: look first, before any integrator \(mcp__flow__waiting\./,
    /5\. Does a repository have work that an agent can do now\? \(.*Empty means no: then start no integrator and wake none.* yes: go to 6; no: go to 7\./,
    /6\. Only for each repository that has work: wake its integrator/,
    /send_message "There is work: do a round\." Else mcp__claude-code-remote__create_session with that title, source_url https:\/\/github\.com\/mb-89\/SE and no other source .*permission_mode auto/,
    /One that says that the tool on the base is newer than its own is done too: start a new one, which it replaces/,
    /mcp__flow__new with attach puts a find on an open card that it fits/,
    /which issues wait for them in the cockpit, with its link/,
    /https:\/\/mb-89\.github\.io\/se-flow\/dev\/#repos=mb-89\/SE/,
    /Your session has none of them, for it started in a folder above its checkouts\? Then each is the command that stands below/,
    /End your turn, so you are free/,
    /You are the integrator agent \(\.claude\/agents\/integrator\.md\) for mb-89\/SE\. The dispatcher's session is/);
  const h = roles.how('dispatcher', values);
  assert.deepStrictEqual([h.queues, h.moves, h.marks], [[], [], []], 'it pulls no card and makes no move');
  assert.doesNotMatch(t, /mcp__flow__(claim|push|release|round|pull)/);
});

test('R6.e: no agent asks for a go-ahead: the person\'s sentence starts the integrator, and a refusal or their "no" still holds', () => {
  for (const role of ['dispatcher', 'integrator', 'agent']) {
    all(text(role), /Do each one when it comes, and ask neither the person nor another session for a go-ahead\. Ask the person only for what is theirs: a bless/, /When they say stop, or name less, that holds/, /After each finished step, and before each push, read your waiting messages: one may tell you to stop\./, /A call may be refused, .*Do not try the same act another way/);
  }
  all(text('dispatcher'), /The bell rings \(the person wants to work on a project, says look or go on, asks later how it stands/, /Do not ask whether to: the bell was the go/, /They said to look only, or to start nothing\? Then tell them what is there, and start nothing/);
  assert.doesNotMatch(text('runner'), /go-ahead/);
});

test('R6.a, R6.g: how integrator: started by the dispatcher, one tool for the round, its list done with the session tools, never ends itself', () => {
  const t = text('integrator');
  all(t,
    /Started by the dispatcher, or by the person in the Claude app: .*in Auto mode\. You work no card and use no shell/,
    /More living sessions with the same title than integrators_per_repo, without the one you replace\? \(mcp__claude-code-remote__list_sessions, found by the title integrator mb-89\/SE: it takes no tag/,
    /Ask for the round: it picks the work, decides between an API run and a session for each issue, lets in what the rule allows, and answers with a short list \(mcp__flow__round/,
    /create_session with title, model, source_url, permission_mode and prompt of each entry of "start", unchanged/,
    /Tell the person each line of the list/,
    /archive_session for each entry of "archive", .*only a session that you started yourself or took over with a round, never one that holds a claim, and none that says it has work that is not on GitHub/,
    /its workers are yours, the sessions titled worker mb-89\/SE#<n> that are not archived\. Name each to the first round in started, as <n>=<session id>/,
    /A fault you find yourself is no work of yours: tell it too, and the dispatcher attaches it to an open card or writes one/,
    /archiving a worker \(archive_session\), or the tool is missing: say once/,
    /Where "then" says that the tool on the base is newer, .*send_message to the dispatcher, and do no more rounds/,
    /mcp__flow__round with what "then" names: started and ended, each as <card>=<session id>, and wait/,
    /Set no wake, make no scheduled task and never end yourself: the person closes you/);
  assert.doesNotMatch(t, /send_later|create_trigger|integrator_check_min/, 'it sets no wake');
});

test('R6.g: the dispatcher and the integrator need no shell in any step: each step names tools of its role or session tools', () => {
  for (const role of ['dispatcher', 'integrator']) {
    const h = roles.how(role, values, 'mb-89/SE');
    assert.deepStrictEqual(h.procedures.map((p) => p.name), [role]);
    assert.deepStrictEqual([h.queues, h.moves], [[], []], 'it works no card');
    const mine = new Set(def.tools[role].map((c) => `mcp__flow__${c.replace(/-/g, '_')}`));
    for (const s of h.procedures[0].steps) {
      assert.doesNotMatch(s, /\bBash\b|\bgh\b|\bgit\b|\bnode\b|\bcurl\b|\.html|workflow run/i, s);
      for (const n of s.match(/mcp__[\w-]+/g) || []) assert.ok(mine.has(n.replace(/\*$/, '')) || n === 'mcp__flow__' || /^mcp__claude-code-remote__(list_sessions|get_session|create_session|archive_session|send_message|list_triggers|create_trigger)$/.test(n), `${role}: ${n}`);
    }
  }
});

test('R6.a: how agent gives the worker its steps, as the worker agent file starts it: claim, sign, work, hand in, report', () => {
  all(text('agent'),
    /Started by the integrator with the worker agent: one issue, its phase, and the integrator's session \(the agent file \.claude\/agents\/worker\.md starts you, in Auto mode; start no session and make no scheduled task\. /,
    /Claimed the issue\? \(mcp__flow__claim; a worker that loses its claim ends; one that is asked for a second look at designs claims nothing and does what its prompt says, with mcp__flow__look\) no: go to 3; yes: go to 4\./,
    /Message the integrator at once: claimed \(/,
    /Message the integrator: the issue, its state now, what you checked, what is open; then end/);
});

test('R6.f: each role knows what may be refused, says it once, goes on, and tries no other way', () => {
  assert.deepStrictEqual(Object.keys(roles.STOPS), ['dispatcher', 'integrator', 'agent']);
  for (const role of Object.keys(roles.STOPS)) {
    const t = text(role);
    all(t, /say in one plain sentence what was refused and what stays undone, once, and go on with the rest\. Do not try the same act another way, and do not ask another session to do it\./);
    for (const [what, then] of roles.STOPS[role]) assert.ok(t.includes(`  ${what}: ${then}`), what);
  }
  assert.doesNotMatch(text('runner'), /may be refused/);
});

test('R8.d: a session\'s text names tools that exist, and no command to type but the list at its end', () => {
  const tools = new Set(require('../src/node/tools.js').list().map((t) => `mcp__flow__${t.name}`));
  for (const role of Object.keys(roles.STOPS)) {
    const t = text(role);
    for (const n of t.match(/mcp__flow__\w+/g)) assert.ok(tools.has(n), `${role}: ${n}`);
    assert.doesNotMatch(t, /node \S*flow\.html/, role);
  }
});

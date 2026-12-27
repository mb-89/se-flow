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
    /The person comes first\. They want to work on a project or its issues\? That sentence is the go: do the look at once, with no question\. Else answer them, .*Work no issue, claim none, merge none, but for a step of the process with the person: .* once they say yes \(.*"with_you" in the answer of mcp__flow__waiting names the steps/,
    /3\. The person wants to work on a project, .*: look first, before any integrator \(mcp__flow__waiting\./,
    /4\. Does a repository have work that an agent can do now\? \(.*Empty means no: then start no integrator and wake none.* yes: go to 5; no: go to 6\./,
    /5\. Only for each repository that has work: wake its integrator/,
    /Did the person say something else about its timer\? Add it to the message or to the prompt, in their words/,
    /send_message "There is work: do a round\. Report to me from now on\." None on any page\? mcp__claude-code-remote__create_session with that title, source_url https:\/\/github\.com\/mb-89\/SE and no other source, .*permission_mode auto/,
    /One that says that there is a newer tool than its own is done too: start a new one, which it replaces/,
    /mcp__flow__new with attach puts a find on an open card that it fits/,
    /which issues wait for them in the cockpit, with its link\. End your turn, so you are free \(your last message is this report itself, never a word that it comes; /,
    /https:\/\/mb-89\.github\.io\/se-flow\/dev\/#repos=mb-89\/SE/,
    /Your session has none of them, for it started in a folder above its checkouts\? Then each is the command that stands below/,
    /You are the integrator agent \(\.claude\/agents\/integrator\.md\) for mb-89\/SE\. The dispatcher's session is/);
  const h = roles.how('dispatcher', values);
  assert.deepStrictEqual([h.queues, h.moves, h.marks], [[], [], []], 'it pulls no card and makes no move');
  assert.doesNotMatch(t, /mcp__flow__(round|pull)/);
  assert.doesNotMatch(t, /\bbell\b|create_trigger|scheduled task/, 'no scheduled task looks: its session has no session tools');
});

test('R6.a, R6.e: the integrator is found on every page of the session list, and only a sign in its row makes it dead', () => {
  for (const role of ['dispatcher', 'integrator']) {
    all(text(role), /list_sessions with limit 100, and on with after_id while has_more, by the whole title integrator mb-89\/SE \(capitals do not count\)/,
      /Dead: archived, failed, or in its row session_status running with connection_status disconnected\. Any other lives, however old its updated_at/);
  }
  assert.doesNotMatch(text('dispatcher'), /since your last message|older than/, 'no time tells: a long turn moves updated_at late, and a new dispatcher has sent no message');
});

test('R6.a, R6.e: no second integrator comes by a twin that ended itself, nor by a list that cannot be read', () => {
  assert.match(text('integrator'), /The newest one says so and archives itself, as in the last step \(the older ones stay; /);
  assert.match(text('dispatcher'), /a page of the session list, refused or failed \(list_sessions\): start none, and say so/);
});

test('R6.a, R6.e: what the dispatcher reads says how to get the id that the prompt wants, and names the link of the page once', () => {
  const [prompt] = roles.how('dispatcher', values, 'mb-89/SE').prompts;
  assert.match(prompt.text, /The dispatcher's session is\n<your session id, from mcp__claude-code-remote__get_session without an id>: report to it\./);
  const report = roles.how('dispatcher', values, 'mb-89/SE').procedures[0].steps[5];
  assert.strictEqual(report.match(/\blink\b|https:/g).length, 2, 'the step asks for it, and the example shows it');
  assert.match(report, /First PG2\.1 <title> \(#12\): <what it does>.*They ask what they would say yes to\? mcp__flow__waiting with the card gives the text of any issue/);
});

test('R6.e: no agent asks for a go-ahead: the person\'s sentence starts the integrator, and a refusal or their "no" still holds', () => {
  for (const role of ['dispatcher', 'integrator', 'agent']) {
    all(text(role), /Do each one when it comes, and ask neither the person nor another session for a go-ahead\. Ask the person only for what is theirs: a bless/, /When they say stop, or name less, that holds/, /After each finished step, and before each push, read your waiting messages: one may tell you to stop\./, /may refuse an act.*Do not try the same act another way/);
  }
  all(text('dispatcher'), /The person wants to work on a project, says look or go on, or asks later how it stands/, /Do not ask whether to: their word was the go/, /They said to look only, or to start nothing\? Then tell them what is there, and start nothing/);
  assert.doesNotMatch(text('runner'), /go-ahead/);
});

test('R6.a, R6.g: how integrator: started by the dispatcher, one tool for the round, its list done with the session tools', () => {
  const t = text('integrator');
  all(t,
    /Started by the dispatcher, or by the person in the Claude app: .*in Auto mode\. You work no card and use no shell/,
    /More living sessions with the same title than integrators_per_repo, without the one you replace\? \(mcp__claude-code-remote__list_sessions with limit 100, .* title integrator mb-89\/SE/,
    /Ask for the round: it picks the work, decides between an API run and a session for each issue, lets in what the rule allows, and answers with a short list \(mcp__flow__round/,
    /create_session with title, model, source_url, permission_mode and prompt of each entry of "start", unchanged/,
    /Tell the person each line of the list/,
    /archive_session for each entry of "archive", .*only a session that you started yourself or took over with a round, never one that holds a claim, and none whose own last words say that it has work that is not on GitHub: tell that instead\. The mark unpushed_work alone says nothing/,
    /its workers are yours, the sessions titled worker mb-89\/SE#<n> that are not archived\. Name each to the first round in started, as <n>=<session id>/,
    /A fault you find yourself is no work of yours: tell it too, and the dispatcher attaches it to an open card or writes one/,
    /archiving a worker \(archive_session\), or the tool is missing: say once/,
    /Where "then" says that there is a newer tool, .*send_message to the dispatcher, and do no more rounds/,
    /mcp__flow__round with what "then" names: started and ended, each as <card>=<session id>, and wait/);
});

test('R6.e: an integrator ends each turn with one timer, looks then for work and at its workers, and closes itself after the last look with neither', () => {
  const t = text('integrator');
  all(t,
    /9\. Was it your last look, .*\(the last is timer 4 of 4\. A look with a worker at work, or with a merge on its way, does not count, .* yes: go to 12; no: go to 10\./,
    /10\. Set one timer to yourself, unless the person said otherwise \(another time, more looks, none, stay open\)\. .*send_later with delay_minutes 45 and the message "Timer 1 of 4: look for work\."/,
    /Each message that comes before it starts a round, also a worker's word that it has claimed/,
    /Never two at a time: .*mcp__claude-code-remote__delete_trigger and the trigger_id .*, and do the round: the person may have answered/,
    /11\. The timer rings: look for work, and at each worker of yours\. .*ReadNotifications gives its text\. mcp__flow__waiting: .*is dead\. Name it to the round in ended, .* yes: go to 4; no: go to 9\./,
    /12\. Ask for one last round, tell the dispatcher in one line that you found no work, and close down \(.*archive_session with your own id/,
    /closing yourself \(archive_session\): end your turn, set no timer, and say that the person can close you/);
  all(text('integrator', { ...values, idle_looks: 2, idle_look_min: 10 }), /delay_minutes 10 and the message "Timer 1 of 2:/, /the last is timer 2 of 2/);
});

test('R6.g: the dispatcher and the integrator need no shell in any step: each step names tools of its role or session tools', () => {
  for (const role of ['dispatcher', 'integrator']) {
    const h = roles.how(role, values, 'mb-89/SE');
    assert.deepStrictEqual(h.procedures.map((p) => p.name), [role]);
    assert.deepStrictEqual([h.queues, h.moves], [[], []], 'it works no card');
    const mine = new Set(def.tools[role].map((c) => `mcp__flow__${c.replace(/-/g, '_')}`));
    for (const s of h.procedures[0].steps) {
      assert.doesNotMatch(s, /\bBash\b|\bgh\b|\bgit\b|\bnode\b|\bcurl\b|\.html|workflow run/i, s);
      for (const n of s.match(/mcp__[\w-]+/g) || []) assert.ok(mine.has(n.replace(/\*$/, '')) || n === 'mcp__flow__' || /^mcp__claude-code-remote__(list_sessions|get_session|create_session|archive_session|send_message|send_later|delete_trigger)$/.test(n), `${role}: ${n}`);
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

test('R6.f: a refused act is a question to the person, never a way around: one rule, once in the text of each of the four roles', () => {
  const rules = ['dispatcher', 'integrator', 'agent', 'runner'].map((role) => {
    const t = text(role);
    const [rule, ...more] = t.split('\n').filter((l) => /may refuse an act/.test(l));
    assert.ok(rule && !more.length, `${role}: the rule stands there once`);
    all(rule, /^A tool, a setting or a check may refuse an act.*\bStop there\./,
      /Name the lock to the person in plain words, say once what stays undone, and ask, before anything is written\./,
      /A yes to the wish is no yes to a way around the lock, and an earlier case is no permission\./,
      /Does no person read your session, as in a run\? Then tell the one who can ask them/,
      /Do not try the same act another way, and do not ask another session to do it\. Go on with the rest\./,
      // Else each gap that a check finds in a hand-in would go to the person.
      /A refusal that names a fault in your own text or code is no lock: mend it\./);
    for (const [what, then] of roles.STOPS[role] || []) assert.ok(t.includes(`  ${what}: ${then}`), what);
    return rule;
  });
  assert.strictEqual(new Set(rules).size, 1, 'one rule, not four');
  assert.doesNotMatch(text('person'), /may refuse an act/);
});

test('R6.e, R6.f: the word that no agent asks for a go-ahead leaves the question about a refused act open', () => {
  for (const role of ['dispatcher', 'integrator', 'agent']) assert.match(text(role), /Ask the person only for what is theirs: [^.]*, or an act that was refused\./);
});

test('R8.d: a session\'s text names tools that exist, and no command to type but the list at its end', () => {
  const tools = new Set(require('../src/node/tools.js').list().map((t) => `mcp__flow__${t.name}`));
  for (const role of Object.keys(roles.STOPS)) {
    const t = text(role);
    for (const n of t.match(/mcp__flow__\w+/g)) assert.ok(tools.has(n), `${role}: ${n}`);
    assert.doesNotMatch(t, /node \S*flow\.html/, role);
  }
});

// Rounds of an integrator in random order (SPEC R6.g), with fixed seeds: workers claim, give back, hand in or die between two rounds, in one gap several of
// them, the person parks, sends back and writes. After each round every card that a worker gave back is named and none is started again, no parked card and
// none with a living session starts, no free card is left out without a word, and each session is named as done once. FLOW_SEEDS=<from>-<to> plays others.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const dice = require('./dice.js');
const answers = require('../src/answers.js');
const { ago, claimed, hub } = require('./round-hub.js');

const [FROM, TO] = (process.env.FLOW_SEEDS || '1-40').split('-').map(Number);
const HARD = 'se:with-person', PLACES = 3;
const MINE = { user: { login: 'me' }, author_association: 'OWNER', created_at: ago(1) };

async function play(seed) {
  const d = dice(seed), numbers = [1, 2, 3, 4, 5], log = [`seed ${seed}`];
  const h = hub(numbers.map((n) => [n, [HARD]]), { settings: { max_workers: PLACES } });
  const labels = (n, ...more) => { h.issues.get(n).labels = ['se:package', HARD, ...more].map((name) => ({ name })); };
  const say = (n, body) => { h.notes.get(n).push({ id: log.length * 10 + n, body, ...MINE }); };
  // A card is free, or a session is on its way to it (sent), or holds it (held), or it waits for the person. `gave`: given back, and nobody wrote since.
  const at = Object.fromEntries(numbers.map((n) => [n, { is: 'free', gave: false, parked: false, lost: 0 }]));
  const alive = new Map(), over = new Set(), archived = new Set();
  const end = (n) => { const { id } = at[n]; alive.delete(id); over.add(id); at[n].id = null; };
  let last = { start: [] }, nth = 0;
  for (let i = 0; i < 14; i += 1) {
    // What the last round started is on its way now.
    const words = { started: '', ended: '', again: '' };
    for (const x of last.start) { const id = `session_${nth += 1}`; alive.set(id, x.card); Object.assign(at[x.card], { is: 'sent', id }); words.started += `${x.card}=${id} `; }
    for (let k = d.int(6); k > 0; k -= 1) {
      const n = d.of(numbers), c = at[n];
      const can = { sent: ['claim', 'back', 'die'], held: ['back', 'hand in', 'die'], waits: ['park', 'send back'], free: c.gave ? ['write', 'again'] : c.lost > 1 ? ['again'] : [] }[c.is];
      const what = d.of(can);
      if (!what || (c.parked && what !== 'park')) continue;
      log.push(`${i}. ${what} #${n}`);
      if (what === 'claim' || (what === 'back' && c.is === 'sent')) { labels(n, 'se:design'); h.notes.get(n).push(claimed(`session:${c.id}`)); Object.assign(c, { is: 'held', lost: 0 }); }
      if (what === 'back') { say(n, `Released: a reason ${i} (session:${c.id}). The card is back in its queue.`); labels(n); end(n); Object.assign(c, { is: 'free', gave: true }); }
      if (what === 'hand in') { say(n, answers.marked('Handed in (wait-input).')); labels(n, 'se:wait-input'); end(n); c.is = 'waits'; }
      if (what === 'die') { words.ended += `${n}=${c.id} `; if (c.is === 'sent') c.lost += 1; end(n); c.is = 'free'; }
      if (what === 'park') { c.parked = !c.parked; labels(n, 'se:wait-input', ...(c.parked ? ['se:parked'] : [])); }
      if (what === 'send back') { say(n, 'Sent back.'); labels(n); Object.assign(c, { is: 'free', gave: false, lost: 0 }); }
      if (what === 'write') { say(n, 'Take the other way.'); c.gave = false; }
      if (what === 'again') { words.again += `${n} `; Object.assign(c, { gave: 'again', lost: 0 }); }
    }
    last = await h.go(words);
    log.push(`   ${JSON.stringify(words)} -> ${JSON.stringify({ start: last.start.map((x) => x.card), released: last.released, archive: last.archive.map((x) => x.session), then: last.then })}`);
    const told = () => log.join('\n'), starts = last.start.map((x) => x.card), named = last.released.map((x) => x.card);
    for (const n of numbers) {
      const c = at[n], stuck = c.is === 'free' && (c.gave === true || c.lost >= 2);
      assert.strictEqual(named.includes(n), stuck, `#${n} ${stuck ? 'waits for a word and is not named' : 'is named, and nothing is wrong with it'}\n${told()}`);
      assert.ok(!starts.includes(n) || (c.is === 'free' && !stuck), `#${n} starts, and it is ${c.is}\n${told()}`);
      if (c.is === 'free' && !stuck && !starts.includes(n)) assert.ok(starts.length + alive.size >= PLACES && /wait for a place/.test(last.waits), `#${n} is free, and nobody says why it does not start\n${told()}`);
    }
    for (const { session } of last.archive) { assert.ok(over.has(session) && !archived.has(session), `${session} is named as done\n${told()}`); archived.add(session); }
    for (const id of over) assert.ok(archived.has(id), `${id} is over, and the round does not say so\n${told()}`);
    assert.strictEqual(/a worker of yours is at work/.test(last.then), alive.size > 0 && /Go on with your timer/.test(last.then), told());
  }
}

for (let seed = FROM; seed <= TO; seed += 1) test(`R6.g: story ${seed}: a round names what was given back, starts what is free, and forgets nobody`, () => play(seed));

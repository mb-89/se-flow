// The batch engine (SPEC R7.d; SE's card_batch.py, BAT1): one-step requests, prompt in and answer out. The caller
// gives its requests and a check; the engine sends them, judges each answer with the check, and sends the refused
// ones again as a smaller round, with their problems. Nothing waits for more items: `run` sends what it has.
//
// Three doors have the same three methods, `submit(requests, round) -> batch`, `wait(batch) -> bool` and
// `results(batch) -> [answer]`:
// - batchDoor: the Message Batches API, at half the price; the answer comes within 24 hours.
// - standardDoor: one request per item, all at once, at the full price. For urgent cards.
// - listDoor: no API sign-in. `requests.jsonl` for a session, which answers in `answers.jsonl`.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { PRICE, BATCH_FACTOR, MAX_TOKENS } = require('./settings.js');
const { apiClosed } = require('./verdict.js');

const CUSTOM_ID = /^[a-zA-Z0-9_-]{1,64}$/;
// The errors of an entry that go again as the same request. A refusal and a cancel are final.
const RETRIED = ['errored', 'expired'];

// The most one request may cost before it is sent, in dollars: its text at four characters a token, and the most
// output it may get (MAX_TOKENS), at the door's price (`factor` BATCH_FACTOR on the batch door). One round: a retry
// round of a refused answer is smaller and comes only for some.
function estimateOf(request, factor = 1) {
  const chars = String(request.system || '').length + (request.messages || []).reduce((a, m) => a + String(m.content || '').length, 0);
  return factor * (Math.ceil(chars / 4) * PRICE.input + MAX_TOKENS * PRICE.output) / 1e6;
}

// The dollars of one answer's usage; `factor` is BATCH_FACTOR on the batch door.
function costOf(usage, factor = 1) {
  const g = (k) => (usage && usage[k]) || 0;
  return factor * (g('input_tokens') * PRICE.input + g('output_tokens') * PRICE.output
    + g('cache_creation_input_tokens') * PRICE.cache_write + g('cache_read_input_tokens') * PRICE.cache_read) / 1e6;
}

// The request id: the item and the first 8 hex digits of the SHA-256 of its input, `c12-1a2b3c4d`.
const itemId = (item, text) => `${item}-${crypto.createHash('sha256').update(text).digest('hex').slice(0, 8)}`;
const stemOf = (rid) => rid.slice(0, rid.lastIndexOf('-'));

// `c12-r1-1a2b3c4d`: the request id with its round.
function customId(rid, round) {
  const i = rid.lastIndexOf('-');
  const made = `${rid.slice(0, i)}-r${round}-${rid.slice(i + 1)}`;
  if (!CUSTOM_ID.test(made)) throw new Error(`batch: the custom id "${made}" does not match ${CUSTOM_ID}; remedy: use a shorter item name`);
  return made;
}
const requestOf = (custom) => custom.replace(/-r\d+-([0-9a-f]{8})$/, '-$1');

// The answer of one Messages API message; a refusal is final.
function answerOf(id, message, factor) {
  const cost = costOf(message.usage, factor);
  if (message.stop_reason === 'refusal') return { id, text: '', cost, error: 'refusal: the model declined' };
  return { id, text: (message.content || []).filter((b) => b.type === 'text').map((b) => b.text).join(''), cost, error: '' };
}

const params = (model, effort, request, maxTokens = MAX_TOKENS) => ({
  model, max_tokens: maxTokens, ...(effort ? { output_config: { effort } } : {}),
  system: [{ type: 'text', text: request.system, cache_control: { type: 'ephemeral' } }],
  messages: request.messages,
});

function batchDoor(client, { model, effort, pollS = 60, waitMin = 330, sleep, clock = Date.now }) {
  const nap = sleep || ((s) => new Promise((r) => setTimeout(r, s * 1000)));
  const deadline = clock() + waitMin * 60000;
  // A passing fault costs a poll, not the batch: the door asks again until its time is up.
  async function patient(call) {
    for (;;) {
      try { return await call(); } catch (e) {
        if (!e.passing || apiClosed(e.message, e.status) || clock() + pollS * 1000 > deadline) throw e;
        await nap(pollS);
      }
    }
  }
  return {
    name: 'batch',
    lasting: true,
    async submit(requests, round = 1) {
      const ids = requests.map((r) => customId(r.id, round));
      // A submit whose answer was lost may have made its batch, and a second one would cost twice: look for it first.
      // A wrong find harms nothing: an answer counts only by its custom id.
      let lostAt = null;
      const made = await patient(async () => {
        if (lostAt !== null) {
          const there = (await client.messages.batches.list()).find((b) => Date.parse(b.created_at) >= lostAt - 60000 && Object.values(b.request_counts || {}).reduce((a, n) => a + n, 0) === ids.length);
          if (there) return there;
        }
        const at = clock();
        try {
          return await client.messages.batches.create({ requests: requests.map((r, i) => ({ custom_id: ids[i], params: params(model, effort, r) })) });
        } catch (e) {
          if (e.passing && !e.unsent && lostAt === null) lostAt = at;
          throw e;
        }
      });
      return { id: made.id, door: 'batch', round, ids };
    },
    async wait(batch) {
      for (;;) {
        if ((await patient(() => client.messages.batches.retrieve(batch.id))).processing_status === 'ended') return true;
        if (clock() + pollS * 1000 > deadline) return false;
        await nap(pollS);
      }
    },
    async results(batch) {
      return (await patient(() => client.messages.batches.results(batch.id))).map((entry) => {
        const r = entry.result;
        if (r.type === 'succeeded') return answerOf(entry.custom_id, r.message, BATCH_FACTOR);
        if (r.type === 'errored') return { id: entry.custom_id, text: '', cost: 0, error: `errored: ${(r.error && r.error.error && r.error.error.message) || 'no message'}` };
        return { id: entry.custom_id, text: '', cost: 0, error: r.type };
      });
    },
  };
}

// One request per item, all at once. `ask(system, messages) -> { text, cost }` is the one turn; without one, the
// door asks the client.
function standardDoor({ client, model, effort, ask } = {}) {
  const one = ask || (async (system, messages) => {
    const m = await client.messages.create(params(model, effort, { system, messages }));
    const a = answerOf('', m, 1);
    if (a.error) { const e = new Error('the model declined'); e.refused = true; e.cost = a.cost; throw e; }
    return { text: a.text, cost: a.cost };
  });
  return {
    name: 'standard',
    lasting: false,
    async submit(requests, round = 1) {
      const ids = requests.map((r) => customId(r.id, round));
      const answers = await Promise.all(requests.map(async (r, i) => {
        try {
          const { text, cost } = await one(r.system, r.messages);
          return { id: ids[i], text, cost, error: '' };
        } catch (e) {
          if (e.refused) return { id: ids[i], text: '', cost: e.cost || 0, error: `refusal: ${e.message}` };
          return { id: ids[i], text: '', cost: 0, error: `errored: ${String(e.message).slice(0, 300)}` };
        }
      }));
      return { id: `standard-r${round}`, door: 'standard', round, ids, answers };
    },
    wait: async () => true,
    results: async (batch) => batch.answers.slice(),
  };
}

function listDoor(folder, { waitMin = 0, pollS = 60, sleep, clock = Date.now } = {}) {
  const nap = sleep || ((s) => new Promise((r) => setTimeout(r, s * 1000)));
  const deadline = clock() + waitMin * 60000;
  return {
    name: 'list',
    lasting: true,
    async submit(requests, round = 1) {
      const batch = { id: `list-r${round}`, door: 'list', round, ids: requests.map((r) => customId(r.id, round)) };
      const dir = path.join(folder, batch.id);
      fs.mkdirSync(dir, { recursive: true });
      fs.rmSync(path.join(dir, 'answers.jsonl'), { force: true });
      fs.writeFileSync(path.join(dir, 'requests.jsonl'), requests.map((r, i) => JSON.stringify({ custom_id: batch.ids[i], system: r.system, messages: r.messages }) + '\n').join(''));
      return batch;
    },
    async wait(batch) {
      for (;;) {
        if (fs.existsSync(path.join(folder, batch.id, 'answers.jsonl'))) return true;
        if (clock() + pollS * 1000 > deadline) return false;
        await nap(pollS);
      }
    },
    async results(batch) {
      const found = {};
      for (const line of fs.readFileSync(path.join(folder, batch.id, 'answers.jsonl'), 'utf8').split('\n')) {
        if (!line.trim()) continue;
        const e = JSON.parse(line);
        found[e.custom_id] = { id: e.custom_id, text: e.text || '', cost: 0, error: e.error || '' };
      }
      return batch.ids.map((i) => found[i] || { id: i, text: '', cost: 0, error: 'errored: no answer in answers.jsonl' });
    },
  };
}

const loadState = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null);
const defaultRetry = (rid, problems) => 'The check refused the answer:\n' + problems.map((p) => `- ${p}`).join('\n') + '\nFix each problem and answer again.';

const answersOf = (messages) => messages.filter((m) => m.role === 'assistant').map((m) => m.content);
const saveState = (file, state) => fs.writeFileSync(file, JSON.stringify(state, null, 1));

// Sends the requests at once, urgent ones to doors.standard, the others to doors.batch; checks each answer with
// `check(id, text, earlier) -> problems`, where `earlier` holds its refused answers; sends the refused ones again, at
// most `rounds` rounds. `done(outcome)` is called once for each item, as soon as its outcome is final; `false` means
// that the caller could not finish it.
// The state in `statePath` names each lasting door's batches, each with the items whose newest answer is in it. An
// item leaves a batch only when the next round's batch holds it, or when it is done, so a run that dies at any point
// loses no answer. With `state`, the earlier run's batches are read again instead of sent; a request whose input
// changed while it waited is skipped. The outcomes are in the order of `requests`, then the ones only the state named.
async function run(requests, check, doors, { rounds = 3, statePath = null, state = null, retry = defaultRetry, meta = {}, done = () => true } = {}) {
  const byId = new Map(requests.map((r) => [r.id, r]));
  const byStem = new Map(requests.map((r) => [stemOf(r.id), r]));
  const outcomes = new Map(requests.map((r) => [r.id, { id: r.id, text: '', problems: [], cost: 0, rounds: 0, error: '', batch: '' }]));
  const kept = { ...meta, ...(state || {}), batches: [...((state && state.batches) || [])] };
  const save = () => { if (statePath) saveState(statePath, kept); };
  // The items `rids` are no longer the entry's: a later batch holds them, or they are done.
  const drop = (entry, rids) => {
    if (!entry) return;
    for (const rid of rids) delete entry.items[rid];
    if (!Object.keys(entry.items).length) kept.batches = kept.batches.filter((b) => b !== entry);
  };
  const finish = async (entry, r) => { if ((await done(outcomes.get(r.id))) !== false) { drop(entry, [r.id]); save(); } };
  const named = {};
  for (const d of Object.values(doors)) named[d.name] = d;

  const groups = [];
  const resumed = new Set();
  for (const entry of (state && state.batches) || []) {
    const door = named[entry.door];
    const pending = [];
    for (const [rid, item] of Object.entries(entry.items)) {
      const current = byId.get(rid) || byStem.get(stemOf(rid));
      if (!current) {
        outcomes.set(rid, { id: rid, text: '', problems: [], cost: item.cost || 0, rounds: item.rounds || 0, error: 'not asked again: the item is no longer given', batch: '' });
        continue;
      }
      resumed.add(current.id);
      const o = outcomes.get(current.id);
      o.cost = item.cost || 0;
      if (current.id !== rid) { o.error = 'changed while it waited: skipped, not written'; await done(o); continue; }
      o.rounds = item.rounds || 0;
      pending.push([current, current.messages.slice(0, 1).concat(item.tail || [])]);
    }
    if (!pending.length) { kept.batches = kept.batches.filter((b) => b !== entry); continue; }
    groups.push([door, pending, entry.round, { id: entry.id, door: door.name, round: entry.round, ids: pending.map(([r]) => customId(r.id, entry.round)) }]);
  }
  const fresh = new Map();
  for (const r of requests) {
    if (resumed.has(r.id)) continue;
    const door = r.urgent ? doors.standard : doors.batch;
    if (!fresh.has(door)) fresh.set(door, []);
    fresh.get(door).push([r, r.messages]);
  }
  for (const [door, pending] of fresh) groups.push([door, pending, 1, null]);

  async function roundsOf(door, pending, start, batch) {
    let last = null;
    for (let n = start; n <= rounds && pending.length; n += 1) {
      if (!batch) batch = await door.submit(pending.map(([r, m]) => ({ ...r, messages: m })), n);
      let entry = null;
      if (door.lasting) {
        entry = { door: door.name, round: n, id: batch.id, items: {} };
        for (const [r, m] of pending) entry.items[r.id] = { urgent: !!r.urgent, tail: m.slice(1), cost: outcomes.get(r.id).cost, rounds: n - 1 };
        kept.batches = kept.batches.filter((b) => b.id !== batch.id).concat([entry]);
        drop(last, Object.keys(entry.items));
        save();
      }
      if (!(await door.wait(batch))) {
        for (const [r] of pending) Object.assign(outcomes.get(r.id), { error: `waiting: the ${door.name} batch ${batch.id} has not ended; resume it`, batch: batch.id });
        return;
      }
      const answers = new Map((await door.results(batch)).map((a) => [requestOf(a.id), a]));
      const following = [];
      for (const [r, messages] of pending) {
        const o = outcomes.get(r.id);
        const a = answers.get(r.id) || { text: '', cost: 0, error: 'errored: the batch gave no result for it' };
        o.rounds = n;
        o.cost += a.cost;
        if (a.error) {
          o.problems = [a.error];
          if (!RETRIED.includes(a.error.split(':')[0])) o.error = a.error;
        } else {
          o.text = a.text;
          o.problems = await check(r.id, a.text, answersOf(messages));
        }
        if (!o.problems.length || o.error || n === rounds) await finish(entry, r);
        else following.push([r, a.error ? messages : messages.concat([{ role: 'assistant', content: a.text }, { role: 'user', content: retry(r.id, o.problems) }])]);
      }
      last = entry;
      pending = following;
      batch = null;
    }
  }

  save();
  // A batch that fails ends the run only when the others have ended too: nothing goes on behind the caller's back.
  const failed = (await Promise.allSettled(groups.map((g) => roundsOf(...g)))).find((x) => x.status === 'rejected');
  if (failed) throw failed.reason;
  return requests.map((r) => outcomes.get(r.id)).concat([...outcomes].filter(([k]) => !byId.has(k)).map(([, o]) => o));
}

module.exports = { CUSTOM_ID, BATCH_FACTOR, run, batchDoor, standardDoor, listDoor, costOf, estimateOf, itemId, customId, requestOf, stemOf, answersOf, loadState, saveState, RETRIED };

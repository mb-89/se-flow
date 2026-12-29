// A repository for `round` (SPEC R6.g) in this process: its issues, its runs, what was started and what was written.
'use strict';
const { round } = require('../src/node/round.js');
const { issue } = require('./fixtures/acts/github.js');
const deps = require('../src/node/runner/deps.js');
const card = require('../src/card.js');
const plan = require('../src/plan.js');
const defaults = require('../src/settings.js').defaults();

const NOW = Date.parse('2026-12-22T12:00:00Z');
const ago = (min) => new Date(NOW - min * 60000).toISOString();
const claimed = (owner) => ({ body: `Claimed by it.\n\n<!-- flow:claim ${JSON.stringify({ owner })} --` + '>', user: { login: 'github-actions[bot]' }, author_association: 'NONE', created_at: ago(200) });

// `lists`: as GitHub's lists give it, with the open issues alone, and an `api` for the comments of the others.
// A repository: cards [number, labels, { min: changed so long ago, comments }], runs by workflow file.
function hub(cards, { runs = [], sweeps = [], merges = [], settings = {}, api = false, signs = {}, says = null, mute = null, lists = false } = {}) {
  const issues = new Map(cards.map(([n, labels, o = {}]) => [n, issue(n, labels, { comments: (o.comments || []).length, updated_at: ago(o.min == null ? 200 : o.min), ...(o.text ? { body: o.text } : {}) })]));
  const notes = new Map(cards.map(([n, , o = {}]) => [n, o.comments || []]));
  const writes = [];
  const asked = [];
  const it = {};                   // `events`: the label events of its cards; `words`: what the list of all comments gives
  const request = async (method, p, b) => {
    const m = /^issues\/(\d+)(?:\/(\w+))?/.exec(p);
    const s = sweeps.find((x) => p === `actions/runs/${x.id}`);
    if (s) return { ...s, path: '.github/workflows/flow-sweep.yml' };
    if (/workflows\/flow-sweep/.test(p)) return { workflow_runs: sweeps };
    if (/^actions\/runs\//.test(p)) throw Object.assign(new Error('gone'), { status: 404 });
    if (method === 'POST' && m && m[2] === 'comments') notes.get(Number(m[1])).push({ id: 500 + writes.length, body: b.body, user: { login: 'person' }, author_association: 'OWNER', created_at: ago(0) });
    if (method !== 'GET') { writes.push(`${method} ${p}`); const i = m && m[2] === 'labels' && issues.get(Number(m[1])); if (i && method === 'DELETE') i.labels = i.labels.filter((l) => l.name !== decodeURIComponent(p.split('/').pop())); return {}; }
    if (m && m[2] === 'events') return it.events || [];
    return m[2] ? notes.get(Number(m[1])) : issues.get(Number(m[1]));
  };
  const on = new Map(cards.map(([n, , o = {}]) => [n, (o.on || []).map((x) => `o/r#${x}`)]));
  const read = async () => { const all = [...issues.values()].filter((i) => !lists || i.state === 'open').map((i) => card.fromIssue(i, { repo: 'o/r', comments: notes.get(i.number), blockedBy: on.get(i.number) })); return { repo: 'o/r', cards: all, plan: plan.build(all), unread: [], ...(lists ? { api: async (m, p) => { const x = /issues\/(\d+)\/comments/.exec(p); return x ? notes.get(Number(x[1])) : /\/issues\/comments\?/.test(p) ? it.words || [] : /\/issues\?state=all/.test(p) ? [...issues.values()] : []; } } : {}) }; };
  const gh = {
    api: async (m, p) => (/labels=/.test(p) ? [...issues.values()].filter((i) => p.includes(encodeURIComponent(i.labels[1] ? i.labels[1].name : 'none'))) : []),
    run: async (id) => [...runs, ...merges].find((x) => String(x.id) === String(id)),
    jobs: async (id) => [{ id, name: 'claim', status: 'completed', conclusion: 'success', steps: [] }],
    annotations: async (id) => { if (mute) throw mute; return signs[id] ? [{ title: signs[id], message: 'x' }] : []; },
    signedIn: async () => api,
    runs: async (f) => (f === 'flow-runner.yml' ? runs : f === 'flow-sweep.yml' ? sweeps : f === 'flow-merge.yml' ? merges : []),
    dispatch: async (w, ref, inputs) => { asked.push([w, inputs || {}]); if (w === 'flow-merge.yml') { merges.unshift({ id: 8000000, status: 'queued', created_at: ago(0) }); return { workflow_run_id: 8000000 }; } if (inputs.ask === 'sign-in' && says) { signs[7000000] = says; runs.push({ id: 7000000, name: `flow-runner #${inputs.card} sign-in dry run`, status: 'completed', conclusion: 'success', created_at: ago(0) }); return { workflow_run_id: 7000000 }; } return { workflow_run_id: 7000007 }; },
  };
  let state = {};
  const store = { get: () => state, set: (s) => { state = JSON.parse(JSON.stringify(s)); } };
  const d = deps.make({ request, env: {}, mods: { ...deps.modules(), source: { cardsFor: read } } });
  const go = (o = {}) => round({ repo: 'o/r', deps: d, gh, store, me: 'session_boss', settings: { ...defaults, merge: 'off', design_look: 'off', ...settings }, now: () => NOW, ...o });
  return Object.assign(it, { go, gh, asked, writes, issues, notes });
}

module.exports = { NOW, ago, claimed, hub };

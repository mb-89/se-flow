// A GitHub that answers from recorded answers (the shapes GitHub's REST API gives, trimmed to the fields the acts
// read). It keeps every call, so a test sees each write. Never the network.
'use strict';
const fs = require('fs');
const path = require('path');

const body = fs.readFileSync(path.join(__dirname, 'card.md'), 'utf8');
// As a build hands it in: a hand-in with a measured time is refused (SPEC R4.h). The file keeps its times, for SE recorded the hashes of its text.
const handedIn = body.replace('Work 41 min, overhead 12 min, lost 9 min: a merge', 'Lost: a merge');

// A recorded issue: GET /repos/o/r/issues/<n>.
function issue(number, labels, over = {}) {
  return Object.assign({
    id: 9000 + number, node_id: 'I_kw' + number, number, title: 'ER1.4 Error IDs for notes and the log', state: 'open',
    labels: ['se:package', ...labels].filter(Boolean).map((name, i) => ({ id: 100 + i, name, color: 'ededed' })), body, user: { login: 'person' },
    author_association: 'OWNER', created_at: '2026-12-20T10:00:00Z', updated_at: '2026-12-21T08:00:00Z',
  }, over);
}

// answers: { 'GET issues/12': answer | (body) => answer | { status } }. A write that has no answer gets {}.
function fake(answers = {}) {
  const calls = [];
  async function request(method, p, b) {
    calls.push({ method, path: p, body: b });
    const key = `${method} ${p}`;
    let a = answers[key];
    if (typeof a === 'function') a = a(b);
    if (a && a.status) {
      const e = new Error(`GitHub refused ${key} with ${a.status}`);
      e.status = a.status;
      throw e;
    }
    if (a === undefined) {
      if (method === 'GET' && /comments|dependencies\/blocked_by/.test(p)) return [];
      // No file was moved, unless the test says so.
      if (method === 'GET' && /^commits\?sha=[^&]*&path=/.test(p)) return [];
      if (method === 'GET' && /^issues\?state=open&labels=/.test(p)) return [];
      if (method === 'GET') { const e = new Error(`no recorded answer for ${key}`); e.status = 404; throw e; }
      return {};
    }
    return JSON.parse(JSON.stringify(a));
  }
  const writes = () => calls.filter((c) => c.method !== 'GET');
  return { request, calls, writes, repo: { owner: 'o', name: 'r', full: 'o/r' } };
}

module.exports = { fake, issue, body, handedIn };

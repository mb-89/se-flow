// The record of a made-up session, row by row, in the form of Claude Code (seen in 2.1.358): what a person typed, what waited for them in
// the queue, the agent, a tool. `more` changes the fields of a row.
'use strict';
const SESSION = '11111111-2222-4333-8444-555555555555';

function session(id = SESSION) {
  const rows = [];
  let n = 0;
  const row = (r, more = {}) => { n += 1; rows.push({ sessionId: id, isSidechain: false, uuid: `u${n}`, timestamp: new Date(Date.UTC(2026, 11, 27, 14, 0, n)).toISOString(), ...r, ...more }); return s; };
  const s = {
    rows,
    person: (content, more) => row({ type: 'user', message: { role: 'user', content }, origin: { kind: 'human' }, turnOrigin: 'human', promptSource: 'sdk' }, more),
    queued: (prompt, more = {}) => row({ type: 'attachment', attachment: { type: 'queued_command', prompt, commandMode: 'prompt', origin: { kind: 'human' }, humanTurn: true, ...more } }),
    queue: (operation, content) => row({ type: 'queue-operation', operation, ...(content ? { content } : {}) }),
    agent: (x, { id: m = `m${n}` } = {}) => row({ type: 'assistant', message: { id: m, role: 'assistant', content: typeof x === 'string' ? [{ type: 'text', text: x }] : x } }),
    tool: (x) => row({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't', content: [{ type: 'text', text: typeof x === 'string' ? x : JSON.stringify(x) }] }] } }),
  };
  return s;
}

module.exports = { session, SESSION };

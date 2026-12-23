// The count of the calls to GitHub of one door (SPEC R3.g): the page, the commands, the server of an agent, a job. Each keeps the totals
// of each minute of the last hour, and no list of calls. Shared: no node built-ins.
//
//   add(minutes, call, now)  the minutes with one more call { conditional, unchanged }; those older than an hour go
//   sum(minutes, now)        { asked, conditional, unchanged } of the last hour. unchanged: the 304, which cost nothing
//   rateOf(get)              what an answer says of its hour: { of: 'core' or 'graphql', used, left, reset (ms) }, or null. get(header)
//
// A minute is { at (ms), asked, conditional, unchanged }.
'use strict';
const HOUR = 3600000;
const MINUTE = 60000;
const FIELDS = ['asked', 'conditional', 'unchanged'];
const plus = (a, b) => ({ ...a, ...Object.fromEntries(FIELDS.map((f) => [f, (a[f] || 0) + (b[f] || 0)])) });
const recent = (minutes, now) => minutes.filter((m) => m.at > now - HOUR && m.at <= now);

function add(minutes, { conditional = false, unchanged = false } = {}, now = Date.now()) {
  const at = now - (now % MINUTE);
  const kept = recent(minutes, now);
  const last = kept.find((m) => m.at === at);
  const one = plus(last || { at }, { asked: 1, conditional: Number(conditional), unchanged: Number(unchanged) });
  return kept.filter((m) => m !== last).concat(one);
}

const sum = (minutes, now = Date.now()) => recent(minutes, now).reduce((a, m) => { const { at, ...t } = plus(a, m); return t; }, plus({}, {}));

function rateOf(get) {
  const [used, left, reset] = ['used', 'remaining', 'reset'].map((k) => { const v = get(`x-ratelimit-${k}`); return v == null || v === '' ? NaN : Number(v); });
  return used >= 0 && reset > 0 ? { of: get('x-ratelimit-resource') || 'core', used, ...(left >= 0 ? { left } : {}), reset: reset * 1000 } : null;
}

module.exports = { add, sum, rateOf, plus, HOUR };

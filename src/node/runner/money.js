// What the runs cost (SPEC R7.i): each run and each sweep says its cost on the card (verdict.js costLine, sweep.js), so the
// comments of the last 24 hours hold the sum, and no state is kept anywhere. A run that died says none, and counts none.
const def = require('../../definition.js');

const DAY = 24 * 3600000;
// The last one of a comment: the words of the agent stand before the tool's own.
const COST = /Cost: \$(\d+(?:\.\d+)?) of API credits/g;
// How the comment starts that says the day is full.
const FULL = 'Nothing starts by itself now';

const usd = (x) => `$${x.toFixed(2)}`;
const clock = (t) => `${new Date(t).toISOString().slice(0, 16).replace('T', ' ')} UTC`;

// The last 24 hours: { spent, left, opens, told }. `opens`: when enough of it is a day old, or null. `told`: whether the
// tool has said so on a card since.
async function day(api, repo, limit, now) {
  if (!limit) return { spent: 0, left: Infinity, opens: null, told: false };
  const from = now - DAY;
  const mine = [];
  for (let page = 1; ; page += 1) {
    const got = (await api('GET', `repos/${repo}/issues/comments?since=${new Date(from).toISOString().slice(0, 19)}Z&per_page=100&page=${page}`)) || [];
    mine.push(...got.filter((c) => def.github.bots.includes((c.user || {}).login) && Date.parse(c.created_at) > from));
    if (got.length < 100) break;
  }
  const costs = mine.map((c) => ({ at: Date.parse(c.created_at), usd: Number(([...String(c.body || '').matchAll(COST)].pop() || [])[1] || 0) })).filter((c) => c.usd > 0).sort((a, b) => a.at - b.at);
  const spent = costs.reduce((s, c) => s + c.usd, 0);
  let rest = spent;
  const opens = spent < limit ? null : (costs.find((c) => { rest -= c.usd; return rest < limit; }) || costs[costs.length - 1]).at + DAY;
  return { spent, left: limit - spent, opens, told: mine.some((c) => String(c.body || '').startsWith(FULL)) };
}

const words = (d, limit) => `${FULL}: the runs of the last 24 hours cost ${usd(d.spent)}, and the ceiling is ${usd(limit)} (day_budget_usd). It goes on by itself at ${clock(d.opens)}. To go on sooner, raise day_budget_usd in the project's settings.`;

// Says it once in 24 hours, on the first card that would have started: GitHub tells the person.
async function tell(api, repo, starts, d, text) {
  if (d.told) return;
  const n = starts[0].inputs.card || String(starts[0].inputs.cards).split(' ')[0];
  await api('POST', `repos/${repo}/issues/${n}/comments`, { body: text });
}

module.exports = { day, words, tell, usd, FULL };

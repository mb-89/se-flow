// What the runs cost (SPEC R7.i): each run and each sweep says its cost on the card (verdict.js costLine, sweep.js), so the
// comments of the last 24 hours hold the sum, and no state is kept anywhere. A run that died says none, and counts none.
const def = require('../../definition.js');

const DAY = 24 * 3600000;
// The last one of a comment: the words of the agent stand before the tool's own.
const COST = /Cost: \$(\d+(?:\.\d+)?) of API credits/g;

// What a comment says that it cost, or null.
const costOf = (c) => { const m = [...String(c.body || '').matchAll(COST)].pop(); return m ? Number(m[1]) : null; };
const usd = (x) => `$${x.toFixed(2)}`;
const clock = (t) => `${new Date(t).toISOString().slice(0, 16).replace('T', ' ')} UTC`;

// The last 24 hours: { spent, left, opens }. `opens`: when enough of it is a day old, or null.
async function day(api, repo, limit, now) {
  if (!limit) return { spent: 0, left: Infinity, opens: null };
  const from = now - DAY;
  const mine = [];
  // From the full hour on, so that the next round asks the same question, and GitHub answers for nothing where no comment is new.
  const since = new Date(from - (from % 3600000)).toISOString().slice(0, 19);
  for (let page = 1; ; page += 1) {
    const got = (await api('GET', `repos/${repo}/issues/comments?since=${since}Z&per_page=100&page=${page}`)) || [];
    mine.push(...got.filter((c) => def.github.bots.includes((c.user || {}).login) && Date.parse(c.created_at) > from));
    if (got.length < 100) break;
  }
  const costs = mine.map((c) => ({ at: Date.parse(c.created_at), usd: costOf(c) || 0 })).filter((c) => c.usd > 0).sort((a, b) => a.at - b.at);
  const spent = costs.reduce((s, c) => s + c.usd, 0);
  let rest = spent;
  const opens = spent < limit ? null : (costs.find((c) => { rest -= c.usd; return rest < limit; }) || costs[costs.length - 1]).at + DAY;
  return { spent, left: limit - spent, opens };
}

const words = (d, limit) => `the runs of the last 24 hours cost ${usd(d.spent)}, and the ceiling is ${usd(limit)} (day_budget_usd); it opens again at ${clock(d.opens)}`;

module.exports = { day, words, usd, costOf };

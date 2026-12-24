// `release <card>`: ends a claim by hand (SPEC R3.f), where the tool cannot ask its owner: a worker session that stops
// gives its own claim up; the integrator, who can look at a session, ends the claim of one that has ended. The caller
// names the owner it looked at, so a new claim by somebody else stays.
const act = require('../node/act.js');
const { CARD } = require('../node/cli-args.js');
const { real } = require('../node/runner/deps.js');
const { repoOf } = require('../node/github-write.js');

module.exports = {
  name: 'release',
  tool: {
    writes: 'a comment that ends the claim, and the card\'s labels',
    input: { card: CARD, owner: { type: 'string', description: 'The owner of the claim you looked at, as end_dead_claims names it; without it your own session.' }, why: { type: 'string', description: 'Why the claim ends, in one sentence.' }, asks: { type: 'string', description: 'Only for your own build that a word of the person must decide: the question in one sentence, then what you propose. The issue goes back to them with it. A fault of a tool or a platform is no question: say it in why.' } },
    needs: ['card'],
    args: (i) => [i.card, ...['owner', 'why', 'asks'].filter((k) => i[k]).map((k) => `--${k}=${i[k]}`)],
  },
  async run(args, deps = real()) {
    const a = act.parse(args, { owner: 'owner', why: 'text', asks: 'text', repo: 'owner/name', 'dry-run': true, json: true });
    const n = act.numberOf(a._[0]);
    const repo = repoOf(a.repo).full;
    const own = act.ownerHere();
    const named = a.owner || own || 'none';
    const c = await deps.claimOf(repo, n);
    const owner = c.owner || 'none';
    if (!c.held) throw new Error(`#${n} is claimed by nobody; expected a claimed card; remedy: node flow.html moves ${n} says where it stands`);
    if (named !== owner) throw new Error(`#${n} is held by ${owner}, not by ${named}; expected the owner that has ended; remedy: look whether ${owner} has ended, then release ${n} --owner ${owner}`);
    const e = owner === own ? { ended: true } : await deps.ended(repo, owner, { card: n });
    if (e.ended === false) throw new Error(`#${n} is held by ${owner}, and ${e.why}; expected an owner that has ended; remedy: wait for it, or cancel the run`);
    if (a.asks !== undefined) {
      if (owner !== own) throw new Error(`#${n} is held by ${owner}, and only its worker asks; expected your own build; remedy: release it with --why`);
      act.mayGoOut(a.asks);
      const got = await act.run(n, 'ask', { role: act.roleOf(a), text: a.asks, dry: a['dry-run'] }, { repoName: a.repo });
      return act.report(got, a.json, 'Asked the person');
    }
    const why = a.why || (owner === own ? 'its owner gave it up' : 'its owner has ended');
    const out = { number: n, owner, why, dry: !!a['dry-run'] };
    if (!out.dry) Object.assign(out, await deps.release(repo, n, { owner: c.owner, note: `Released: ${why} (${owner}). The card is back in its queue.` }));
    if (out.to === null) throw new Error(`#${n} is held by ${owner} no more, and nothing was written; expected the claim that was looked at; remedy: node flow.html moves ${n} says where it stands`);
    console.log(a.json ? JSON.stringify(out, null, 2) : out.dry ? `#${n} would be released from ${owner}; nothing written (--dry-run).` : `Released: #${n} is ${out.to}.`);
    return 0;
  },
};

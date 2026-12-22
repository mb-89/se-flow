// The merge of the blessed outputs, with no integrator (SPEC R5.c, R5.k): the job of the workflow flow-merge. One look
// takes the cards whose output has its yes, one after the other, until none is left:
//   1. the merge of the blessed commit with the newest base is made here, by git, and goes up as the branch flow-merge/<n>;
//   2. the check (runner_check) runs on exactly that commit;
//   3. green: the base moves to that commit. GitHub takes such a push only while the base is where the merge began, so
//      nothing untested gets in between; where the base has moved, it starts again at 1. Then the card closes;
//   4. a yes with changes goes back for the changes. A conflict or a red check: the card goes back for rework with the reason, at most TRIES times; then it waits for
//      the person (src/merge.js).
// The job runs no code of the project and no agent: it reads commits as data. What GitHub does not answer changes nothing,
// and the next look tries again.
const def = require('../../definition.js');
const acts = require('../../acts.js');
const merge = require('../../merge.js');
const answers = require('../../answers.js');
const bless = require('../../template/bless.js');
const { fromIssue } = require('../../card.js');
const { again } = require('../door.js');
const { git, withToken, BOT, BOT_EMAIL } = require('./git.js');

const state = (id) => def.states.find((s) => s.id === id);
const DONE = state('done').labels;
const WAITS = state('wait-output').labels;
// The branch a merge is checked on. It goes with the look.
const TRIAL = 'flow-merge/';
// How often one card starts again because the base moved, before the next look takes it.
const MOVES = 5;
const POLL_S = 20;
const CHECK_MIN = 120;
// A look takes no new card after this long: GitHub ends a job after six hours.
const LOOK_MIN = 200;

const plain = (x) => String(x).replace(/[^\w./:'() -]+/g, '?').slice(0, 300);
const short = (sha) => sha.slice(0, 7);
const isTrivial = (i) => /^implementation_trivial:\s*["']?true\b/im.test(i.body || '');
const labels = (i) => (i.labels || []).map((l) => l.name || l);

// The open cards that may have a merge coming, oldest change first: those with the yes, and trivial ones that wait.
async function candidates(gh, repo) {
  const lists = await Promise.all([...DONE, ...WAITS].map((l) => gh.api('GET', `repos/${repo}/issues?state=open&labels=${encodeURIComponent(`${def.github.card},${l}`)}&per_page=100`)));
  const by = new Map(lists.flat().filter((i) => i && !i.pull_request).map((i) => [i.number, i]));
  return [...by.values()].filter((i) => labels(i).some((l) => DONE.includes(l)) || isTrivial(i));
}

// ---------- git ----------

function repository(ctx) {
  const env = withToken(ctx.token);
  const target = `https://github.com/${ctx.repo}.git`;
  const run = (args, more = {}) => git(args, { cwd: ctx.tree, ...more });
  // A call to GitHub; what GitHub refuses is an answer, anything else the platform's fault.
  const remote = (args) => again(async () => {
    try { return run(args, { env }); } catch (e) { throw /rejected/.test(e.message) ? e : Object.assign(e, { fault: 'platform', passing: true }); }
  }, { wait: ctx.wait });
  const at = (ref) => { try { return run(['rev-parse', '-q', '--verify', `${ref}^{commit}`]); } catch (e) { if (e.fault) throw e; return ''; } };
  return {
    fetch: () => remote(['fetch', '-q', '--prune', '--no-tags', target, '+refs/heads/*:refs/remotes/origin/*']),
    tip: (branch) => at(`refs/remotes/origin/${branch}`),
    holds: (commit, inside) => { try { run(['merge-base', '--is-ancestor', inside, commit]); return true; } catch (e) { if (e.fault) throw e; return false; } },
    // The merge of `head` into `base`: { commit } or { conflicts: [files] }.
    merge: (base, head, message) => {
      let tree;
      try { tree = run(['merge-tree', '--write-tree', '--name-only', '--no-messages', base, head]); } catch (e) {
        if (e.status !== 1) throw e;
        return { conflicts: [...new Set(e.out.split('\n').slice(1).filter(Boolean))] };
      }
      return { commit: run(['-c', `user.name=${BOT}`, '-c', `user.email=${BOT_EMAIL}`, 'commit-tree', tree, '-p', base, '-p', head, '-m', message]) };
    },
    push: (commit, branch, { force = false } = {}) => remote(['-c', 'core.hooksPath=/dev/null', 'push', '-q', ...(force ? ['--force'] : []), target, `${commit}:refs/heads/${branch}`]),
    drop: (branch) => remote(['push', '-q', target, `:refs/heads/${branch}`]).catch(() => {}),
  };
}

// ---------- the check ----------

// Runs the check on a branch, and waits for it: { green, url, failed }. `green` null: GitHub gave no verdict.
async function check(ctx, branch, commit) {
  const { gh, settings } = ctx;
  const answer = await gh.dispatch(settings.runner_check, branch, {});
  let id = answer && answer.workflow_run_id;
  const until = ctx.now() + CHECK_MIN * 60000;
  for (;;) {
    let r = null;
    try {
      r = id ? await gh.run(id) : (await gh.runs(settings.runner_check, 50)).find((x) => x.head_sha === commit) || null;
    } catch (e) { if (!e.passing) throw e; }
    if (r) id = r.id;
    if (r && r.status === 'completed') {
      const green = r.conclusion === 'success' ? true : r.conclusion === 'failure' ? false : null;
      const failed = green === false ? (await gh.jobs(r.id)).filter((j) => j.conclusion === 'failure').map((j) => `${j.name}: ${(j.steps || []).filter((s) => s.conclusion === 'failure').map((s) => s.name).join(', ') || 'failed'}`) : [];
      return { green, url: r.html_url || '', failed: failed.map(plain), said: r.conclusion };
    }
    if (ctx.now() >= until) return { green: null, url: (r || {}).html_url || '', failed: [], said: `no end after ${CHECK_MIN} min` };
    await ctx.sleep(POLL_S * 1000);
  }
}

// ---------- one card ----------

const read = async (ctx, n) => fromIssue(await ctx.gh.issue(n), { comments: await ctx.gh.comments(n) });
const act = (ctx, card, name, o) => acts.perform(acts.steps(card, name, o).steps, ctx.request);

// One card: true where something has changed on it.
async function one(ctx, n) {
  const { gh, settings, say } = ctx;
  const base = settings.runner_base;
  const repo = ctx.git;
  let card = await read(ctx, n);
  if (card.state === 'wait-output') {
    const why = settings.merge_trivial === 'on' ? merge.needsPerson(card) || (card.marks.parked ? 'it is parked' : '') : 'merge_trivial is off';
    if (why) { ctx.quiet(`#${n}: waits for the person, ${why}`); return false; }
    const text = 'It needs no yes of the person: the person blessed its design as trivial, and it went to plan. Send it back or write on it to stop it.';
    if (ctx.dryRun) { say(`#${n}: a real look would pass it, for it is trivial and went to plan.`); return false; }
    await act(ctx, card, 'pass', { text });
    say(`#${n}: passed, for it is trivial and went to plan.`);
    card = await read(ctx, n);
  }
  if (!card.open || card.state !== 'done') return false;

  const branch = acts.branchOf(card);
  const waits = async (text, o = {}) => {
    say(`#${n}: waits for the person. ${text}`);
    if (!ctx.dryRun) await act(ctx, card, 'merge waits', { text, ...o });
    return true;
  };
  const yes = answers.newest(card.comments);
  if (!yes || yes.integrator) return waits('Bless its output if it is good: nobody but an integrator has said yes to it, and the tool merges by your yes.');
  if (yes.tab !== 'output' || !bless.standsFor(card.body, yes)) return waits('Read its output again and bless it: its text has changed since your yes.');

  await repo.fetch();
  const tip = repo.tip(branch);
  const head = merge.blessedHead(card.comments);
  const close = async (text) => {
    say(`#${n}: ${text}`);
    if (!ctx.dryRun) await act(ctx, card, 'merge', { text });
    return true;
  };
  const known = tip || (head.length === 40 && repo.holds(repo.tip(base), head) ? head : '');
  if (known && known.startsWith(head) && repo.holds(repo.tip(base), known)) return close(`Its work is in \`${base}\` already (\`${short(known)}\`).`);
  if (!tip) return waits(`There is no branch ${branch} to merge: close the card if its work is in ${base}, or send it back.`);
  if (!head) return waits('Bless it once more: its hand-in did not say which commits it is, so the tool does not know what you said yes to.', { detail: `The branch \`${branch}\` is at \`${short(tip)}\`.`, head: tip });
  if (!tip.startsWith(head)) return waits('Look at its branch and bless it once more: commits came to it after the hand-in you blessed.', { detail: `You blessed \`${short(head)}\`, and the branch \`${branch}\` is at \`${short(tip)}\`: https://github.com/${ctx.repo}/compare/${head}...${tip}`, head: tip });
  if (yes.act === 'bless-with-changes') {
    say(`#${n}: blessed with changes; back for them.`);
    if (!ctx.dryRun) await act(ctx, card, 'merge fails', { text: `The person blessed this output with changes. Make them, and hand it in again:\n\n${yes.text.split('\n').map((l) => `> ${l}`).join('\n')}` });
    return true;
  }
  if (!settings.runner_check) return waits('Merge its pull request yourself: the project names no check (the setting runner_check), and the tool merges nothing unchecked.', { head: tip });

  // A merge that did not go: rework while one is left, else the person.
  const failed = async (what, detail) => {
    if (merge.tries(card.comments) >= merge.TRIES) return waits(`The tool had it reworked ${merge.TRIES} times, and it still ${what}. Send it back with a word on how to go on, or bless it to let the tool try once more.`, { detail, head: tip });
    say(`#${n}: ${what}; back for rework.`);
    if (!ctx.dryRun) await act(ctx, card, 'merge fails', { text: `The merge into \`${base}\` did not go: it ${what}. Bring the branch up to date with \`${base}\`, keep what the card asks for, and hand it in again.\n\n${detail}` });
    return true;
  };

  const trial = TRIAL + n;
  try {
    for (let i = 0; i < MOVES; i += 1) {
      const from = repo.tip(base);
      if (!from) throw new Error(`the repository has no branch ${base}; expected the integration branch runner_base; remedy: fix runner_base in the project's section`);
      // A title may hold words that would close another issue.
      const m = repo.merge(from, tip, `Merge ${branch}: ${card.title.replace(/#|GH-|\/issues\//gi, ' ')}\n\nThe output of the card ${n}, blessed ${yes.by === 'tool' ? 'by nobody: it is trivial and went to plan' : 'by the person'}. The check ran on this commit.`);
      if (m.conflicts) return await failed(`conflicts with ${base}`, `In conflict: ${m.conflicts.slice(0, 20).map((f) => `\`${plain(f)}\``).join(', ')}. \`${base}\` was at \`${short(from)}\`.`);
      if (ctx.dryRun) { say(`#${n}: a real look would check the merge with ${base} and merge it.`); return false; }
      let c;
      try {
        await repo.push(m.commit, trial, { force: true });
        c = await check(ctx, trial, m.commit);
      } catch (e) {
        if (e.fault && ![403, 404].includes(e.status)) throw e;
        return await waits('Merge its pull request yourself: GitHub does not let the tool check the merge.', { detail: `GitHub says: ${plain(e.message)}. The check is \`${settings.runner_check}\`; \`node flow.html setup\` says what it needs.`, head: tip });
      }
      if (c.green === null) { say(`#${n}: the check gave no verdict (${c.said}) ${c.url}; a later look tries again.`); return false; }
      if (!c.green) return await failed('fails its check', `The check on the merge with \`${base}\` at \`${short(from)}\` is red: ${c.url}\n\n${c.failed.map((f) => `- ${f}`).join('\n')}`);
      await repo.fetch();
      if (repo.tip(base) !== from) { say(`#${n}: ${base} moved while the check ran; again with the newest.`); continue; }
      // The person may have written, or the branch moved, while the check ran.
      const now = await read(ctx, n);
      if (!now.open || now.state !== 'done' || (answers.newest(now.comments) || {}).c.id !== yes.c.id || repo.tip(branch) !== tip) { say(`#${n}: it has changed while the check ran; left as it is.`); return false; }
      try { await repo.push(m.commit, base); } catch (e) {
        if (e.fault) throw e;
        await repo.fetch();
        if (repo.tip(base) !== from) { say(`#${n}: ${base} moved at the last moment; again with the newest.`); continue; }
        return await waits(`Merge its pull request yourself: GitHub does not let the tool write on ${base}.`, { detail: `The check is green on the merge: ${c.url}\n\nGitHub says: ${plain(e.message)}`, head: tip });
      }
      await close(`Merged into \`${base}\` as \`${short(m.commit)}\`. The check was green on this commit: ${c.url}`);
      for (const wf of String(settings.after_merge || '').split(/[\s,]+/).filter(Boolean)) {
        await gh.dispatch(wf, base).catch((e) => say(`${wf} did not start after the merge (${e.message.split(';')[0]}).`));
      }
      return true;
    }
    say(`#${n}: ${base} moved ${MOVES} times while the check ran; the next look tries again.`);
    return false;
  } finally {
    if (!ctx.dryRun) await repo.drop(trial);
  }
}

// ---------- the look ----------

// ctx: { repo, tree, token, gh, settings, request, say, dryRun, wait, sleep, now }. Answers { changed, failed }.
async function look(o) {
  const ctx = { now: () => Date.now(), sleep: (ms) => new Promise((r) => { setTimeout(r, ms); }), quiet: () => {}, ...o };
  ctx.git = repository(ctx);
  const out = { changed: 0, failed: 0 };
  if (ctx.settings.merge !== 'on') { ctx.say('The setting merge is off: the tool merges nothing.'); return out; }
  const began = ctx.now();
  const seen = new Set();
  for (;;) {
    const all = (await candidates(ctx.gh, ctx.repo)).filter((i) => !seen.has(i.number));
    const free = all.filter((i) => !((i.issue_dependencies_summary || {}).blocked_by > 0));
    if (!free.length) {
      for (const i of all) ctx.say(`#${i.number}: waits until what it depends on is merged.`);
      if (!seen.size && !all.length) ctx.say('No blessed output waits for its merge.');
      return out;
    }
    if (ctx.now() - began > LOOK_MIN * 60000) { ctx.say(`${free.length} more wait for the next look.`); return out; }
    const urgent = (i) => labels(i).includes(def.marks.urgent.label);
    const next = free.sort((a, b) => urgent(b) - urgent(a) || String(a.updated_at).localeCompare(String(b.updated_at)) || a.number - b.number)[0].number;
    seen.add(next);
    try { if (await one(ctx, next)) out.changed += 1; } catch (e) {
      out.failed += 1;
      ctx.say(`#${next}: left as it is, ${e.message}`);
    }
  }
}

module.exports = { look, candidates, TRIAL };

// The cleanup of branches (SPEC R4.b): which branch may go, and the deletion. The command `branches` looks; the job of the workflow
// flow-branches, which it starts, looks again and deletes, for a cloud session may not.
//
//   look(ctx, names)       the verdict of each branch, or of the named ones: { base, main, branches: [{ branch, commit, goes, tag, why }] }
//   remove(ctx, looked)    deletes what goes: { .., done: 'gone' | 'stays', refused } on each branch
//   back(ctx, name, commit) a branch comes back from its tag
//   inputs(list)           the inputs of the starts that a list needs
//   lines(looked)          a look or a deletion in words
//
// ctx: { tree, repo, token?, wait?, request, settings }. The name of a branch is text that anybody with write access chooses: no shell sees
// one, git gets it only inside a whole ref, and a report shows it as code.
'use strict';
const def = require('../definition.js');
const acts = require('../acts.js');
const engine = require('../engine.js');
const { again } = require('./door.js');
const { paged } = require('./github.js');
const { repository } = require('./repository.js');
const { git, withToken } = require('./runner/git.js');

// The tag that keeps the commits of a deleted branch.
const TAG = 'archive/';
// GitHub's page "Workflow syntax": "The maximum payload for `inputs` is 65,535 characters." It names no limit for one input.
const MOST = 65535;
// The refs of one push.
const BATCH = 100;
// A branch with a newer commit may be of a session that has just begun.
const NEW_H = 24;

const short = (commit) => commit.slice(0, 12);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const visible = (text) => String(text).replace(/\p{C}/gu, '?');
// A name as code of Markdown: a longer fence than any in it.
function code(name) {
  const text = visible(name);
  const fence = '`'.repeat(Math.max(0, ...(text.match(/`+/g) || []).map((x) => x.length)) + 1);
  return fence.length > 1 ? `${fence} ${text} ${fence}` : `${fence}${text}${fence}`;
}

// ---------- the list ----------

// Names with white space between them, each alone or with the commit it was seen at: <name>:<commit>. Git allows no colon in a name.
const entries = (list) => String(list || '').split(/\s+/).filter(Boolean).map((text) => {
  const [branch, seen, more] = text.split(':');
  return { branch, seen: seen || '', bad: !branch || more !== undefined || (seen !== undefined && !/^[0-9a-f]{40,64}$/.test(seen)) };
});

function inputs(list) {
  const of = (part) => ({ branches: part.join(' '), delete: 'true' });
  // The bytes, which are never fewer than the characters.
  const size = (x) => Buffer.byteLength(JSON.stringify(x));
  const out = [];
  let part = [], used = size(of([]));
  for (const x of list) {
    const more = size(x) - 1; // without its quotes, and with a space
    if (part.length && used + more > MOST) { out.push(of(part)); part = []; used = size(of([])); }
    part.push(x);
    used += more;
  }
  return part.length ? [...out, of(part)] : out;
}

// ---------- the look ----------

const envOf = (ctx) => (ctx.token ? withToken(ctx.token) : process.env);
const targetOf = (ctx) => (ctx.token ? `https://github.com/${ctx.repo}.git` : 'origin');
const local = (ctx, args) => git(args, { cwd: ctx.tree });
const asks = (ctx, args) => again(async () => {
  try { return git(args, { cwd: ctx.tree, env: envOf(ctx) }); } catch (e) { throw Object.assign(e, { fault: 'platform', passing: true }); }
}, { wait: ctx.wait });

// The refs that GitHub has now below `from`: the name without `from` -> the commit, also of a tag with a text of its own.
async function refsOf(ctx, from) {
  const out = new Map();
  for (const l of (await asks(ctx, ['ls-remote', targetOf(ctx), `${from}*`])).split('\n').filter(Boolean)) {
    const [commit, ref] = l.split('\t');
    if (ref.startsWith(from)) out.set(ref.slice(from.length).replace(/\^\{\}$/, ''), commit);
  }
  return out;
}
const tagsOf = (ctx) => refsOf(ctx, `refs/tags/${TAG}`);

// Why a branch stays whatever anybody asks: branch -> a sentence.
async function kept({ request, repo, settings }, main) {
  const [pulls, issues] = await Promise.all([paged(request, 'pulls?state=open'), paged(request, `issues?state=open&labels=${encodeURIComponent(def.github.card)}`)]);
  const out = new Map();
  const ours = (x) => ((x.repo || {}).full_name || '').toLowerCase() === repo.toLowerCase();
  for (const i of issues.filter((x) => !x.pull_request)) {
    const card = acts.cardOf(i);
    out.set(acts.branchOf(card), engine.held(card) ? `its issue #${i.number} is claimed` : `its issue #${i.number} is open, and its work goes on there`);
  }
  for (const p of pulls) out.set(p.base.ref, `the pull request #${p.number} goes into it`);
  for (const p of pulls) if (ours(p.head)) out.set(p.head.ref, `its pull request #${p.number} is open`);
  for (const b of [main, settings.runner_base, settings.provisional_branch]) if (b) out.set(b, 'work goes into it');
  return out;
}

function tagFor(branch, commit, tags) {
  const free = [branch, `${branch}@${short(commit)}`].find((t) => !tags.has(t) || tags.get(t) === commit);
  if (free) tags.set(free, commit);
  return free ? TAG + free : null;
}

async function look(ctx, names = [], now = Date.now()) {
  const base = ctx.settings.runner_base;
  const main = ((await ctx.request('GET', `/repos/${ctx.repo}`)) || {}).default_branch || base;
  // Read before the branches: what is newer than this is no loss, for the deletion holds for the commit that was seen.
  const [tags, stay] = [await tagsOf(ctx), await kept(ctx, main)];
  await repository(ctx).fetch();
  const heads = new Map();
  const list = (more) => local(ctx, ['for-each-ref', '--format=%(objectname)%00%(committerdate:unix)%00%(symref)%00%(refname:lstrip=3)', ...more, 'refs/remotes/origin/']).split('\n').filter(Boolean).map((l) => l.split('\0')).filter(([, , symref]) => !symref);
  for (const [commit, at, , branch] of list([])) heads.set(branch, { commit, at: Number(at) * 1000 });
  const top = heads.get(base);
  if (!top) throw new Error(`${ctx.repo} has no branch ${base}, so nothing says which work is in; expected the branch of the setting runner_base; remedy: correct the setting`);
  const inside = new Set(list([`--merged=${top.commit}`]).map((x) => x[3]));

  const verdict = ({ branch, seen, bad }, named) => {
    const h = heads.get(branch);
    const says = (goes, why, tag = null) => ({ branch, commit: h ? h.commit : null, goes, tag, why });
    if (bad) return says(false, 'it is no name of a branch, alone or with : and a whole commit');
    const was = [...tags.keys()].filter((t) => t === branch || t.startsWith(`${branch}@`));
    if (!h) return says(false, `there is no such branch${was.length ? `; ${was.map((t) => code(TAG + t)).join(' and ')} keeps the work of one` : ''}`);
    if (stay.has(branch)) return says(false, stay.get(branch));
    if (seen && seen !== h.commit) return says(false, `it moved since the look, from ${short(seen)} to ${short(h.commit)}`);
    const own = inside.has(branch) ? 0 : Number(local(ctx, ['rev-list', '--count', `${top.commit}..${h.commit}`]));
    const hours = Math.floor((now - h.at) / 3600000);
    const fresh = hours < NEW_H ? `its newest commit is ${plural(Math.max(0, hours), 'hour')} old: a session may use it` : '';
    const holds = own ? `${plural(own, 'commit')} that ${base} does not have` : `${base} holds its work`;
    if (!named) {
      if (own) return says(false, `${holds}; name it to delete it: a tag then keeps them`);
      if (h.commit === top.commit) return says(false, `it is at the tip of ${base}: a session may have just made it`);
      return says(!fresh, fresh || holds);
    }
    const tag = own ? tagFor(branch, h.commit, tags) : null;
    if (own && !tag) return says(false, `${holds}, and both names for its tag are taken by other work`);
    return says(true, [holds, fresh && `${fresh}, so make sure that none does`].filter(Boolean).join('; '), tag);
  };
  const asked = new Map(names.flatMap(entries).map((x) => [x.branch, x]));
  const branches = asked.size ? [...asked.values()].map((x) => verdict(x, true)) : [...heads.keys()].map((branch) => verdict({ branch }, false));
  return { base, main, branches };
}

// ---------- the deletion ----------

// Pushes one change for each of `items`, in as few pushes as GitHub takes: item -> '' or why not. `of(item)`: { ref, commit, was }, the ref,
// its commit after the push ('' deletes it) and the commit that it must have before ('' where it must not be there yet). Git judges each
// ref by itself; a rule of GitHub may refuse the whole push for one, or for their number, so what was refused goes again in halves.
async function send(ctx, items, of) {
  const said = new Map();
  const push = async (part) => {
    const specs = part.map(of);
    const args = ['-c', 'core.hooksPath=/dev/null', 'push', '--porcelain', ...specs.map((x) => `--force-with-lease=${x.ref}:${x.was}`), targetOf(ctx), ...specs.map((x) => `${x.commit}:${x.ref}`)];
    let out;
    try {
      out = await again(async () => {
        try { git(args, { cwd: ctx.tree, env: envOf(ctx) }); return ''; } catch (e) {
          if (/^!\t/m.test(e.out || '')) return `${e.out}\n${e.message}`;
          throw Object.assign(e, { fault: 'platform', passing: true });
        }
      }, { wait: ctx.wait });
    } catch (e) {
      for (const x of part) said.set(x, `GitHub gave no answer (${visible(e.message).slice(0, 200)})`);
      return;
    }
    const no = new Map(out.split('\n').filter((l) => l.startsWith('!\t')).map((l) => l.split('\t')).map(([, spec, why]) => [spec.slice(spec.indexOf(':') + 1), why]));
    const refused = [];
    part.forEach((x, i) => {
      const why = no.get(specs[i].ref);
      if (why === undefined) said.set(x, '');
      else if (/stale info/.test(why)) said.set(x, 'moved');
      else refused.push([x, why]);
    });
    if (refused.length && part.length > 1) {
      const half = Math.ceil(refused.length / 2);
      for (const some of [refused.slice(0, half), refused.slice(half)]) if (some.length) await push(some.map(([x]) => x));
    } else for (const [x, why] of refused) {
      const more = out.split('\n').filter((l) => /^remote: /.test(l)).map((l) => l.slice(8).trim()).filter(Boolean).join(' ');
      said.set(x, `GitHub refused it: ${visible(`${why}${more ? `: ${more}` : ''}`).slice(0, 300)}`);
    }
  };
  for (let i = 0; i < items.length; i += BATCH) await push(items.slice(i, i + BATCH));
  return said;
}

async function remove(ctx, looked) {
  const going = looked.branches.filter((x) => x.goes);
  const why = new Map();
  if (going.length) {
    // First the tags. A branch goes only when GitHub shows its tag, at its commit.
    const keep = going.filter((x) => x.tag);
    const has = async () => (keep.length ? tagsOf(ctx) : new Map());
    const there = (tags) => (x) => tags.get(x.tag.slice(TAG.length)) === x.commit;
    const before = there(await has());
    const made = await send(ctx, keep.filter((x) => !before(x)), (x) => ({ ref: `refs/tags/${x.tag}`, commit: x.commit, was: '' }));
    const after = there(await has());
    for (const x of keep.filter((y) => !after(y))) why.set(x, `no tag ${x.tag} could be made: ${made.get(x) || 'GitHub does not show it'}`);
    const said = await send(ctx, going.filter((x) => !why.has(x)), (x) => ({ ref: `refs/heads/${x.branch}`, commit: '', was: x.commit }));
    // What is there afterwards counts, whatever a push said: its answer may have been lost.
    const heads = await refsOf(ctx, 'refs/heads/');
    for (const x of going) {
      const now = heads.get(x.branch);
      if (!now) why.delete(x);
      else if (now !== x.commit) why.set(x, `it moved since the look, from ${short(x.commit)} to ${short(now)}`);
      else if (!why.has(x)) why.set(x, said.get(x) || 'GitHub still shows it');
    }
  }
  return { ...looked, branches: looked.branches.map((x) => (!x.goes ? { ...x, done: 'stays' } : why.has(x) ? { ...x, done: 'stays', refused: !/^it moved/.test(why.get(x)), why: why.get(x) } : { ...x, done: 'gone' })) };
}

// ---------- the way back ----------

async function back(ctx, name, commit = '') {
  const tags = await tagsOf(ctx);
  const its = [...tags].filter(([t]) => t === name || (t.startsWith(`${name}@`) && /^[0-9a-f]{12}$/.test(t.slice(name.length + 1))));
  if (!its.length) throw new Error(`there is no tag ${TAG}${visible(name)}; expected the one that keeps the branch; remedy: check the name: git ls-remote --tags origin lists them, below ${TAG}`);
  const fits = its.filter(([, c]) => c.startsWith(commit));
  if (fits.length !== 1) throw new Error(`${visible(name)} was kept ${its.length} times, at ${its.map(([, c]) => short(c)).join(' and ')}${commit ? `, and ${visible(commit)} names ${fits.length ? 'several' : 'none'} of them` : ''}; expected one commit; remedy: say which one with --commit <commit>`);
  const [[tag, at]] = fits;
  await asks(ctx, ['fetch', '-q', '--no-tags', targetOf(ctx), `refs/tags/${TAG}${tag}`]);
  const x = { branch: name, commit: at, tag: TAG + tag };
  const why = (await send(ctx, [x], () => ({ ref: `refs/heads/${name}`, commit: at, was: '' }))).get(x);
  if (why === 'moved') throw new Error(`the branch ${visible(name)} is there already, at another commit; expected none, and the tag stays as it is; remedy: git push origin ${at}:refs/heads/<another name>`);
  if (why) throw new Error(`the branch ${visible(name)} did not come back: ${why}; expected a push that GitHub takes; remedy: do what the cause names, and call it again`);
  return x;
}

// ---------- the words ----------

function lines({ branches }) {
  const part = (title, some, of) => (some.length ? [`${title}: ${some.length}`, ...some.map(of)] : []);
  const goes = (x) => (x.done ? x.done === 'gone' : x.goes);
  // With the commit, a branch with no tag comes back too: git push origin <commit>:refs/heads/<branch>.
  const line = (x) => `${code(x.branch)}${goes(x) ? ` at ${x.commit}` : ''}: ${x.why}${x.goes && x.tag && x.done !== 'stays' ? `; the tag ${code(x.tag)} keeps them` : ''}`;
  const did = branches.some((x) => x.done);
  return [...part(did ? 'Gone' : 'Would go', branches.filter(goes), line), ...part('Stay', branches.filter((x) => !goes(x)), line)];
}

module.exports = { look, remove, back, inputs, entries, lines };

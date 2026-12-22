// How a pull request may go into the base (SPEC R5.o): the methods the repository allows, less what a rule of the branch forbids.
// GitHub tells both to a token that may write; a classic protection only to an administrator. What nobody tells counts as
// allowed: GitHub refuses the merge then, and the merge takes the next way (merge.js).
//   merge   the commits of the branch are in the base's history afterwards
//   squash  one new commit with the same files: the branch's commits are not in the history
//   rebase  new commits, one for each: the same
const ALL = ['merge', 'squash', 'rebase'];
const FIELD = { merge: 'allow_merge_commit', squash: 'allow_squash_merge', rebase: 'allow_rebase_merge' };

// { ways: the methods that may work, in the order the tool tries them, why: what stands in the way of the others }.
async function ways(gh, repo, base) {
  const r = (await gh.api('GET', `repos/${repo}`)) || {};
  const rules = await gh.api('GET', `repos/${repo}/rules/branches/${encodeURIComponent(base)}?per_page=100`).catch((e) => { if (e.passing) throw e; return []; });
  const why = [];
  let left = ALL.filter((w) => r[FIELD[w]] !== false);
  if (left.length < ALL.length) why.push(`the repository allows only ${left.join(' and ') || 'nothing'}`);
  for (const rule of Array.isArray(rules) ? rules : []) {
    if (rule.type === 'required_linear_history') { left = left.filter((w) => w !== 'merge'); why.push(`a rule of ${base} asks for a linear history`); }
    const only = rule.type === 'pull_request' && (rule.parameters || {}).allowed_merge_methods;
    if (only) { left = left.filter((w) => only.includes(w)); why.push(`a rule of ${base} allows only ${only.join(' and ')}`); }
    if (rule.type === 'merge_queue') { left = []; why.push(`${base} has a merge queue, which the tool does not use`); }
  }
  return { ways: left, why: why.join('; ') };
}

// Whether GitHub refused the method, not the merge.
const refusesWay = (e) => e.status === 405 && /merges? (commits? )?(are|is) not allowed|merge method|linear history/i.test(e.message);

module.exports = { ways, refusesWay };

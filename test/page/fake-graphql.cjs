// GitHub's GraphQL for the page's tests, as its documentation has it: a question of a repository's history, or of many objects by aliases.
// git: { commits: [{ sha, date, top: the ID of its folder, parents }], newest first; folder(oid): [{ oid, text or null }], or null; text(oid): a Buffer, or null }
// how: { extra: how many lines lineCount says more for a text that ends with a line end; count(oid, n): another lineCount, or null;
//        part(alias, i): false where this object does not come }
'use strict';
const lines = (text, extra) => { const s = text.toString('utf8'); return !s ? 0 : s.split('\n').length - (s.endsWith('\n') ? 1 - extra : 0); };
function answer(query, git, how = {}) {
  const { extra = 1, count = (oid, n) => n, part = () => true } = how;
  const history = /history\(first:(\d+)(?:,after:"([^"]*)")?\)/.exec(query);
  if (history) {
    if (!git.commits.length) return { data: { repository: { defaultBranchRef: null } } };
    const from = history[2] ? Number(history[2].split(' ')[1]) + 1 : 0, to = Math.min(git.commits.length, from + Number(history[1]));
    return { data: { repository: { defaultBranchRef: { target: { history: { totalCount: git.commits.length, pageInfo: { hasNextPage: to < git.commits.length, endCursor: `${git.commits[0].sha} ${to - 1}` },
      nodes: git.commits.slice(from, to).map((c) => ({ oid: c.sha, committedDate: c.date, tree: { oid: c.top }, parents: { nodes: c.parents.slice(0, 1).map((oid) => ({ oid })) } })) } } } } } };
  }
  const repository = {}, errors = [];
  [...query.matchAll(/(o\d+):object\(oid:"(\w+)"\)\{\.\.\. on (Tree|Blob)/g)].forEach(([, alias, oid, kind], i, all) => {
    repository[alias] = null;
    if (!part(oid, all.length, kind)) { errors.push({ type: 'RESOURCE_LIMITS_EXCEEDED', path: ['repository', alias], message: 'Resource limits for this query exceeded.' }); return; }
    // What `... on Tree` asks of a commit is nothing: an object without a field, and no null.
    if (git.commits.some((c) => c.sha === oid)) { repository[alias] = {}; return; }
    if (kind === 'Tree') { const f = git.folder(oid); repository[alias] = f && { entries: f.map((x) => ({ oid: x.oid, lineCount: x.text == null ? null : count(x.oid, lines(x.text, extra)) })) }; return; }
    const text = git.text(oid);
    repository[alias] = text && { isBinary: text.includes(0), isTruncated: text.length > 512000, text: text.includes(0) ? null : text.slice(0, 512000).toString('utf8') };
  });
  return { data: { repository }, ...(errors.length ? { errors } : {}) };
}
module.exports = { answer };

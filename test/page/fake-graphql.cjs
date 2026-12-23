// GitHub's GraphQL for the page's tests, as its documentation has it: a question of a repository's history, or of many objects by aliases.
// issues: [{ number, created_at, closed_at, state_reason, updated_at, labels: [names] }]
// git: { commits: [{ sha, date, top: the ID of its folder, parents }], newest first; folder(oid): [{ name, oid, text or null }], or null; text(oid): a Buffer, or null; disk: what the repository takes, in kilobytes }
// how: { extra: how many lines lineCount says more for a text that ends with a line end; count(oid, n): another lineCount, or null;
//        part(alias, i): false where this object does not come }
'use strict';
const lines = (text, extra) => { const s = text.toString('utf8'); return !s ? 0 : s.split('\n').length - (s.endsWith('\n') ? 1 - extra : 0); };
const page = (list, args, what, node) => {
  const [, first, after] = /first:(\d+)(?:,after:"([^"]*)")?/.exec(args), from = after ? Number(after.split(' ')[1]) + 1 : 0, to = Math.min(list.length, from + Number(first));
  return { pageInfo: { hasNextPage: to < list.length, endCursor: `${what} ${to - 1}` }, nodes: list.slice(from, to).map(node) };
};
function answer(query, git, how = {}, issues = []) {
  const { extra = 1, count = (oid, n) => n, part = () => true } = how;
  const some = /[^:]issues\((.*?filterBy:\{(?:labels:\["([^"]*)"\]|since:"([^"]*)")\})\)/.exec(query);
  if (some) {
    const list = issues.filter((i) => (some[2] ? i.labels.includes(some[2]) : i.updated_at >= some[3])).sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
    const last = /last:issues\(first:1/.test(query) && { last: { nodes: issues.map((i) => i.updated_at).sort().slice(-1).map((updatedAt) => ({ updatedAt })) } };
    return { data: { repository: { ...(/diskUsage/.test(query) && { diskUsage: git.disk }), ...last, issues: page(list, some[1], 'issues', (i) => ({ number: i.number, createdAt: i.created_at, closedAt: i.closed_at || null, stateReason: i.state_reason ? i.state_reason.toUpperCase() : null, ...(/labels\(/.test(query) && { labels: { nodes: i.labels.map((name) => ({ name })) } }) })) } } };
  }
  const history = /history\(([^)]*)\)/.exec(query);
  if (history) {
    if (!git.commits.length) return { data: { repository: { defaultBranchRef: null } } };
    return { data: { repository: { defaultBranchRef: { name: how.main || 'main', target: { history: page(git.commits, history[1], git.commits[0].sha, (c) => ({ oid: c.sha, committedDate: c.date, parents: { nodes: c.parents.slice(0, 1).map((oid) => ({ oid })) } })) } } } } };
  }
  const repository = {}, errors = [];
  [...query.matchAll(/(o\d+):object\(oid:"(\w+)"\)\{\.\.\. on (Commit|Tree|Blob)/g)].forEach(([, alias, oid, kind], i, all) => {
    repository[alias] = null;
    if (!part(oid, all.length, kind)) { errors.push({ type: 'RESOURCE_LIMITS_EXCEEDED', path: ['repository', alias], message: 'Resource limits for this query exceeded.' }); return; }
    // What a fragment asks of an object of another kind is nothing: an object without a field, and no null.
    const commit = git.commits.find((c) => c.sha === oid);
    const tree = (id) => { const f = git.folder(id); return f && { oid: id, entries: f.map((x) => ({ name: x.name, type: x.text == null ? 'tree' : 'blob', oid: x.oid, lineCount: x.text == null ? null : count(x.oid, lines(x.text, extra)) })) }; };
    if (!!commit !== (kind === 'Commit')) { repository[alias] = {}; return; }
    if (commit) { repository[alias] = { tree: tree(commit.top) }; return; }
    if (kind === 'Tree') { repository[alias] = tree(oid); return; }
    const text = git.text(oid);
    repository[alias] = text && { isBinary: text.includes(0), isTruncated: text.length > 512000, text: text.includes(0) ? null : text.slice(0, 512000).toString('utf8') };
  });
  return { data: { repository }, ...(errors.length ? { errors } : {}) };
}
module.exports = { answer };

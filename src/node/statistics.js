// Counts the lines of code and the tests of a project for each day, from its clone, with the count of the page (src/statistics.js), and
// writes them as one file on a branch of its own (SPEC R5.e). It touches no other branch, no file of the checkout and no index.
//
// The file is the memory: only the days after its last commit are counted. A clone that ends too early gets its history first; where it
// cannot, nothing is written, so the file never loses a row. A history that was written anew, or a new way to count, is counted from the start.
'use strict';
const N = require('../statistics.js');
const { git, BOT, BOT_EMAIL } = require('./runner/git.js');

// The file, or null where it is of an older way to count, or broken: then it is counted anew.
function fileOf(text) {
  try { return N.read(text); } catch (e) {
    if (e.newer) throw refuse(e.message, 'a tool as new as that', 'renew the tool of this project (node flow.html setup --write)');
    return null;
  }
}

const refuse = (cause, expected, remedy) => new Error(`${cause}; expected ${expected}; remedy: ${remedy}`);

function update(dir, base) {
  const run = (...args) => git(args, { cwd: dir });
  const above = N.BRANCH.split('/')[0];
  const heads = new Map(run('ls-remote', '--heads', 'origin', `refs/heads/${base}`, `refs/heads/${N.BRANCH}`, `refs/heads/${above}`).split('\n').filter(Boolean).map((l) => l.split('\t').reverse()));
  const head = heads.get(`refs/heads/${base}`), tip = heads.get(`refs/heads/${N.BRANCH}`);
  if (!head) throw refuse(`origin has no branch ${base}`, 'the integration branch of the project', 'set runner_base');
  if (heads.has(`refs/heads/${above}`)) throw refuse(`origin has a branch ${above}, and Git takes no ${N.BRANCH} beside it`, 'no branch of that name', `give the branch ${above} another name`);
  run('fetch', '-q', '--no-tags', 'origin', head);
  if (tip) run('fetch', '-q', '--no-tags', 'origin', tip);
  const was = tip ? fileOf(run('show', `${tip}:${N.FILE}`)) : null;
  // The main branch, newest first, back to the last counted commit or to the first one of all.
  const wayBack = () => {
    const all = run('-c', 'log.showSignature=false', 'log', '--first-parent', '--format=%H %cI', head).split('\n').map((l) => { const [sha, date] = l.split(' '); return { sha, date }; });
    const at = was ? all.findIndex((c) => c.sha === was.last) : -1;
    return { met: at >= 0, way: at >= 0 ? all.slice(0, at) : all };
  };
  let { met, way } = wayBack();
  if (!met && run('rev-parse', '--is-shallow-repository') === 'true') {
    try { run('fetch', '-q', '--no-tags', '--unshallow', 'origin', head); } catch (e) {
      if (/shallow\.lock/.test(e.message)) throw refuse('another command works in this clone', 'one at a time', 'let it end; the next run counts');
      throw refuse(`this clone ends before the first day to count, and its history does not come (${e.message})`, 'the whole history of the main branch', 'run it in a full clone; the file stays as it is');
    }
    ({ met, way } = wayBack());
  }
  const days = N.daysOf(way, met ? was.points[was.points.length - 1].day : undefined);
  if (!days.length) return { days: [], points: was.points, wrote: false };
  let files = met ? was.files : {};
  let from = met ? was.last : git(['hash-object', '-t', 'tree', '--stdin'], { cwd: dir, input: '' });
  const points = days.map((d) => {
    // The settings of the person's Git must not change how the diff reads.
    files = N.apply(files, N.changesOf(run('-c', 'diff.noprefix=false', '-c', 'diff.mnemonicPrefix=false', 'diff', '--no-ext-diff', '--no-textconv', '--no-color', '--src-prefix=a/', '--dst-prefix=b/', '-M', '-U0', from, d.sha)));
    from = d.sha;
    return { day: d.day, ...N.sumOf(files) };
  });
  const now = { points: (was ? was.points : []).filter((x) => x.day < points[0].day).concat(points), last: from, files };
  const blob = git(['hash-object', '-w', '--stdin'], { cwd: dir, input: N.write(now) });
  const tree = git(['mktree'], { cwd: dir, input: `100644 blob ${blob}\t${N.FILE}\n` });
  const commit = run('-c', `user.name=${BOT}`, '-c', `user.email=${BOT_EMAIL}`, 'commit-tree', tree, ...(tip ? ['-p', tip] : []), '-m', `Statistics up to ${points[points.length - 1].day} [skip ci]`);
  try { run('push', '-q', 'origin', `${commit}:refs/heads/${N.BRANCH}`); } catch (e) {
    // The count is no reason to hold anybody up: the next run counts the same days.
    return { days: [], points: was ? was.points : [], wrote: false, why: `the branch ${N.BRANCH} did not take the count (${e.message.split('\n')[0].trim()})` };
  }
  return { days: points, points: now.points, wrote: true };
}

module.exports = { update };

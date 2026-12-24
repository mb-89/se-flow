// The files that a new issue names in `where` and that the project does not have (SPEC R2.a): a wrong name costs its worker a search.
// Node only: it asks Git of the checkout. Nothing is said where the checkout is of another repository, or holds no such base.
//   whereGaps(body, repo, base)  a gap for each entry that names nothing: a file or a folder of `base` or of the checkout; an entry
//                                that says "(new)", one of another repository and one with a * are left alone
'use strict';
const path = require('path');
const { execFileSync } = require('child_process');
const B = require('../body.js');
const { listOf } = require('../template/checks.js');
const { placeOf } = require('../template/built.js');
const { ofCheckout } = require('./github-write.js');
const { here } = require('./local/here.js');

const git = (env, ...args) => { try { return execFileSync('git', ['-C', env.FLOW_PROJECT || '.', ...args], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] }).split('\0').filter(Boolean); } catch (e) { return []; } };

function whereGaps(body, repo, base, env = process.env) {
  if (!ofCheckout(repo, env)) return [];
  const there = git(env, 'ls-tree', '-r', '-z', '--full-tree', '--name-only', `${here(env.FLOW_PROJECT, env) ? 'refs/heads' : 'refs/remotes/origin'}/${base}`);
  if (!there.length) return [];
  const files = [...new Set([...there, ...git(env, 'ls-files', '-z', '--full-name', ':/')])];
  const home = repo.toLowerCase();
  return listOf(B.front(body).fields.where || []).map(String).flatMap((entry) => {
    const { repo: of, path: name } = placeOf(entry, home);
    const p = name.replace(/\/+$/, '');
    if (of !== home || !p || p === '.' || /[*<]/.test(p) || /\(new\b[^()]*\)\s*$/i.test(entry) || files.some((f) => f === p || f.startsWith(`${p}/`))) return [];
    const near = files.filter((f) => path.posix.basename(f) === path.posix.basename(p)).slice(0, 3);
    return [`front matter where names \`${p}\`, and ${base} has no such file or folder; expected one that is there; remedy: ${near.length ? `is it ${near.map((f) => `\`${f}\``).join(' or ')}? Else ` : ''}correct the name, or write "${p} (new)" for one that the work makes`];
  });
}

module.exports = { whereGaps };

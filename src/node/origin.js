// The URL of the remote origin of a checkout, from Git's own config file: a command needs it at once, and a program start
// takes long on some machines. This reads the plain case, a worktree and a submodule too. Where Git may see more than the
// file says (an include, a second URL, settings in the environment, a value in quotes, a folder of another user), where the
// URL names no repository as it stands (a short form of url.insteadOf), or where no checkout is found, it asks git.
//   repoAt(dir, named)  what named(url) reads from the URL; it throws where git gives none
'use strict';
const child = require('child_process');
const fs = require('fs');
const path = require('path');

const BY_ENV = ['GIT_DIR', 'GIT_COMMON_DIR', 'GIT_CONFIG_COUNT', 'GIT_CONFIG_PARAMETERS'];
const text = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch (e) { return ''; } };

// The one URL a config text gives origin, or null: ask git.
function urlIn(config) {
  const urls = [];
  let origin = false;
  for (const line of config.split(/\r?\n/)) {
    if (/^\s*([#;].*)?$/.test(line)) continue;
    const head = /^\s*\[([^\]]*)\]\s*$/.exec(line);
    if (head) {
      if (/^\s*(include|remote\.)/i.test(head[1])) return null;
      origin = /^remote\s+"origin"$/.test(head[1].replace(/^\w+/, (x) => x.toLowerCase()));
      continue;
    }
    const pair = /^\s*([a-z][a-z0-9-]*)\s*(?:=\s*(.*?)\s*)?$/i.exec(line);
    if (!pair || line.endsWith('\\')) return null;
    if (origin && pair[1].toLowerCase() === 'url') urls.push(pair[2] || '');
  }
  return urls.length === 1 && /^[^"\\#;\s]+$/.test(urls[0]) ? urls[0] : null;
}

function fromFile(dir) {
  if (BY_ENV.some((k) => process.env[k] !== undefined)) return null;
  const mine = (file) => !process.getuid || fs.statSync(file).uid === process.getuid();
  try {
    for (let at = fs.realpathSync(dir); ; at = path.dirname(at)) {
      // A folder that is itself a repository, with no checkout.
      if (fs.existsSync(path.join(at, 'HEAD')) && fs.existsSync(path.join(at, 'objects'))) return null;
      let git = path.join(at, '.git');
      if (!fs.existsSync(git)) { if (at === path.dirname(at)) return null; continue; }
      if (!mine(at) || !mine(git)) return null;
      if (fs.statSync(git).isFile()) git = path.resolve(at, /^gitdir: (.*?)\r?\n?$/.exec(text(git))[1]);
      const common = path.resolve(git, text(path.join(git, 'commondir')).trim());
      const file = path.join(common, 'config');
      return mine(file) ? urlIn(`${text(file)}\n${text(path.join(git, 'config.worktree'))}`) : null;
    }
  } catch (e) {
    return null;
  }
}

const repoAt = (dir, named) => named(fromFile(dir) || '')
  || named(child.execFileSync('git', ['-C', dir, 'remote', 'get-url', 'origin'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim());

module.exports = { repoAt };

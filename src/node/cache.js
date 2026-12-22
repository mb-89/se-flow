// The saved copy of GitHub's answers (node only): one file per repository, each answer with its ETag. The reader
// asks again with If-None-Match, and GitHub answers "304 Not Modified" for what has not changed, which costs no
// request of the rate limit. The folder: FLOW_CACHE, else $XDG_CACHE_HOME/se-flow, else ~/.cache/se-flow.
// FLOW_CACHE=off keeps no copy. A copy that cannot be read or written is no error: the reader asks in full.
const fs = require('fs');
const os = require('os');
const path = require('path');

function folder(env) {
  env = env || process.env;
  if (env.FLOW_CACHE === 'off') return null;
  if (env.FLOW_CACHE) return env.FLOW_CACHE;
  return path.join(env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'), 'se-flow');
}

// The copy of one repository: get(path), set(path, etag, data, mark), save(). `mark`: the change of the card that the
// answer belongs to (github.js); while the card has it, the answer needs no request. Save keeps only the answers this run used,
// so a copy never grows past one read of the repository.
function open(repo, env) {
  const dir = folder(env);
  const file = dir && path.join(dir, repo.replace('/', '__') + '.json');
  let old = {};
  if (file) {
    try {
      old = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
      old = {};
    }
  }
  const used = {};
  let changed = false;
  return {
    file,
    get(p) {
      const e = used[p] || old[p];
      if (e) used[p] = e;
      return e || null;
    },
    set(p, etag, data, mark) {
      used[p] = mark ? { etag, data, mark } : { etag, data };
      changed = true;
    },
    save() {
      if (!file || (!changed && Object.keys(used).length === Object.keys(old).length)) return false;
      try {
        fs.mkdirSync(dir, { recursive: true });
        // A name of its own: two commands may save at once.
        const tmp = `${file}.${process.pid}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(used));
        fs.renameSync(tmp, file);
        return true;
      } catch (e) {
        return false;
      }
    },
  };
}

module.exports = { open, folder };

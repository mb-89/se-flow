// A reference to an issue (card #12): `owner/name#n`, in lower case, because GitHub links issues across repositories
// and names are case-blind. Without a repository it is `#n`: a card of the one repository at hand. Same-repository
// refs stay short in the text. Shared: runs in node and in the browser.

const RE = /^(?:([\w.-]+\/[\w.-]+))?#(\d+)$/;

// A ref from a number (of the home repository), `#n`, `owner/name#n`, or { repo, number }.
function ref(x, home) {
  if (x == null) throw new Error('no issue named; expected a number, #n or owner/name#n; remedy: name the issue');
  if (typeof x === 'number') return make(home, x);
  if (typeof x === 'object') return make(x.repo || home, x.number);
  const s = String(x).trim();
  if (/^\d+$/.test(s)) return make(home, Number(s));
  const m = RE.exec(s);
  if (!m) throw new Error(`"${s}" names no issue; expected a number, #n or owner/name#n; remedy: write it like mb-89/se-flow#10`);
  return make(m[1] || home, Number(m[2]));
}

function make(repo, number) {
  return (repo ? String(repo).toLowerCase() : '') + '#' + number;
}

const repoOf = (r) => r.slice(0, r.indexOf('#')) || null;
const numberOf = (r) => Number(r.slice(r.indexOf('#') + 1));

// The repository of an issue object of GitHub's REST API, from its repository_url: as GitHub writes it, and as a ref has it.
function nameOfIssue(issue) {
  const m = /\/repos\/([^/]+\/[^/]+)$/.exec((issue && issue.repository_url) || '');
  return m ? m[1] : null;
}
const repoOfIssue = (issue) => (nameOfIssue(issue) || '').toLowerCase() || null;

// The ref as text: `#n` in the home repository, else `owner/name#n`.
function short(r, home) {
  const repo = repoOf(r);
  return !repo || (home && repo === String(home).toLowerCase()) ? '#' + numberOf(r) : r;
}

module.exports = { ref, make, repoOf, numberOf, nameOfIssue, repoOfIssue, short };

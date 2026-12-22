// What is private data in a text (SPEC R4.a): a secret, an email address, the name of a user in a path, a company's own GitHub and a machine. The
// patterns, and what makes a match an invented one, are those of SE (se/internal/private/public.go and invented.go of mb-89/SE at b02aaf7b), in its order.
// A card counts there as each file that is no test. A guard that stops for invented names gets switched off. Shared: no node built-ins.
//
//   privateIn(text) -> [{ line, last, kind }]   where it stands, by line; never the text itself
//   clean(text)     -> the text with "…" for each, for a place that has to quote it. It judges as privateIn does: a point of a card
//                      that is kept with a "…" that the check would not ask for reads as another point at the next hand-in.
'use strict';

const PLACEHOLDER = /^(?:[{%$*…]|\.\.\.)/;
// `dev` is not in SE's list: cards quote the output of tests that use it.
const USERS = ['all', 'default', 'dev', 'example', 'me', 'name', 'public', 'runner', 'shared', 'user', 'username', 'you', 'yourname'];
const MACHINES = ['127.0.0.1', 'computer', 'host', 'hostname', 'localhost', 'machine', 'server', 'servername', 'wsl$', 'wsl.localhost'];
const named = (generic = []) => (x) => !PLACEHOLDER.test(x) && !generic.includes(x.toLowerCase());
const withDigit = (x) => /\d/.test(x) && named()(x);

// ---------- invented, or can it be real ----------

// Whether the signs can be random: enough different ones, no piece that repeats from the start to the end, no order as in abc or 123, and it does not
// call itself an example.
function random(s) {
  if (/example/i.test(s)) return false;
  const signs = s.replace(/[^A-Za-z0-9]/g, '');
  const n = signs.length;
  let steps = 0;
  for (let i = 1; i < n; i += 1) if ([0, 1].includes(signs.charCodeAt(i) - signs.charCodeAt(i - 1))) steps += 1;
  if (new Set(signs).size < Math.min(7, Math.floor((n + 1) / 2) + 1) || 2 * steps >= n) return false;
  for (let piece = 1; piece <= n / 3; piece += 1) if (signs.slice(piece) === signs.slice(0, n - piece)) return false;
  return true;
}
// A token of a known form: what follows its start is random. A _ or - further on is a sign of the token itself.
function realKey(key) {
  const i = key.search(/[_-]/);
  return random(key.slice(i > 0 && i < 8 ? i + 1 : 4));
}
const realBlock = (block) => (block.match(/[A-Za-z0-9+/=]{32,}/g) || []).some((s) => /\d/.test(s) && random(s));

// Code and no value: a place in the data (options.password), a call or another piece with a bracket, a name that says what it holds (access_token), and,
// beside SE's, a path or the end of a regular expression.
const CODE = [
  /^[A-Za-z_]+(?:\[\w*\])?(?:\??\.(?:[A-Za-z_]+|\d{1,4})(?:-(?:[A-Za-z_]+|\d{1,4}))*(?:\[\w*\])?)+[,;)\]}]*$/, /^[&*[\]]*[A-Za-z_][\w.]*[({[]/,
  /^[A-Za-z_]*(?:pass|passwd|password|pwd|secret|token|(?<=^|_)key)[,;)\]}]*$/i, /^[A-Za-z_]*Key[,;)\]}]*$/, /^\/[.\w-]*[/.(]/,
];
const realValue = (x) => !CODE.some((re) => re.test(x)) && (x.length < 20 || random(x));

// A person has it: no service, no domain that nobody can own (RFC 2606), and no file (install.version@se.yaml). SE asks the list of the Internet's domains
// for that; here the endings of files stand for it.
function realEmail(x) {
  const [local, domain] = x.toLowerCase().split('@');
  return local.length > 1 && !/^(?:git|noreply)$|^-/.test(local) && domain !== 'users.noreply.github.com'
    && !/(?:^|\.)(?:test|example|invalid|localhost|example\.[a-z]+)$|\.(?:ya?ml|json|[cm]?[jt]sx?|html?|css|txt|toml|xml|csv|log|lock|exe)$/.test(domain);
}
const realUser = (x) => x.length > 1 && !x.startsWith('.') && named(USERS)(x);

// ---------- the patterns ----------

// A sign of a secret's value, and the signs of the name of a user.
const V = '[^\\s"\'<`]';
const NAME = '([^\\\\/\\s"\'`<>|:;,()\\[\\]]+)';
const re = (source, flags = '') => new RegExp(source, 'g' + flags);
const value = (accept) => (x) => accept(x) && realValue(x);

// [kind, pattern, whether the match counts]. What is private is the first group, else the whole match.
const PATTERNS = [
  ['home path', re(`\\b[a-z]:[\\\\/]+users[\\\\/]+${NAME}`, 'i'), realUser],
  ['home path', re(`(?<![\\w.~-])(?:/(?:home|Users)|(?:/[mM][nN][tT]|/[cC][yY][gG][dD][rR][iI][vV][eE])?/[a-zA-Z]/[uU][sS][eE][rR][sS])/${NAME}`), realUser],
  // The project folder of a harness: the project's path, with a hyphen for each other sign.
  ['home path', re('[\\\\/](?:[A-Za-z]-)?-(?:home|Users)-([^\\\\/\\s"\'`<>|:;,()\\[\\]-]+)'), realUser],
  ['email address', re('(?<![\\w.%+-])([a-z0-9._%+-]+@[a-z0-9-]+(?:\\.[a-z0-9-]+)*\\.[a-z]{2,})\\b', 'i'), realEmail],
  ['company host', re('(?<![\\w.-])(?:[a-z0-9-]+\\.)+ghe\\.com\\b', 'i'), () => true],
  ['secret', re('\\b(?:gh[oprsu]_\\w{10,}|github_pat_\\w{10,}|glpat-[\\w-]{10,}|xox[a-z]-[\\w-]{10,}|npm_[A-Za-z0-9]{20,}|hf_[A-Za-z0-9]{20,}|(?:AKIA|ASIA)[A-Z0-9]{16}|AIza[\\w-]{30,}|eyJ[\\w-]{8,}\\.[\\w-]{8,}\\.[\\w-]*)'), realKey],
  ['secret', re('-----BEGIN [A-Z ]*PRIVATE KEY-----(?:[\\s\\S]*?-----END [A-Z ]*PRIVATE KEY-----|[\\s\\S]*)'), realBlock],
  ['secret', re('\\bsk-[\\w-]{16,}'), (x) => withDigit(x) && realKey(x)],
  ['secret', re(`\\bauthorization["']?\\s*[:=]\\s*["']?(?:(?:bearer|basic|token|digest)\\s+)?(${V}{6,})`, 'i'), value(named(['bearer', 'basic', 'digest']))],
  ['secret', re('\\bbearer\\s+([\\w.~+/=-]{12,})', 'i'), value(withDigit)],
  ['secret', re(`(?:key|token|secret|password)["']?:\\s*["']?(${V}{12,})`, 'i'), value(withDigit)],
  ['secret', re('(?:password|passwd|secret|token|api[_-]?key|access[_-]?key)["\']?=["\']?([^\\s"\'&;|<`]{6,})', 'i'), value(named())],
  ['secret', re(`(?<![a-z0-9])--?(?:password|passwd|token|secret|api-?key)\\s+["']?([^\\s"'<\`-]${V}{5,})`, 'i'), value(named())],
  ['secret', re('://[^\\s/:@"\']*:([^\\s/@"\'<`]{3,})@'), value(named())],
  // -u 1000:1000 is no login.
  ['secret', re(`(?<!\\S)(?:-u|--user)[\\s=]+["']?[^\\s:"']+:(${V}{4,})`), value((x) => /\D/.test(x) && named()(x))],
  ['machine', re('(?<![\\\\:/\\w])\\\\\\\\([a-z0-9][\\w.$-]+)\\\\[\\w$.-]', 'i'), named(MACHINES)],
];

// The places as [start, end, kind], in order; one that begins inside another is part of it. The password of https://a:b@host.net begins where an address
// seems to: it is a secret.
function spans(text) {
  const all = [];
  for (const [kind, pattern, counts] of PATTERNS) {
    for (const m of text.matchAll(pattern)) {
      const x = m[1] === undefined ? m[0] : m[1];
      const start = m.index + m[0].lastIndexOf(x);
      if (counts(x)) all.push([start, start + x.length, kind]);
    }
  }
  let to = 0;
  return all.sort((a, b) => a[0] - b[0] || (b[2] === 'secret') - (a[2] === 'secret') || b[1] - a[1]).filter(([start, end]) => { const own = start >= to; to = Math.max(to, end); return own; });
}

function privateIn(text) {
  const line = (at) => text.slice(0, at).split('\n').length;
  return spans(text).map(([start, end, kind]) => ({ line: line(start), last: line(end), kind }));
}

function clean(text) {
  let at = 0;
  return spans(text).map(([start, end]) => { const out = text.slice(at, start) + '…'; at = end; return out; }).join('') + text.slice(at);
}

module.exports = { privateIn, clean };

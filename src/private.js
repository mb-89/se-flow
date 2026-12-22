// What is private data in a text (SPEC R4.a): a secret, an email address, the name of a user in a path, a company's own GitHub and a machine. The
// patterns, and what makes a match an invented one, are those of SE (se/internal/private/public.go and invented.go of mb-89/SE at b02aaf7b), in its order;
// what this file adds to them says so. Where a leak and a false stop pull against each other, it stops.
// A card counts there as each file that is no test. A guard that stops for invented names gets switched off. Shared: no node built-ins.
//
//   privateIn(text) -> [{ line, last, kind }]   where it stands, by line; never the text itself
//   gaps(text, was) -> a sentence for each in the lines that `was`, the text before, does not have
//   clean(text)     -> the text with "…" for each, for a place that has to quote it. It judges as privateIn does: a point of a card
//                      that is kept with a "…" that the check would not ask for reads as another point at the next hand-in.
'use strict';

const PLACEHOLDER = /^(?:[{%$*…]|\.\.\.)/;
// Not in SE's list: `dev`, for cards quote the output of tests that use it, the users of machines in the cloud and of images, and pages of a web
// site: /home/settings is a route.
const USERS = ['all', 'default', 'example', 'me', 'name', 'public', 'runner', 'shared', 'user', 'username', 'you', 'yourname',
  'claude', 'dev', 'linuxbrew', 'node', 'root', 'runneradmin', 'ubuntu', 'vscode', 'about', 'dashboard', 'help', 'index.html', 'login', 'news', 'profile', 'search', 'settings'];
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

// Not in SE: a word that says how it is with a secret, and holds none.
const STATE = /^(?:changeme|default|empty|expired|false|hidden|inherit|invalid|missing|none|null|optional|redacted|required|true|undefined|unknown|unset)[.,;:!?)\]}*]*$/i;
// A secret behind Markdown or in a sentence: such a text holds many names and paths, so its value has to look like one that a program made. A piece of
// it has two groups of digits among its letters, or all of it is one long piece of small and large letters and digits.
const made = (x) => withDigit(x) && realValue(x) && (x.split(/[^A-Za-z0-9]/).some((p) => p.length >= 10 && (p.match(/\d+(?=[A-Za-z])|(?<=[A-Za-z])\d+/g) || []).length > 1)
  || (/^[\w+/=]{20,}\W*$/.test(x) && /[a-z]/.test(x) && /[A-Z]/.test(x)));
// Under the bare word `key` a commit or a SHA-256 is no secret.
const madeKey = (x) => made(x) && !/^(?:[0-9a-f]{40}|[0-9a-f]{64})\W*$/.test(x);
// A password that a person made up is short: a digit in it is enough. The name of a method (sha256) and an ID of a row (R4.a) are none.
const password = (x) => withDigit(x) && /\p{L}/u.test(x) && realValue(x) && !/^(?:aes|argon|base|bcrypt|md|pbkdf|rfc|rsa|sha|utf)-?\d/i.test(x) && !/^#?[A-Z]{1,4}\d{1,3}(?:[.-][A-Za-z0-9]{1,3}){0,3}\W*$/.test(x);

// A person has it: no service, no domain that nobody can own (RFC 2606), and no file (install.version@se.yaml). SE asks the list of the Internet's domains
// for that; here the endings of files stand for it.
function realEmail(x) {
  const [local, domain] = x.toLowerCase().split('@');
  return !/^(?:git|noreply)$|^-/.test(local) && !/^(?:users\.noreply\.)?github\.com$/.test(domain)
    && !/(?:^|\.)(?:test|example|invalid|localhost|example\.[a-z]+)$|\.(?:ya?ml|json|[cm]?[jt]sx?|html?|css|txt|toml|xml|csv|log|lock|exe|svg|png|jpe?g|gif|webp|ico|woff2?|pdf)$/.test(domain);
}
const realUser = (x) => x.length > 1 && !x.startsWith('.') && named(USERS)(x);

// ---------- the patterns ----------

// A sign of a secret's value, and the signs of the name of a user.
const V = '[^\\s"\'<`]';
const NAME = '([^\\\\/\\s"\'`<>|:;,()\\[\\]]+)';
const re = (source, flags = '') => new RegExp(source, 'g' + flags);
const value = (accept) => (x) => accept(x) && realValue(x);
// What stands around a name and its value in Markdown and code, and between the two: a sign, the line of a table, a word, or for `gap` nothing but a gap.
const AROUND = '["\'`*_]{0,4}';
const between = (gap = '') => `${AROUND}(?:\\s{0,9}:=?(?!=)\\s{0,20}|[ \\t]{0,9}=(?![=>])|[ \\t]{0,9}\\||[ \\t]{1,9}(?:is|ist|lautet)[ \\t]${gap})${AROUND}[ \\t]{0,9}${AROUND}`;
const SECRETS = '(?:token|secret|(?:access|account|api|client|private|secret|signing)[ _-]?key)';
const PASSWORDS = '(?:password|passwd|passphrase|passwort|kennwort|(?<![a-z])pwd?)';

// [kind, pattern, whether the match counts]. What is private is the first group, else the whole match.
const PATTERNS = [
  ['home path', re(`\\b[a-z]:[\\\\/]+users[\\\\/]+${NAME}`, 'i'), realUser],
  ['home path', re(`(?<![\\w.~-])(?:/(?:home|Users)|(?:/[mM][nN][tT]|/[cC][yY][gG][dD][rR][iI][vV][eE])?/[a-zA-Z]/[uU][sS][eE][rR][sS])/${NAME}`), realUser],
  // The project folder of a harness: the project's path, with a hyphen for each other sign.
  ['home path', re('[\\\\/](?:[A-Za-z]-)?-(?:home|Users)-([^\\\\/\\s"\'`<>|:;,()\\[\\]-]+)'), realUser],
  // Not in SE: a letter outside a to z, and a name of one letter; behind a / that one is a sign-in without a password, and behind a \\ the end of a line.
  ['email address', re('(?<![\\p{L}\\p{N}_.%+-])((?:[\\p{L}\\p{N}._%+-]{2,}|(?<![\\\\/])[\\p{L}\\p{N}])@[\\p{L}\\p{N}-]+(?:\\.[\\p{L}\\p{N}-]+)*\\.\\p{L}{2,})(?![\\p{L}\\p{N}_])', 'iu'), realEmail],
  ['company host', re('(?<![\\w.-])(?:[a-z0-9-]+\\.)+ghe\\.com\\b', 'i'), () => true],
  ['secret', re('\\b(?:gh[oprsu]_\\w{10,}|github_pat_\\w{10,}|glpat-[\\w-]{10,}|xox[a-z]-[\\w-]{10,}|npm_[A-Za-z0-9]{20,}|hf_[A-Za-z0-9]{20,}|(?:AKIA|ASIA)[A-Z0-9]{16}|AIza[\\w-]{30,}|eyJ[\\w-]{8,}\\.[\\w-]{8,}\\.[\\w-]*)'), realKey],
  // Not in SE: Stripe, SendGrid, Docker, Google's sign-in, the hooks of Slack and Discord, the bots of Telegram, a signed address of Azure.
  ['secret', re('\\b(?:[sr]k_live_\\w{16,}|SG\\.[\\w-]{16,}\\.[\\w-]{16,}|dckr_[a-z]{3}_[\\w-]{20,}|GOCSPX-[\\w-]{20,}|ya29\\.[\\w-]{20,}|\\d{8,10}:AA[\\w-]{30,})'), realKey],
  ['secret', re('\\b(?:hooks\\.slack\\.com/[a-z]+/|discord(?:app)?\\.com/api/(?:v\\d+/)?webhooks/)([\\w/-]{20,})'), random],
  ['secret', re('\\bsig=([\\w%+/=-]{20,})'), random],
  ['secret', re('-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----(?:[\\s\\S]*?-----END [A-Z ]*PRIVATE KEY(?: BLOCK)?-----|[\\s\\S]*)'), realBlock],
  ['secret', re('\\bsk-[\\w-]{16,}'), (x) => withDigit(x) && realKey(x)],
  ['secret', re(`\\bauthorization["']?\\s*[:=]\\s*["'\`]?(?:(?:bearer|basic|token|digest)\\s+)?(${V}{6,})`, 'i'), value((x) => named(['bearer', 'basic', 'digest'])(x) && !/^[a-z]+\W*$/.test(x))],
  ['secret', re('\\bbearer\\s+([\\w.~+/=-]{12,})', 'i'), value(withDigit)],
  ['secret', re(`(?:${SECRETS}|password)["']?:\\s*["']?(${V}{12,})`, 'i'), value(withDigit)],
  ['secret', re('(?:password|passwd|secret|token|(?:api|access|account)[_-]?key)["\']?=["\']?([^\\s"\'&;|<`]{6,})', 'i'), value((x) => named()(x) && !STATE.test(x))],
  ['secret', re(`${PASSWORDS}${between()}([^\\s"'<>\`|]{6,})`, 'i'), password],
  ['secret', re(`${SECRETS}${between('|[ \\t]')}([^\\s"'<>\`|]{12,})`, 'i'), made],
  ['secret', re(`key${between()}([^\\s"'<>\`|]{12,})`, 'i'), madeKey],
  ['secret', re(`(?<![a-z0-9])--?(?:password|passwd|token|secret|api-?key)\\s+["']?([^\\s"'<\`-]${V}{5,})`, 'i'), value(named())],
  ['secret', re('://[^\\s/:@"\']*:([^\\s/@"\'<`]{3,})@'), value(named())],
  // -u 1000:1000 is no login; and, not in SE, -u node:node names a user and a group, but for curl.
  ['secret', re(`(?<!\\S)(?:-u|--user)[\\s=]+["']?[^\\s:"']+:(${V}{4,})`), value((x) => /\D/.test(x) && !/^[a-z]+\W*$/.test(x) && named()(x))],
  ['secret', re(`\\bcurl\\s[^\\n]{0,200}?(?<!\\S)(?:-u|--user)[\\s=]{1,9}["']?[^\\s:"']{1,99}:(${V}{4,})`), value((x) => /\D/.test(x) && named()(x))],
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

const INSTEAD = { secret: 'take it out, and name where it is kept', 'email address': 'write who is meant without the address', 'home path': 'write the path without the name of the user', 'company host': 'write what it is, without the name of the host', machine: 'write what it is, without its name' };
function gaps(text, was = '') {
  const [old, now] = [was, text].map((t) => String(t || '').split(/\r?\n/));
  return privateIn(String(text || '')).filter((p) => now.slice(p.line - 1, p.last).some((l) => !old.includes(l)))
    .map((p) => `line ${p.line} holds ${/^[aeiou]/.test(p.kind) ? 'an' : 'a'} ${p.kind}, and an issue can be public; remedy: ${INSTEAD[p.kind]}`);
}

module.exports = { privateIn, gaps, clean };

// What is private data in a text (SPEC R4.a): a secret, an email address, and the name of a user in a path. The patterns are
// those of SE's public list (se/internal/private/public.go of mb-89/SE at 11d8096), in its order. An enterprise host and
// the name of a machine, which SE finds too, are left out. Shared: no node built-ins.
//
//   privateIn(text) -> [{ line, last, kind }]   where it stands, by line; never the text itself
//   clean(text)     -> the text with "…" for each, for a place that has to quote it
'use strict';

const PLACEHOLDER = /^(?:[{%$*…]|\.\.\.)/;
const GENERIC = ['all', 'default', 'example', 'me', 'name', 'public', 'shared', 'user', 'username', 'you', 'yourname'];
// A match counts where its name is no placeholder and none of `generic`.
const named = (generic = []) => (x) => !PLACEHOLDER.test(x) && !generic.includes(x.toLowerCase());
const withDigit = (x) => /\d/.test(x) && named()(x);
// An address of a service, of GitHub's own noreply host, or of an example names nobody; git@ is the login of an SSH remote,
// and what ends like a file (a finding such as why-missing@se.yaml) is no address.
const personal = (x) => !/^(?:git|noreply)@|@users\.noreply\.github\.com$|@(?:[\w-]+\.)*example\.[a-z]+$|\.(?:ya?ml|json|js|html|txt)$/i.test(x);

// A sign of a secret's value, and the signs that end the name of a user.
const V = '[^\\s"\'<`]';
const NAME = '([^\\\\/\\s"\'`<>|:;,()\\[\\]]+)';
const re = (source, flags = '') => new RegExp(source, 'g' + flags);

// [kind, pattern, whether the match counts]. What is private is the first group, else the whole match.
const PATTERNS = [
  ['home path', re(`\\b[a-z]:[\\\\/]+users[\\\\/]+${NAME}`, 'i'), named(GENERIC)],
  ['home path', re(`(?<![\\w.~-])(?:/(?:home|Users)|(?:/[mM][nN][tT]|/[cC][yY][gG][dD][rR][iI][vV][eE])?/[a-zA-Z]/[uU][sS][eE][rR][sS])/${NAME}`), named(GENERIC)],
  // The project folder of a harness: the project's path, with a hyphen for each other sign.
  ['home path', re('[\\\\/](?:[A-Za-z]-)?-(?:home|Users)-([^\\\\/\\s"\'`<>|:;,()\\[\\]-]+)'), named(GENERIC)],
  ['email address', re('(?<![\\w.%+-])([a-z0-9._%+-]+@[a-z0-9-]+(?:\\.[a-z0-9-]+)*\\.[a-z]{2,})\\b', 'i'), personal],
  ['secret', re('\\b(?:gh[oprsu]_\\w{10,}|github_pat_\\w{10,}|glpat-[\\w-]{10,}|xox[a-z]-[\\w-]{10,}|npm_[A-Za-z0-9]{20,}|hf_[A-Za-z0-9]{20,}|(?:AKIA|ASIA)[A-Z0-9]{16}|AIza[\\w-]{30,}|eyJ[\\w-]{8,}\\.[\\w-]{8,}\\.[\\w-]*)')],
  ['secret', re('-----BEGIN [A-Z ]*PRIVATE KEY-----(?:[\\s\\S]*?-----END [A-Z ]*PRIVATE KEY-----|[\\s\\S]*)')],
  ['secret', re('\\bsk-[\\w-]{16,}'), withDigit],
  ['secret', re(`\\bauthorization["']?\\s*[:=]\\s*["']?(?:(?:bearer|basic|token|digest)\\s+)?(${V}{6,})`, 'i'), named(['bearer', 'basic', 'digest'])],
  ['secret', re('\\bbearer\\s+([\\w.~+/=-]{12,})', 'i'), withDigit],
  ['secret', re(`(?:key|token|secret|password)["']?:\\s*["']?(${V}{12,})`, 'i'), withDigit],
  ['secret', re('(?:password|passwd|secret|token|api[_-]?key|access[_-]?key)["\']?=["\']?([^\\s"\'&;|<`]{6,})', 'i'), named()],
  ['secret', re(`--?(?:password|passwd|token|secret|api-?key)\\s+["']?([^\\s"'<\`-]${V}{5,})`, 'i'), named()],
  ['secret', re('://[^\\s/:@"\']*:([^\\s/@"\'<`]{3,})@'), named()],
  // -u 1000:1000 is no login.
  ['secret', re(`(?<!\\S)(?:-u|--user)[\\s=]+["']?[^\\s:"']+:(${V}{4,})`), (x) => /\D/.test(x) && named()(x)],
];

// The places as [start, end, kind], in order; one that begins inside another is part of it.
function spans(text) {
  const all = [];
  for (const [kind, pattern, counts = () => true] of PATTERNS) {
    for (const m of text.matchAll(pattern)) {
      const x = m[1] === undefined ? m[0] : m[1];
      const start = m.index + m[0].lastIndexOf(x);
      if (counts(x)) all.push([start, start + x.length, kind]);
    }
  }
  let to = 0;
  return all.sort((a, b) => a[0] - b[0] || b[1] - a[1]).filter(([start, end]) => { const own = start >= to; to = Math.max(to, end); return own; });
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

// The arguments of a command: `--name value`, `--flag`, and the rest in order. `flags` names the options that take
// no value. An option no command knows is refused.
function parse(args, known, flags) {
  const out = { _: [] };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (!a.startsWith('--')) { out._.push(a); continue; }
    const [name, inline] = a.slice(2).split(/=(.*)/s);
    if (!known.includes(name)) throw new Error(`the option --${name} is unknown; expected one of ${known.map((k) => '--' + k).join(', ')}; remedy: node flow.html help`);
    if ((flags || []).includes(name)) {
      // A flag may take a number right after it (--deeper 2).
      if (inline !== undefined) out[name] = inline;
      else if (/^\d+$/.test(args[i + 1] || '')) out[name] = args[++i];
      else out[name] = true;
    } else {
      const v = inline !== undefined ? inline : args[++i];
      if (v === undefined) throw new Error(`the option --${name} has no value; expected --${name} <value>; remedy: give it one`);
      out[name] = v;
    }
  }
  return out;
}

// A card from "12" or "#12" (a number of the repository at hand), or "owner/name#12" (a ref, card #12).
function number(text) {
  const t = String(text || '');
  const m = /^#?(\d+)$/.exec(t);
  if (m) return Number(m[1]);
  if (/^[\w.-]+\/[\w.-]+#\d+$/.test(t)) return t.toLowerCase();
  throw new Error(`"${t}" is no card number; expected a number like 12 or #12, or owner/name#12; remedy: name the card's issue number`);
}

// What several tools take (src/node/tools.js): `sample` stands for the value in a printed command.
const CARD = { type: 'string', description: 'The number of the card\'s issue, like 12.', sample: '<n>' };
const FILE = { type: 'string', format: 'path', description: 'The path of a file of the project or of the temp folder, with the whole text.', sample: '<file>' };
const LIFT = { type: 'boolean', description: 'Leaves the high mark of the person\'s queue (review_ceiling) out, once. Only when the person asks for more designs.' };

module.exports = { parse, number, CARD, FILE, LIFT };

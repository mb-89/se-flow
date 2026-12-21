// A small YAML reader (SPEC R9.c): block maps, block lists, flow lists `[a, b]`, flow maps `{a: 1}`, scalars and
// comments. Enough for a project's settings; anchors, multi-line strings and documents are refused.
// Shared: runs in node and in the browser.

function scalar(text) {
  const t = text.trim();
  if (t === '' || t === '~' || t === 'null') return null;
  if (t === 'true') return true;
  if (t === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  if (/^".*"$/.test(t)) return JSON.parse(t);
  if (/^'.*'$/.test(t)) return t.slice(1, -1).replace(/''/g, "'");
  if (t.startsWith('[') || t.startsWith('{')) return flow(t);
  return t;
}

// A flow list or map on one line.
function flow(t) {
  let i = 0;
  const ws = () => { while (/\s/.test(t[i] || '')) i++; };
  function value() {
    ws();
    if (t[i] === '[') {
      i++;
      const out = [];
      ws();
      if (t[i] === ']') { i++; return out; }
      for (;;) {
        out.push(value());
        ws();
        if (t[i] === ',') { i++; continue; }
        if (t[i] === ']') { i++; return out; }
        throw new Error(`yaml: a flow list misses "]" in ${t}`);
      }
    }
    if (t[i] === '{') {
      i++;
      const out = {};
      ws();
      if (t[i] === '}') { i++; return out; }
      for (;;) {
        ws();
        const k = /^[^:,}]+/.exec(t.slice(i));
        if (!k) throw new Error(`yaml: a flow map misses a key in ${t}`);
        i += k[0].length + 1;
        out[k[0].trim()] = value();
        ws();
        if (t[i] === ',') { i++; continue; }
        if (t[i] === '}') { i++; return out; }
        throw new Error(`yaml: a flow map misses "}" in ${t}`);
      }
    }
    const q = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^,\]}]*)/.exec(t.slice(i));
    i += q[0].length;
    return scalar(q[0]);
  }
  const v = value();
  ws();
  if (i < t.length) throw new Error(`yaml: text after the value in ${t}`);
  return v;
}

function stripComment(line) {
  let q = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'") q = ch;
    else if (ch === '#' && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i);
  }
  return line;
}

function parse(text) {
  const lines = [];
  String(text).replace(/\r\n/g, '\n').split('\n').forEach((raw, n) => {
    if (/^(---|\.\.\.)\s*$/.test(raw)) return;
    const line = stripComment(raw).replace(/\s+$/, '');
    if (!line.trim()) return;
    if (/\t/.test(line.match(/^\s*/)[0])) throw new Error(`yaml: line ${n + 1} is indented with a tab; expected spaces; remedy: indent with spaces`);
    if (/^\s*[&*!|>]/.test(line.replace(/^\s*-\s*/, '').replace(/^[^:]*:\s*/, ''))) {
      throw new Error(`yaml: line ${n + 1} uses an anchor, a tag or a block string; expected maps, lists and scalars; remedy: write the value on one line`);
    }
    lines.push({ indent: line.match(/^ */)[0].length, text: line.trim(), n: n + 1 });
  });
  let i = 0;
  function block(indent) {
    const first = lines[i];
    if (!first || first.indent < indent) return null;
    if (first.text.startsWith('- ') || first.text === '-') return list(first.indent);
    return map(first.indent);
  }
  function list(indent) {
    const out = [];
    while (i < lines.length && lines[i].indent === indent && (lines[i].text.startsWith('- ') || lines[i].text === '-')) {
      const rest = lines[i].text.slice(1).trim();
      i++;
      if (!rest) out.push(block(indent + 1));
      else if (/^[^"'[{][^:]*:(\s|$)/.test(rest)) {
        // `- key: value` opens a map at the item's indent + 2.
        lines.splice(i, 0, { indent: indent + 2, text: rest, n: lines[i - 1].n });
        out.push(map(indent + 2));
      } else out.push(scalar(rest));
    }
    return out;
  }
  function map(indent) {
    const out = {};
    while (i < lines.length && lines[i].indent === indent) {
      const l = lines[i];
      const m = /^("[^"]*"|'[^']*'|[^:]+?):(\s+(.*))?$/.exec(l.text);
      if (!m) throw new Error(`yaml: line ${l.n} is no "key: value"; expected a map here; remedy: write key: value`);
      const key = String(scalar(m[1]));
      i++;
      if (m[3] !== undefined && m[3] !== '') out[key] = scalar(m[3]);
      else out[key] = i < lines.length && lines[i].indent > indent ? block(lines[i].indent)
        : i < lines.length && lines[i].indent === indent && lines[i].text.startsWith('- ') ? list(indent) : null;
    }
    if (i < lines.length && lines[i].indent > indent) {
      throw new Error(`yaml: line ${lines[i].n} is indented more than its map; expected ${indent} spaces; remedy: fix the indent`);
    }
    return out;
  }
  const v = block(0);
  if (i < lines.length) throw new Error(`yaml: line ${lines[i].n} is indented less than the top; remedy: fix the indent`);
  return v == null ? {} : v;
}

module.exports = { parse };

// Builds flow.html (SPEC R9.a, R9.b): one file that a browser shows and `node flow.html` runs. Nobody edits
// flow.html by hand: change src/ and run `node build.js`.
//
// The file is an HTML page and a CommonJS script at once:
//   <!--            node: an HTML-like comment line; browser: a comment
//   /*-->           node: a block comment starts; browser: the comment ends
//   <!doctype html> ...the page (src/page/index.html, with its look: tokens.css and look.css)... </html>
//   <!--*/          browser: a comment starts; node: the block comment ends
//   ...the bundle of src/...
//   //-->           node: a line comment; browser: the comment ends
// The page runs the same bundle: its loader reads the last comment. So the page holds no "*/", and the bundle
// holds no "-->" nor "--!>". The build refuses a file that breaks either rule.
'use strict';
const fs = require('fs');
const path = require('path');

const root = __dirname;
// The largest flow.html may be: the person's decision of 21 Dec 2026, 5 MB ("everything under 10 MB is usually not
// a problem; that is no license to copy code, but no arguing about kilobytes"). The phone downloads the whole file.
const MAX_BYTES = 5 * 1024 * 1024;
const src = path.join(root, 'src');

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : /\.(js|json)$/.test(e.name) ? [p] : [];
  });
}

// The page's file with its look in the place of the mark LOOK: the values, then the rules that read them. Without the comments,
// for each ends in the mark that the page may not hold.
function pageText() {
  const read = (f) => fs.readFileSync(path.join(src, 'page', f), 'utf8');
  const css = ['tokens.css', 'look.css'].map((f) => read(f).replace(/\/\*[\s\S]*?\*\//g, '')).join('').replace(/\n{2,}/g, '\n').trim();
  return read('index.html').replace('<!--LOOK-->', () => '<style>\n' + css + '\n</style>');
}

// `id`: which build this is, a hash over everything the file is made of; two files with one id are the same.
function bundle() {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const files = walk(src).concat([path.join(root, 'flow.json')]);
  const mods = files.map((f) => {
    const id = './' + path.relative(src, f).split(path.sep).join('/');
    let code = fs.readFileSync(f, 'utf8');
    if (f.endsWith('.json')) code = 'module.exports = ' + code.trim() + ';';
    return [id.replace(/^\.\/\.\.\//, '../'), code];
  });
  const page = pageText();
  const id = require('crypto').createHash('sha256').update(JSON.stringify([mods, page, pkg.version, builtFrom()])).digest('hex').slice(0, 10);
  mods.push(['./version.js', 'module.exports = ' + JSON.stringify({ name: pkg.name, version: pkg.version, build: id }) + ';']);
  const table = mods.map(([id, code]) => JSON.stringify(id) + ': function (module, exports, require) {\n' + code + '\n}').join(',\n');
  const code = `(function (sources, host) {
  'use strict';
  const cache = {};
  const norm = (p) => { const out = []; for (const s of p.split('/')) { if (s === '..') { if (out.length && out[out.length - 1] !== '..') out.pop(); else out.push('..'); } else if (s !== '.' && s !== '') out.push(s); } return out.join('/'); };
  const find = (from, name) => {
    const base = norm(from.split('/').slice(0, -1).concat(name.split('/')).join('/'));
    for (const c of [base, base + '.js', base + '.json', base + '/index.js']) {
      const id = c.startsWith('../') ? c : './' + c;
      if (sources[id]) return id;
    }
    throw new Error('flow: no module ' + name + ' from ' + from);
  };
  const load = (id) => {
    if (cache[id]) return cache[id].exports;
    const m = (cache[id] = { exports: {} });
    sources[id](m, m.exports, (n) => (n.startsWith('.') ? load(find(id, n)) : host(n)));
    return m.exports;
  };
  load('./main.js');
})({
${table}
}, typeof require === 'function' ? require : (n) => { throw new Error('flow: ' + n + ' is only there in node'); });
`;
  return { code, id };
}

// The time of the commit the file is built from, in UTC, or '' outside a Git checkout: two builds of one version differ by
// it (src/node/toolfile.js). The clock would make each build another file.
function builtFrom() {
  const r = require('child_process').spawnSync('git', ['-C', root, 'log', '-1', '--format=%ct'], { encoding: 'utf8' });
  return r.status === 0 && r.stdout.trim() ? new Date(Number(r.stdout) * 1000).toISOString().replace('.000Z', 'Z') : '';
}

// The two marks that would end one half of the file for the other reader (SPEC R9.b). page: its text; script: the bundle, without the
// last line that ends it. Refuses the first mark it finds.
function checkMarks(page, script) {
  if (page.includes('*/')) throw new Error('build: the page (src/page/index.html) holds "*/", which ends the page for node; expected none; remedy: write it as "*" + "/"');
  for (const bad of ['-->', '--!>']) {
    if (script.includes(bad)) throw new Error(`build: the script (the bundle of src/) holds "${bad}", which ends the script for a browser; expected none; remedy: write it as "--" + ">" in the source`);
  }
}

// max: the limit, MAX_BYTES unless a test gives a smaller one.
function build(max = MAX_BYTES) {
  const { code, id } = bundle();
  // The loader: the page runs the bundle from the file's last comment, once the parser has read it.
  const loader = "<script>document.addEventListener('DOMContentLoaded',function(){var s='*'+'/';var c=[].slice.call(document.childNodes).reverse().filter(function(n){return n.nodeType===8&&n.data.indexOf(s)===0;})[0];if(c)(new Function(c.data.slice(2)))();});</script>";
  // The manifest block of the loader contract (card B1): a loader reads it without running the file.
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const manifest = require('./src/manifest.js').make(pkg.version, pkg.name, id);
  const block = '<script type="application/json" id="flow-manifest">' + JSON.stringify(manifest).replace(/</g, '\\u003c') + '</script>';
  const mark = `<meta name="flow-built" content="${builtFrom()}">`;
  const page = pageText().replace('<!--LOADER-->', mark + '\n' + block + '\n' + loader);
  checkMarks(page, code);
  const out = '<!--\n/*-->\n' + page.trim() + '\n<!--*/\n' + code + '//-->\n';
  const bytes = Buffer.byteLength(out, 'utf8');
  if (bytes > max) {
    throw new Error(`build: flow.html would be ${bytes} bytes; expected at most ${max} (MAX_BYTES, 5 MB: the person's decision of 21 Dec 2026); remedy: take out what is copied or unused, or ask the person to change MAX_BYTES`);
  }
  put(path.join(root, 'flow.html'), out);
  return out.length;
}

// Another start may read the file now, or build it too (RUNME.cmd builds before each start): so it changes only when its text
// changed, and then in one step. Windows refuses that step while another program has the file open: a start closes it soon.
function put(file, text, rename = fs.renameSync) {
  const next = `${file}.${process.pid}`;
  for (let tries = 1; ; tries++) {
    if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text) return;
    try {
      fs.writeFileSync(next, text);
      return rename(next, file);
    } catch (e) {
      fs.rmSync(next, { force: true });
      if (!['EPERM', 'EACCES', 'EBUSY'].includes(e.code) || tries === 50) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
}

if (require.main === module) {
  const n = build();
  console.log(`flow.html: ${Math.round(n / 1024)} KB`);
}
module.exports = { build, checkMarks, put, MAX_BYTES };

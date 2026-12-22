// The consumers' check (PLAN.md "Contracts between repositories", point 3; card B1): for each repository in
// contract/consumers.yaml, its expectation must unify with contract/flow.cue, and its examples must pass against the
// built flow.html. A consumer that has no expectation file yet passes with a note; one that has it is checked on every
// pull request. The files come from raw.githubusercontent.com, the list of examples from GitHub's API; through the
// environment's proxy (src/node/https.js), with the token in GH_TOKEN or GITHUB_TOKEN where there is one.
// Run: node contract/consumers.js [--file flow.html] [--cue auto|required|off]
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const yaml = require('../src/yaml.js');
const contract = require('./run.js');

const root = path.join(__dirname, '..');

// GET of a URL: { status, text }.
async function get(fetch, url, token) {
  const headers = { 'User-Agent': 'se-flow', Accept: 'application/vnd.github+json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const r = await fetch(url, { headers });
  return { status: r.status, text: await r.text() };
}

// One consumer: { repo, status: 'none' | 'ok' | 'fail', says: [...] }.
async function checkOne(c, opts) {
  const { fetch, token } = opts;
  const ref = c.ref || 'main';
  const says = [];
  const raw = (p) => `https://raw.githubusercontent.com/${c.repo}/${encodeURIComponent(ref)}/${p}`;
  const api = (p) => `https://api.github.com/repos/${c.repo}/contents/${p}?ref=${encodeURIComponent(ref)}`;
  const expects = await get(fetch, raw(c.expects), token);
  if (expects.status === 404) return { repo: c.repo, status: 'none', says: [`${c.repo}: consumer has no expectation yet (${c.expects} on ${ref}); nothing to check`] };
  if (expects.status !== 200) throw new Error(`${c.repo}: GitHub answered ${expects.status} for ${c.expects}; expected 200 or 404; remedy: check the network and the token, then run the check again`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-consumer-'));
  try { return await against(c, { ...opts, raw, api, expects, dir, says }); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// The expectation and the examples of one consumer against this build, in the folder `dir`.
async function against(c, { fetch, token, file, cue, raw, api, expects, dir, says }) {
  const expectsFile = path.join(dir, 'expects.cue');
  fs.writeFileSync(expectsFile, expects.text);
  if (!cue) return { repo: c.repo, status: 'fail', says: [`${c.repo}: has an expectation, and there is no cue binary to unify it; remedy: install cue (go install cuelang.org/go/cmd/cue@v0.11.1)`] };
  const u = spawnSync(cue, ['vet', path.join(root, 'contract', 'flow.cue'), expectsFile], { encoding: 'utf8' });
  if (u.status !== 0) says.push(`${c.repo}: its expectation does not unify with contract/flow.cue: ${(u.stderr || u.stdout).trim().split('\n').slice(0, 8).join(' | ')}`);
  let failed = u.status !== 0;
  if (c.examples) {
    const listed = await get(fetch, api(c.examples), token);
    if (listed.status === 200) {
      const ex = path.join(dir, 'examples');
      fs.mkdirSync(ex);
      for (const f of JSON.parse(listed.text).filter((x) => x.type === 'file')) {
        const one = await get(fetch, raw(f.path), token);
        if (one.status !== 200) throw new Error(`${c.repo}: GitHub answered ${one.status} for ${f.path}; expected 200; remedy: run the check again`);
        fs.writeFileSync(path.join(ex, f.name), one.text);
      }
      const r = await contract.run({ file, examples: ex, schema: expectsFile, cue: 'off' });
      const bad = r.results.filter((x) => x.problems.length);
      says.push(`${c.repo}: ${r.results.length - bad.length} of ${r.results.length} examples pass`);
      for (const x of bad) says.push(`  ${x.file}: ${x.problems.join('; ')}`);
      failed = failed || bad.length > 0;
    } else if (listed.status !== 404) throw new Error(`${c.repo}: GitHub answered ${listed.status} for ${c.examples}; expected 200 or 404; remedy: run the check again`);
    else says.push(`${c.repo}: no examples (${c.examples})`);
  }
  if (!failed) says.unshift(`${c.repo}: its expectation unifies with contract/flow.cue`);
  return { repo: c.repo, status: failed ? 'fail' : 'ok', says };
}

async function check(opts) {
  opts = opts || {};
  const list = yaml.parse(fs.readFileSync(opts.consumers || path.join(root, 'contract', 'consumers.yaml'), 'utf8')).consumers || [];
  const o = {
    fetch: opts.fetch || require('../src/node/https.js').fetch,
    token: opts.token !== undefined ? opts.token : process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '',
    file: path.resolve(opts.file || path.join(root, 'flow.html')),
    cue: opts.cue === 'off' ? null : contract.cueBinary(),
  };
  if (opts.cue === 'required' && !o.cue) throw new Error('no cue binary; expected cue on the PATH, in CUE, or in ~/go/bin; remedy: go install cuelang.org/go/cmd/cue@v0.11.1');
  const out = [];
  for (const c of list) out.push(await checkOne(c, o));
  return out;
}

if (require.main === module) {
  const a = process.argv.slice(2);
  const opt = (n) => { const i = a.indexOf('--' + n); return i >= 0 ? a[i + 1] : undefined; };
  check({ file: opt('file'), cue: opt('cue') }).then((r) => {
    for (const c of r) console.log(c.says.join('\n'));
    process.exitCode = r.some((c) => c.status === 'fail') ? 1 : 0;
  }, (e) => {
    console.error('consumers: ' + e.message);
    process.exitCode = 1;
  });
}

module.exports = { check, checkOne };

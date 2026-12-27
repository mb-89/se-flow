// A small GitHub for a flow.html that runs as a process of its own (node --require this file): it answers https.request
// from the issues of FAKE_HUB, a JSON file { issues: [..], comments: { n: [..] }, runs: { id: run } }, and writes each
// request that is no GET to FAKE_HUB.log, one JSON line each. Never the network.
'use strict';
const fs = require('fs');
const https = require('https');
const { EventEmitter } = require('events');

const file = process.env.FAKE_HUB;
// `node --test` runs each file under test/ by itself: without FAKE_HUB this one does nothing.
const home = file ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
let hub = home;

function answer(method, url, body) {
  const [, repo, p] = /^\/repos\/([^/]+\/[^/]+)\/?(.*)$/.exec(url.pathname) || [null, '', url.pathname];
  // Another repository answers from `others`, or as GitHub does for one that the token may not read.
  hub = repo && repo !== 'o/r' && home.others ? home.others[repo.toLowerCase()] : home;
  if (!hub) return null;
  if (/^contents\//.test(p)) { const text = (hub.contents || {})[p.slice(9)]; return text === undefined ? null : { content: Buffer.from(text).toString('base64') }; }
  if (method !== 'GET') fs.appendFileSync(`${file}.log`, `${JSON.stringify({ method, repo, path: p, body })}\n`);
  const one = /^issues\/(\d+)(?:\/(.*))?$/.exec(p);
  if (method === 'POST' && /dispatches$/.test(p)) return { workflow_run_id: 1234567 };
  if (/^git\/ref/.test(p)) return method === 'GET' && /work/.test(p) ? null : { object: { sha: 's' } };
  if (/^git\/commits/.test(p)) return { sha: 's', tree: { sha: 't' } };
  if (method !== 'GET') return one ? hub.issues.find((i) => i.number === Number(one[1])) || {} : { number: 99, html_url: 'https://github.com/o/r/pull/99' };
  if (!p) return { default_branch: 'main' };
  if (one && one[2]) return /^comments/.test(one[2]) ? (hub.comments || {})[one[1]] || [] : [];
  if (one) return hub.issues.find((i) => i.number === Number(one[1])) || null;
  if (p === 'issues') return hub.issues.filter((i) => i.labels.some((l) => l.name === url.searchParams.get('labels'))).slice((Number(url.searchParams.get('page') || 1) - 1) * 100, Number(url.searchParams.get('page') || 1) * 100);
  const run = /^actions\/runs\/(\d+)(\/jobs)?$/.exec(p);
  if (run && run[2]) return { jobs: [{ id: 1, name: 'run', status: 'completed', conclusion: 'success', steps: [] }] };
  if (run) return (hub.runs || {})[run[1]] || null;
  if (/\/runs$/.test(p)) return { workflow_runs: [] };
  if (p === 'actions/workflows') return { workflows: [] };
  if (/annotations$/.test(p)) return [{ title: 'started', message: 'on opus' }];
  return [];
}

if (hub) https.request = (target, init, done) => {
  const url = new URL(target);
  const req = new EventEmitter();
  let body = '';
  req.write = (c) => { body += c; };
  req.destroy = () => {};
  req.end = () => setImmediate(() => {
    const a = answer(init.method, url, body && JSON.parse(body));
    const res = Object.assign(new EventEmitter(), { statusCode: a === null ? 404 : 200, headers: { etag: '"e"' } });
    done(res);
    res.emit('data', Buffer.from(JSON.stringify(a === null ? { message: 'Not Found' } : a)));
    res.emit('end');
  });
  return req;
};

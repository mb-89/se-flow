// The page opens with no network once it was open before (SPEC R5.n). A browser runs this file only from a file of its
// own beside the page, so a host that wants it serves two files; the page works without it.
//
// The network goes first, past the browser's own cache: with a network, the page is always the newest one. Only when it
// fails, or gives no answer for WAIT_MS, the last page seen opens. A newer page that then still comes takes its place.
// It keeps the page alone: it never sees an answer of GitHub, and no token.
'use strict';
const WAIT_MS = 5000;
const PAGE = self.registration.scope;
const NAME = 'se-flow-page ' + PAGE;
// What a page of this tool holds, and an error page or the login of a hotel does not.
const OURS = 'id="flow-manifest"';

const kept = async () => (await caches.open(NAME)).match(PAGE);
// The page from the network, kept when it is one: { answer, newer: another text than the one kept }.
async function fromNetwork() {
  const answer = await fetch(PAGE, { cache: 'no-cache', credentials: 'same-origin' });
  const text = answer.ok ? await answer.clone().text() : '';
  if (!text.includes(OURS)) return { answer, ours: false };
  const old = await kept();
  const newer = !!old && (await old.text()) !== text;
  if (!old || newer) await (await caches.open(NAME)).put(PAGE, answer.clone());
  return { answer, ours: true, newer };
}

self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(fromNetwork().catch(() => {})); });
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.mode !== 'navigate' || u.origin + u.pathname !== PAGE) return;
  const net = fromNetwork();
  let late = false;
  e.waitUntil(net.then(async (r) => {
    if (!late || !r.newer) return;
    for (const c of await self.clients.matchAll()) c.postMessage('newer page');
  }, () => {}));
  e.respondWith((async () => {
    const old = await kept();
    if (!old) return (await net).answer;
    const slow = new Promise((ok) => setTimeout(() => { late = true; ok(null); }, WAIT_MS));
    const r = await Promise.race([net.catch(() => null), slow]);
    // A page that is gone (404) is gone; any other answer that is no page of ours stands back.
    return r && (r.ours || r.answer.status === 404) ? r.answer : old;
  })());
});

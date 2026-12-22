// The page (SPEC R5.d): the cockpit and its dictation, or the docs view (#docs). main.js calls boot() in the browser.
'use strict';

// With site/sw.js beside the page, the browser keeps the page for a time with no network (SPEC R5.n). Without that file,
// or from the disk, nothing changes. What the person typed is kept over the reload (cockpit.js keepTyped).
function keepPage() {
  if (!/^https?:$/.test(location.protocol) || !navigator.serviceWorker) return;
  navigator.serviceWorker.register('sw.js').catch(() => {});
  navigator.serviceWorker.addEventListener('message', (e) => { if (e.data === 'newer page') location.reload(); });
}

function boot() {
  keepPage();
  const docs = require('./docs.js');
  // Between the queues and the docs, the page starts afresh: the cockpit's timers and state stay out of the docs.
  window.addEventListener('hashchange', (e) => {
    const was = /#docs\b/.test(e.oldURL || ''), now = docs.isDocs();
    if (was !== now) location.reload();
  });
  if (docs.isDocs()) { docs.showDocs(); return; }
  require('./dictate.js');
  require('./cockpit.js').startCockpit();
}

module.exports = { boot };

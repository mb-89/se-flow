// The page (SPEC R5.d): the cockpit and its dictation, or the docs view (#docs). main.js calls boot() in the browser.
'use strict';

function boot() {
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

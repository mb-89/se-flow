// Dictation (SE PG16, IF4.g), as the cockpit had it: SE's se/internal/pages/frame/dictate.js. It sets
// window.SEDictate and starts itself.
// SE dictation (PG16, IF4.g): a round microphone bubble inside every field where a person writes. It uses the
// browser's own speech recognition (Chrome, Safari, Edge); where there is none, it shows how to use the device's
// dictation. It writes into the field only; it never sends. One source: se/internal/pages/frame/dictate.js.
(function () {
  'use strict';
  if (window.SEDictate) return;
  var CSS = '.dictate-wrap{position:relative;display:block}' +
    '.dictate-wrap>textarea,.dictate-wrap>input{vertical-align:top}' +
    '.dictate-wrap.inline{display:inline-block;vertical-align:middle}' +
    '.dictate{position:absolute;right:6px;bottom:6px;width:32px;height:32px;padding:0;margin:0;border-radius:50%;' +
    'display:grid;place-items:center;line-height:0;cursor:pointer;z-index:1;font:inherit;' +
    'background:var(--panel,ButtonFace);border:1px solid var(--line,GrayText);color:var(--muted,ButtonText)}' +
    '.dictate::after{content:"";position:absolute;inset:-6px;border-radius:50%}' +
    '.dictate-wrap.one .dictate{top:50%;bottom:auto;width:28px;height:28px;transform:translateY(-50%)}' +
    '.dictate svg{width:16px;height:16px}' +
    '.dictate:focus-visible{outline:2px solid var(--accent,Highlight);outline-offset:2px}' +
    '.dictate[aria-pressed="true"]{background:var(--bad,#d1242f);border-color:var(--bad,#d1242f);color:var(--on-bad,#fff);' +
    'box-shadow:0 0 0 4px color-mix(in srgb,var(--bad,#d1242f) 25%,transparent)}' +
    '.dictate-pop{position:absolute;right:0;bottom:calc(100% + 4px);max-width:min(300px,90vw);z-index:3;text-align:left;' +
    'font-size:14px;line-height:1.4;padding:6px 10px;border-radius:8px;border:1px solid var(--line,GrayText);' +
    'background:var(--bg,Canvas);color:var(--fg,CanvasText);box-shadow:0 4px 12px rgba(0,0,0,.15)}' +
    '.dictate-pop.hint{border-left:3px solid var(--warn,#9a6700)}' +
    '.dictate-pop i{opacity:.7}' +
    '@media (pointer:coarse){.dictate::after{inset:-7px}}';
  var MIC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" ' +
    'stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/>' +
    '<path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
  var ROOM = 40; // the padding the bubble needs at the field's right

  // hintFor gives the hint to the device's own dictation, from the user agent; touch marks an iPad that says Mac.
  function hintFor(ua, touch) {
    ua = String(ua || '');
    var pre = 'This browser has no dictation. ';
    if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (touch && /Macintosh/i.test(ua))) {
      return pre + 'Tap the microphone on your keyboard to speak.';
    }
    if (/Windows/i.test(ua)) return pre + 'Press Win+H to use the dictation of Windows.';
    if (/Macintosh|Mac OS X/i.test(ua)) return pre + 'Press Fn twice to use the dictation of your Mac.';
    return pre + 'Use Chrome, Edge or Safari, or the dictation of your system.';
  }

  function wants(f) {
    if (!f || f.__seDictate || f.readOnly || !f.parentNode) return false;
    if (f.getAttribute('data-dictate') === 'off') return false;
    if (f.tagName === 'TEXTAREA') return true;
    if (f.tagName !== 'INPUT') return false;
    var t = (f.getAttribute('type') || 'text').toLowerCase();
    return t === 'text' || t === 'search';
  }

  // A page whose fields change what they are for says where the words belong: SEDictate.home = function (field), asked when the
  // person starts to speak -> null, or { key, here(): whether the field still takes them, late(words): takes them when it does not }.
  var runs = []; // each dictation that has not ended: { st, rec, home, heard: the words that are not final yet, over }
  var active = null; // the one field that listens: the browser gives one microphone

  function attach(f) {
    if (!wants(f)) return;
    f.__seDictate = true;
    var cs = getComputedStyle(f);
    var one = f.tagName === 'INPUT';
    var wrap = document.createElement('span');
    var block = !one || cs.display === 'block' || cs.display === 'flex' || cs.display === 'grid';
    wrap.className = 'dictate-wrap' + (one ? ' one' : '') + (block ? '' : ' inline');
    f.parentNode.insertBefore(wrap, f);
    wrap.appendChild(f);
    if (cs.boxSizing !== 'border-box') f.style.boxSizing = 'border-box';
    f.style.paddingRight = ((parseFloat(cs.paddingRight) || 0) + ROOM) + 'px';
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dictate';
    btn.setAttribute('aria-label', 'Dictate');
    btn.setAttribute('aria-pressed', 'false');
    btn.innerHTML = MIC;
    var pop = document.createElement('div');
    pop.className = 'dictate-pop';
    pop.setAttribute('role', 'status');
    pop.hidden = true;
    wrap.appendChild(btn);
    wrap.appendChild(pop);
    var st = { f: f, btn: btn, pop: pop, rec: null, hint: false };
    f.__seDictateState = st;
    place(st);
    // The bubble never takes the focus from the field, so the cursor stays where the words go.
    btn.addEventListener('pointerdown', function (e) { e.preventDefault(); });
    btn.addEventListener('mousedown', function (e) { e.preventDefault(); });
    btn.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); toggle(st); });
    f.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && st.rec) { e.stopPropagation(); stop(st); }
    });
    f.addEventListener('blur', function () {
      if (st.rec) stop(st);
      setTimeout(function () { if (document.activeElement !== f && !st.rec) show(st, '', false); }, 200);
    });
    f.addEventListener('focus', function () { place(st); });
    f.addEventListener('input', function () { place(st); });
  }

  // place keeps the bubble inside the field's corner, clear of its margin and its scroll bar.
  function place(st) {
    var cs = getComputedStyle(st.f);
    var bl = parseFloat(cs.borderLeftWidth) || 0, br = parseFloat(cs.borderRightWidth) || 0;
    var bar = st.f.offsetWidth && st.f.clientWidth ? Math.max(0, st.f.offsetWidth - st.f.clientWidth - bl - br) : 0;
    st.btn.style.right = (6 + (parseFloat(cs.marginRight) || 0) + bar) + 'px';
    if (st.f.tagName === 'TEXTAREA') st.btn.style.bottom = (6 + (parseFloat(cs.marginBottom) || 0)) + 'px';
  }

  function show(st, text, hint, interim) {
    var p = st.pop;
    while (p.firstChild) p.removeChild(p.firstChild);
    st.hint = !!hint;
    p.className = 'dictate-pop' + (hint ? ' hint' : '');
    if (!text && !interim) { p.hidden = true; return; }
    p.appendChild(document.createTextNode(text));
    if (interim) {
      var i = document.createElement('i');
      i.textContent = interim;
      p.appendChild(document.createTextNode(' '));
      p.appendChild(i);
    }
    p.hidden = false;
  }

  function hint(st) {
    show(st, hintFor(navigator.userAgent, navigator.maxTouchPoints > 1), true);
    st.f.focus();
  }

  function toggle(st) {
    if (st.rec) { stop(st); return; }
    if (active && active !== st) stop(active);
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { hint(st); return; }
    var rec;
    try { rec = new SR(); } catch (e) { hint(st); return; }
    rec.lang = navigator.language || document.documentElement.lang || 'en';
    rec.continuous = true;
    rec.interimResults = true;
    var refused = false;
    var run = { st: st, rec: rec, home: window.SEDictate.home ? window.SEDictate.home(st.f) : null, heard: '', over: null };
    rec.onresult = function (e) {
      var interim = '';
      for (var k = e.resultIndex; k < e.results.length; k++) {
        var r = e.results[k];
        if (r.isFinal) put(run, r[0].transcript.trim());
        else interim += r[0].transcript;
      }
      run.heard = interim.trim();
      if (st.rec === rec) show(st, 'Listening:', false, run.heard);
    };
    rec.onerror = function (e) {
      if (st.rec !== rec) return;
      var err = e && e.error;
      if (err === 'not-allowed' || err === 'service-not-allowed' || err === 'network' || err === 'audio-capture' ||
        err === 'language-not-supported') { refused = true; hint(st); }
      else if (err === 'no-speech') { refused = true; show(st, 'Nothing heard.', false); }
    };
    rec.onend = function () {
      release(run, refused);
    };
    st.rec = rec;
    runs.push(run);
    active = st;
    st.btn.setAttribute('aria-pressed', 'true');
    st.btn.setAttribute('aria-label', 'Stop dictation');
    if (document.activeElement !== st.f) st.f.focus();
    show(st, 'Listening:', false, '');
    st.pop.hidden = false;
    try { rec.start(); } catch (e) { release(run); hint(st); }
  }

  // release: this dictation is over, or nobody waits for it any more. A word that still comes goes where it belongs.
  function release(run, keepHint) {
    var st = run.st;
    if (runs.indexOf(run) >= 0) runs.splice(runs.indexOf(run), 1);
    if (st.rec === run.rec) {
      st.rec = null;
      if (active === st) active = null;
      st.btn.setAttribute('aria-pressed', 'false');
      st.btn.setAttribute('aria-label', 'Dictate');
      if (!keepHint) show(st, '', false);
    }
    if (run.over) run.over();
  }

  function put(run, words) {
    if (!words) return;
    if (run.home && !run.home.here()) run.home.late(words); else insert(run.st.f, words);
  }

  var runsOf = function (key) { return runs.filter(function (r) { return r.home && r.home.key === key; }); };
  function halt(key) { runsOf(key).forEach(function (r) { stop(r.st); }); }

  // settle stops what still listens for `key` and waits for its last words, at most `ms`: a browser may never say that it has ended.
  // It gives null where nothing runs, else a promise of the words that were heard and did not come, or ''.
  function settle(key, ms) {
    var mine = runsOf(key);
    if (!mine.length) return null;
    return Promise.all(mine.map(function (r) {
      return new Promise(function (ok) {
        var t = setTimeout(function () { release(r); }, ms);
        r.over = function () { clearTimeout(t); ok(r.heard); };
        stop(r.st);
      });
    })).then(function (l) { return l.filter(Boolean).join(' '); });
  }

  function stop(st) {
    var rec = st.rec;
    if (!rec) return;
    try { rec.stop(); } catch (e) { if (rec.onend) rec.onend(); }
  }

  // insert puts the words in at the cursor, as typed text: undo works and the page gets its input event.
  function insert(f, words) {
    if (!words) return;
    var s = f.selectionStart == null ? f.value.length : f.selectionStart;
    var e = f.selectionEnd == null ? s : f.selectionEnd;
    var text = (s > 0 && !/\s$/.test(f.value.slice(0, s)) ? ' ' : '') + words;
    var done = false;
    if (document.activeElement === f) {
      try { done = document.execCommand('insertText', false, text); } catch (x) { done = false; }
    }
    if (!done) {
      f.setRangeText(text, s, e, 'end');
      f.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  function scan(root) {
    if (root.nodeType !== 1) return;
    if (root.matches && root.matches('textarea, input')) attach(root);
    var fs = root.querySelectorAll ? root.querySelectorAll('textarea, input') : [];
    for (var k = 0; k < fs.length; k++) attach(fs[k]);
  }

  function start() {
    if (!document.getElementById('se-dictate-css')) {
      var s = document.createElement('style');
      s.id = 'se-dictate-css';
      s.textContent = CSS;
      (document.head || document.documentElement).appendChild(s);
    }
    scan(document.body || document.documentElement);
    new MutationObserver(function (ms) {
      for (var k = 0; k < ms.length; k++) {
        var added = ms[k].addedNodes;
        for (var j = 0; j < added.length; j++) scan(added[j]);
      }
    }).observe(document.documentElement, { childList: true, subtree: true });
  }

  window.SEDictate = { hintFor: hintFor, attach: attach, home: null, halt: halt, settle: settle };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();

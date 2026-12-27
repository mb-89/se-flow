// A small stand-in for the page, for the tests of the page's modules that run in node: a tree of elements with texts, attributes and
// events, which a module can make, ask and click. It draws nothing: each box is as large as the test says (`box`, `clientWidth`), else 0. So
// a test here checks what a module says, asks and decides, never how that looks.
//
//   page()   puts a new document, window and the rest into the globals, and gives { document, window, el, $ }: `el` and `$` as the page's own
//            (src/page/cockpit.js). window.fire(type, more) is an event of the window
//   of an element: click(more), fire(type, more), and tell(selector): the text of each match
'use strict';

const camel = (s) => s.replace(/-([a-z])/g, (m, c) => c.toUpperCase());
const dashed = (s) => 'data-' + s.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());

// ---------- selectors: tag, #id, .class, [a], [a="b"], :not(...), :nth-child(n), :scope, :popover-open, a space, > and a comma ----------
const PART = /\*|[.#]?[\w-]+|\[([\w-]+)(?:="([^"]*)")?\]|:not\(([^)]*)\)|:nth-child\((\d+)\)|:[\w-]+/g;
function one(e, text, scope) {
  return [...text.matchAll(PART)].every(([p, name, value, not, nth]) => {
    if (p === '*') return true;
    if (p[0] === '#') return e.getAttribute('id') === p.slice(1);
    if (p[0] === '.') return e.classList.contains(p.slice(1));
    if (name) return value === undefined ? e.hasAttribute(name) : e.getAttribute(name) === value;
    if (not) return !one(e, not, scope);
    if (nth) return !!e.parentNode && e.parentNode.children[nth - 1] === e;
    if (p === ':scope') return e === scope;
    if (p === ':popover-open') return !!e.popped;
    if (p === ':focus-visible') return e === document.activeElement;
    if (p[0] === ':') throw new Error(`page-el: the selector ${p} is not known; expected one that the head of the file names; remedy: add it`);
    return e.tagName.toLowerCase() === p.toLowerCase();
  });
}
function meets(e, steps, scope) {
  const [last, ...rest] = steps;
  if (!one(e, last, scope)) return false;
  if (!rest.length) return true;
  if (rest[0] === '>') return !!e.parentNode && meets(e.parentNode, rest.slice(1), scope);
  for (let p = e.parentNode; p; p = p.parentNode) if (meets(p, rest, scope)) return true;
  return false;
}
const WORD = />|,|(?:\[[^\]]*\]|:not\([^)]*\)|[^\s>,[])+/g;
function matches(e, selector, scope) {
  const lists = [[]];
  for (const [w] of selector.matchAll(WORD)) if (w === ',') lists.push([]); else lists[lists.length - 1].unshift(w);
  return lists.some((steps) => meets(e, steps, scope));
}

class Target {
  constructor() { this.heard = []; }
  addEventListener(type, f, how) { this.heard.push({ type, f, first: how === true || !!(how && how.capture) }); }
  removeEventListener(type, f) { this.heard = this.heard.filter((h) => h.type !== type || h.f !== f); }
  // The event runs down from the window to this element and up again, as in a browser. false: something stopped its default.
  fire(type, more = {}) {
    const way = [];
    for (let e = this; e; e = e.parentNode) way.push(e);
    if (this !== window) way.push(window);
    let held = false, over = false, cut = false;
    const ev = { type, target: this, detail: 0, clientX: 0, clientY: 0, timeStamp: performance.now(), composedPath: () => way, ...more, preventDefault() { held = true; }, stopPropagation() { over = true; }, stopImmediatePropagation() { over = cut = true; } };
    const at = (e, first) => { ev.currentTarget = e; for (const h of e.heard.slice()) if (!cut && h.type === type && h.first === first) h.f(ev); };
    for (const e of way.slice().reverse()) if (!over) at(e, true);
    for (const e of ev.bubbles === false ? [this] : way) if (!over) at(e, false);
    return !held;
  }
}

class Element extends Target {
  constructor(tag) {
    super();
    Object.assign(this, { tagName: tag.toUpperCase(), parentNode: null, childNodes: [], attrs: new Map(), box: null, clientWidth: 0, clientHeight: 0, scrollTop: 0, value: '', disabled: false, popped: false, tabIndex: 0, unfolded: false });
    const props = new Map();
    this.style = { setProperty: (k, v) => props.set(k, String(v)), getPropertyValue: (k) => props.get(k) || '' };
    this.dataset = new Proxy({}, {
      get: (t, k) => (typeof k === 'string' && this.hasAttribute(dashed(k)) ? this.getAttribute(dashed(k)) : undefined), has: (t, k) => this.hasAttribute(dashed(k)),
      set: (t, k, v) => { this.setAttribute(dashed(k), v); return true; }, deleteProperty: (t, k) => { this.removeAttribute(dashed(k)); return true; },
      ownKeys: () => [...this.attrs.keys()].filter((k) => k.startsWith('data-')).map((k) => camel(k.slice(5))), getOwnPropertyDescriptor: (t, k) => ({ value: this.dataset[k], enumerable: true, configurable: true }),
    });
    const names = () => this.className.split(/\s+/).filter(Boolean);
    this.classList = {
      contains: (c) => names().includes(c), add: (...l) => { this.className = [...new Set(names().concat(l))].join(' '); }, remove: (...l) => { this.className = names().filter((c) => !l.includes(c)).join(' '); },
      toggle: (c, on = !names().includes(c)) => { this.classList[on ? 'add' : 'remove'](c); return on; },
    };
  }
  getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
  hasAttribute(k) { return this.attrs.has(k); }
  setAttribute(k, v) { this.attrs.set(k, String(v)); }
  removeAttribute(k) { this.attrs.delete(k); }
  get className() { return this.getAttribute('class') || ''; }
  set className(v) { this.setAttribute('class', v); }
  get id() { return this.getAttribute('id') || ''; }
  set id(v) { this.setAttribute('id', v); }
  get hidden() { return this.hasAttribute('hidden'); }
  set hidden(v) { if (v) this.setAttribute('hidden', ''); else this.removeAttribute('hidden'); }
  // A fold says that it opened or closed a moment later, as in a browser.
  get open() { return this.unfolded; }
  set open(v) { if (this.unfolded === !!v) return; this.unfolded = !!v; queueMicrotask(() => this.fire('toggle', { bubbles: false, newState: v ? 'open' : 'closed' })); }

  get children() { return this.childNodes.filter((c) => c instanceof Element); }
  get firstElementChild() { return this.children[0] || null; }
  get lastElementChild() { return this.children[this.children.length - 1] || null; }
  beside(by) { const all = this.parentNode ? this.parentNode.children : []; return all[all.indexOf(this) + by] || null; }
  get nextElementSibling() { return this.beside(1); }
  get previousElementSibling() { return this.beside(-1); }
  get textContent() { return this.childNodes.map((c) => (c instanceof Element ? c.textContent : c)).join(''); }
  set textContent(v) { this.replaceChildren(...(v == null || v === '' ? [] : [v])); }
  put(at, kids) {
    for (const k of kids) if (k instanceof Element) k.remove();
    const n = typeof at === 'function' ? at() : at;
    this.childNodes.splice(n, 0, ...kids.map((k) => (k instanceof Element ? k : String(k))));
    for (const k of kids) if (k instanceof Element) k.parentNode = this;
  }
  append(...kids) { this.put(() => this.childNodes.length, kids); }
  prepend(...kids) { this.put(0, kids); }
  before(...kids) { const up = this.parentNode; up.put(() => up.childNodes.indexOf(this), kids); }
  after(...kids) { const up = this.parentNode; up.put(() => up.childNodes.indexOf(this) + 1, kids); }
  replaceChildren(...kids) { for (const c of this.children) c.remove(); this.childNodes = []; this.append(...kids); }
  // What goes out of the page loses the focus.
  remove() { if (!this.parentNode) return; if (this.contains(document.activeElement)) document.activeElement = document.body; this.parentNode.childNodes = this.parentNode.childNodes.filter((c) => c !== this); this.parentNode = null; }
  contains(x) { for (let e = x; e; e = e.parentNode) if (e === this) return true; return false; }
  closest(selector) { for (let e = this; e; e = e.parentNode) if (e instanceof Element && matches(e, selector)) return e; return null; }
  matches(selector) { return matches(this, selector); }
  querySelectorAll(selector) { return this.children.flatMap((c) => [...(matches(c, selector, this) ? [c] : []), ...c.within(selector, this)]); }
  within(selector, scope) { return this.children.flatMap((c) => [...(matches(c, selector, scope) ? [c] : []), ...c.within(selector, scope)]); }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  tell(selector) { return this.querySelectorAll(selector).map((e) => e.textContent.replace(/\s+/g, ' ').trim()); }

  // `x`, `y`, `w` and `h` of the box that the test gave, or 0.
  getBoundingClientRect() { const { x = 0, y = 0, w = 0, h = 0 } = this.box || {}; return { left: x, top: y, width: w, height: h, right: x + w, bottom: y + h }; }
  getClientRects() { return this.box ? [this.getBoundingClientRect()] : []; }
  get offsetWidth() { return this.getBoundingClientRect().width; }
  get offsetHeight() { return this.getBoundingClientRect().height; }
  scrollIntoView() {}
  scrollBy() {}
  focus() { const was = document.activeElement; if (was === this) return; document.activeElement = this; if (was) was.fire('focusout', { relatedTarget: this }); this.fire('focus', { bubbles: false }); }
  showPopover() { this.popped = true; this.fire('toggle', { bubbles: false, newState: 'open' }); }
  hidePopover() { this.popped = false; this.fire('toggle', { bubbles: false, newState: 'closed' }); }
  // A click on the head of a fold turns it, where nobody says no.
  click(more) { if (this.disabled) return; const fold = this.closest('summary'); if (this.fire('click', more) && fold) fold.parentNode.open = !fold.parentNode.open; }
}

function page() {
  const window = new Target(), document = new Element('#document');
  // Before the first element: an event asks for the window.
  const put = (all) => { for (const [k, value] of Object.entries(all)) Object.defineProperty(globalThis, k, { value, configurable: true, writable: true }); };
  put({ window, document });
  Object.assign(document, { documentElement: new Element('html'), head: new Element('head'), body: new Element('body'), title: '', createElement: (t) => new Element(t), createElementNS: (ns, t) => new Element(t), getElementById: (id) => document.querySelector('#' + id) });
  document.activeElement = document.body;
  document.documentElement.append(document.head, document.body);
  document.append(document.documentElement);
  const more = { innerWidth: 412, innerHeight: 780, scrollY: 0, scrollBy() {}, scrollTo() {} };
  Object.assign(window, more);
  put({ ...more, addEventListener: window.addEventListener.bind(window), ResizeObserver: class { observe() {} }, getComputedStyle: () => ({ position: 'fixed', overflowY: 'visible', fontSize: '16px', fontFamily: 'sans-serif' }), CSS: { escape: (s) => s } });
  const el = (tag, attrs, ...kids) => {
    const e = document.createElement(tag);
    for (const k in attrs || {}) if (k === 'class') e.className = attrs[k]; else if (k === 'text') e.textContent = attrs[k]; else e.setAttribute(k, attrs[k]);
    for (const c of kids) if (c != null) e.append(c);
    return e;
  };
  return { document, window, el, $: (selector, root) => (root || document).querySelector(selector) };
}

module.exports = { page };

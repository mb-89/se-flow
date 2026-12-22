// A tap goes only to what the finger aimed at (SPEC R5.t). A list moves under a finger: a poll, a banner, a sort or an
// answer draws, and another card's button stands where the person saw theirs. So a pointer's click counts only if this
// button, for this card, has stood under the point for `ms` before the finger came down. The rule does not ask what
// moved it. A click without a pointer (detail 0) is a key: it goes to the focus, which does not move.
//
//   guardTaps({ boxes, selector, idOf, ms }): boxes: what holds the buttons, or is one, so that a long list costs little;
//   idOf(button) names the button and its card; ms 0 turns the rule off.
'use strict';

const NEAR = 24;                   // a second tap this near to the first, in px, is one of the same place

function guardTaps({ boxes, selector, idOf, ms }) {
  if (!ms) return;
  // Where each button on the screen stood, a few times in each `ms`: [{ at, stood: id -> its box }], the oldest first.
  let seen = [];
  function look() {
    if (document.hidden) return;
    const at = performance.now(), stood = new Map();
    const shown = (b) => { const r = b.getBoundingClientRect(); return r.width && r.bottom > 0 && r.top < innerHeight && r; };
    for (const box of document.querySelectorAll(boxes)) {
      if (!shown(box)) continue;
      for (const b of box.matches(selector) ? [box] : box.querySelectorAll(selector)) { const r = shown(b); if (r) stood.set(idOf(b), r); }
    }
    seen = seen.filter((s) => s.at > at - 2 * ms).concat({ at, stood });
  }
  setInterval(look, ms / 5);
  const holds = (r, x, y) => !!r && x >= r.left - 1 && x <= r.right + 1 && y >= r.top - 1 && y <= r.bottom + 1;
  // Whether `id` was under the point from `ms` before `t` on, in every look.
  function stood(looks, id, x, y, t) {
    const first = looks.filter((s) => s.at <= t - ms).pop();
    return !!first && looks.every((s) => s.at < first.at || holds(s.stood.get(id), x, y));
  }

  let down = null;                 // the finger that is on the screen: when it came, and the looks before it
  let last = null;                 // the tap before this one
  window.addEventListener('pointerdown', (e) => { down = { t: e.timeStamp, seen }; }, true);
  window.addEventListener('pointercancel', () => { down = null; }, true);
  window.addEventListener('click', (e) => {
    if (!e.detail || !e.target.closest) return;
    const b = e.target.closest(selector), id = b ? idOf(b) : null;
    const t = down ? down.t : e.timeStamp;
    const looks = down ? down.seen.concat(seen.filter((s) => s.at > down.t)) : seen;
    // What stood over the button and closed under the first tap, such as a menu: the second tap meant that.
    const again = last && t - last.t < ms && Math.hypot(e.clientX - last.x, e.clientY - last.y) < NEAR && last.id !== id && !last.el.getClientRects().length;
    last = { t: e.timeStamp, x: e.clientX, y: e.clientY, id, el: e.target };
    down = null;
    if (!b) return;
    // A browser gives a finger that lands beside a button to that button: its nearest edge is the point.
    const r = b.getBoundingClientRect(), to = (v, a, z) => Math.min(Math.max(v, a), z);
    if (!again && stood(looks, id, to(e.clientX, r.left, r.right), to(e.clientY, r.top, r.bottom), t)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
}

module.exports = { guardTaps };

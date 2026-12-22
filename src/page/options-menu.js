// The options menu of a table: a button, and a panel below it that a second click, Escape or a click outside closes.
// From obs-html (https://github.com/mb-89/obs-html, cef5a090, src/obs_html/options-menu.js; MIT, the same owner).
// Changed: a CommonJS module, and the caller draws the button's icon; the tap that closes the menu does nothing else; the
// panel stays under its button when the page moves, and closes when the focus leaves it.
'use strict';

function optionsMenu({ label, toggleClass, panelClass }) {
  const toggle = document.createElement('button');
  toggle.className = `options-menu-toggle ${toggleClass}`;
  toggle.type = 'button';
  toggle.setAttribute('aria-label', label);
  toggle.setAttribute('aria-expanded', 'false');
  toggle.title = label;
  const panel = document.createElement('div');
  panel.className = `options-menu ${panelClass}`;
  panel.setAttribute('popover', 'manual');
  panel.setAttribute('role', 'group');
  panel.setAttribute('aria-label', label);
  panel.hidden = true;
  const close = () => {
    if (!panel.hidden) panel.hidePopover();
    panel.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
  };
  const place = () => {
    if (panel.hidden) return;
    const anchor = toggle.getBoundingClientRect();
    const bounds = panel.getBoundingClientRect();
    panel.style.left = `${Math.max(8, Math.min(anchor.right - bounds.width, window.innerWidth - bounds.width - 8))}px`;
    panel.style.top = `${anchor.bottom + 4}px`;
    panel.style.setProperty('--options-menu-available-height', `${Math.max(0, window.innerHeight - anchor.bottom - 12)}px`);
  };
  toggle.addEventListener('click', () => {
    if (!panel.hidden) { close(); return; }
    panel.hidden = false;
    panel.showPopover();
    place();
    toggle.setAttribute('aria-expanded', 'true');
  });
  for (const type of ['scroll', 'resize']) window.addEventListener(type, place, { passive: true });
  const outside = (node) => !toggle.contains(node) && !panel.contains(node);
  // The rest of the tap that closed the menu. A click without a pointer (detail 0) is a key: it always counts.
  let closing = false;
  window.addEventListener('pointerdown', (event) => {
    closing = !panel.hidden && outside(event.target);
    if (closing) close();
  }, true);
  window.addEventListener('pointercancel', () => { closing = false; }, true);
  for (const type of ['mousedown', 'click']) window.addEventListener(type, (event) => {
    if (!closing || !event.detail) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (type === 'click') closing = false;
  }, true);
  panel.addEventListener('focusout', (event) => { if (event.relatedTarget && outside(event.relatedTarget)) close(); });
  document.addEventListener('keydown', (event) => {
    // The first Escape closes a list that is open in the panel.
    if (event.key !== 'Escape' || panel.hidden || panel.querySelector(':popover-open')) return;
    const inside = panel.contains(document.activeElement);
    close();
    if (inside) toggle.focus();
  });
  return { toggle, panel, close };
}

module.exports = { optionsMenu };

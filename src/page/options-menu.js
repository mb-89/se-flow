// The options menu of a table: a button, and a panel below it that a second click, Escape or a click outside closes.
// From obs-html (https://github.com/mb-89/obs-html, cef5a090, src/obs_html/options-menu.js; MIT, the same owner).
// Changed: a CommonJS module, and the caller draws the button's icon.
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
  toggle.addEventListener('click', () => {
    if (!panel.hidden) { close(); return; }
    panel.hidden = false;
    panel.showPopover();
    const anchor = toggle.getBoundingClientRect();
    const bounds = panel.getBoundingClientRect();
    panel.style.left = `${Math.max(8, Math.min(anchor.right - bounds.width, window.innerWidth - bounds.width - 8))}px`;
    panel.style.top = `${anchor.bottom + 4}px`;
    panel.style.setProperty('--options-menu-available-height', `${Math.max(0, window.innerHeight - anchor.bottom - 12)}px`);
    toggle.setAttribute('aria-expanded', 'true');
  });
  document.addEventListener('pointerdown', (event) => {
    if (!toggle.contains(event.target) && !panel.contains(event.target)) close();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || panel.hidden) return;
    const inside = panel.contains(document.activeElement);
    close();
    if (inside) toggle.focus();
  });
  return { toggle, panel, close };
}

module.exports = { optionsMenu };

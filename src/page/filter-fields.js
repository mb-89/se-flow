// The filter fields of a table: one pill per field with the number of its values; a tap lists the values with their counts.
// From obs-html (https://github.com/mb-89/obs-html, cef5a090, src/obs_html/filter-fields.js; MIT, the same owner).
// Changed: a CommonJS module; a poll that brings other counts keeps the open list and the focus; a pill shows that a value
// of its field is picked, for this menu has no query line that would say it; the list follows its pill when the page moves.
'use strict';

// facets: [{ key, label, values: [[value, count]], more: a count is the least there is }]; draw(facets) shows them.
function filterFields({ el, container, onSelect, isSelected }) {
  let drawn = null;
  let place = () => {};
  for (const [on, type] of [[window, 'scroll'], [window, 'resize'], [container.parentElement || container, 'scroll']]) on.addEventListener(type, () => place(), { passive: true });

  function field({ key, label, values, more }) {
    const num = (n) => n + (more ? '+' : '');
    const trigger = el('button', { type: 'button', class: 'pill', 'data-field': key, 'aria-expanded': 'false', 'aria-label': label + ', ' + values.length + ' values' }, label, el('small', { text: num(values.length) }));
    const menu = el('div', { class: 'filter-values', popover: 'auto', role: 'menu', 'aria-label': label });
    menu.append(...values.map(([v, n]) => {
      const b = el('button', { type: 'button', 'data-value': v, role: 'menuitemcheckbox' }, el('span', { text: v }), el('small', { text: num(n) }));
      b.addEventListener('click', () => { onSelect(key, v); mark(); });
      return b;
    }));
    const stand = () => {
      const at = trigger.getBoundingClientRect(), size = menu.getBoundingClientRect();
      menu.style.left = `${Math.max(8, Math.min(at.left, window.innerWidth - size.width - 8))}px`;
      menu.style.top = `${at.bottom + 4 + size.height <= window.innerHeight - 8 ? at.bottom + 4 : Math.max(8, at.top - size.height - 4)}px`;
    };
    const show = () => {
      menu.style.minWidth = `${trigger.offsetWidth}px`;
      menu.showPopover();
      trigger.setAttribute('aria-expanded', 'true');
      place = stand;
      stand();
    };
    // The press on the pill closes the open list by itself; its click does not open it again.
    let wasOpen = false;
    trigger.addEventListener('pointerdown', () => { wasOpen = menu.matches(':popover-open'); });
    trigger.addEventListener('click', () => {
      if (wasOpen || menu.matches(':popover-open')) menu.hidePopover(); else show();
      wasOpen = false;
    });
    menu.addEventListener('toggle', (e) => { if (e.newState === 'closed') { trigger.setAttribute('aria-expanded', 'false'); if (place === stand) place = () => {}; } });
    return { key, trigger, menu, show, box: el('div', { class: 'filter-field' }, trigger, menu) };
  }

  let fields = [];
  function mark() {
    for (const f of fields) {
      for (const b of f.menu.children) b.setAttribute('aria-checked', String(isSelected(f.key, b.dataset.value)));
      f.trigger.dataset.picked = f.menu.querySelector('[aria-checked="true"]') ? '1' : '';
    }
  }
  return {
    draw(facets) {
      const sig = JSON.stringify(facets);
      if (sig !== drawn) {
        drawn = sig;
        const open = fields.find((f) => f.menu.matches(':popover-open'));
        const had = container.contains(document.activeElement) ? document.activeElement.dataset : {};
        const scrolled = open ? open.menu.scrollTop : 0;
        fields = facets.map(field);
        container.replaceChildren(...fields.map((f) => f.box));
        const again = open && fields.find((f) => f.key === open.key);
        if (again) { again.show(); again.menu.scrollTop = scrolled; }
        const f = had.field ? fields.find((x) => x.key === had.field) : again;
        const to = f && (had.field ? f.trigger : had.value && [...f.menu.children].find((b) => b.dataset.value === had.value));
        if (to) to.focus({ preventScroll: true });
      }
      mark();
    },
  };
}

module.exports = { filterFields };

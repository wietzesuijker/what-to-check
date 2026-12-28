import { el, svg } from './dom.js';
import { lang, num, pct } from './i18n.js';

export const once = (n, digits = 1) => n.toLocaleString(lang() === 'nl' ? 'nl-NL' : 'en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits });
export const ratio = ([, , ...values], digits) => { const [value, low, high] = values.map((n) => once(n, digits)); return `${value} (${low}–${high})`; };
// A dash between figures below zero reads as a minus.
export const points = (values) => {
  const [value, low, high] = values.map((share) => once(share * 100).replace('-', '−'));
  return `${value} (${low} ${lang() === 'nl' ? 'tot' : 'to'} ${high})`;
};
// Safari does not let the keyboard scroll a wide table, so a table that does not fit can take the focus.
const fits = new ResizeObserver((entries) => entries.forEach(({ target }) => { const box = target.closest('.scroll'); box.tabIndex = box.scrollWidth > box.clientWidth ? 0 : -1; }));
export const scroll = (table) => {
  const box = el('div', { class: 'scroll', role: 'group', 'aria-label': [...table.tHead.querySelectorAll('th')].map((cell) => cell.textContent).join(', ') }, table);
  fits.observe(box);
  fits.observe(table);
  return box;
};
// The first cell of a row names it.
export const table = (head, rows, kind = 'tested') => scroll(el('table', { class: kind },
  el('thead', {}, el('tr', {}, head.map((text) => el('th', { scope: 'col' }, text)))),
  el('tbody', {}, rows.map(([first, ...cells]) => el('tr', {}, el('th', { scope: 'row' }, first), cells.map((cell) => el('td', {}, cell)))))));
export const share = ([value, low, high]) => `${pct(value)} (${pct(low)}–${pct(high)})`;
export const small = (part, whole) => (part / whole).toLocaleString(lang() === 'nl' ? 'nl-NL' : 'en-GB', { style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const of = (part, whole) => `${num(part)} ${lang() === 'nl' ? 'van' : 'of'} ${num(whole)}`;
export const dot = (props) => svg('circle', { r: 5, ...props });
export const legend = (kind) => { const node = svg('svg', { width: 14, height: 14, 'aria-hidden': 'true' }); node.append(dot({ cx: 7, cy: 7, class: kind })); return node; };
export const gap = ({ if_flagged: [share, low, high], otherwise: [rest] }) => {
  const at = (value) => `${value * 100}%`;
  const node = svg('svg', { height: 24, 'aria-hidden': 'true' });
  node.append(svg('line', { x1: '0%', x2: '100%', y1: 12, y2: 12, class: 'axis' }), svg('line', { x1: at(low), x2: at(high), y1: 12, y2: 12, class: 'range' }), dot({ cx: at(rest), cy: 12, class: 'rest' }), dot({ cx: at(share), cy: 12, class: 'odd' }));
  return node;
};
export const fold = (summary, ...nodes) => el('details', {}, el('summary', {}, summary), nodes);
export function years(head, rows) {
  return scroll(el('table', {},
    el('thead', {}, el('tr', {}, head.map((text) => el('th', { scope: 'col' }, text)))),
    el('tbody', {}, rows.map(([year, all, auto]) => {
      const bar = el('span');
      bar.style.width = `${(100 * auto) / all}%`;
      return el('tr', { title: `${num(auto)} / ${num(all)}` }, el('td', {}, String(year)), el('td', { class: 'bar' }, bar), el('td', {}, pct(auto / all)));
    }))));
}

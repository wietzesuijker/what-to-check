// Two small pictures per record: where and when experts approved the species, with this record marked.
import { el, svg } from './dom.js';
import { date, num, t } from './i18n.js';

// Bits in the flag of a record.
export const OFF_SEASON = 1, GAP = 2;
const NS = 10, EW = 6.13;
export const inFrame = ([, y]) => y < 1073; // Below 53.65 degrees north. Further out is only open sea.
let frame;

export function grid(squares) {
  if (frame) return frame;
  const inside = squares.filter(inFrame);
  const xs = inside.map((s) => s[0]), ys = inside.map((s) => s[1]);
  const left = Math.min(...xs), top = Math.max(...ys);
  frame = {
    left, top, NS, EW,
    X: (x) => (x - left) * EW,
    Y: (y) => (top - y) * NS,
    viewBox: `-2 -2 ${(Math.max(...xs) - left + 1) * EW + 4} ${(top - Math.min(...ys) + 1) * NS + 4}`,
  };
  frame.path = (list) => list.map(([x, y]) => `M${frame.X(x).toFixed(1)} ${frame.Y(y)}h${EW}v${NS}h${-EW}z`).join('');
  return frame;
}

let land;
export function place(squares, steps, square, km) {
  const g = grid(squares);
  land ??= g.path(squares.filter((s) => s[2] >= 0 && inFrame(s)));
  let at = 0;
  const known = steps.map((step) => squares[at += step]).filter(inFrame);
  const [x, y] = squares[square];
  const label = t('placeAlt', num(steps.length), km ? num(km) : null);
  const map = svg('svg', { viewBox: g.viewBox, role: 'img', 'aria-label': label, class: 'mini' });
  map.append(
    svg('path', { d: land, class: 's0' }),
    svg('path', { d: g.path(known), class: 'known' }),
    svg('circle', { cx: g.X(x + 0.5), cy: g.Y(y - 0.5), r: 17, class: 'here' }),
  );
  return el('figure', {}, map, el('figcaption', {}, t('where')));
}

export function season(counts, year, day) {
  const W = 180, H = 60, wide = W / counts.length;
  const most = Math.max(...counts, 1);
  const chart = svg('svg', { viewBox: `0 -16 ${W} ${H + 34}`, role: 'img', 'aria-label': t('seasonAlt', date(year, day)), class: 'mini' });
  const bars = counts.map((n, i) => (n ? `M${(i * wide + 0.5).toFixed(1)} ${H}v${-Math.max(1.5, (n / most) * H).toFixed(1)}h${wide - 1}V${H}z` : '')).join('');
  const x = ((day - 0.5) / 366) * W;
  chart.append(
    svg('path', { d: bars, class: 'known' }),
    svg('path', { d: `M0 ${H + 0.5}H${W}`, class: 'axis' }),
    svg('path', { d: `M${x} -4V${H}`, class: 'today' }),
    svg('circle', { cx: x, cy: -8, r: 5, class: 'here' }),
  );
  t('quarters').forEach((name, i) => {
    const label = svg('text', { x: i * 45 + 1, y: H + 14 });
    label.textContent = name;
    chart.append(label);
  });
  return el('figure', {}, chart, el('figcaption', {}, t('when')));
}

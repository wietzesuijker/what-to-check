// Interactive local neighbourhood plate map for #nakijken when a location is active.
import { el, svg } from './dom.js';
import { num, t } from './i18n.js';
import { grid, inFrame } from './evidence.js';
import { nearestSquare } from './locate.js';
import { bare, placeName } from './names.js';

const KM_PER_DEG_LAT = 111.32;
const KM_PER_DEG_LON = 111.32 * Math.cos((52.15 * Math.PI) / 180);

// Pure layout model so node tests can verify bounds, square counts, label spacing and bridge links.
export function buildNearMapModel({ loc, km, rows, meta, group }) {
  const g = grid(meta.squares);
  const cx = g.X(loc.lon * 20);
  // Y() gives the northern edge of a square, so a point lies one square lower.
  const cy = g.Y(loc.lat * 20 - 1);
  const spanKm = Number.isFinite(km) ? Math.max(12, Math.min(60, km * 1.18)) : 55;
  const rx = (spanKm / KM_PER_DEG_LON) * 20 * g.EW;
  const ry = (spanKm / KM_PER_DEG_LAT) * 20 * g.NS;
  const half = Math.max(rx, ry);
  const minX = cx - half * 1.35, maxX = cx + half * 1.35;
  const minY = cy - half * 1.05, maxY = cy + half * 1.05;
  const width = maxX - minX, height = maxY - minY;

  const counts = new Map();
  for (const row of rows) {
    const sq = row[0][2];
    counts.set(sq, (counts.get(sq) ?? 0) + 1);
  }
  const maxCount = Math.max(1, ...counts.values());

  const land = [];
  const active = [];
  for (let i = 0; i < meta.squares.length; i++) {
    const sq = meta.squares[i];
    if (!inFrame(sq)) continue;
    const x = g.X(sq[0]), y = g.Y(sq[1]);
    if (x + g.EW < minX || x > maxX || y + g.NS < minY || y > maxY) continue;
    if (sq[2] >= 0) land.push(sq);
    const n = counts.get(i);
    if (n) {
      const level = maxCount === 1 ? 2 : 1 + Math.min(3, Math.floor((n / maxCount) * 3.99));
      active.push({ square: i, x, y, n, level });
    }
  }

  // Pick up to 5 largest nearby towns with minimum visual separation and full edge clearance.
  const labels = [];
  const estFont = Math.max(4.5, width * 0.036);
  const minSepX = width * 0.24, minSepY = height * 0.18;
  for (const [rawName, x, y] of meta.places ?? []) {
    const name = bare(rawName);
    const halfW = Math.max(width * 0.08, name.length * estFont * 0.32);
    const px = g.X(x + 0.5), py = g.Y(y - 0.5);
    if (px - halfW < minX + width * 0.03 || px + halfW > maxX - width * 0.03 || py < minY + height * 0.14 || py > maxY - height * 0.08) continue;
    if (labels.some((o) => Math.abs(o.x - px) < minSepX && Math.abs(o.y - py) < minSepY)) continue;
    labels.push({ name, x: px, y: py });
    if (labels.length >= 5) break;
  }

  const homeSquare = nearestSquare(loc.lat, loc.lon, meta.squares).index;
  const bridgeParams = new URLSearchParams();
  if (homeSquare >= 0) {
    const [sx, sy] = meta.squares[homeSquare];
    bridgeParams.set('square', `${sx},${sy}`);
  }
  bridgeParams.set('nophoto', '1');
  if (group && group !== 'all') bridgeParams.set('group', group);
  const bridgeHref = `#kaart?${bridgeParams}`;

  const radX = Number.isFinite(km) ? (km / KM_PER_DEG_LON) * 20 * g.EW : 0;
  const radY = Number.isFinite(km) ? (km / KM_PER_DEG_LAT) * 20 * g.NS : 0;

  return {
    g, cx, cy, minX, minY, width, height, radX, radY, land, active, labels, homeSquare, bridgeHref,
    totalSpots: active.reduce((sum, cell) => sum + cell.n, 0),
    totalSquares: active.length,
  };
}

// Left and right walk all drawn squares row by row, so every square can be reached.
// Up and down take the nearest square in that direction.
export function nextCell(cells, from, key) {
  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    const order = [...cells].sort((a, b) => a.y - b.y || a.x - b.x);
    return order[order.indexOf(from) + (key === 'ArrowRight' ? 1 : -1)] ?? null;
  }
  const dy = key === 'ArrowDown' ? 1 : -1;
  let best = null, least = Infinity;
  for (const cell of cells) {
    const ahead = (cell.y - from.y) * dy;
    const aside = Math.abs(cell.x - from.x);
    if (ahead > 0.01 && ahead + 2 * aside < least) { best = cell; least = ahead + 2 * aside; }
  }
  return best;
}

export function renderNearMap({ container, loc, km, rows, meta, pinnedSquare, activeSquare, onPin, group, placeLabel }) {
  if (!loc) {
    container.hidden = true;
    container.replaceChildren();
    return;
  }
  const m = buildNearMapModel({ loc, km, rows, meta, group });
  // One stop for the Tab key, arrow keys move between squares. A redraw keeps the focus in the map.
  const held = container.contains(document.activeElement) ? document.activeElement.tagName : null;
  const has = (square) => m.active.some((cell) => cell.square === square);
  const entry = [held ? Number(document.activeElement.dataset.square ?? pinnedSquare ?? activeSquare) : null, pinnedSquare, activeSquare]
    .find((square) => square !== null && has(square)) ?? m.active[0]?.square;
  const rects = new Map();
  const fontSize = Math.max(4.5, m.width * 0.036);
  const stroke = Math.max(0.4, m.width * 0.004);
  const label = t('nearMapAlt', placeLabel, num(m.totalSpots), num(m.totalSquares));

  const map = svg('svg', {
    viewBox: `${m.minX.toFixed(1)} ${m.minY.toFixed(1)} ${m.width.toFixed(1)} ${m.height.toFixed(1)}`,
    class: 'near-svg',
    role: 'group',
    'aria-label': label,
  });

  if (m.land.length) map.append(svg('path', { d: m.g.path(m.land), class: 's0' }));
  if (m.radX > 0) {
    map.append(svg('ellipse', {
      cx: m.cx.toFixed(1), cy: m.cy.toFixed(1), rx: m.radX.toFixed(1), ry: m.radY.toFixed(1),
      class: 'near-ring', 'stroke-width': (stroke * 1.4).toFixed(2),
      'stroke-dasharray': `${(stroke * 5).toFixed(1)} ${(stroke * 4).toFixed(1)}`,
    }));
  }

  for (const cell of m.active) {
    const pinned = pinnedSquare === cell.square;
    const current = activeSquare === cell.square;
    const where = placeName(meta.squares[cell.square], meta);
    const rect = svg('rect', {
      x: cell.x.toFixed(1), y: cell.y.toFixed(1), width: m.g.EW, height: m.g.NS,
      class: `s${cell.level} near-cell${pinned ? ' pinned' : ''}${current ? ' current' : ''}`,
      role: 'button', tabindex: cell.square === entry ? '0' : '-1', 'data-square': cell.square,
      'aria-pressed': String(pinned),
      'aria-label': t('nearMapSquare', where, num(cell.n)),
      'stroke-width': (pinned ? stroke * 3 : current ? stroke * 2 : stroke).toFixed(2),
    });
    const pick = () => onPin(pinned ? null : cell.square);
    rect.addEventListener('click', pick);
    rect.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); pick(); }
      if (!event.key.startsWith('Arrow') || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      event.stopPropagation();
      const to = nextCell(m.active, cell, event.key);
      if (!to) return;
      rect.setAttribute('tabindex', '-1');
      rects.get(to.square).setAttribute('tabindex', '0');
      rects.get(to.square).focus();
    });
    rects.set(cell.square, rect);
    rect.append(svg('title', {}, t('nearMapSquare', where, num(cell.n))));
    map.append(rect);
  }

  map.append(svg('circle', {
    cx: m.cx.toFixed(1), cy: m.cy.toFixed(1), r: (stroke * 4.5).toFixed(2),
    class: 'near-pin', 'stroke-width': (stroke * 2).toFixed(2), 'aria-hidden': 'true',
  }));

  for (const town of m.labels) {
    const text = svg('text', {
      x: town.x.toFixed(1), y: town.y.toFixed(1),
      'font-size': fontSize.toFixed(1), 'stroke-width': (fontSize * 0.24).toFixed(2),
      class: 'near-town', 'aria-hidden': 'true',
    });
    text.textContent = town.name;
    map.append(text);
  }

  const info = el('div', { class: 'near-map-info' });
  if (pinnedSquare !== null) {
    const pinnedWhere = placeName(meta.squares[pinnedSquare], meta);
    const pinnedCount = m.active.find((c) => c.square === pinnedSquare)?.n ?? 0;
    info.append(
      el('p', {}, el('b', {}, t('nearMapPinned', pinnedWhere, num(pinnedCount))), ' ',
        el('button', { type: 'button', class: 'link', onclick: () => onPin(null) }, t('nearMapReset'))),
    );
  } else {
    info.append(
      el('p', {}, m.totalSquares
        ? t('nearMapSummary', placeLabel, num(m.totalSpots), num(m.totalSquares))
        : rows.length ? t('nearMapOutside', num(rows.length)) : t('nearMapEmpty', placeLabel)),
    );
  }
  if (m.homeSquare >= 0) {
    info.append(el('p', { class: 'near-map-bridge' },
      el('a', { href: m.bridgeHref }, t('nearMapBridge', placeLabel))));
  }

  container.hidden = false;
  container.replaceChildren(el('div', { class: 'plate near-plate' }, map), info);
  if (held) (info.querySelector(held) ?? rects.get(entry))?.focus({ preventScroll: true });
}

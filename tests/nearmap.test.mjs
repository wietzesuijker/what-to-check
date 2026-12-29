import assert from 'node:assert/strict';
import test from 'node:test';

import { buildNearMapModel, nextCell } from '../site/nearmap.js';

const META = {
  squares: [
    [102, 1041, 0], // Utrecht square (lon 5.10, lat 52.05)
    [103, 1041, 0], // Zeist square (lon 5.15, lat 52.05)
    [102, 1042, 0], // Maarssen square (lon 5.10, lat 52.10)
    [130, 1064, 1], // Groningen square (far outside 25 km)
  ],
  provinces: ['Utrecht', 'Groningen'],
  places: [
    ['Utrecht', 102, 1041],
    ['Zeist', 104, 1041],
    ['Groningen', 131, 1064],
  ],
};

test('buildNearMapModel buckets active squares, excludes distant towns, and builds #kaart bridge', () => {
  const rows = [
    [[1, 0, 0]],
    [[2, 1, 0]],
    [[3, 2, 1]],
  ];
  const m = buildNearMapModel({
    loc: { lat: 52.0907, lon: 5.1214 },
    km: 25,
    rows,
    meta: META,
    group: 'butterflies',
  });
  assert.equal(m.totalSpots, 3);
  assert.equal(m.totalSquares, 2);
  assert.equal(m.active.length, 2);
  assert.equal(m.active.find((c) => c.square === 0).n, 2);
  assert.equal(m.active.find((c) => c.square === 1).n, 1);
  assert.ok(m.labels.some((l) => l.name === 'Utrecht'));
  assert.ok(!m.labels.some((l) => l.name === 'Groningen'));
  assert.equal(m.homeSquare, 0);
  assert.equal(m.bridgeHref, '#kaart?square=102%2C1041&nophoto=1&group=butterflies');
});

test('buildNearMapModel omits group param when group is all and handles empty rows', () => {
  const m = buildNearMapModel({
    loc: { lat: 52.0907, lon: 5.1214 },
    km: Infinity,
    rows: [],
    meta: META,
    group: 'all',
  });
  assert.equal(m.totalSpots, 0);
  assert.equal(m.totalSquares, 0);
  assert.equal(m.radX, 0);
  assert.equal(m.bridgeHref, '#kaart?square=102%2C1041&nophoto=1');
});

test('the pin falls inside the square that holds the location', () => {
  const m = buildNearMapModel({ loc: { lat: 52.0907, lon: 5.1214 }, km: 25, rows: [[[1, 0, 0]]], meta: META, group: 'all' });
  const home = m.active[0];
  assert.ok(m.cx > home.x && m.cx < home.x + m.g.EW);
  assert.ok(m.cy > home.y && m.cy < home.y + m.g.NS);
});

test('arrow keys move to the nearest square in their direction and stop at the edge', () => {
  const [a, b, c] = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }];
  assert.equal(nextCell([a, b, c], a, 'ArrowRight'), b);
  assert.equal(nextCell([a, b, c], a, 'ArrowDown'), c);
  assert.equal(nextCell([a, b, c], a, 'ArrowLeft'), null);
});

test('every square can be reached from the first with the right arrow, also one far from the rest', () => {
  const cells = [{ x: 90, y: 5 }, { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }, { x: 10, y: 10 }];
  const seen = [];
  for (let at = cells[1]; at; at = nextCell(cells, at, 'ArrowRight')) seen.push(at);
  assert.equal(new Set(seen).size, cells.length);
  assert.equal(nextCell(cells, cells[1], 'ArrowDown'), cells[3]);
});

test('the summary counts only squares that are drawn', () => {
  const m = buildNearMapModel({ loc: { lat: 52.0907, lon: 5.1214 }, km: Infinity, rows: [[[1, 0, 0]], [[2, 0, 3]]], meta: META, group: 'all' });
  assert.deepEqual([m.totalSpots, m.totalSquares, m.active.length], [1, 1, 1]);
});

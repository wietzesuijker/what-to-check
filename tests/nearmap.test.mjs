import assert from 'node:assert/strict';
import test from 'node:test';

import { buildNearMapModel } from '../site/nearmap.js';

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

import assert from 'node:assert/strict';
import test from 'node:test';
import { ACTIVE_PCT, PERIODS, gapColumn, seasonNeighbors, seasonShare, sortFieldRows, todayBin } from '../site/field.js';

test('todayBin maps dates across the year into 0..35 ten-day periods', () => {
  assert.equal(todayBin(new Date(Date.UTC(2026, 0, 1))), 0);
  assert.equal(todayBin(new Date(Date.UTC(2026, 0, 10))), 0);
  assert.equal(todayBin(new Date(Date.UTC(2026, 0, 11))), 1);
  assert.equal(todayBin(new Date(Date.UTC(2026, 11, 28))), PERIODS - 1);
  assert.equal(todayBin(new Date(Date.UTC(2026, 11, 31))), PERIODS - 1);
});

test('seasonShare decodes base-36 percentages and rejects missing or malformed strings', () => {
  const summer = '0'.repeat(18) + 'k' + '0'.repeat(17); // 'k' = 20%
  assert.equal(seasonShare(summer, 18), 20);
  assert.equal(seasonShare(summer, 0), 0);
  assert.equal(seasonShare('', 18), null);
  assert.equal(seasonShare('short', 0), null);
});

test('sortFieldRows puts active-season photo-less species ahead of off-season Red List species', () => {
  const bin = 35; // late December
  const species = [
    ['Summerus red', 'Zomersoort', 'CR', 0],
    ['Winterus plain', 'Wintersoort', null, 0],
    ['Winterus peak', 'Pieksoort', null, 0],
  ];
  const seasons = [
    '0'.repeat(18) + 'z' + '0'.repeat(17), // 0% in Dec
    '0'.repeat(35) + '8', // 8% in Dec (>= ACTIVE_PCT)
    '0'.repeat(35) + 'm', // 22% in Dec (>= ACTIVE_PCT)
  ];
  const rows = [
    [0, 1, 0, 2, 1, 0, 2025],
    [1, 1, 0, 1, 0, 0, 2023],
    [2, 1, 0, 1, 0, 0, 2024],
  ];
  const ordered = sortFieldRows(rows, seasons, species, bin);
  assert.deepEqual(ordered.map((r) => r[0]), [2, 1, 0]);
  assert.ok(seasonShare(seasons[ordered[0][0]], bin) >= ACTIVE_PCT);
});

test('seasonNeighbors counts species in season over all groups, inside the map and within the filter', () => {
  const squares = [
    [10, 1072, 1], // center (idx 0)
    [11, 1072, 1], // east (idx 1)
    [10, 1071, 1], // south (idx 2)
    [10, 1073, 1], // north, outside the map (idx 3)
  ];
  const at = new Map(squares.map(([x, y], i) => [`${x},${y}`, i]));
  const winter = '0'.repeat(35) + '8', summer = '0'.repeat(18) + 'z' + '0'.repeat(17);
  const row = (species, square, photo = 0, flags = 0) => [species, square, photo, 1, flags, 0, 2025];
  const files = [
    { season: [winter, summer], lone: [row(0, 1), row(1, 1), row(1, 2), row(0, 3)] },
    { season: [winter, winter, winter], lone: [row(0, 2), row(1, 2, 0, 2), row(2, 2, 1)] },
  ];
  assert.deepEqual(seasonNeighbors(0, files, squares, at, undefined, 35), [[2, 2], [1, 1]]);
  assert.deepEqual(seasonNeighbors(0, files, squares, at, (r) => !(r[4] & 2), 35), [[2, 1], [1, 1]]);
  assert.deepEqual(seasonNeighbors(0, files, squares, at, undefined, 5), []);
  const east = { season: [winter, winter, winter], lone: [row(0, 1), row(1, 1), row(2, 1)] };
  assert.deepEqual(seasonNeighbors(0, [...files, east], squares, at, undefined, 35), [[1, 4], [2, 2]]);
});

test('gapColumn finds the count of species without a photo for every filter', () => {
  assert.deepEqual([2, 3, 4, 5, 6, 7, 8, 9].map(gapColumn), [6, 7, 8, 9, 6, 7, 8, 9]);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { ACTIVE_PCT, PERIODS, nearbyPhotoGapSquares, seasonShare, sortFieldRows, todayBin } from '../site/field.js';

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

test('nearbyPhotoGapSquares finds adjacent in-frame 3x3 squares sorted descending', () => {
  const squares = [
    [10, 1072, 1], // center (idx 0)
    [11, 1072, 1], // east in-frame (idx 1)
    [10, 1071, 1], // south in-frame (idx 2)
    [10, 1073, 1], // north OUT-OF-FRAME (y >= 1073, idx 3)
  ];
  const at = new Map(squares.map(([x, y], i) => [`${x},${y}`, i]));
  const allBy = [
    [1, 0, 0, 0, 0, 0, 3],
    [2, 0, 0, 0, 0, 0, 7],
    [2, 1, 0, 0, 0, 0, 2],
    [3, 0, 0, 0, 0, 0, 99],
  ];
  assert.deepEqual(nearbyPhotoGapSquares(0, allBy, squares, at, 6), [[2, 9], [1, 3]]);
});

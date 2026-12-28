import assert from 'node:assert/strict';
import test from 'node:test';
import { route, spread } from '../site/cover.js';

const squares = [[0, 0], [1, 0], [2, 0], [9, 9], [2, 1]];
const record = (id, species, square, flags = 0) => [id, species, square, 2024, 1, 10, flags];

test('one approval clears the same species in the square and the eight around it', () => {
  const list = [record(1, 0, 3), record(2, 0, 0), record(3, 0, 1), record(4, 0, 2), record(5, 1, 1)];
  assert.deepEqual(route(list, squares).map((group) => group.map(([id]) => id)), [[3, 2, 4], [1], [5]]);
});

test('a record out of season is only cleared by its own approval', () => {
  const list = [record(1, 0, 0, 1), record(2, 0, 1), record(3, 0, 1)];
  assert.deepEqual(route(list, squares).map((group) => group.map(([id]) => id)), [[1, 2, 3]]);
  assert.deepEqual(route([record(2, 0, 1), record(1, 0, 0, 1), record(3, 0, 4)], squares).map((g) => g.map(([id]) => id)), [[2, 3], [1]]);
});

test('an empty list gives an empty route', () => assert.deepEqual(route([], squares), []));

test('a page shows each species once, and repeats only to fill it', () => {
  const groups = [...'aaabacb'].map((name, i) => [[i, name]]);
  const pages = spread(groups, 3);
  assert.deepEqual(pages.map(([[i]]) => i), [0, 3, 5, 1, 6, 2, 4]);
  assert.deepEqual(spread([], 3), []);
});

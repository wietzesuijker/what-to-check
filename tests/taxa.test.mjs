import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { holds, level, ranks } from '../site/taxa.js';

const made = (rows) => ({
  species: rows.map(([, , name]) => [name]), groups: rows.map(([group]) => group), families: rows.map(([, family]) => family),
  records: rows.flatMap(([, , , n], index) => Array.from({ length: n }, () => [0, index])),
});
const data = made([['flies', 'Aidae', 'Aa one', 5], ['flies', 'Aidae', 'Ab one', 3], ['flies', 'Bidae', 'Ba one', 2], ['bees', 'Cidae', 'Ca one', 19], ['bees', 'Didae', 'Da one', 1]]);

test('a group opens on its families, a family on its genera', () => {
  assert.deepEqual(level(data, data.records, 'flies', '').rows, [['Aidae', 8], ['Bidae', 2]]);
  assert.deepEqual(level(data, data.records, 'flies', 'Aidae').rows, [['Aa', 5], ['Ab', 3]]);
  const genus = level(data, data.records, 'flies', 'Ab');
  assert.deepEqual([genus.family, genus.genus, genus.rows.length], ['Aidae', 'Ab', 2]);
});

test('a group that is nearly all one family opens on all its genera, whatever the other filters leave', () => {
  assert.deepEqual(level(data, data.records, 'bees', '').rows, [['Ca', 19], ['Da', 1]]);
  assert.deepEqual(level(data, data.records.filter(([, index]) => index === 4), 'bees', '').rows, [['Da', 1]]);
  assert.deepEqual(level(data, data.records, 'bees', 'Didae').rows, [['Da', 1]]);
});

test('the choice stays known when the other filters leave nothing of it', () => {
  assert.deepEqual(level(data, [], 'flies', 'Ab'), { rank: 1, family: 'Aidae', genus: 'Ab', rows: [] });
});

test('a family or genus counts within its own group only', () => {
  assert.equal(holds(data, 'flies', 'Aidae'), true);
  assert.equal(holds(data, 'bees', 'Aidae'), false);
  assert.equal(holds(data, 'flies', ''), false);
});

test('every record of the published list is reached through its family and its genus, with the right count', () => {
  const live = JSON.parse(readFileSync(new URL('../site/data/check.json', import.meta.url)));
  for (const list of [live.records, live.records.filter((record) => record[6] & 2), live.records.filter((record) => !(record[6] & 2))]) {
    for (const group of new Set(live.groups)) {
      const of = (taxon) => list.filter(([, index]) => live.groups[index] === group && ranks(live, index).includes(taxon)).length;
      const check = (at) => { for (const [name, n] of at.rows) assert.equal(n, of(name), `${group} ${name}`); };
      const top = level(live, list, group, '');
      check(top);
      const all = list.filter(([, index]) => live.groups[index] === group).length;
      assert.equal(top.rows.reduce((sum, [, n]) => sum + n, 0), all, group);
      if (top.rank === 0) for (const [family] of top.rows) check(level(live, list, group, family));
    }
  }
});

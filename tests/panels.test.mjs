import assert from 'node:assert/strict';
import test from 'node:test';

import { fieldTodayControl, gapColumn } from '../site/field.js';
import { renderNearMap } from '../site/nearmap.js';

class Node {
  constructor(tag) { Object.assign(this, { tagName: tag, children: [], attributes: {}, listeners: {}, isConnected: true, dataset: {} }); }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  setAttribute(name, value) { this.attributes[name] = value; }
  removeAttribute(name) { delete this.attributes[name]; }
  addEventListener(name, run) { this.listeners[name] = run; }
  contains() { return false; }
  set textContent(value) { this.children = [value]; }
  get textContent() { return this.children.map((child) => child.textContent ?? child).join(''); }
  all(tag) { return this.children.flatMap((child) => (child instanceof Node ? [...(child.tagName === tag ? [child] : []), ...child.all(tag)] : [])); }
}
globalThis.document = { createElement: (tag) => new Node(tag), createElementNS: (_, tag) => new Node(tag), activeElement: null };

const squares = [[10, 1041, 0], [11, 1041, 0], [10, 1042, 0]];
const meta = { squares, provinces: ['Utrecht'], places: [['Utrecht', 10, 1041]] };
const always = '9'.repeat(36), never = '0'.repeat(36);
const row = (species, square, flags = 0) => [species, square, 0, 1, flags, 0, 2025];
const names = [['Aus bus', 'Eerste', null, 0], ['Cus dus', 'Tweede', null, 0]];
// The chosen square only has a bird out of season. Its neighbours have birds and moths in season.
const groups = {
  birds: { species: names, season: [never, always], lone: [row(0, 0), row(1, 1)] },
  moths: { species: names, season: [always, always], lone: [row(0, 2), row(1, 2, 2)] },
};
globalThis.fetch = async (path) => ({ ok: true, json: async () => groups[path.match(/g\/(\w+)/)[1]] });
const by = [[0, 0, 1, 0, 1, 0, 1, 0, 1, 0], [1, 0, 1, 0, 1, 0, 1, 0, 1, 0], [2, 1, 2, 0, 1, 0, 2, 0, 1, 0]];

async function opened(column, fits) {
  const picks = [];
  const box = fieldTodayControl({ square: 0, groupNames: ['birds', 'moths'], allBy: by, meta, at: new Map(squares.map(([x, y], i) => [`${x},${y}`, i])), fits, column: gapColumn(column), onPickSquare: (square) => picks.push(square) });
  await box.all('button')[0].listeners.click();
  const link = box.all('button')[1];
  link.listeners.click();
  return [picks[0], link.textContent.match(/: (\d+)\)/)[1]];
}

test('the suggested square counts groups that the chosen square does not have', async () => {
  assert.deepEqual(await opened(2, () => true), [2, '2']);
});

test('the suggested square follows the filters in use', async () => {
  assert.equal((await opened(4, (r) => !(r[4] & 2)))[1], '1');
});

test('the small map says when the whole list lies outside it', () => {
  const container = new Node('div');
  const show = (rows) => { renderNearMap({ container, loc: { lat: 52.09, lon: 0.52 }, km: 5, rows, meta: { ...meta, squares: [...squares, [130, 1064, 0]] }, pinnedSquare: null, activeSquare: null, onPin() {}, group: 'all', placeLabel: 'hier' }); return container.textContent; };
  assert.match(show([[[0, 0, 3]], [[1, 0, 3]]]), /De 2 combinaties in de lijst liggen buiten dit kaartje/);
  assert.match(show([]), /Geen waarnemingen met deze keuze/);
});

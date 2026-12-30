import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('the site and the README speak for no person', () => {
  for (const path of ['site/index.html', 'site/about.js', 'site/i18n.js', 'site/method.js', 'site/rarity.js', 'site/phenology.js', 'site/seasonchart.js', 'site/bars.js', 'site/lightbox.js', 'site/field.js', 'site/nearmap.js', 'README.md', 'README.nl.md']) {
    const found = read(path).match(/.{0,30}(?<![\w-])([Ii]k|[Mm]ij|[Mm]ijn|[Ww]ij|[Ww]e|[Oo]ns|[Oo]nze|I|[Mm]y|[Oo]ur|[Uu]s)(?![\w-]).{0,30}/g);
    assert.equal(found, null, `${path}: ${found}`);
  }
});

test('the English and the Dutch README give the same figures', () => {
  const figures = (path, end) => read(path).split(end)[0].replace(/\]\([^)]*\)/g, '').replaceAll(',', '.').match(/\d+(\.\d+)?/g).sort();
  const english = figures('README.md', '## Using these records from GBIF?');
  assert.ok(english.includes('2.8'));
  assert.deepEqual(figures('README.nl.md', '## Voor wie met'), english);
});

test('both languages of the method page have the same headings and folds', () => {
  const [dutch, english] = read('site/method.js').split('const english');
  const shape = (text) => text.match(/^ {2}(h2|fold)\(/gm).join();
  assert.equal(shape(english), shape(dutch));
});

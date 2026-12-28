import assert from 'node:assert/strict';
import { test } from 'node:test';
import { csv } from '../site/dom.js';

test('cells with a separator, quote or line break stay one cell', () => {
  assert.equal(csv([['a, b', 'c;d', 'e "f"'], ['g\rh', null, 0]]), '"a, b","c;d","e ""f"""\n"g\rh",,0\n');
  assert.equal(csv([['a', 'b']], ';'), 'a;b\n');
});

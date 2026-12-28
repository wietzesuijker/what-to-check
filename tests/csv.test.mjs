import assert from 'node:assert/strict';
import { test } from 'node:test';
import { csv } from '../site/dom.js';

test('cells with a separator, quote or line break stay one cell', () => {
  assert.equal(csv([['a, b', 'c;d', 'e "f"'], ['g\rh', null, 0]]), '"a, b","c;d","e ""f"""\n"g\rh",,0\n');
  assert.equal(csv([['a', 'b']], ';'), 'a;b\n');
});

test('text that starts like a formula stays text', () => {
  assert.equal(csv([['=1+1', ' @x', '-2', '+3', '\t=4', 'a=b', 5]]), "'=1+1,' @x,'-2,'+3,'\t=4,a=b,5\n");
  assert.equal(csv([['x;"=1+1;']]), '"x;\'""=1+1;"\n');
  assert.equal(csv([['x;=1+1;y']]), '"x;\'=1+1;y"\n');
});

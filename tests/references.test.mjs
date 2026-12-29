import assert from 'node:assert/strict';
import test from 'node:test';

import { matchReference } from '../site/card.js';

test('matchReference resolves exact stage+quarter, then stage, then quarter, then species', () => {
  const refs = {
    licences: ['by'],
    by: {
      '0,1,1': [10, 100, 0, 2025, 120, 1],
      '0,1': [11, 101, 0, 2024, 210, 1],
      '0,,2': [12, 102, 0, 2025, 220, -1],
      '0': [13, 103, 0, 2023, 150, -1],
    },
  };
  // Exact (species=0, stage=1, quarter=1 -> day 120)
  assert.deepEqual(matchReference(refs, 0, 1, 120), [10, 100, 0, 2025, 120, 1]);
  // Same stage in another quarter falls back to (species, stage) before (species, quarter)
  assert.deepEqual(matchReference(refs, 0, 1, 220), [11, 101, 0, 2024, 210, 1]);
  // Missing stage (-1) falls back to (species, quarter)
  assert.deepEqual(matchReference(refs, 0, -1, 220), [12, 102, 0, 2025, 220, -1]);
  // Unknown stage & quarter falls back to species
  assert.deepEqual(matchReference(refs, 0, -1, 15), [13, 103, 0, 2023, 150, -1]);
  // Unlisted species returns null
  assert.equal(matchReference(refs, 9, 1, 120), null);
});

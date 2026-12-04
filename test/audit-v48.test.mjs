import test from 'node:test';
import assert from 'node:assert/strict';

import { pseudoLocalizeFtl } from '../dist/pseudo.js';

test('pseudoLocalizeFtl rejects delimiters that can change Fluent pattern structure', () => {
  for (const options of [
    { prefix: '{' },
    { prefix: '}' },
    { suffix: '{' },
    { suffix: '}' },
    { prefix: 'before\\nafter' },
    { suffix: 'before\\rafter' },
  ]) {
    assert.throws(
      () => pseudoLocalizeFtl('message = Hello', options),
      /must be a string without braces or line breaks/
    );
  }
});

test('pseudoLocalizeFtl accepts custom safe delimiters', () => {
  const output = pseudoLocalizeFtl('message = Hello', { prefix: '<<', suffix: '>>' });
  assert.match(output, /<</);
  assert.match(output, />>/);
});

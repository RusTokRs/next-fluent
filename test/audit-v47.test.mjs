import test from 'node:test';
import assert from 'node:assert/strict';

import { pseudoLocalizeFtl, splitPreservedTokens } from '../dist/pseudo.js';

test('pseudo-localization preserves greater-than characters inside quoted tag attributes', () => {
  const input = `Read <link title="1 > 0">docs</link> and <label aria-label='a > b'>labels</label>`;
  const tags = splitPreservedTokens(input)
    .filter((token) => token.kind === 'tag')
    .map((token) => token.value);

  assert.deepEqual(tags, [
    '<link title="1 > 0">',
    '</link>',
    "<label aria-label='a > b'>",
    '</label>',
  ]);
});

test('FTL pseudo-localization does not rewrite quoted tag attributes as message text', () => {
  const input = 'message = Read <link title="1 > 0">docs</link>';
  const output = pseudoLocalizeFtl(input);

  assert.ok(output.includes('<link title="1 > 0">'), output);
  assert.ok(output.includes('</link>'), output);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateImageWashDownloadUrl } from './configure-image-wash-download.mjs';

test('download source requires HTTPS and preserves storage query signatures', () => {
  const url = 'https://cdn.example.com/wash.zip?Signature=keep%2Bthis&Expires=999';
  assert.equal(validateImageWashDownloadUrl(` ${url} `), url);
  for (const value of [null, '', 'invalid', 'http://example.com/wash.zip', 'file:///wash.zip', 'https://user:pass@example.com/wash.zip', 'https://example.com/wash.zip#download']) {
    assert.throws(() => validateImageWashDownloadUrl(value));
  }
});

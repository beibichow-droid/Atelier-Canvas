import { test } from 'node:test';
import assert from 'node:assert/strict';
import { patchWebAdapter } from './web-compat.mjs';

test('only removes the ignored Windows hint, without mutating the caller options', () => {
    const run = new Function('arg0', 'arg1', 'navigator', patchWebAdapter('const ret = arg0.requestAdapter(arg1); return ret;'));
    const options = { powerPreference: 'high-performance', forceFallbackAdapter: false };
    const gpu = { requestAdapter: value => value };
    assert.deepEqual(run(gpu, options, { userAgent: 'Windows NT 10.0' }), { forceFallbackAdapter: false });
    assert.equal(options.powerPreference, 'high-performance');
    assert.equal(run(gpu, options, { userAgent: 'Linux' }), options);
    assert.equal(run(gpu, undefined, { userAgent: 'Windows' }), undefined);
    assert.throws(() => patchWebAdapter('changed binding'), /Missing pinned/);
});

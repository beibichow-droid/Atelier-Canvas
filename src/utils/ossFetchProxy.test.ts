import { afterEach, expect, it, vi } from 'vitest';
import {
    isVolcengineTosObjectUrl,
    rewriteOssFetchArgs,
    volcengineTosDisplayUrl,
} from './ossFetchProxy';

const tos =
    'https://ark-content-generation-v2-cn-beijing.tos-cn-beijing.volces.com/a.png?X-Tos-Algorithm=TOS4-HMAC-SHA256&X-Tos-Signature=abc';
const api = 'https://ark.cn-beijing.volces.com/api/v3/contents/generations/tasks';

afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
});

it('recognizes Ark TOS objects and leaves the Ark API host alone', () => {
    expect(isVolcengineTosObjectUrl(tos)).toBe(true);
    expect(isVolcengineTosObjectUrl(api)).toBe(false);
    expect(isVolcengineTosObjectUrl('/api/image-proxy?url=' + encodeURIComponent(tos))).toBe(false);
});

it('rewrites TOS image fetches through the same-origin proxy in dev', () => {
    vi.stubGlobal('window', { location: { origin: 'http://localhost:5174' } });
    vi.stubEnv('DEV', true);
    const proxied = `http://localhost:5174/api/image-proxy?url=${encodeURIComponent(tos)}`;
    expect(rewriteOssFetchArgs([tos])[0]).toBe(proxied);
    expect(volcengineTosDisplayUrl(tos)).toBe(proxied);
    expect(rewriteOssFetchArgs([api])[0]).toBe(api);
});

it('keeps TOS urls direct when the image proxy is unavailable', () => {
    vi.stubGlobal('window', {});
    vi.stubEnv('DEV', false);
    expect(volcengineTosDisplayUrl(tos)).toBe(tos);
    expect(rewriteOssFetchArgs([tos])[0]).toBe(tos);
});

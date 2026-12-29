import { afterEach, expect, it, vi } from 'vitest';
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn().mockResolvedValue(undefined) }));
import { queryJimengCliMedia } from '../jimengCliUrl';

afterEach(() => vi.unstubAllGlobals());

it('shares simultaneous automatic and manual queries and releases failed requests for retry', async () => {
    vi.stubGlobal('window', { __TAURI__: {} });
    const calls: string[] = [];
    let fail = true;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
        calls.push(url);
        if (url.endsWith('/health')) return new Response(JSON.stringify({ status: 'ok', engine: 'dreamina-canvas' }));
        if (fail) throw new Error('offline');
        return new Response(JSON.stringify({ status: 'pending', message: '云端生成中' }));
    }));
    const first = await Promise.allSettled([queryJimengCliMedia('same', 'video'), queryJimengCliMedia('same', 'video')]);
    expect(first.map(result => result.status)).toEqual(['rejected', 'rejected']);
    expect(calls.filter(url => url.endsWith('/query-media'))).toHaveLength(1);
    fail = false;
    await expect(queryJimengCliMedia('same', 'video')).resolves.toMatchObject({ status: 'pending', message: '云端生成中' });
    expect(calls.filter(url => url.endsWith('/query-media'))).toHaveLength(2);
    expect(calls.some(url => url.includes('/generate'))).toBe(false);
});

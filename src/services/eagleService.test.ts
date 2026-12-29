import { afterEach, expect, it, vi } from 'vitest';
import { getEagleItemFilePath } from './eagleService';
afterEach(() => vi.unstubAllGlobals());
it('resolves original audio/document files without requesting or substituting a thumbnail', async () => {
    const fetcher = vi.fn(async (url: string) => new Response(JSON.stringify({ status: 'success', data:
        url.includes('/item/info') ? { id: 'audio1', name: 'sound.wav', ext: 'mp3' } : { library: { path: 'E:/素材.library' } },
    })));
    vi.stubGlobal('fetch', fetcher);
    expect(await getEagleItemFilePath('audio1')).toBe('E:/素材.library/images/audio1.info/sound.wav.mp3');
    expect(fetcher.mock.calls.some(([url]) => url.includes('thumbnail'))).toBe(false);
});

import { afterEach, expect, it, vi } from 'vitest';
import { defaultTransferImportIO } from '../transferImportIO';
function setup() {
    vi.useFakeTimers();
    const video = { videoWidth: 1920, videoHeight: 1080, onloadedmetadata: null as (() => void) | null,
        onerror: null as (() => void) | null, preload: '', muted: false, playsInline: false, src: '',
        removeAttribute: vi.fn(), load: vi.fn() };
    vi.stubGlobal('document', { createElement: vi.fn(() => video) }); return video;
}
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
it('successful video probe releases source and handlers without revoking a shared URL', async () => {
    const video = setup(), work = defaultTransferImportIO.videoSize('blob:shared');
    expect(video.preload).toBe('metadata'); video.onloadedmetadata!();
    expect(await work).toEqual({ width: 1920, height: 1080 });
    expect(video.removeAttribute).toHaveBeenCalledWith('src'); expect(video.load).toHaveBeenCalledTimes(1);
    expect(video.onloadedmetadata).toBeNull(); expect(vi.getTimerCount()).toBe(0);
});
it.each(['error', 'timeout'] as const)('%s also releases metadata probe resources', async mode => {
    const video = setup(), work = defaultTransferImportIO.videoSize('blob:shared'), check = expect(work).rejects.toThrow();
    if (mode === 'error') video.onerror!(); else vi.advanceTimersByTime(30000);
    await check; expect(video.removeAttribute).toHaveBeenCalledWith('src'); expect(video.onerror).toBeNull(); expect(vi.getTimerCount()).toBe(0);
});

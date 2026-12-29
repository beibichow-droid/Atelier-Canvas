import { afterEach, describe, expect, it, vi } from 'vitest';
import { createReferenceVideoFrameThumb } from './createReferenceVideoFrameThumb';
function fixture() {
    vi.useFakeTimers();
    const video = { videoWidth: 1920, videoHeight: 1080, duration: 10, currentTime: 0,
        onloadedmetadata: null as null | (() => void), onseeked: null as null | (() => void), onerror: null as null | (() => void),
        src: '', load: vi.fn(), removeAttribute: vi.fn(),
    };
    const context = { drawImage: vi.fn() };
    const canvas = { width: 0, height: 0, getContext: () => context, toDataURL: () => 'data:image/webp;base64,AA' };
    vi.stubGlobal('window', { setTimeout, clearTimeout });
    vi.stubGlobal('document', { createElement: (tag: string) => tag === 'video' ? video : canvas });
    return { video, canvas };
}
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
describe('reference video frame resource', () => {
    it('captures a bounded first frame and releases the decoder once', async () => {
        const { video, canvas } = fixture(); const task = createReferenceVideoFrameThumb('video');
        video.onloadedmetadata!(); expect(video.currentTime).toBe(0.12);
        video.onseeked!(); expect(await task).toContain('data:image/webp');
        expect([canvas.width, canvas.height]).toEqual([256, 144]);
        expect(video.removeAttribute).toHaveBeenCalledTimes(1);
        expect(video.onseeked).toBeNull(); expect(vi.getTimerCount()).toBe(0);
    });
    it('cleans timeout and error paths', async () => {
        const { video } = fixture(); const task = createReferenceVideoFrameThumb('video');
        const check = expect(task).rejects.toThrow('超时'); vi.advanceTimersByTime(8000); await check;
        expect(video.removeAttribute).toHaveBeenCalledTimes(1); expect(video.onerror).toBeNull();
    });
    it('cleans a media error immediately', async () => {
        const { video } = fixture(); const task = createReferenceVideoFrameThumb('video');
        video.onerror!(); await expect(task).rejects.toThrow('加载失败');
        expect(vi.getTimerCount()).toBe(0); expect(video.removeAttribute).toHaveBeenCalledTimes(1);
    });
    it('rejects an empty URL without allocating a decoder', async () => {
        fixture(); await expect(createReferenceVideoFrameThumb('  ')).rejects.toThrow('为空');
        expect(vi.getTimerCount()).toBe(0);
    });
});

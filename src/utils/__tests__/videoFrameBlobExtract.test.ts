import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { extractFrameBlobFromVideo } from '../videoFrameExtract';

describe('video frame Blob extraction', () => {
    let video: Record<string, any>;
    let canvas: Record<string, any>;
    beforeEach(() => {
        vi.useFakeTimers();
        video = { currentTime: 0, duration: 10, videoWidth: 1920, videoHeight: 1080, readyState: 2, seeking: false,
            removeAttribute: vi.fn(), load: vi.fn(), remove: vi.fn() };
        canvas = { width: 0, height: 0, getContext: () => ({ drawImage: vi.fn() }),
            toBlob: vi.fn((callback: (blob: Blob) => void) => callback(new Blob(['frame'], { type: 'image/jpeg' }))) };
        vi.stubGlobal('document', { createElement: (tag: string) => tag === 'video' ? video : canvas });
    });
    afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

    it('captures the first decoded frame without relying on seeked', async () => {
        const result = extractFrameBlobFromVideo('blob:video', 0);
        video.onloadedmetadata();
        video.onloadeddata();
        expect((await result).size).toBe(5);
        expect(video.removeAttribute).toHaveBeenCalledWith('src');
        expect(video.load).toHaveBeenCalledOnce();
        expect(vi.getTimerCount()).toBe(0);
    });

    it('waits for the requested seek and clamps the final frame', async () => {
        const result = extractFrameBlobFromVideo('blob:video', 10);
        video.onloadedmetadata();
        expect(video.currentTime).toBe(9.999);
        video.onloadeddata();
        expect(canvas.toBlob).not.toHaveBeenCalled();
        video.onseeked();
        await result;
        expect(canvas.toBlob).toHaveBeenCalledOnce();
    });

    it('cleans up on timeout', async () => {
        const result = extractFrameBlobFromVideo('blob:video', 3);
        const assertion = expect(result).rejects.toThrow('超时');
        await vi.advanceTimersByTimeAsync(15000);
        await assertion;
        expect(video.remove).toHaveBeenCalledOnce();
        expect(video.onseeked).toBeNull();
    });

    it('rejects tainted-canvas errors instead of leaving capture pending', async () => {
        canvas.getContext = () => ({ drawImage: () => { throw new Error('CORS'); } });
        const result = extractFrameBlobFromVideo('https://example.test/video.mp4', 2);
        video.onloadedmetadata();
        video.onseeked();
        await expect(result).rejects.toThrow('CORS');
        expect(video.remove).toHaveBeenCalledOnce();
    });
});

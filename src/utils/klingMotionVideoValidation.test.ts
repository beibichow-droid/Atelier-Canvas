import { afterEach, describe, expect, it, vi } from 'vitest';
import { validateKlingMotionVideo } from './klingMotionVideoValidation';

afterEach(() => vi.unstubAllGlobals());
describe('shared Kling motion video limits', () => {
    it.each([
        [2, 720, 720, '不能少于'], [11, 720, 720, '不能超过'],
        [4, 640, 720, '尺寸不符合'], [Infinity, 720, 720, '无法读取'],
    ])('rejects invalid metadata %s/%s/%s and releases the decoder', async (duration, width, height, message) => {
        const video = { duration, videoWidth: width, videoHeight: height, onloadedmetadata: null as (() => void) | null, onerror: null, load: vi.fn(() => video.onloadedmetadata?.()), removeAttribute: vi.fn() };
        vi.stubGlobal('document', { createElement: () => video });
        await expect(validateKlingMotionVideo(new File(['video'], 'motion.mp4'))).rejects.toThrow(message);
        expect(video.removeAttribute).toHaveBeenCalledWith('src');
        expect(video.onloadedmetadata).toBeNull();
    });
    it('accepts a valid MOV and rejects unsupported formats before loading', async () => {
        const video = { duration: 4, videoWidth: 720, videoHeight: 1280, onloadedmetadata: null as (() => void) | null, onerror: null, load: () => video.onloadedmetadata?.(), removeAttribute: vi.fn() };
        const createElement = vi.fn(() => video); vi.stubGlobal('document', { createElement });
        await validateKlingMotionVideo(new File(['video'], 'motion.mov'));
        await expect(validateKlingMotionVideo(new File(['video'], 'motion.webm'))).rejects.toThrow('MP4 或 MOV');
        expect(createElement).toHaveBeenCalledOnce();
    });
    it('offers trimming for long oversized input, but keeps the final upload limits strict', async () => {
        const video = { duration: 25, videoWidth: 720, videoHeight: 1280, onloadedmetadata: null as (() => void) | null, onerror: null, load: () => video.onloadedmetadata?.(), removeAttribute: vi.fn() };
        vi.stubGlobal('document', { createElement: () => video });
        const file = new File(['video'], 'long.mp4');
        Object.defineProperty(file, 'size', { value: 21 * 1024 * 1024 });
        await expect(validateKlingMotionVideo(file, { allowTrim: true })).resolves.toBe(25);
        await expect(validateKlingMotionVideo(file)).rejects.toThrow('20MB');
        video.duration = 5;
        await expect(validateKlingMotionVideo(file, { allowTrim: true })).rejects.toThrow('20MB');
    });
});

import { afterEach, expect, it, vi } from 'vitest';
import { codexVideoFrameTimes, extractCodexVideoFrames } from '../codexVideoFrames';

afterEach(() => vi.unstubAllGlobals());

it('samples short and long videos without exceeding eight frames or the duration', () => {
    expect(codexVideoFrameTimes(1)).toEqual([0.5]);
    expect(codexVideoFrameTimes(10)).toHaveLength(5);
    const long = codexVideoFrameTimes(3600);
    expect(long).toHaveLength(8);
    expect(long[0]).toBeGreaterThan(0);
    expect(long.at(-1)).toBeLessThan(3600);
    expect(codexVideoFrameTimes(Infinity)).toEqual([]);
});

it('turns a video into JPEG frames and releases its object URL', async () => {
    const video = {
        duration: 4, videoWidth: 1920, videoHeight: 1080,
        onloadedmetadata: null as null | (() => void), onseeked: null as null | (() => void), onerror: null as null | (() => void),
        pause: vi.fn(), removeAttribute: vi.fn(), load: vi.fn(), remove: vi.fn(),
        set src(_value: string) { this.onloadedmetadata?.(); },
        set currentTime(_value: number) { this.onseeked?.(); },
    };
    const canvas = { width: 0, height: 0, getContext: () => ({ drawImage: vi.fn() }), toDataURL: vi.fn(() => 'data:image/jpeg;base64,AA==') };
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('document', { createElement: (tag: string) => tag === 'video' ? video : canvas });
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:video', revokeObjectURL });
    const frames = await extractCodexVideoFrames(new Blob(['clip'], { type: 'video/mp4' }));
    expect(frames.map(frame => frame.time)).toEqual([1, 3]);
    expect(frames.every(frame => frame.url.startsWith('data:image/jpeg'))).toBe(true);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:video');
    expect(video.removeAttribute).toHaveBeenCalledWith('src');
});

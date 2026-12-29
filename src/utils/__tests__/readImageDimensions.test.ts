import { afterEach, expect, it, vi } from 'vitest';
import { readImageDimensions } from '../readImageDimensions';
class FakeImage {
    static latest: FakeImage;
    naturalWidth = 512; naturalHeight = 256; src = '';
    onload: (() => void) | null = null; onerror: (() => void) | null = null;
    removeAttribute = vi.fn();
    constructor() { FakeImage.latest = this; }
}
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });
function setup() {
    vi.useFakeTimers(); vi.stubGlobal('Image', FakeImage);
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:owned');
    return vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
}
it('owned probe releases blob URL and event handlers after successful decode', async () => {
    const revoke = setup(), work = readImageDimensions(new Blob(['image']));
    FakeImage.latest.onload!(); expect(await work).toEqual({ width: 512, height: 256 });
    expect(revoke).toHaveBeenCalledWith('blob:owned'); expect(FakeImage.latest.onload).toBeNull(); expect(vi.getTimerCount()).toBe(0);
});
it('does not revoke a caller-owned blob URL', async () => {
    const revoke = setup(), work = readImageDimensions('blob:caller'); FakeImage.latest.onload!(); await work;
    expect(revoke).not.toHaveBeenCalled();
});
it.each(['error', 'timeout'] as const)('%s clears handlers, timer and owned blob URL', async mode => {
    const revoke = setup(), work = readImageDimensions(new Blob(['bad']));
    const check = expect(work).rejects.toThrow();
    if (mode === 'error') FakeImage.latest.onerror!(); else vi.advanceTimersByTime(30000);
    await check; expect(revoke).toHaveBeenCalledTimes(1); expect(FakeImage.latest.onerror).toBeNull(); expect(vi.getTimerCount()).toBe(0);
});

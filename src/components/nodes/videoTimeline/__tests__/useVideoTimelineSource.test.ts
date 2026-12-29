import { beforeEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ cache: vi.fn(), current: true, loading: vi.fn(), toast: vi.fn() }));
vi.mock('react', () => ({ useCallback: (fn: unknown) => fn, useRef: () => ({ current: null }), useState: () => [false, mocks.loading] }));
vi.mock('../localTimelineSource', () => ({ cacheTimelineLocalFile: mocks.cache }));
vi.mock('../../../../utils/appToastBridge', () => ({ showAppToast: mocks.toast }));
vi.mock('../VideoTimelineCanvasPicker', () => ({ STILL_CLIP_SECONDS: 3 }));
vi.mock('../../../../app/nodeCommands/nodeUpdateScope', () => ({ captureNodeUpdate: () => ({ isCurrent: () => mocks.current }) }));
import { useVideoTimelineSource } from '../useVideoTimelineSource';

beforeEach(() => {
    vi.clearAllMocks(); mocks.current = true;
    vi.stubGlobal('window', { __TAURI__: {} });
    vi.stubGlobal('Image', class {
        naturalWidth = 1024; naturalHeight = 1024; onload?: () => void;
        set src(_value: string) { queueMicrotask(() => this.onload?.()); }
    });
    mocks.cache.mockResolvedValue({ url: 'http://asset.localhost/cached.png', localFilePath: 'E:/cache.png', mimeType: 'image/png' });
});
function setup() {
    const updateNode = vi.fn(), onSourceReady = vi.fn();
    const hook = useVideoTimelineSource({ node: { id: 'same-id', type: 'video-timeline' } as never, updateNode, onSourceReady, hasSources: false });
    const file = Object.assign(new File([], 'still.png', { type: 'image/png' }), { path: 'D:/still.png' });
    return { hook, file, updateNode, onSourceReady };
}
it('does not write an old import into a new document after native persistence completes', async () => {
    const s = setup();
    mocks.cache.mockImplementation(async () => { mocks.current = false; return { url: 'http://asset.localhost/cached.png', mimeType: 'image/png' }; });
    await s.hook.commitFile(s.file);
    expect(s.updateNode).not.toHaveBeenCalled(); expect(s.onSourceReady).not.toHaveBeenCalled();
    expect(mocks.loading).toHaveBeenLastCalledWith(false);
});
it('publishes a completed source in the original document', async () => {
    const s = setup(); await s.hook.commitFile(s.file);
    expect(s.onSourceReady).toHaveBeenCalledWith(expect.objectContaining({ kind: 'image', width: 1024, url: 'http://asset.localhost/cached.png' }), true);
    expect(s.updateNode).toHaveBeenCalledTimes(1);
});
it('clears loading and reports a missing source without publishing it', async () => {
    const s = setup(); mocks.cache.mockRejectedValue(new Error('source missing')); await s.hook.commitFile(s.file);
    expect(s.onSourceReady).not.toHaveBeenCalled(); expect(mocks.toast).toHaveBeenCalledWith('error', 'source missing', 3000);
    expect(mocks.loading).toHaveBeenLastCalledWith(false);
});

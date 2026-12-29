import { expect, it, vi } from 'vitest';
import { syncEditImageCompositePreview } from './syncEditImageCompositePreview';
import type { EditImageLayerRecord } from './editImageDomain';
const layer = (content: string, name = 'layer') => ({ content, name, resultWidth: 20, resultHeight: 30 }) as EditImageLayerRecord;
function setup() {
    const commit = vi.fn(async () => undefined);
    const clearPreview = vi.fn();
    const options = { layers: [layer('top')], hasCommittedPreview: true, source: 'base', safeSource: 'safe', width: 100, height: 80, opacity: 0.5,
        resolveSource: vi.fn(async (value: string) => value), commit, clearPreview };
    const io = { merge: vi.fn(async () => ({ contentRef: 'result', blob: new Blob(), width: 100, height: 80 })), invalidate: vi.fn() };
    return { options, io, commit, clearPreview };
}
it('clears an existing preview only when no layers remain', async () => {
    const t = setup(); t.options.layers = [];
    await syncEditImageCompositePreview(t.options,t.io);
    expect(t.clearPreview).toHaveBeenCalledOnce(); expect(t.commit).not.toHaveBeenCalled();
    t.options.hasCommittedPreview = false; await syncEditImageCompositePreview(t.options,t.io);
    expect(t.clearPreview).toHaveBeenCalledOnce();
});
it('uses a merged layer before attempting raster composition', async () => {
    const t=setup(); t.options.layers=[layer('merged','合并图层'),layer('top')];
    await syncEditImageCompositePreview(t.options,t.io);
    expect(t.commit).toHaveBeenCalledWith(expect.objectContaining({contentRef:'merged',width:20,height:30,historyPrompt:'合并图层'}));
    expect(t.io.merge).not.toHaveBeenCalled();
});
it('falls back to the top layer without source dimensions',async()=>{
    const t=setup();t.options.width=0;
    await syncEditImageCompositePreview(t.options,t.io);
    expect(t.commit).toHaveBeenCalledWith(expect.objectContaining({contentRef:'top',width:20,height:30}));
    expect(t.io.merge).not.toHaveBeenCalled();
});
it('resolves the safe original and invalidates only after the awaited commit',async()=>{
    const t=setup();await syncEditImageCompositePreview(t.options,t.io);
    expect(t.options.resolveSource).toHaveBeenCalledWith('safe');
    expect(t.io.merge).toHaveBeenCalledWith('safe',100,80,0.5,t.options.layers);
    expect(t.commit).toHaveBeenCalledWith(expect.objectContaining({contentRef:'result',historyPrompt:'改图合成'}));
    expect(t.io.invalidate).toHaveBeenCalledWith('result');
    expect(t.commit.mock.invocationCallOrder[0]).toBeLessThan(t.io.invalidate.mock.invocationCallOrder[0]);
});
it('preserves fallback after a raster failure and propagates a failed fallback',async()=>{
    const t=setup();t.io.merge.mockRejectedValue(new Error('raster'));
    await syncEditImageCompositePreview(t.options,t.io);
    expect(t.commit).toHaveBeenCalledWith(expect.objectContaining({contentRef:'top',historyPrompt:'改图合成'}));
    expect(t.io.invalidate).not.toHaveBeenCalled();
    t.commit.mockRejectedValue(new Error('persist'));
    await expect(syncEditImageCompositePreview(t.options,t.io)).rejects.toThrow('persist');
});

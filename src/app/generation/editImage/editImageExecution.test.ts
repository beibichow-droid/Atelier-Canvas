import { expect, it, vi } from 'vitest';
import { executeEditImage, type EditImageRequest, type EditImageExecutionIO } from './editImageExecution';
import type { ApiConfig } from '../../../config/api.types';

function fixture() {
    let current = true;
    const request: EditImageRequest = { source: 'original', refs: ['ref1', 'ref2'], prompt: '修改图片1',
        config: { id: 'model', type: 'Image' } as ApiConfig, ratio: '16:9', resolution: '4K',
        platformGroup: 'Default', settings: { genUseAliyunOss: true, key: 'preserve' }, historyId: 'task', nodeId: 'node' };
    const io = {
        resolveMedia: vi.fn(async (url: string) => `resolved:${url}`),
        prepareRegion: vi.fn<EditImageExecutionIO['prepareRegion']>(async () => ({ cropDataUrl: 'crop', apiRatio: '1:1', pasteBounds: { x: 1, y: 2, width: 30, height: 40 },
            maskBase64: 'mask', maskWidth: 640, maskHeight: 320, promptSuffix: 'region-prefix' })),
        run: vi.fn<EditImageExecutionIO['run']>(async () => ['result', 'unused']),
        dimensions: vi.fn(async () => ({ width: 4096, height: 2304 })),
        resolveResult: vi.fn<EditImageExecutionIO['resolveResult']>(async () => ({ displayUrl: 'thumb', layerContent: 'original-oss', historyExtras: {} })),
        now: () => 17,
    };
    const progress = vi.fn();
    return { request, io, progress, valid: () => current, invalidate: () => { current = false; } };
}
it('preserves ordered references, model, 4K, platform, OSS fields, first result and downstream metadata', async () => {
    const f = fixture(), result = await executeEditImage(f.request, f.io, f.valid, f.progress);
    expect(f.io.resolveMedia.mock.calls).toEqual([['original'], ['ref1'], ['ref2']]);
    const args = f.io.run.mock.calls[0];
    expect(args.slice(0, 5)).toEqual(['resolved:original', '【图片说明】第一张输入图片是待修改原图；提示词中的图片1至图片2，依次指后续 2 张额外参考图。\n修改图片1', f.request.config, '16:9', '4K']);
    expect(args[5]).toMatchObject({ refImages: ['resolved:ref1', 'resolved:ref2'], platformGroup: 'Default',
        genUseAliyunOss: true, sourceSettings: { key: 'preserve' } });
    expect(args[5]?.markerMasks).toBeUndefined(); expect(f.io.prepareRegion).not.toHaveBeenCalled();
    expect(f.io.dimensions).toHaveBeenCalledWith('result');
    expect(f.io.resolveResult).toHaveBeenCalledWith({ apiUrl: 'result', taskId: 'task', nodeId: 'node', fallbackWidth: 4096, fallbackHeight: 2304 });
    expect(result).toMatchObject({ ratio: '16:9', bounds: null, width: 4096, resolved: { displayUrl: 'thumb', layerContent: 'original-oss' } });
});
it('preserves region preparation, mask dimensions, prefix and API ratio without mutating UI values', async () => {
    const f = fixture(); f.request.region = { selection: { x: 1, y: 2, width: 30, height: 40 }, naturalWidth: 640, naturalHeight: 320, replaceTargetWithRefs: true };
    const result = await executeEditImage(f.request, f.io, f.valid, f.progress);
    expect(f.io.prepareRegion).toHaveBeenCalledWith({ ...f.request.region, sourceUrl: 'resolved:original', ratioLabel: '16:9' });
    const args = f.io.run.mock.calls[0]; expect(args[0]).toBe('crop'); expect(args[1]).toMatch(/^region-prefix【图片说明】/);
    expect(args[3]).toBe('1:1'); expect(args[5]?.markerMasks).toEqual([{ nodeId: 'edit-region-17', mask: 'mask', width: 640, height: 320 }]);
    expect(result?.bounds).toEqual(f.request.region.selection); expect(f.request.ratio).toBe('16:9');
});
it('snapshots references, selection, config and settings before slow preparation', async () => {
    const f = fixture(); let resolve!: (url: string) => void;
    f.io.resolveMedia.mockImplementationOnce(() => new Promise<string>(r => { resolve = r; }));
    f.request.region = { selection: { x: 1, y: 2, width: 30, height: 40 }, naturalWidth: 640, naturalHeight: 320 };
    const task = executeEditImage(f.request, f.io, f.valid, f.progress);
    (f.request.refs as string[]).push('late'); f.request.region.selection.x = 99;
    f.request.config.id = 'changed'; f.request.settings.key = 'changed'; resolve('source'); await task;
    expect(f.io.resolveMedia).toHaveBeenCalledTimes(3); expect(f.io.prepareRegion.mock.calls[0][0]).toMatchObject({ selection: { x: 1 } });
    expect(f.io.run.mock.calls[0][2].id).toBe('model'); expect(f.io.run.mock.calls[0][5]?.sourceSettings?.key).toBe('preserve');
});
it.each(['initial', 'source', 'reference', 'region', 'run', 'dimensions', 'result'] as const)('rejects stale document after %s stage', async stage => {
    const f = fixture(); f.request.region = { selection: { x: 0, y: 0, width: 30, height: 40 }, naturalWidth: 640, naturalHeight: 320 };
    if (stage === 'initial') f.invalidate();
    if (stage === 'source' || stage === 'reference') f.io.resolveMedia.mockImplementation(async url => { if (url === (stage === 'source' ? 'original' : 'ref1')) f.invalidate(); return url; });
    const key = stage === 'region' ? 'prepareRegion' : stage === 'result' ? 'resolveResult' : stage;
    if (key === 'prepareRegion' || key === 'run' || key === 'dimensions' || key === 'resolveResult') {
        const original = f.io[key].getMockImplementation()!;
        (f.io[key] as ReturnType<typeof vi.fn>).mockImplementation(async (...args: unknown[]) => {
            const result = await (original as (...args: unknown[]) => unknown)(...args); f.invalidate(); return result;
        });
    }
    expect(await executeEditImage(f.request, f.io, f.valid, f.progress)).toBeNull();
    if (['initial', 'source', 'reference', 'region'].includes(stage)) expect(f.io.run).not.toHaveBeenCalled();
    if (stage !== 'result') expect(f.io.resolveResult).not.toHaveBeenCalled();
});
it.each([null, []] as const)('empty result %j reports the existing error', async urls => {
    const f = fixture(); f.io.run.mockResolvedValue(urls === null ? null : []);
    await expect(executeEditImage(f.request, f.io, f.valid, f.progress)).rejects.toThrow('改图完成但未返回图片地址');
    expect(f.io.dimensions).not.toHaveBeenCalled();
});
it('progress checks document validity and provider failures reach the publication caller', async () => {
    const f = fixture(); f.io.run.mockImplementation(async (...args) => {
        args[5]?.onProgress?.(35); f.invalidate(); args[5]?.onProgress?.(80); throw new Error('provider failure');
    });
    await expect(executeEditImage(f.request, f.io, f.valid, f.progress)).rejects.toThrow('provider failure');
    expect(f.progress.mock.calls).toEqual([[35]]);
});
it('no-reference mode does not add guide or default platform text', async () => {
    const f = fixture(); f.request.refs = []; f.request.platformGroup = ''; f.request.settings = {};
    await executeEditImage(f.request, f.io, f.valid, f.progress);
    const args = f.io.run.mock.calls[0]; expect(args[1]).toBe('修改图片1');
    expect(args[5]?.platformGroup).toBeUndefined(); expect(args[5]?.genUseAliyunOss).toBe(false);
});
it('provider progress after completion cannot regress completed history', async () => {
    const f = fixture(); await executeEditImage(f.request, f.io, f.valid, f.progress);
    f.io.run.mock.calls[0][5]?.onProgress?.(15); expect(f.progress).not.toHaveBeenCalled();
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import type { ApiConfig } from '../../config/api.types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { parseSequenceDraft, sequenceLayout } from './freeSequence';
const mocks = vi.hoisted(() => ({ load: vi.fn(), original: vi.fn(), preview: vi.fn() }));
vi.mock('../localEdit/localEditRuntime', () => ({ loadLocalImage: mocks.load, localImageBlob: async (canvas: { encode: (format: string) => Promise<Uint8Array> }) => new Blob([new Uint8Array(await canvas.encode('png'))], { type: 'image/png' }) }));
vi.mock('../imageMatte/imageMatteRuntime', () => ({ matteOriginalBlob: mocks.original }));
vi.mock('../../utils/historyLocalAssetResolve', () => ({ readLocalPreviewThumbnailAsUrl: mocks.preview }));
import { generateFreeSequence, processFreeSequence, runSequenceModel } from './freeSequenceRuntime';

const draft = () => parseSequenceDraft(JSON.stringify({ reference: { url: '', assetId: 'reference-original', thumbnailUrl: 'https://test/thumbnail.png', width: 128, height: 128 }, description: '跳起挥剑后落地', duration: 3, sourceScale: 50, modelId: 'display-id', resolution: '2K', savedApiKeyId: 'saved-key-ref', group: 'Gemini优质' }));
const config = { id: 'display-id', modelName: 'actual-provider-model-v2', key: '', enabled: true } as ApiConfig;
const modelImage = (duration: number, empty = false, rectangular = false) => {
    const layout = sequenceLayout(duration), canvas = createCanvas(128 * layout.grid, rectangular ? 200 : 128 * layout.grid), context = canvas.getContext('2d'); context.fillStyle = '#00ff00'; context.fillRect(0, 0, canvas.width, canvas.height);
    if (!empty) for (let i = 0; i < layout.count; i++) { context.fillStyle = '#cb2850'; context.fillRect(i % layout.grid * 128 + 30 + i, Math.floor(i / layout.grid) * 128 + 40, 30, 50); }
    return canvas.toDataURL('image/png');
};
beforeEach(() => {
    vi.resetAllMocks(); vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) }); vi.stubGlobal('window', new EventTarget());
    mocks.load.mockImplementation(async (media: { assetId?: string; url?: string }) => { if (media.assetId) { const canvas = createCanvas(128, 128); canvas.getContext('2d').fillRect(20, 20, 40, 80); return canvas; } const image = await loadImage(media.url!), canvas = createCanvas(image.width, image.height); canvas.getContext('2d').drawImage(image, 0, 0); return canvas; });
    mocks.original.mockImplementation(async (media: { url: string }) => new Blob([Buffer.from(media.url.split(',')[1], 'base64')], { type: 'image/png' }));
});
afterEach(() => vi.unstubAllGlobals());
describe('free sequence model adapter', () => {
    it('sends original identity and a separate layout guide once, preserves wire model/Key refs and keeps the provider bytes', async () => {
        const snapshot = draft(), url = modelImage(3), run = vi.fn<EditImageRunner>().mockResolvedValue([url]), progress = vi.fn();
        const output = await generateFreeSequence(snapshot, config, run, new AbortController().signal, progress);
        expect(run).toHaveBeenCalledTimes(1); const [identity, prompt, sentConfig, ratio, resolution, options] = run.mock.calls[0];
        expect(mocks.load.mock.calls[0][0]).toEqual(snapshot.reference); expect((await loadImage(identity!)).width).toBe(64); expect(options?.refImages).toHaveLength(1); expect((await loadImage(options!.refImages![0])).width).toBe(480);
        expect(prompt).toContain('18 帧'); expect(sentConfig?.modelName).toBe('actual-provider-model-v2'); expect(ratio).toBe('1:1'); expect(resolution).toBe('2K'); expect(options).toMatchObject({ rawPrompt: true, preserveImageDimensions: true, savedApiKeyId: 'saved-key-ref', platformGroup: 'Gemini优质' });
        const atlas = await loadImage(Buffer.from(await output.raw.arrayBuffer())); expect([atlas.width, atlas.height]).toEqual([768, 384]);
        expect(new Uint8Array(await output.original.blob.arrayBuffer())).toEqual(new Uint8Array(Buffer.from(url.split(',')[1], 'base64'))); expect(output.original).toMatchObject({ width: 640, height: 640 });
        expect(JSON.stringify(snapshot)).not.toContain('actual-provider-model-v2');
    });
    it.each(['empty', 'rectangular', 'missing'])('rejects %s model output without reissuing a paid request or mutating its draft', async mode => {
        const snapshot = draft(), before = structuredClone(snapshot), run = vi.fn<EditImageRunner>().mockResolvedValue(mode === 'missing' ? null : [modelImage(3, mode === 'empty', mode === 'rectangular')]);
        await expect(generateFreeSequence(snapshot, config, run, new AbortController().signal, () => {})).rejects.toThrow(mode === 'empty' ? '为空' : mode === 'rectangular' ? '方形' : '没有返回'); expect(run).toHaveBeenCalledTimes(1); expect(snapshot).toEqual(before);
    });
    it('stops immediately, suppresses late progress and cancels a task id delivered after local cancellation', async () => {
        let opts: Parameters<EditImageRunner>[5], finish: (value: string[] | null) => void = () => {}; const run = vi.fn<EditImageRunner>().mockImplementation(async (...args) => { opts = args[5]; return new Promise(resolve => { finish = resolve; }); });
        const controller = new AbortController(), cancel = vi.fn(), progress = vi.fn(); window.addEventListener('cancelPolling', cancel);
        const pending = runSequenceModel('identity', 'prompt', [], draft(), config, run, controller.signal, progress); await Promise.resolve(); controller.abort(); await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
        opts?.onProgress?.(90); opts?.onRemoteTaskId?.('late-remote-task'); expect(progress).not.toHaveBeenCalled(); expect(cancel).toHaveBeenCalledOnce(); expect((cancel.mock.calls[0][0] as CustomEvent).detail).toEqual({ taskId: 'late-remote-task' }); finish(null);
    });
    it('does not call the model when already aborted and terminates the local worker when stopped', async () => {
        const controller = new AbortController(), run = vi.fn<EditImageRunner>(); controller.abort(); expect(() => runSequenceModel('identity', '', [], draft(), config, run, controller.signal, () => {})).toThrow(); expect(run).not.toHaveBeenCalled();
        const terminate = vi.fn(), send = vi.fn(); vi.stubGlobal('Worker', class { terminate = terminate; postMessage = send; });
        const local = new AbortController(), pending = processFreeSequence({ source: new Blob(), draft: draft(), mode: 'process' }, local.signal); local.abort(); await expect(pending).rejects.toMatchObject({ name: 'AbortError' }); expect(terminate).toHaveBeenCalledOnce(); expect(send).toHaveBeenCalledOnce();
    });
});

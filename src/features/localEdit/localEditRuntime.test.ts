import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiConfig } from '../../config/api.types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { newLocalMark, type LocalEditProject } from './localEdit';

const mocks = vi.hoisted(() => ({ getBlob: vi.fn(), post: vi.fn(), read: vi.fn(), render: vi.fn(), dispose: vi.fn() }));
vi.mock('../../config', () => ({ apiConfigManager: { getResolvedModelBaseUrl: () => 'https://fixture.invalid', getGlobalApiKey: () => '' } }));
vi.mock('../../utils/nodeApiKeyResolver', () => ({ resolveNodeApiKey: () => 'fixture-key' }));
vi.mock('../../utils/agentChatStream', () => ({ postAgentChatRequest: mocks.post, readAgentChatStream: mocks.read }));
vi.mock('../../utils/webSearchChat', () => ({ loadChatApiProtocol: () => 'chat' }));
vi.mock('../../hooks/useGeneration/helpers', () => ({ getBlobFromUrl: mocks.getBlob }));
vi.mock('../../utils/assetStore', () => ({ assetStore: {} }));
vi.mock('../../services/layerSplitApi', () => ({ storeLayerSplitBlobs: vi.fn() }));
vi.mock('./materialPreview', () => ({ createMaterialRenderer: () => ({ render: mocks.render, dispose: mocks.dispose }) }));
import { recognizeLocalMarks, runLocalEdit } from './localEditRuntime';

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });
function setup() {
    mocks.getBlob.mockImplementation(async (url: string) => ({ url }));
    vi.stubGlobal('createImageBitmap', vi.fn(async (blob: { url: string }) => ({ width: 800, height: 600, url: blob.url, close() {} })));
    vi.stubGlobal('document', { createElement: () => {
        let url = '';
        return { width: 0, height: 0, toDataURL: () => url, getContext: () => ({ drawImage: (image: { url: string }) => { url = image.url; }, beginPath() {}, arc() {}, fill() {}, stroke() {}, fillText() {} }) };
    } });
    mocks.render.mockReturnValue({ toDataURL: () => 'material-card' });
    const marks = [newLocalMark({ x: .25, y: .5 }, [])];
    marks[0] = { ...marks[0], name: '椅子', mode: 'material' };
    marks.push({ ...newLocalMark({ x: .75, y: .5 }, marks), name: '花瓶', mode: 'replaceImage', replacement: { url: 'replacement' } });
    const project: LocalEditProject = { version: 1, id: 'project', name: 'source', source: { url: 'clean-source' }, width: 800, height: 600,
        marks, imageModelId: 'gpt-image-2', chatModelId: 'vision', imageGroup: 'group-A', chatGroup: 'auto', resolution: '2K' };
    const config = { id: 'gpt-image-2', modelName: 'real-model-id', key: 'private' } as ApiConfig;
    return { project, config };
}

describe('local edit submission', () => {
    it('snapshots all inputs, submits ordered refs to shared runner, and ignores late progress', async () => {
        const f = setup(), progress = vi.fn(); let options: Parameters<EditImageRunner>[5];
        const run = vi.fn<EditImageRunner>(async (_source, _prompt, _model, _ratio, _res, opts) => { options = opts; opts?.onProgress?.(45); return ['result']; });
        const pending = runLocalEdit(f.project, f.config, run, progress);
        f.project.marks[0].material.metalness = 99; f.project.marks.reverse(); f.project.imageGroup = 'other'; f.config.modelName = 'changed';
        await pending;
        expect(run.mock.calls[0]).toMatchObject(['clean-source', expect.stringContaining('图2'), { modelName: 'real-model-id' }, 'Auto', '2K',
            { rawPrompt: true, preserveImageDimensions: true, refImages: ['material-card', 'replacement'], platformGroup: 'group-A' }]);
        expect(mocks.render.mock.calls[0][0].metalness).toBe(0); expect(mocks.dispose).toHaveBeenCalledOnce();
        options?.onProgress?.(70); expect(progress.mock.calls).toEqual([[45]]);
    });
    it('does not call the provider for an incomplete target and releases failed preview resources', async () => {
        const f = setup(), run = vi.fn<EditImageRunner>(); f.project.marks[1].replacement = undefined;
        await expect(runLocalEdit(f.project, f.config, run, vi.fn())).rejects.toThrow('替换图'); expect(run).not.toHaveBeenCalled();
        f.project.marks[1].replacement = { url: 'replacement' }; mocks.render.mockImplementationOnce(() => { throw new Error('render failed'); });
        await expect(runLocalEdit(f.project, f.config, run, vi.fn())).rejects.toThrow('render failed'); expect(mocks.dispose).toHaveBeenCalledOnce(); expect(run).not.toHaveBeenCalled();
    });
    it('propagates provider errors and rejects empty results without inventing success', async () => {
        const f = setup();
        await expect(runLocalEdit(f.project, f.config, vi.fn(async () => { throw new Error('provider failure'); }), vi.fn())).rejects.toThrow('provider failure');
        await expect(runLocalEdit(f.project, f.config, vi.fn(async () => []), vi.fn())).rejects.toThrow('没有返回图片');
    });
    it('recognizes by mark identity and refuses a result after cancellation', async () => {
        const f = setup(), controller = new AbortController(); mocks.post.mockResolvedValue({ ok: true });
        mocks.read.mockResolvedValue('{"objects":[{"markerId":"1","candidates":[{"objectName":"椅子","level":"whole"}]}]}');
        const marks = await recognizeLocalMarks(f.project, f.config, controller.signal);
        expect(marks[0].name).toBe('椅子'); expect(marks[1].status).toBe('failed');
        expect(mocks.post.mock.calls[0][0].messages[0].content).toHaveLength(3);
        mocks.read.mockImplementationOnce(async () => { controller.abort(); return '{}'; });
        await expect(recognizeLocalMarks(f.project, f.config, controller.signal)).rejects.toThrow();
    });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFalToolDraft, falToolInputError, falToolModels, falToolRecipe, fiboPromptFromEditor, fiboPromptToEditor, isFalToolHistory, removeFiboPromptImage } from './studioFalTools';
import { runStudioFalTool } from './studioFalToolsRun';
import { FIBO2_EDIT_FAL_MODEL_ID } from '../../utils/fibo2EditFal';
import { BRIA_VIRTUAL_TRY_ON_FAL_MODEL_ID } from '../../utils/virtualTryOnFal';
import { normalizeToolbarOverflowOrder, TOOLBAR_OVERFLOW_NODE_TYPES } from '../../utils/toolbarOverflowOrder';
import type { HistoryItem } from '../../types';

const mocks = vi.hoisted(() => ({ product: vi.fn(), video: vi.fn(), fibo: vi.fn(), refs: vi.fn(), cloud: vi.fn(), image: vi.fn(), persistVideo: vi.fn(), metadata: vi.fn(), config: vi.fn(), base: vi.fn(), key: vi.fn() }));
vi.mock('../../config', () => ({ apiConfigManager: { getConfigById: mocks.config, getResolvedModelBaseUrl: mocks.base, getGlobalApiKey: mocks.key } }));
vi.mock('./StudioGenerationMedia', () => ({ studioHistoryVideoEntry: vi.fn() }));
vi.mock('../../utils/falComflyApi', async importOriginal => ({ ...await importOriginal<object>(), runFalVirtualTryOn: mocks.product, runFalIdV2v: mocks.video, runFalFibo2Edit: mocks.fibo }));
vi.mock('../../utils/agentAliyunOssMedia', () => ({ resolveGenReferenceUrlsForApi: mocks.refs }));
vi.mock('../../utils/globalOssMaterial', () => ({ tryResolveGenResultForGlobalOss: mocks.cloud,
    buildHistoryItemPatchFromGlobalOss: (pack: { remoteUrls: string[]; displayUrls: string[] }) => ({ _ossRemoteUrl: pack.remoteUrls[0], _ossThumbnailUrl: pack.displayUrls[0] }) }));
vi.mock('../../utils/mediaHostingOss', () => ({ isGlobalOssUploadEnabled: () => false }));
vi.mock('../../utils/helpers', () => ({ downloadAndGetLocalUrl: mocks.image, persistGenVideoResultForDownstream: mocks.persistVideo }));
vi.mock('../../utils/image', () => ({ getVideoMetadata: mocks.metadata }));

beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal('localStorage', { getItem: () => null });
    mocks.refs.mockImplementation(async urls => urls);
    mocks.product.mockResolvedValue(['https://test.invalid/one.png', 'https://test.invalid/two.png']);
    mocks.fibo.mockResolvedValue(['https://test.invalid/edit.png']);
    mocks.video.mockResolvedValue('https://test.invalid/output.mp4');
    mocks.cloud.mockResolvedValue(null);
    mocks.metadata.mockResolvedValue({ duration: 3 });
    mocks.persistVideo.mockResolvedValue({ assetId: 'saved-video' });
    mocks.base.mockReturnValue('https://ai.comfly.org');
    mocks.key.mockReturnValue(' fixture-key ');
});
const asset = (url: string) => ({ url, name: url });
function ready(kind: 'product' | 'relight') {
    return { ...createFalToolDraft(kind), primary: asset(kind === 'product' ? 'person.png' : 'source.mp4'), references: [asset('reference.png')] };
}
describe('toolbox Fal workflows', () => {
    it('round-trips thumbnail references to Fibo tokens and preserves the remaining image pairing on removal', async () => {
        const prompt = '将<image_2>放在<image_3>上，保留<image_1>标题。\n再次引用<image_2>';
        expect(fiboPromptToEditor(prompt)).toBe('将@2放在@3上，保留@1标题。\n再次引用@2');
        expect(fiboPromptFromEditor(fiboPromptToEditor(prompt))).toBe(prompt);
        expect(fiboPromptFromEditor('@图片1 + @2')).toBe('<image_1> + <image_2>');
        expect(removeFiboPromptImage(prompt, 2)).toBe('将放在<image_2>上，保留<image_1>标题。\n再次引用');
        expect(removeFiboPromptImage(prompt, 1)).toBe('将<image_2>放在<image_3>上，保留标题。\n再次引用<image_2>');
        const draft = { ...createFalToolDraft('instruct'), primary: asset('title.png'), references: [asset('bottle.png'), asset('scene.png')], prompt: fiboPromptFromEditor(fiboPromptToEditor(prompt)) };
        await runStudioFalTool('instruct', draft, 'pills', vi.fn());
        expect(mocks.fibo).toHaveBeenCalledWith(expect.objectContaining({ imageUrls: ['title.png', 'bottle.png', 'scene.png'], instruction: prompt }));
        expect(falToolRecipe(draft).prompt).toBe(prompt);
    });
    it('removes migrated tools from canvas pins and order while keeping legacy node exclusions', () => {
        const order = normalizeToolbarOverflowOrder(['virtual-try-on', 'save', 'video-relight']);
        expect(order).not.toContain('virtual-try-on'); expect(order).not.toContain('video-relight');
        expect(TOOLBAR_OVERFLOW_NODE_TYPES.has('virtual-try-on')).toBe(true); expect(TOOLBAR_OVERFLOW_NODE_TYPES.has('video-relight')).toBe(true);
    });
    it('requires the right inputs and only lists models supported by each mode', () => {
        expect(falToolInputError('product', createFalToolDraft('product'))).toContain('人物图');
        expect(falToolInputError('relight', { ...ready('relight'), relightMode: 'restyle' })).toContain('视觉风格');
        expect(falToolInputError('relight', { ...ready('relight'), references: [] })).toContain('参考图');
        expect(falToolInputError('product', { ...ready('product'), references: [asset('a'), asset('b')] })).toContain('仅支持 1');
        const edit = { ...ready('product'), mode: 'fibo-edit' as const, model: BRIA_VIRTUAL_TRY_ON_FAL_MODEL_ID, references: [] };
        expect(falToolInputError('product', edit)).toBe('');
        expect(falToolModels(edit, 'product').map(model => model.id)).toEqual([BRIA_VIRTUAL_TRY_ON_FAL_MODEL_ID]);
    });
    it('rejects incomplete input before submission', async () => {
        await expect(runStudioFalTool('product', createFalToolDraft('product'), 'job', vi.fn())).rejects.toThrow('人物图');
        expect(mocks.refs).not.toHaveBeenCalled(); expect(mocks.product).not.toHaveBeenCalled();
    });
    it('does not submit or cache results after the tool is closed', async () => {
        const controller = new AbortController();
        let release!: (urls: string[]) => void;
        mocks.refs.mockImplementationOnce(() => new Promise<string[]>(resolve => { release = resolve; }));
        const task = runStudioFalTool('product', ready('product'), 'job', vi.fn(), controller.signal);
        const rejected = expect(task).rejects.toMatchObject({ name: 'AbortError' });
        controller.abort(); release(['person.png', 'reference.png']);
        await rejected;
        expect(mocks.product).not.toHaveBeenCalled();
        expect(mocks.cloud).not.toHaveBeenCalled();
        expect(mocks.image).not.toHaveBeenCalled();
    });
    it('preserves Google multi-image requests and stores each output separately', async () => {
        const output = await runStudioFalTool('product', { ...ready('product'), count: 2 }, 'job', vi.fn());
        expect(mocks.product).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ apiKey: 'fixture-key', personImageUrl: 'person.png', garmentImageUrls: ['reference.png'], numImages: 2 }));
        expect(output.map(item => item._assetId)).toEqual(['job_0', 'job_1']);
        expect(mocks.image).toHaveBeenCalledTimes(2);
    });
    it('resolves the selected gateway model key and keeps its URL paired during reference uploads', async () => {
        mocks.base.mockReturnValue('https://soonstudio.ai/v1');
        mocks.config.mockReturnValue({ key: 'Bearer soon-model-key', modelName: 'google/virtual-try-on' });
        mocks.refs.mockImplementationOnce(async urls => {
            mocks.base.mockReturnValue('https://ai.t8star.org');
            mocks.config.mockReturnValue({ key: 't8-model-key' });
            return urls;
        });
        await runStudioFalTool('product', ready('product'), 'job', vi.fn());
        expect(mocks.product).toHaveBeenCalledWith(expect.objectContaining({ apiKey: 'soon-model-key', falPrefix: 'https://api.soonstudio.ai/fal' }));
        await runStudioFalTool('relight', ready('relight'), 'next-job', vi.fn());
        expect(mocks.video).toHaveBeenCalledWith(expect.objectContaining({ apiKey: 't8-model-key', falPrefix: 'https://ai.t8star.org/fal' }));
    });
    it('uses the canvas automatic group key without requiring a global key', async () => {
        const groupKey = 'sk-tool-group-abcdefghijklmnopqrstuvwxyz';
        mocks.key.mockReturnValue('');
        vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'qiaodoumayi_platform_group_tokens'
            ? JSON.stringify([{ group: 'default', key: groupKey, name: 'default' }]) : null });
        await runStudioFalTool('product', ready('product'), 'job', vi.fn());
        expect(mocks.product).toHaveBeenCalledWith(expect.objectContaining({ apiKey: groupKey }));
    });
    it('does not send a deleted model key or fall back to a global key', async () => {
        mocks.config.mockReturnValue({ key: 'deleted-model-key', savedApiKeyId: 'deleted-fal-key' });
        vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'qiaodoumayi_deleted_api_key_ids' ? JSON.stringify(['deleted-fal-key']) : null });
        await expect(runStudioFalTool('product', ready('product'), 'job', vi.fn())).rejects.toThrow('当前发送平台');
        expect(mocks.refs).not.toHaveBeenCalled();
        expect(mocks.product).not.toHaveBeenCalled();
    });
    it('keeps Bria mode, ratio, seed and every product reference', async () => {
        await runStudioFalTool('product', { ...ready('product'), model: BRIA_VIRTUAL_TRY_ON_FAL_MODEL_ID, mode: 'product-holding', references: [asset('a.png'), asset('b.png')], ratio: '4:5', seed: 123, prompt: '自然手持' }, 'job', vi.fn());
        expect(mocks.product).toHaveBeenCalledWith(expect.objectContaining({ mode: 'product-holding', garmentImageUrls: ['a.png', 'b.png'], aspectRatio: '4:5', seed: 123, instruction: '自然手持' }));
    });
    it('pairs every hosted thumbnail with its own original', async () => {
        mocks.cloud.mockResolvedValue({ remoteUrls: ['full-1', 'full-2'], displayUrls: ['thumb-1', 'thumb-2'] });
        const output = await runStudioFalTool('product', ready('product'), 'job', vi.fn());
        expect(output.map(item => [item._ossRemoteUrl, item._ossThumbnailUrl])).toEqual([['full-1', 'thumb-1'], ['full-2', 'thumb-2']]);
        expect(mocks.image).not.toHaveBeenCalled();
    });
    it('keeps an accepted result successful when local caching fails', async () => {
        mocks.image.mockRejectedValue(new Error('disk full'));
        const output = await runStudioFalTool('product', ready('product'), 'job', vi.fn());
        expect(output).toEqual([{ url: 'https://test.invalid/one.png' }, { url: 'https://test.invalid/two.png' }]);
        expect(mocks.product).toHaveBeenCalledTimes(1);
    });
    it('sends the real source video and reference separately and matches duration', async () => {
        const output = await runStudioFalTool('relight', ready('relight'), 'job', vi.fn());
        expect(mocks.refs).toHaveBeenCalledWith(['source.mp4', 'reference.png'], expect.objectContaining({ metaByIndex: [{ type: 'video' }, { type: 'image' }] }));
        expect(mocks.video).toHaveBeenCalledWith(expect.objectContaining({ videoUrl: 'source.mp4', imageUrl: 'reference.png', numFrames: 49, seed: undefined }));
        expect(output[0]._assetId).toBe('saved-video');
    });
    it('respects manual frames and forwards restyle controls', async () => {
        await runStudioFalTool('relight', { ...ready('relight'), relightMode: 'restyle', autoFrames: false, frames: 101, prompt: 'warm', segmentation: 'person', strength: .8 }, 'job', vi.fn());
        expect(mocks.metadata).not.toHaveBeenCalled();
        expect(mocks.video).toHaveBeenCalledWith(expect.objectContaining({ mode: 'restyle', numFrames: 101, segmentationPrompt: 'person', vaceScale: .8 }));
    });
    it('stores reusable parameters without embedding input files and recognizes legacy records', () => {
        const recipe = falToolRecipe(ready('product'));
        expect(recipe).not.toHaveProperty('primary'); expect(recipe).not.toHaveProperty('references'); expect(recipe).not.toHaveProperty('useHosting');
        expect(isFalToolHistory({ modelName: 'Fal / bria/fibo-edit/product-holding' } as HistoryItem, 'product')).toBe(true);
        expect(isFalToolHistory({ modelName: 'Fal / fal-ai/id-v2v/relight' } as HistoryItem, 'relight')).toBe(true);
        expect(isFalToolHistory({ modelName: 'Fal / bria/fibo-2/edit' } as HistoryItem, 'instruct')).toBe(true);
        expect(isFalToolHistory({ modelName: 'Fal / bria/fibo-2/edit' } as HistoryItem, 'product')).toBe(false);
        expect(isFalToolHistory({ studioTool: 'product' } as HistoryItem, 'relight')).toBe(false);
    });
    it('submits Fibo 2.0 Edit in image order and keeps one source image at its own ratio', async () => {
        expect(falToolInputError('instruct', createFalToolDraft('instruct'))).toContain('原图');
        const masked = { ...createFalToolDraft('instruct'), primary: asset('source.png'), references: [asset('ref.png')], mask: asset('mask.png') };
        expect(falToolInputError('instruct', masked)).toContain('蒙版');
        expect(falToolModels(createFalToolDraft('instruct'), 'instruct').map(model => model.id)).toEqual([FIBO2_EDIT_FAL_MODEL_ID]);
        const single = { ...createFalToolDraft('instruct'), primary: asset('source.png'), prompt: '换背景', ratio: '16:9', seed: 7 };
        await runStudioFalTool('instruct', single, 'job', vi.fn());
        expect(mocks.fibo).toHaveBeenCalledWith(expect.objectContaining({ imageUrls: ['source.png'], instruction: '换背景', aspectRatio: '16:9', seed: 7, maskUrl: undefined }));
        const recipe = falToolRecipe(single);
        expect(recipe).not.toHaveProperty('mask');
        await runStudioFalTool('instruct', { ...single, references: [asset('bottle.png'), asset('scene.png')], prompt: 'place <image_2>' }, 'next', vi.fn());
        expect(mocks.fibo).toHaveBeenLastCalledWith(expect.objectContaining({ imageUrls: ['source.png', 'bottle.png', 'scene.png'], instruction: 'place <image_2>' }));
    });
});

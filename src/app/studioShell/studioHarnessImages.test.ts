import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HistoryItem } from '../../types';
import type { HarnessImageContext } from './studioHarnessImages';

const fixture = vi.hoisted(() => ({
    model: { id: 'gpt-image-2', provider: 'GPT Image 2', modelName: 'gpt-image-2', type: 'Image', key: '', url: '', ratios: ['1:1', '16:9'], resolutions: ['1K', '2K'] },
    db: new Map<string, HistoryItem>(), deleted: new Set<string>(), remove: vi.fn(), upsert: vi.fn(), read: vi.fn(), drop: vi.fn(), submit: vi.fn(), refresh: vi.fn(), onCreated: vi.fn(), events: vi.fn(),
}));
vi.mock('../../config/api.manager', () => ({ apiConfigManager: { getConfigsByType: () => [fixture.model], getConfig: () => fixture.model } }));
vi.mock('../../utils/historySqlite', () => ({ historySqliteDeleteIds: fixture.remove, historySqliteGetById: fixture.read, historySqliteUpsert: fixture.upsert }));
vi.mock('../../utils/historyPersistence', () => ({ loadDeletedHistoryIds: () => new Set(fixture.deleted), addDeletedHistoryIds: (ids: string[]) => ids.forEach(id => fixture.deleted.add(id)) }));
vi.mock('../../utils/localSkillWorkspace', () => ({ readLocalSkillImageFile: vi.fn(async (_root, path) => new File([path], path.split('/').pop(), { type: 'image/png' })) }));
vi.mock('../../utils/inputImageCanvasDrop', () => ({ resolveLocalUrlForInputImageCanvas: fixture.drop }));
vi.mock('../../utils/assetStore', () => ({ assetStore: { getAssetUrl: vi.fn(), saveBlobAsset: vi.fn(async () => true) } }));
vi.mock('../../utils/agentAliyunOssMedia', () => ({ resolveOriginalImageBlobForGenApi: vi.fn(async () => new Blob(['original'])) }));
let images: typeof import('./studioHarnessImages');
const context = (messageId = 'reply-1'): HarnessImageContext => ({ scope: 'thread:a', messageId, files: [], prefs: { auto: false, mediaType: 'image', modelId: 'gpt-image-2', ratio: '16:9', resolution: '2K' }, onCreated: fixture.onCreated });
beforeEach(async () => {
    vi.resetModules(); vi.restoreAllMocks(); vi.clearAllMocks(); fixture.db.clear(); fixture.deleted.clear();
    class Storage { getItem() { return null; } setItem() {} removeItem() {} clear() {} }
    vi.stubGlobal('localStorage', new Storage());
    vi.stubGlobal('window', { localStorage, dispatchEvent: fixture.events, addEventListener: vi.fn(), removeEventListener: vi.fn() });
    fixture.read.mockImplementation(async (id: string) => fixture.db.get(id) || null);
    fixture.remove.mockImplementation(async (ids: string[]) => ids.filter(id => fixture.db.delete(id)).length);
    fixture.upsert.mockImplementation(async (rows: HistoryItem[]) => { rows.forEach(row => fixture.db.set(row.id, row)); return rows.length; });
    fixture.onCreated.mockResolvedValue(undefined);
    fixture.drop.mockImplementation(async (url: string) => ({ content: url, settings: {} }));
    images = await import('./studioHarnessImages');
    images.registerHarnessImageRunner({ submit: fixture.submit, refresh: fixture.refresh });
});

describe('Harness image lifecycle', () => {
    it('submits a desktop Flow image through the tool with the selected size and no gateway credential', async () => {
        Object.assign(window, { __TAURI__: {} });
        const ctx = context();
        ctx.prefs = { ...ctx.prefs, modelId: 'flow-web:image-lite', ratio: '3:4', platformGroup: 'previous-api-key' };
        const result = await images.submitHarnessImages(ctx, { prompt: '纸雕小鸟' });
        const node = fixture.submit.mock.calls[0][0].nodes[0];
        expect(node.settings).toMatchObject({ model: 'flow-web:image-lite', ratio: '3:4', resolution: '2K' });
        expect(node.settings.platformGroup).toBeUndefined();
        expect(fixture.db.get(result.historyIds[0])?.harnessImage?.platformGroup).toBeUndefined();
    });
    it.each(['flow-web:video', 'flow-web:video-veo-lite'])('keeps the selected 1080p for %s through the video tool and job history', async modelId => {
        Object.assign(window, { __TAURI__: {} });
        const { FLOW_WEB_MODELS, flowVideoOptions } = await import('../../config/flowWebModels');
        const { apiConfigManager } = await import('../../config/api.manager');
        const model = FLOW_WEB_MODELS.find(item => item.id === modelId)!;
        vi.spyOn(apiConfigManager, 'getConfigsByType').mockReturnValue([{ ...model, resolutions: ['720p'] }]);
        const ctx = images.harnessVideoContext({ ...context(), videoPrefs: { mediaType: 'video', auto: false, modelId, ratio: '16:9', resolution: '1080p', sizeLocked: true } });
        expect(images.harnessImageOptions(ctx, modelId).models[0].resolutions).toContain('1080p');
        const result = await images.submitHarnessImages(ctx, { prompt: '小球滚动', resolution: '720p' });
        const node = fixture.submit.mock.calls[0][0].nodes[0];
        expect(flowVideoOptions(modelId, node.settings)?.resolution).toBe('1080p');
        expect(node.settings.harnessImageHistoryId).toBe(result.historyIds[0]);
        expect(fixture.db.get(result.historyIds[0])).toMatchObject({ type: 'video', harnessImage: { modelId, resolution: '1080p' } });
    });
    it('keeps Gemini GIF settings in the tool catalog, generated node and retry receipt', async () => {
        Object.assign(window, { __TAURI__: {} });
        const modelId = 'gemini-web-image:neon';
        const ctx = context();
        ctx.prefs = { mediaType: 'image', auto: false, modelId, ratio: '9:16', quality: 'high', background: 'opaque', resolution: '2K', geminiImageFormat: 'gif', reasoningEffort: 'medium' };
        expect(images.harnessImageOptions(ctx, modelId).models).toMatchObject([{ id: modelId, ratios: ['16:9', '9:16'], resolutions: [] }]);
        const ref = await images.submitHarnessImages(ctx, { prompt: '转动的风车' });
        expect(fixture.submit.mock.calls[0][0].nodes[0].settings).toMatchObject({ model: modelId, ratio: '9:16', geminiImageFormat: 'gif', reasoningEffort: 'medium' });
        expect(fixture.db.get(ref.historyIds[0])?.harnessImage).toMatchObject({ modelId, geminiImageFormat: 'gif', reasoningEffort: 'medium' });
        await expect(images.submitHarnessImages({ ...ctx, prefs: { ...ctx.prefs, ratio: '1:1' } }, { prompt: '风车' })).rejects.toThrow('不支持');
    });
    it('removes generation history only from the owning workspace folder', () => {
        const row = (id: string, workspaceRoot: string): HistoryItem => ({
            id, type: 'image', status: 'completed', url: '', time: '12:00', timestamp: 1,
            harnessImage: { scope: 'legacy', workspaceRoot, outputDir: '角色/岛主', requestId: id, messageId: 'reply', modelId: 'model', ratio: '1:1', resolution: '1K', phase: 'running' },
        });
        images.observeHarnessImageHistory([row('ours', 'D:/Desk/Project'), row('theirs', 'D:/Harness/Project'), row('unknown', '')]);
        images.removeHarnessImagesInFolder('d:\\desk\\project', '角色/岛主');
        expect(fixture.remove).toHaveBeenCalledExactlyOnceWith(['ours']);
        expect(images.getHarnessImages().map(record => record.item.id)).toEqual(['theirs', 'unknown']);
    });
    it('keeps image counts numeric without enums rejected by Gemini tool-schema converters', () => {
        const count = images.harnessImageTools[0].function.parameters.properties!.count;
        expect(count).toMatchObject({ type: 'integer', description: expect.stringContaining('1、2 或 4') });
        expect(count).not.toHaveProperty('enum');
    });
    it('persists image policy settings and keeps otherwise identical background requests separate', async () => {
        const { apiConfigManager } = await import('../../config/api.manager');
        vi.spyOn(apiConfigManager, 'getConfigsByType').mockReturnValue([{ ...fixture.model, id: 'gpt-image-2.5-1k-soon' }] as any);
        const ctx = { ...context(), prefs: { ...context().prefs, modelId: 'gpt-image-2.5-1k-soon', background: 'opaque' } };
        const first = await images.submitHarnessImages(ctx, { prompt: '火箭贴纸' });
        expect(fixture.submit.mock.calls[0][0].nodes[0].settings).toMatchObject({ gptImageBackground: 'opaque' });
        expect(fixture.db.get(first.historyIds[0])?.harnessImage).toMatchObject({ background: 'opaque' });
        ctx.prefs.background = 'transparent';
        const next = await images.submitHarnessImages(ctx, { prompt: '火箭贴纸' });
        expect(next.requestId).not.toBe(first.requestId);
        expect(fixture.submit.mock.calls[1][0].nodes[0].settings.gptImageBackground).toBe('transparent');
        await images.submitHarnessImages(ctx, { prompt: '火箭贴纸' });
        expect(fixture.submit).toHaveBeenCalledTimes(2);
    });
    it('never retries toolbox jobs through ordinary image generation or automatic prompt repair', async () => {
        const reference = await images.submitHarnessImages(context(), { prompt: '原图', ratio: '16:9' });
        const row = fixture.db.get(reference.historyIds[0])!;
        row.status = 'failed'; row.harnessImage!.toolbox = { id: 'interior-render', parameters: { source: 1 } };
        await expect(images.retryHarnessImage(context(), row.id)).rejects.toThrow('不能用普通生图');
        await expect(images.retryHarnessPrompt(context(), row.id, '改写', new AbortController().signal)).rejects.toThrow('不能自动');
        expect(fixture.submit).toHaveBeenCalledTimes(1);
    });
    it('uses workspace originals in declared order as actual generation references', async () => {
        const { assetStore } = await import('../../utils/assetStore');
        vi.mocked(assetStore.getAssetUrl).mockImplementation(async id => `blob:${id}`);
        const ctx = { ...context(), workspaceRoot: 'C:/workspace', files: [{ name: 'unrelated.png', isImage: true, url: 'https://unused.invalid/image.png' }] };
        await images.submitHarnessImages(ctx, { prompt: '按镜头图生成', reference_paths: ['inputs/frame.jpg', 'outputs/character.png'], references: [], shot_id: 'shot-1' });
        expect(fixture.drop.mock.calls.map(call => call[1].nodeName)).toEqual(['inputs/frame.jpg', 'outputs/character.png']);
        expect(fixture.submit.mock.calls[0][0].connections).toHaveLength(2);
        expect(assetStore.saveBlobAsset).toHaveBeenCalledWith(expect.stringMatching(/^bot-ref-/), expect.any(File), '', 'local');
        await expect(images.submitHarnessImages(ctx, { prompt: '冲突', reference_paths: ['a.png'], references: [1] })).rejects.toThrow('不能同时');
        expect(fixture.submit).toHaveBeenCalledTimes(1);
    });
    it('reads a named original outside the workspace when this turn was granted access', async () => {
        const { readLocalSkillImageFile } = await import('../../utils/localSkillWorkspace');
        const ctx = { ...context(), workspaceRoot: 'C:/workspace', referenceAccess: 'full' as const };
        await images.submitHarnessImages(ctx, { prompt: '按桌面原图', reference_paths: ['C:/Users/me/Desktop/角色9/a.png'] });
        expect(readLocalSkillImageFile).toHaveBeenCalledWith('C:/workspace', 'C:/Users/me/Desktop/角色9/a.png', { access: 'full' });
    });
    it('does not register or submit a paid task when a workspace original cannot be read', async () => {
        const { resolveOriginalImageBlobForGenApi } = await import('../../utils/agentAliyunOssMedia');
        vi.mocked(resolveOriginalImageBlobForGenApi).mockRejectedValueOnce(new Error('原图不可读'));
        await expect(images.submitHarnessImages({ ...context(), workspaceRoot: 'C:/workspace' }, { prompt: '镜头', shot_id: 'shot-1', reference_paths: ['inputs/frame.jpg'] })).rejects.toThrow('原图不可读');
        expect(fixture.submit).not.toHaveBeenCalled(); expect(fixture.upsert).not.toHaveBeenCalled(); expect(fixture.onCreated).not.toHaveBeenCalled();
    });
    it('reuses a shot receipt across restart even if the model changes its prompt', async () => {
        const ctx = context();
        const first = await images.submitHarnessImages(ctx, { prompt: '镜头一', shot_id: 'shot-1' });
        expect(first.shotId).toBe('shot-1');
        vi.resetModules();
        images = await import('./studioHarnessImages');
        images.registerHarnessImageRunner({ submit: fixture.submit, refresh: fixture.refresh });
        const restored = await images.submitHarnessImages(ctx, { prompt: '不同的改写', shot_id: 'shot-1' });
        expect(restored.requestId).toBe(first.requestId);
        expect(fixture.submit).toHaveBeenCalledTimes(1);
        await images.submitHarnessImages(ctx, { prompt: '镜头二', shot_id: 'shot-2' });
        expect(fixture.submit).toHaveBeenCalledTimes(2);
    });
    it('does not resubmit a failed shot under a different prompt', async () => {
        const first = await images.submitHarnessImages(context(), { prompt: '镜头一', shot_id: 'shot-1' });
        fixture.db.get(first.historyIds[0])!.status = 'failed';
        vi.resetModules();
        images = await import('./studioHarnessImages');
        images.registerHarnessImageRunner({ submit: fixture.submit, refresh: fixture.refresh });
        await expect(images.submitHarnessImages(context(), { prompt: '再试', shot_id: 'shot-1' })).rejects.toThrow('不会自动重复');
        expect(fixture.submit).toHaveBeenCalledTimes(1);
    });
    it('pages the video catalog and reads exact model parameters without truncating the catalog', async () => {
        const { apiConfigManager } = await import('../../config/api.manager');
        const models = Array.from({ length: 114 }, (_, i) => ({ ...fixture.model, id: `video-${i}`, type: 'Video', durations: ['5s', '10s'] }));
        vi.spyOn(apiConfigManager, 'getConfigsByType').mockReturnValue(models as any);
        const ctx = { ...context(), prefs: { auto: true, mediaType: 'video' as const } };
        const first = images.harnessImageOptions(ctx);
        expect(first.models).toHaveLength(30); expect(first.nextOffset).toBe(30);
        expect(first.models[0]).not.toHaveProperty('durations');
        expect(images.harnessImageOptions(ctx, undefined, first.nextOffset).models[0].id).toBe('video-30');
        expect(images.harnessImageOptions(ctx, 'video-93').models).toEqual([expect.objectContaining({ id: 'video-93', durations: ['5s', '10s'] })]);
        expect(() => images.harnessImageOptions(ctx, 'missing')).toThrow('不在');
    });
    it('preserves the image request identity from before video support was added', async () => {
        const { studioGenerationDraft } = await import('./studioGeneration');
        const ctx = context();
        const draft = { ...studioGenerationDraft(fixture.model as any), prompt: '兼容原图请求', count: 1, ratio: '16:9', resolution: '2K', platformGroup: undefined };
        const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([ctx.scope, ctx.messageId, draft, []])));
        const originalId = `himg-${Array.from(new Uint8Array(hash)).map(n => n.toString(16).padStart(2, '0')).join('').slice(0, 32)}`;
        expect((await images.submitHarnessImages(ctx, { prompt: draft.prompt })).requestId).toBe(originalId);
    });
    it('uses the existing generation graph for video, enforces duration and deduplicates paid submission', async () => {
        const { apiConfigManager } = await import('../../config/api.manager');
        const videoModel = { ...fixture.model, id: 'grok-imagine-video', type: 'Video', durations: ['6', '10'], resolutions: ['720p'] };
        vi.spyOn(apiConfigManager, 'getConfigsByType').mockReturnValue([videoModel] as any);
        const ctx = { ...context(), prefs: { auto: true, mediaType: 'video' as const } };
        const input = { prompt: '蓝球滚动', model: videoModel.id, ratio: '16:9', resolution: '720p', duration: '6', references: [] };
        const first = await images.submitHarnessImages(ctx, input);
        expect(await images.submitHarnessImages(ctx, input)).toEqual(first);
        expect(fixture.submit).toHaveBeenCalledTimes(1);
        const run = fixture.submit.mock.calls[0][0];
        expect(run.nodes[0].type).toBe('gen-video');
        expect(run.history[0]).toMatchObject({ type: 'video', harnessImage: { duration: '6', modelId: videoModel.id } });
        expect(first.requestId).toMatch(/^hvid-/);
        await expect(images.submitHarnessImages(ctx, { ...input, duration: '999' })).rejects.toThrow('时长');
        await expect(images.submitHarnessImages(ctx, { ...input, count: 2 })).rejects.toThrow('每次');
        expect(fixture.submit).toHaveBeenCalledTimes(1);
    });
    it('loads quoted originals in quote order, including every local image slot, and rejects foreign or unfinished results', async () => {
        const item: HistoryItem = { id: 'quoted', type: 'image', status: 'completed', url: '', time: '', _assetId: 'asset-a', _mjAssetIds: ['asset-a', 'asset-b'],
            harnessImage: { scope: 'thread:a', messageId: 'reply', requestId: 'quoted-request', modelId: 'model', ratio: '16:9', resolution: '2K', phase: 'running' } };
        [item, { ...item, id: 'foreign', harnessImage: { ...item.harnessImage!, scope: 'thread:b' } },
            { ...item, id: 'pending', status: 'generating' as const }, { ...item, id: 'failed', status: 'failed' as const },
            { ...item, id: 'deleted' }, { ...item, id: 'wrong-request', harnessImage: { ...item.harnessImage!, requestId: 'other' } },
        ].forEach(row => fixture.db.set(row.id, row));
        fixture.deleted.add('deleted');
        const refs = [{ requestId: 'quoted-request', historyIds: ['foreign', 'pending', 'quoted', 'quoted', 'failed', 'deleted', 'wrong-request'] }];
        const files = await images.loadHarnessQuotedImageFiles('thread:a', refs);
        expect(files.map(file => file._assetId)).toEqual(['asset-a', 'asset-b']);
        expect(files.map(file => file.name)).toEqual(['引用图片 1', '引用图片 2']);
        expect(images.harnessQuotedImageFiles('thread:a', refs)).toEqual(files);
        const { assetStore } = await import('../../utils/assetStore');
        vi.mocked(assetStore.getAssetUrl).mockResolvedValueOnce('blob:quoted-original-b');
        await images.submitHarnessImages({ ...context(), files }, { prompt: '把大鱼改成鲨鱼', references: [2] });
        expect(fixture.drop).toHaveBeenCalledWith('blob:quoted-original-b', { assetId: 'asset-b', nodeName: '引用图片 2' });
        expect(fixture.submit.mock.calls[0][0].connections).toHaveLength(1);
    });
    it('lets GPT Image accept a transparent background from the model unless the user locked one', async () => {
        const { apiConfigManager } = await import('../../config/api.manager');
        vi.spyOn(apiConfigManager, 'getConfigsByType').mockReturnValue([{ ...fixture.model, id: 'gpt-image-2.6-flare', provider: 'GPT Image 2.6 Fast' }] as any);
        const ctx = { ...context(), prefs: { ...context().prefs, modelId: 'gpt-image-2.6-flare', background: '智能' } };
        expect(images.harnessImageOptions(ctx).models[0].backgrounds?.map(option => option.value)).toEqual(['auto', 'transparent']);
        expect(images.harnessImageTools[0].function.parameters.properties).toHaveProperty('background');
        const chosen = await images.submitHarnessImages(ctx, { prompt: '透明贴纸', background: 'transparent' });
        expect(fixture.submit.mock.calls[0][0].nodes[0].settings).toMatchObject({ gptImageBackground: 'transparent', gptImageOutputFormat: 'png' });
        expect(fixture.db.get(chosen.historyIds[0])?.harnessImage?.background).toBe('transparent');
        ctx.prefs.background = 'auto';
        await images.submitHarnessImages(ctx, { prompt: '透明贴纸', background: 'transparent' });
        expect(fixture.submit.mock.calls[1][0].nodes[0].settings.gptImageBackground).toBe('auto');
        ctx.prefs.background = '智能';
        await expect(images.submitHarnessImages(ctx, { prompt: '透明贴纸', background: 'opaque' })).rejects.toThrow('背景');
        expect(fixture.submit).toHaveBeenCalledTimes(2);
    });
    it('maps fixed and AI quality choices to the real generation settings and SQL metadata', async () => {
        const { apiConfigManager } = await import('../../config/api.manager');
        vi.spyOn(apiConfigManager, 'getConfigsByType').mockReturnValue([{ ...fixture.model, id: 'gpt-image-2.5-flare-fal' }] as any);
        const ctx = { ...context(), prefs: { ...context().prefs, modelId: 'gpt-image-2.5-flare-fal', quality: 'max' } };
        expect(images.harnessImageOptions(ctx).models[0].qualities?.map(option => option.value)).toEqual(['auto', 'max', 'xhigh', 'high', 'medium', 'low']);
        const manual = await images.submitHarnessImages(ctx, { prompt: '角色海报', quality: 'low' });
        expect(fixture.submit.mock.calls[0][0].nodes[0].settings.gptImageQuality).toBe('max');
        expect(fixture.db.get(manual.historyIds[0])?.harnessImage?.quality).toBe('max');
        ctx.prefs.quality = '智能';
        const automatic = await images.submitHarnessImages(ctx, { prompt: '角色海报', quality: 'xhigh' });
        expect(fixture.submit.mock.calls[1][0].nodes[0].settings.gptImageQuality).toBe('xhigh');
        expect(automatic.requestId).not.toBe(manual.requestId);
        await expect(images.submitHarnessImages(ctx, { prompt: '角色海报', quality: 'ultra' })).rejects.toThrow('质量档位');
        expect(fixture.submit).toHaveBeenCalledTimes(2);
    });
    it('keeps an explicit text-only task free of inherited references', async () => {
        const ctx = { ...context(), referenceMessageId: 'old-upload', files: [{ name: '旧参考', isImage: true, url: 'https://example.test/old.png' }] };
        await images.submitHarnessImages(ctx, { prompt: '全新的纯文字任务', references: [] });
        expect(fixture.drop).not.toHaveBeenCalled();
        expect(fixture.submit.mock.calls[0][0].connections).toEqual([]);
    });
    it('routes Grok quality through its own settings field', async () => {
        const { apiConfigManager } = await import('../../config/api.manager');
        vi.spyOn(apiConfigManager, 'getConfigsByType').mockReturnValue([{ ...fixture.model, id: 'grok-imagine-image-2.0' }] as any);
        const ctx = { ...context(), prefs: { ...context().prefs, modelId: 'grok-imagine-image-2.0', quality: 'low' } };
        await images.submitHarnessImages(ctx, { prompt: '猫咪' });
        expect(fixture.submit.mock.calls[0][0].nodes[0].settings.grokImageQuality).toBe('low');
    });
    it('resolves a persisted reference asset before a stale preview URL', async () => {
        const { assetStore } = await import('../../utils/assetStore');
        vi.mocked(assetStore.getAssetUrl).mockResolvedValueOnce('blob:restored-original');
        const ctx = { ...context(), referenceMessageId: 'old-upload', files: [{ name: '参考', isImage: true, _assetId: 'original-asset', url: 'blob:expired-preview' }] };
        const reference = await images.submitHarnessImages(ctx, { prompt: '换一下构图' });
        expect(fixture.drop).toHaveBeenCalledWith('blob:restored-original', { assetId: 'original-asset', nodeName: '参考' });
        expect(fixture.submit.mock.calls[0][0].connections).toHaveLength(1);
        expect(fixture.db.get(reference.historyIds[0])?.harnessImage).toMatchObject({ referenceMessageId: 'old-upload', references: [1] });
    });
    it('fails visibly when an inherited reference cannot be read instead of generating from text', async () => {
        fixture.drop.mockResolvedValueOnce(null);
        const ctx = { ...context(), files: [{ name: '参考', isImage: true, url: 'https://example.test/missing.png' }] };
        await expect(images.submitHarnessImages(ctx, { prompt: '换一下构图' })).rejects.toThrow('无法读取');
        expect(fixture.submit).not.toHaveBeenCalled();
        expect(fixture.upsert).not.toHaveBeenCalled();
    });
    it('deletes only the failed record and ignores delayed history writes and hydration for it', async () => {
        const ref = await images.submitHarnessImages(context(), { prompt: '两个头像', count: 2 });
        const failed = { ...fixture.db.get(ref.historyIds[0])!, status: 'failed' as const };
        await fixture.upsert([failed]); images.observeHarnessImageHistory([failed], true);
        await images.deleteHarnessImage('thread:a', failed.id);
        expect(fixture.db.has(failed.id)).toBe(false);
        expect(fixture.deleted.has(failed.id)).toBe(true);
        expect(images.getHarnessImages().map(record => record.item.id)).toEqual([ref.historyIds[1]]);
        images.observeHarnessImageHistory([failed], true);
        await images.hydrateHarnessImages('thread:a', [ref]);
        expect(images.getHarnessImages().some(record => record.item.id === failed.id)).toBe(false);
        expect(fixture.events).toHaveBeenCalledWith(expect.objectContaining({ type: images.HARNESS_IMAGE_DELETED, detail: { id: failed.id, scope: 'thread:a' } }));
    });
    it('rejects deleting an active, completed, or foreign record and leaves failed rows visible if SQL deletion fails', async () => {
        const ref = await images.submitHarnessImages(context(), { prompt: '头像' });
        const id = ref.historyIds[0];
        await expect(images.deleteHarnessImage('thread:a', id)).rejects.toThrow('已失败');
        const completed = { ...fixture.db.get(id)!, status: 'completed' as const };
        await fixture.upsert([completed]); images.observeHarnessImageHistory([completed], true);
        await expect(images.deleteHarnessImage('thread:a', id)).rejects.toThrow('已失败');
        const failed = { ...completed, status: 'failed' as const };
        await fixture.upsert([failed]); images.observeHarnessImageHistory([failed], true);
        await expect(images.deleteHarnessImage('thread:b', id)).rejects.toThrow('不属于');
        expect(fixture.remove).not.toHaveBeenCalled();
        fixture.remove.mockResolvedValueOnce(0);
        await expect(images.deleteHarnessImage('thread:a', id)).rejects.toThrow('未保存');
        expect(fixture.db.has(id)).toBe(true);
        expect(fixture.deleted.has(id)).toBe(false);
        expect(images.getHarnessImages().find(record => record.item.id === id)?.item.status).toBe('failed');
    });
    it('checkpoints SQL and the original reply before submitting one batch for concurrent duplicate calls', async () => {
        fixture.onCreated.mockImplementation(async ref => {
            expect(ref.historyIds.every((id: string) => fixture.db.has(id))).toBe(true);
            expect(fixture.submit).not.toHaveBeenCalled();
            await images.hydrateHarnessImages('thread:a', [ref]);
            expect(images.getHarnessImages().some(record => record.recovered)).toBe(false);
        });
        const [a, b] = await Promise.all([images.submitHarnessImages(context(), { prompt: '海边小鸟', count: 2 }), images.submitHarnessImages(context(), { prompt: '海边小鸟', count: 2 })]);
        expect(a).toEqual(b); expect(fixture.submit).toHaveBeenCalledOnce(); expect(fixture.onCreated).toHaveBeenCalledOnce();
        const run = fixture.submit.mock.calls[0][0];
        expect(run.nodes).toHaveLength(2); expect(run.connections).toHaveLength(0);
        expect(run.nodes.map((node: any) => node.settings.harnessImageHistoryId)).toEqual(a.historyIds);
        expect(run.nodes[0].settings).toMatchObject({ model: 'gpt-image-2', gptImage2AspectRatio: '16:9', resolution: '2K', batchSize: 1 });
        expect(images.harnessImageStatus('thread:a', a.requestId).status).toBe('pending');
        expect(fixture.events).toHaveBeenCalledWith(expect.objectContaining({ detail: { scope: 'thread:a', requestId: a.requestId } }));
        fixture.onCreated.mockResolvedValue(undefined);
        await images.submitHarnessImages(context('reply-2'), { prompt: '海边小鸟', count: 2 });
        expect(fixture.submit).toHaveBeenCalledTimes(2);
    });
    it('never starts generation if SQL fails or the reply cannot be persisted', async () => {
        fixture.upsert.mockResolvedValueOnce(0);
        await expect(images.submitHarnessImages(context(), { prompt: '海边小鸟' })).rejects.toThrow('SQL');
        expect(fixture.submit).not.toHaveBeenCalled(); expect(fixture.onCreated).not.toHaveBeenCalled();
        fixture.onCreated.mockRejectedValueOnce(new Error('reply removed'));
        await expect(images.submitHarnessImages(context(), { prompt: '海边小鸟' })).rejects.toThrow('reply removed');
        expect(fixture.submit).not.toHaveBeenCalled();
        expect([...fixture.db.values()][0]).toMatchObject({ status: 'failed' });
    });
    it('cancels only an unsubmitted request and leaves a durable failure instead of an endless queued row', async () => {
        const controller = new AbortController();
        fixture.onCreated.mockImplementationOnce(async () => controller.abort());
        await expect(images.submitHarnessImages(context(), { prompt: '小鸟' }, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
        expect(fixture.submit).not.toHaveBeenCalled(); expect([...fixture.db.values()][0].status).toBe('failed');
        await expect(images.submitHarnessImages(context(), { prompt: '小鸟' })).rejects.toThrow('原图片任务已失败');
        expect(fixture.submit).not.toHaveBeenCalled();
    });
    it('restores existing SQL jobs after reload without submitting again or leaking across conversations', async () => {
        const reference = await images.submitHarnessImages(context(), { prompt: '小鸟' });
        vi.resetModules(); images = await import('./studioHarnessImages');
        images.registerHarnessImageRunner({ submit: fixture.submit, refresh: fixture.refresh });
        await images.hydrateHarnessImages('thread:other', [reference]);
        expect(images.getHarnessImages()).toHaveLength(0);
        const restored = await images.submitHarnessImages(context(), { prompt: '小鸟' });
        expect(restored).toEqual(reference); expect(fixture.submit).toHaveBeenCalledOnce();
        expect(images.getHarnessImages()[0]).toMatchObject({ saved: true, recovered: true });
        expect(() => images.harnessImageStatus('thread:other', reference.requestId)).toThrow('当前会话');
    });
    it('retrieves the original Flow image with the full saved prompt after a download timeout', async () => {
        const prompt = '青绿色纸雕小鸟站在信箱上。'.repeat(30);
        const ref = await images.submitHarnessImages(context(), { prompt });
        const item = fixture.db.get(ref.historyIds[0])!;
        const failed = { ...item, status: 'failed' as const, errorMsg: '等待 Flow 的 2K 下载超时。', harnessImage: { ...item.harnessImage!, modelId: 'flow-web:image-lite' } };
        fixture.db.set(item.id, failed);
        images.observeHarnessImageHistory([{ ...failed, prompt: prompt.slice(0, 160) + '…' }], true);
        fixture.submit.mockClear();
        await images.refreshHarnessImage(item.id, 'thread:other');
        expect(fixture.refresh).not.toHaveBeenCalled();
        await images.refreshHarnessImage(item.id, 'thread:a');
        expect(fixture.refresh).toHaveBeenCalledWith(expect.objectContaining({ id: item.id, prompt }));
        expect(fixture.submit).not.toHaveBeenCalled();
    });
    it.each(['failed', 'save-error'] as const)('queries an interrupted remote receipt without submitting a new generation (%s)', async state => {
        const ref = await images.submitHarnessImages(context(), { prompt: '小鸟' });
        const failed = { ...fixture.db.get(ref.historyIds[0])!, status: 'failed' as const, remoteTaskId: 'original-remote' };
        const receipt = state === 'failed' ? failed : { ...failed, status: 'completed' as const, harnessImage: { ...failed.harnessImage!, workspaceSaveState: 'error' as const } };
        images.observeHarnessImageHistory([receipt], true);
        fixture.submit.mockClear();
        await images.refreshHarnessImage(failed.id, 'thread:other');
        expect(fixture.refresh).not.toHaveBeenCalled();
        await images.refreshHarnessImage(failed.id, 'thread:a');
        expect(fixture.refresh).toHaveBeenCalledWith(receipt);
        expect(fixture.submit).not.toHaveBeenCalled();
    });
    it('requires a SQL acknowledgement for completed images and ignores late queued writes and cold indexes', async () => {
        const ref = await images.submitHarnessImages(context(), { prompt: '小鸟' });
        const pending = fixture.db.get(ref.historyIds[0])!;
        const done: HistoryItem = { ...pending, status: 'completed', url: 'https://example.test/bird.png', _assetId: 'image-a' };
        images.observeHarnessImageHistory([done]);
        expect(images.harnessImageStatus('thread:a', ref.requestId).status).toBe('pending');
        images.observeHarnessImageHistory([pending], true);
        expect(images.getHarnessImages()[0].item.status).toBe('completed');
        expect(images.getHarnessImages()[0].saved).toBe(false);
        images.observeHarnessImageHistory([done], true);
        images.observeHarnessImageHistory([{ ...done, url: '', prompt: '冷索引' }]);
        expect(images.harnessImageStatus('thread:a', ref.requestId).status).toBe('completed');
        expect(images.getHarnessImages()[0].item.url).toBe(done.url);
    });
    it('preserves reference roles and uses the shared canvas parameter mapping', async () => {
        const ctx = context();
        ctx.files = [1, 2].map(index => ({ name: `参考${index}`, url: `https://example.test/ref${index}.png`, isImage: true } as any));
        await images.submitHarnessImages(ctx, { prompt: '保留 @图片2 的角色', references: [2], model: 'ignored', ratio: '1:1' });
        const run = fixture.submit.mock.calls[0][0];
        expect(fixture.drop).toHaveBeenCalledWith('https://example.test/ref2.png', expect.anything());
        expect(run.nodes[1].prompt).toBe('保留 @1 的角色');
        expect(run.nodes[1].settings.gptImage2AspectRatio).toBe('16:9');
        expect(run.connections).toHaveLength(1);
    });
    it('lets the agent choose the ratio while keeping the selected image model and resolution', async () => {
        const ctx = context();
        ctx.prefs.ratio = '智能';
        const { apiConfigManager } = await import('../../config/api.manager');
        vi.spyOn(apiConfigManager, 'getConfigsByType').mockReturnValueOnce([{ ...fixture.model, id: 'other-image-model' }, fixture.model] as any);
        expect(images.harnessImageOptions(ctx).models[0]).toMatchObject({ id: 'gpt-image-2', ratios: ['1:1', '16:9'] });
        await expect(images.submitHarnessImages(ctx, { prompt: '正方形猫咪头像' })).rejects.toThrow('比例由模型决定');
        expect(fixture.upsert).not.toHaveBeenCalled(); expect(fixture.submit).not.toHaveBeenCalled();
        const ref = await images.submitHarnessImages(ctx, { prompt: '正方形猫咪头像', model: 'ignored', ratio: '1:1', resolution: '1K' });
        expect(fixture.submit.mock.calls[0][0].nodes[0].settings).toMatchObject({ model: 'gpt-image-2', gptImage2AspectRatio: '1:1', gptImage2Resolution: '2k' });
        expect(fixture.db.get(ref.historyIds[0])?.harnessImage).toMatchObject({ ratio: '1:1', resolution: '2K' });
    });
    it('enforces a user-selected ratio with automatic model selection and rejects incompatible models before submission', async () => {
        const ctx = context();
        ctx.prefs = { ...ctx.prefs, auto: true, ratio: '16:9', resolvedRatio: '16:9' };
        const ref = await images.submitHarnessImages(ctx, { prompt: '横版详情图', ratio: '1:1' });
        expect(fixture.submit.mock.calls[0][0].nodes[0].settings.gptImage2AspectRatio).toBe('16:9');
        expect(fixture.db.get(ref.historyIds[0])?.harnessImage?.ratio).toBe('16:9');
        ctx.prefs.resolvedRatio = '9:16';
        await expect(images.submitHarnessImages(ctx, { prompt: '另一张图' })).rejects.toThrow('不支持用户指定');
        expect(fixture.submit).toHaveBeenCalledTimes(1);
    });
    it('rejects unavailable references and invalid batch sizes before SQL and generator writes', async () => {
        await expect(images.submitHarnessImages(context(), { prompt: '小鸟', references: [1] })).rejects.toThrow('编号');
        await expect(images.submitHarnessImages(context(), { prompt: '小鸟', count: 3 })).rejects.toThrow('1、2 或 4');
        expect(fixture.upsert).not.toHaveBeenCalled(); expect(fixture.submit).not.toHaveBeenCalled();
    });
    it('loads the shared runtime on demand before a fresh-home submission', async () => {
        images.registerHarnessImageRunner({ submit: fixture.submit, refresh: fixture.refresh })();
        fixture.events.mockImplementation(event => {
            if (event.type === images.HARNESS_IMAGE_RUNTIME) images.registerHarnessImageRunner({ submit: fixture.submit, refresh: fixture.refresh });
        });
        await images.submitHarnessImages(context(), { prompt: '小鸟' });
        expect(fixture.events).toHaveBeenCalledWith(expect.objectContaining({ type: images.HARNESS_IMAGE_RUNTIME }));
        expect(fixture.submit).toHaveBeenCalledOnce();
    });
    it('retains conversation ownership when the shared history controller packs a completed row', async () => {
        const ref = await images.submitHarnessImages(context(), { prompt: '小鸟' });
        const { packHistoryForClosedPanelMemory } = await import('../../utils/historyListLoadPolicy');
        const original = { ...fixture.db.get(ref.historyIds[0])!, status: 'completed' as const, url: 'https://example.test/image.png', _assetId: 'original-a' };
        const [cold] = packHistoryForClosedPanelMemory([original]);
        expect(cold.harnessImage).toEqual(original.harnessImage);
        images.observeHarnessImageHistory([cold], true);
        expect(images.harnessImageStatus('thread:a', ref.requestId).status).toBe('completed');
    });
    it('persists only reply references and distinguishes partial from pending batches', async () => {
        const ref = await images.submitHarnessImages(context(), { prompt: '小鸟', count: 2 });
        const [a, b] = ref.historyIds.map(id => fixture.db.get(id)!);
        images.observeHarnessImageHistory([{ ...a, status: 'completed', url: 'https://example.test/a.png' }, { ...b, status: 'failed', errorMsg: 'provider failure' }], true);
        expect(images.harnessImageStatus('thread:a', ref.requestId).status).toBe('partial');
        const { persistableLocalSkillMessages } = await import('./studioHomeLocalSkillMessages');
        const saved = persistableLocalSkillMessages([{ id: 'reply-1', role: 'assistant', content: '后台生成', timestamp: 1, outcome: 'submitted', imageGenerations: [ref] }]);
        expect(saved[0]).toMatchObject({ outcome: 'submitted', imageGenerations: [ref] });
        expect(JSON.stringify(saved)).not.toContain('https://example.test/a.png');
    });
    it('retries a failed slot once with a new model while preserving prompt, selected references and original SQL history', async () => {
        const ctx = context();
        ctx.files = [1, 2].map(index => ({ name: `参考${index}`, url: `https://example.test/ref${index}.png`, isImage: true }));
        const original = await images.submitHarnessImages(ctx, { prompt: '保留 @图片2 的角色', references: [2] });
        const failed = { ...fixture.db.get(original.historyIds[0])!, status: 'failed' as const, errorMsg: 'provider failed' };
        fixture.db.set(failed.id, failed); images.observeHarnessImageHistory([failed], true);
        fixture.submit.mockClear(); fixture.onCreated.mockClear(); fixture.drop.mockClear();
        const { apiConfigManager } = await import('../../config/api.manager');
        vi.spyOn(apiConfigManager, 'getConfigsByType').mockReturnValue([{ ...fixture.model, id: 'gpt-image-2.5-flare-fal', provider: 'GPT Image 2.5 Fast - Fal' }] as any);
        const retryContext = { ...ctx, prefs: { ...ctx.prefs, modelId: 'gpt-image-2.5-flare-fal', ratio: '1:1', platformGroup: 'retry-group' } };
        fixture.onCreated.mockImplementation(async ref => {
            expect(fixture.db.get(ref.historyIds[0])?.harnessImage?.retryOf).toBe(failed.id);
            expect(fixture.submit).not.toHaveBeenCalled();
        });
        const [first, second] = await Promise.all([images.retryHarnessImage(retryContext, failed.id), images.retryHarnessImage(retryContext, failed.id)]);
        expect(first).toEqual(second); expect(first.requestId).not.toBe(original.requestId);
        expect(fixture.submit).toHaveBeenCalledOnce(); expect(fixture.onCreated).toHaveBeenCalledOnce();
        expect(fixture.db.get(failed.id)).toEqual(failed);
        expect(fixture.db.get(first.historyIds[0])?.harnessImage).toMatchObject({ messageId: ctx.messageId, modelId: 'gpt-image-2.5-flare-fal', ratio: '1:1', references: [2], prompt: '保留 @图片2 的角色', platformGroup: 'retry-group' });
        expect(fixture.drop).toHaveBeenCalledOnce(); expect(fixture.drop).toHaveBeenCalledWith('https://example.test/ref2.png', expect.anything());
        expect(fixture.submit.mock.calls[0][0].nodes[1].settings.model).toBe('gpt-image-2.5-flare-fal');
        await expect(images.retryHarnessImage(retryContext, failed.id)).rejects.toThrow('已重新提交');
    });
    it('retries a failed local reference_paths job without chat attachments while preserving external paths, output_dir and shot_id', async () => {
        const { assetStore } = await import('../../utils/assetStore');
        const { readLocalSkillImageFile } = await import('../../utils/localSkillWorkspace');
        vi.mocked(assetStore.getAssetUrl).mockImplementation(async id => `blob:${id}`);
        const ctx = { ...context(), workspaceRoot: 'C:/workspace', referenceAccess: 'full' as const };
        const original = await images.submitHarnessImages(ctx, {
            prompt: '严格采用参考图1和2的美术风格',
            reference_paths: ['inputs/Chapter_7.png', 'C:/Users/me/Desktop/refs/ref2.png'],
            output_dir: '角色/客服反馈',
            shot_id: 'shot-kv',
        });
        const failed = { ...fixture.db.get(original.historyIds[0])!, status: 'failed' as const, errorMsg: '参数设置不对，总像素超过上限' };
        fixture.db.set(failed.id, failed);
        images.observeHarnessImageHistory([failed], true);
        fixture.submit.mockClear(); fixture.onCreated.mockClear(); fixture.drop.mockClear();
        vi.mocked(readLocalSkillImageFile).mockClear();

        const { apiConfigManager } = await import('../../config/api.manager');
        vi.spyOn(apiConfigManager, 'getConfigsByType').mockReturnValue([
            { ...fixture.model, id: 'gpt-image-2.5-1k-soon', provider: 'Soon GPT 2.5 1K', resolutions: ['Auto', '1K', '2K', '4K'] },
        ] as any);
        // Simulate retry from UI: context.files is empty (or has unrelated attachment) and referenceAccess is omitted.
        const retryContext: HarnessImageContext = {
            ...context(),
            workspaceRoot: 'C:/workspace',
            files: [],
            prefs: { auto: false, mediaType: 'image', modelId: 'gpt-image-2.5-1k-soon', ratio: '16:9', resolution: '2K', quality: 'high', background: 'auto' },
        };
        const retried = await images.retryHarnessImage(retryContext, failed.id);
        expect(retried.requestId).not.toBe(original.requestId);
        expect(retried.retryOf).toBe(failed.id);
        expect(retried.shotId).toBe('shot-kv');
        expect(readLocalSkillImageFile).toHaveBeenCalledWith('C:/workspace', 'inputs/Chapter_7.png', { access: 'full' });
        expect(readLocalSkillImageFile).toHaveBeenCalledWith('C:/workspace', 'C:/Users/me/Desktop/refs/ref2.png', { access: 'full' });
        expect(fixture.drop.mock.calls.map(call => call[1].nodeName)).toEqual(['inputs/Chapter_7.png', 'C:/Users/me/Desktop/refs/ref2.png']);
        expect(fixture.submit).toHaveBeenCalledOnce();
        expect(fixture.submit.mock.calls[0][0].connections).toHaveLength(2);
        expect(fixture.db.get(retried.historyIds[0])?.harnessImage).toMatchObject({
            modelId: 'gpt-image-2.5-1k-soon',
            ratio: '16:9',
            resolution: '2K',
            outputDir: '角色/客服反馈',
            shotId: 'shot-kv',
            retryOf: failed.id,
            referencePaths: ['inputs/Chapter_7.png', 'C:/Users/me/Desktop/refs/ref2.png'],
        });
    });
    it('reports the failing local reference path and deduplicates identical files during submission', async () => {
        const { assetStore } = await import('../../utils/assetStore');
        const { resolveOriginalImageBlobForGenApi } = await import('../../utils/agentAliyunOssMedia');
        const { readLocalSkillImageFile } = await import('../../utils/localSkillWorkspace');
        vi.mocked(assetStore.getAssetUrl).mockImplementation(async id => `blob:${id}`);
        vi.mocked(readLocalSkillImageFile).mockImplementation(async (_root, path) => new File(['same-bytes'], path.split('/').pop() || 'a.png', { type: 'image/png' }));
        await images.submitHarnessImages({ ...context(), workspaceRoot: 'C:/workspace' }, {
            prompt: '双路径同内容',
            reference_paths: [' inputs/a.png ', 'inputs/copy-of-a.png'],
        });
        expect(assetStore.saveBlobAsset).toHaveBeenCalledTimes(1);
        expect(resolveOriginalImageBlobForGenApi).toHaveBeenCalledTimes(1);

        vi.mocked(resolveOriginalImageBlobForGenApi).mockRejectedValueOnce(new Error('分辨率过小'));
        vi.mocked(readLocalSkillImageFile).mockImplementationOnce(async (_root, path) => new File(['other-bytes'], path, { type: 'image/png' }));
        await expect(images.submitHarnessImages({ ...context(), workspaceRoot: 'C:/workspace' }, {
            prompt: '小图测试',
            reference_paths: ['inputs/tiny_icon.png'],
        })).rejects.toThrow('inputs/tiny_icon.png');
    });
    it('does not retry active or completed jobs, cross-thread jobs or jobs whose new checkpoint failed', async () => {
        const original = await images.submitHarnessImages(context(), { prompt: '小鸟' });
        const item = fixture.db.get(original.historyIds[0])!;
        fixture.submit.mockClear();
        await expect(images.retryHarnessImage(context(), item.id)).rejects.toThrow('仍在运行');
        await expect(images.retryHarnessImage({ ...context(), scope: 'thread:other' }, item.id)).rejects.toThrow('不属于');
        const failed = { ...item, status: 'failed' as const };
        fixture.db.set(item.id, failed); images.observeHarnessImageHistory([failed], true);
        fixture.onCreated.mockRejectedValueOnce(new Error('checkpoint failed'));
        await expect(images.retryHarnessImage(context(), item.id)).rejects.toThrow('checkpoint failed');
        expect(fixture.submit).not.toHaveBeenCalled();
        expect([...fixture.db.values()].every(row => row.status === 'failed')).toBe(true);
        const completed = { ...item, status: 'completed' as const };
        fixture.db.set(item.id, completed); images.observeHarnessImageHistory([completed], true);
        await expect(images.retryHarnessImage(context(), item.id)).rejects.toThrow('仍在运行或已完成');
    });
    it('allows an explicitly chosen new task for an unknown result without automatically resubmitting', async () => {
        const original = await images.submitHarnessImages(context(), { prompt: '小鸟' });
        fixture.refresh.mockRejectedValueOnce(new Error('missing task id'));
        await images.refreshHarnessImage(original.historyIds[0], 'thread:a');
        expect(images.harnessImagePhase(images.getHarnessImages()[0])).toBe('状态待确认');
        expect(fixture.submit).toHaveBeenCalledOnce();
        const retried = await images.retryHarnessImage(context(), original.historyIds[0]);
        expect(retried.requestId).not.toBe(original.requestId);
        expect(fixture.submit).toHaveBeenCalledTimes(2);
        expect(fixture.db.get(original.historyIds[0])?.status).toBe('generating');
        expect(images.harnessImagePhase({ item: { ...fixture.db.get(original.historyIds[0])!, status: 'failed' }, saved: true, error: 'stale refresh error' })).toBe('生成失败');
    });
});


it('persists one corrected receipt per failed shot across retries and restart while preserving original inputs', async () => {
    const ctx = { ...context(), workspaceRoot: 'C:/workspace' };
    const { assetStore } = await import('../../utils/assetStore');
    vi.mocked(assetStore.getAssetUrl).mockImplementation(async id => `blob:${id}`);
    const original = await images.submitHarnessImages(ctx, { prompt: '原始角色镜头', shot_id: 'shot-1', reference_paths: ['inputs/original.png'] });
    const row = fixture.db.get(original.historyIds[0])!; row.status = 'failed'; row.errorMsg = 'Your request was rejected by the safety system.';
    images.observeHarnessImageHistory([row], true);
    const repaired = await images.retryHarnessPrompt(ctx, row.id, '合法明确的角色镜头', new AbortController().signal);
    expect(repaired).toMatchObject({ shotId: 'shot-1', retryOf: row.id });
    expect(repaired.requestId).not.toBe(original.requestId);
    expect(fixture.db.get(repaired.historyIds[0])!.harnessImage).toMatchObject({ modelId: 'gpt-image-2', ratio: '16:9', resolution: '2K', retryOf: row.id, referencePaths: ['inputs/original.png'] });
    vi.resetModules(); images = await import('./studioHarnessImages'); images.registerHarnessImageRunner({ submit: fixture.submit, refresh: fixture.refresh });
    const repeated = await images.retryHarnessPrompt(ctx, row.id, '又一次不同改写', new AbortController().signal);
    expect(repeated.requestId).toBe(repaired.requestId); expect(fixture.submit).toHaveBeenCalledTimes(2);
    const child = fixture.db.get(repaired.historyIds[0])!; child.status = 'failed'; child.errorMsg = 'safety system';
    await expect(images.retryHarnessPrompt(ctx, child.id, '再生成', new AbortController().signal)).rejects.toThrow('不能自动');
    await expect(images.retryHarnessPrompt({ ...ctx, messageId: 'someone-else' }, row.id, '新词', new AbortController().signal)).rejects.toThrow('不属于');
});

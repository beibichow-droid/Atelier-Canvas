import { describe, expect, it, vi } from 'vitest';
import type { ApiConfig } from '../../config/api.types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import type { HistoryItem } from '../../types';
import { DESIGN_TOOLS, OUTDOOR_TOOLS, INTERIOR_DRAFT_KEY, INTERIOR_TOOLS, designHasPrompt, designNeedsReference, interiorDraft, interiorModelDraft, interiorProblem, interiorPrompt, materialOutputSize, parseInteriorDraft } from './interiorDesign';
import { isCacheDirectoryContentKey } from '../../utils/cacheDirectorySwitch';
import { packHistoryForClosedPanelMemory } from '../../utils/historyListLoadPolicy';
import { toHistoryUpsertItem } from '../../utils/historySqlite';

const source = { name: '原图.png', url: '', assetId: 'room-original', width: 1200, height: 900 };
const reference = { ...source, name: '风格.png', assetId: 'style-original' };
const model: ApiConfig = { id: 'gpt-image-2', provider: 'GPT Image 2', modelName: 'gpt-image-2', type: 'Image', key: 'never-save-key', url: 'https://example.test', ratios: ['Auto', '16:9'], resolutions: ['1K', '2K'] };

describe('interior design recipes', () => {
    it('compiles all four workflows, keeps source geometry first, and retains user wording', () => {
        for (const tool of INTERIOR_TOOLS) {
            const draft = { ...interiorDraft(tool.id), source, reference, prompt: '保留门边的小花盆。' };
            const prompt = interiorPrompt(tool.id, draft);
            expect(prompt).toContain('第一张'); expect(prompt).toContain(draft.prompt);
            expect(prompt).toContain('成像要求'); expect(prompt).toContain('避免：');
            expect(interiorProblem(tool.id, draft)).toBe('');
        }
        const prompt = interiorPrompt('interior-render', interiorDraft('interior-render'));
        expect(prompt).toContain('不增加家具'); expect(prompt).toContain('不出现人物');
        expect(prompt).toContain('关闭'); expect(prompt).toContain('无直射太阳');
        expect(prompt).not.toContain('阳光方向明确');
    });
    it('removes the hidden exterior instruction and prevents weather from inventing an opening', () => {
        const draft = { ...interiorDraft('interior-render'), exterior: 'courtyard', weather: 'rainy' };
        expect(interiorPrompt('interior-render', draft)).toContain('安静庭院');
        const closed = interiorPrompt('interior-render', { ...draft, closedSpace: true });
        expect(closed).not.toContain('安静庭院'); expect(closed).not.toContain('窗外细雨');
        expect(closed).toContain('天气只影响间接环境光');
        expect(interiorPrompt('interior-render', draft)).toContain('安静庭院');
    });
    it('switches lighting strength at both boundaries while preserving objects and materials', () => {
        for (const [strength, expected] of [[0, '轻微优化'], [.25, '轻微优化'], [.26, '中度优化'], [.6, '中度优化'], [.61, '强力优化'], [1, '强力优化']] as const) {
            const prompt = interiorPrompt('interior-lighting', { ...interiorDraft('interior-lighting'), strength, colorRef: true });
            expect(prompt).toContain(expected); expect(prompt).toContain(strength.toFixed(2));
            expect(prompt).toContain('不新增或移除物体'); expect(prompt).toContain('锁定原图主色');
        }
    });
    it('requires the correct images, keeps style content separate, and handles manual style emphasis', () => {
        const draft = interiorDraft('interior-style');
        expect(interiorProblem('interior-style', draft)).toContain('原始图');
        expect(interiorProblem('interior-style', { ...draft, source })).toContain('风格参考图');
        expect(interiorProblem('interior-style', { ...draft, source, reference: source })).toContain('另一张');
        expect(interiorPrompt('interior-style', { ...draft, autoPrompt: false })).toContain('以用户补充描述为风格重点');
        expect(interiorPrompt('interior-style', draft)).toContain('不搬入其中的家具或户型');
    });
    it('restores only supported fields, clamps strength, and scopes image drafts to their cache directory', () => {
        const draft = parseInteriorDraft('interior-lighting', { source, reference: { ...reference, assetId: undefined, url: 'blob:expired' }, strength: 99,
            colorRef: 'yes', weather: '<script>', prompt: 'x'.repeat(1300), apiKey: 'never-save-key' });
        expect(draft).toMatchObject({ source, reference: null, strength: 1, colorRef: false, weather: 'sunny' });
        expect(draft.prompt).toHaveLength(1200); expect(JSON.stringify(draft)).not.toContain('never-save-key');
        expect(parseInteriorDraft('interior-render', null)).toEqual(interiorDraft('interior-render'));
        expect(isCacheDirectoryContentKey(INTERIOR_DRAFT_KEY)).toBe(true);
        expect(isCacheDirectoryContentKey(`${INTERIOR_DRAFT_KEY}_teaching`)).toBe(true);
    });
    it('uses the selected model capabilities without persisting credentials', () => {
        const draft = interiorModelDraft({ ...interiorDraft('interior-render'), ratio: '9:16', resolution: '4K' }, model);
        expect(draft).toMatchObject({ model: model.id, ratio: 'Auto', resolution: '1K' });
        expect(JSON.stringify(draft)).not.toContain(model.key);
    });
    it('keeps original assets and parameters through closed history and SQLite persistence', () => {
        const item: HistoryItem = { id: 'interior-task', type: 'image', url: 'https://example.test/result.png', modelName: model.modelName, time: '',
            status: 'completed', studioTool: 'interior-design', _assetId: 'interior-result', remoteTaskId: 'provider-task-id',
            interiorDesign: { tool: 'interior-style', draft: { ...interiorDraft('interior-style'), source, reference } } };
        const packed = packHistoryForClosedPanelMemory([item])[0];
        expect(packed.interiorDesign).toEqual(item.interiorDesign); expect(packed.studioTool).toBe('interior-design');
        expect(packed._assetId).toBe('interior-result'); expect(packed.remoteTaskId).toBe('provider-task-id');
        const row = JSON.parse(JSON.stringify(toHistoryUpsertItem(packed)));
        expect(row.payload.interiorDesign).toEqual(item.interiorDesign);
        expect(JSON.stringify(row)).not.toContain(model.key);
    });
});

vi.mock('../../utils/assetStore', () => ({ assetStore: { init: vi.fn(), getAssetUrl: vi.fn(async (id: string) => `https://local.test/${id}.png`) } }));
vi.mock('../../hooks/useGeneration/helpers', () => ({ getBlobFromUrl: vi.fn() }));
vi.mock('../../services/layerSplitApi', () => ({ storeLayerSplitBlobs: vi.fn() }));
import { runInteriorDesign, storeInteriorResult } from './interiorDesignRuntime';
import { getBlobFromUrl } from '../../hooks/useGeneration/helpers';
import { storeLayerSplitBlobs } from '../../services/layerSplitApi';

describe('outdoor design workflows', () => {
    it('adds seven outdoor entries with the old redraw ID, without duplicating tool IDs', () => {
        expect(OUTDOOR_TOOLS).toHaveLength(7); expect(DESIGN_TOOLS).toHaveLength(10);
        expect(new Set(DESIGN_TOOLS.map(tool => tool.id)).size).toBe(10);
        expect(OUTDOOR_TOOLS[0].id).toBe('interior-outdoor');
        for (const tool of OUTDOOR_TOOLS) {
            const draft = { ...interiorDraft(tool.id), source, reference };
            expect(interiorProblem(tool.id, draft)).toBe('');
            expect(interiorPrompt(tool.id, draft)).toContain('第一张');
            expect(interiorPrompt(tool.id, draft)).toContain('成像要求');
            if (designNeedsReference(tool.id)) {
                expect(interiorProblem(tool.id, { ...draft, reference: null })).toContain('参考图');
                expect(interiorPrompt(tool.id, draft)).toContain('第二张');
            }
        }
    });
    it('gives each renovation its own scope and ignores hidden text fields', () => {
        const expectations = { 'outdoor-landscape': '只更新景观系统', 'outdoor-renovation': '承重结构', 'outdoor-style': '门窗洞口', 'outdoor-entrance': '无障碍通道' } as const;
        for (const [tool, text] of Object.entries(expectations)) {
            const id = tool as keyof typeof expectations, draft = { ...interiorDraft(id), source, reference };
            expect(interiorPrompt(id, draft)).toContain(text);
            expect(interiorPrompt(id, draft)).toContain('自动从第二张图提取');
            expect(interiorPrompt(id, { ...draft, autoPrompt: false })).not.toContain('自动从第二张图提取');
        }
        for (const tool of ['outdoor-renovation', 'outdoor-material'] as const) {
            expect(designHasPrompt(tool)).toBe(false);
            expect(interiorPrompt(tool, { ...interiorDraft(tool), prompt: 'hidden-user-text' })).not.toContain('hidden-user-text');
        }
        const entrance = interiorPrompt('outdoor-entrance', { ...interiorDraft('outdoor-entrance'), prompt: '招牌文字：晴空咖啡' });
        expect(entrance).toContain('晴空咖啡'); expect(entrance).toContain('避免乱码');
    });
    it('compiles outdoor render defaults and removes color temperature when lights are off', () => {
        const draft = interiorDraft('outdoor-render');
        expect(draft).toMatchObject({ addPerson: true, motionBlur: true, interiorLight: true, weather: 'overcast', time: 'morning', colorTemp: '3000k' });
        const prompt = interiorPrompt('outdoor-render', { ...draft, environment: 'community', distance: 'mountain' });
        expect(prompt).toContain('3000K'); expect(prompt).toContain('没有硬阴影'); expect(prompt).toContain('建筑主体保持清晰');
        expect(prompt).toContain('社区'); expect(prompt).toContain('远处为自然山体');
        const disabled = interiorPrompt('outdoor-render', { ...draft, addPerson: false, motionBlur: false, interiorLight: false });
        expect(disabled).not.toContain('3000K'); expect(disabled).toContain('关闭室内灯光');
        expect(disabled).toContain('不出现人物'); expect(disabled).toContain('不使用动态模糊');
    });
    it('maps material scale to real output dimensions and strength to four editing ranges', () => {
        for (const [scale, factor] of [[0, 1], [.8, 1], [1.3, 1], [1.4, 1.5], [1.7, 1.5], [1.8, 2], [2, 2]]) {
            const draft = { ...interiorDraft('outdoor-material'), source, scale };
            expect(materialOutputSize(draft)).toEqual({ width: 1200 * factor, height: 900 * factor, factor });
            expect(interiorPrompt('outdoor-material', draft)).toContain(`${factor}×`);
        }
        for (const [strength, text] of [[.25, '保守修复'], [.26, '轻度重绘'], [.6, '轻度重绘'], [.61, '中度重绘'], [.85, '中度重绘'], [.86, '强力重绘']] as const) {
            expect(interiorPrompt('outdoor-material', { ...interiorDraft('outdoor-material'), strength })).toContain(text);
        }
        expect(parseInteriorDraft('outdoor-material', { scale: 99, strength: -1 })).toMatchObject({ scale: 2, strength: 0 });
    });
    it('keeps new outdoor settings in history and restores legacy redraw drafts', () => {
        const legacy = parseInteriorDraft('interior-outdoor', { source, colorRef: true, prompt: '保留原有立面' });
        expect(legacy).toMatchObject({ source, colorRef: true, prompt: '保留原有立面' });
        const recipe = { tool: 'outdoor-render' as const, draft: { ...interiorDraft('outdoor-render'), source, colorTemp: '6500k', environment: 'urban', distance: 'city' } };
        const item: HistoryItem = { id: 'outdoor-history', type: 'image', url: '', modelName: model.modelName, time: '', status: 'completed', studioTool: 'interior-design', interiorDesign: recipe, _assetId: 'result-original' };
        const row = toHistoryUpsertItem(packHistoryForClosedPanelMemory([item])[0]);
        expect(row.payload.interiorDesign).toEqual(recipe);
        expect(JSON.stringify(row)).not.toContain(model.key);
    });
    it('uses the shared runner with correct reference order for every outdoor tool', async () => {
        for (const tool of OUTDOOR_TOOLS) {
            const run = vi.fn<EditImageRunner>(async () => ['https://output.test/outdoor.png']);
            await runInteriorDesign(tool.id, { ...interiorDraft(tool.id), source, reference }, model, run, vi.fn(), vi.fn());
            expect(run).toHaveBeenCalledOnce();
            expect(run.mock.calls[0][0]).toBe('https://local.test/room-original.png');
            expect(run.mock.calls[0][5]?.refImages).toEqual(designNeedsReference(tool.id) ? ['https://local.test/style-original.png'] : []);
        }
        const run = vi.fn<EditImageRunner>();
        await expect(runInteriorDesign('outdoor-material', { ...interiorDraft('outdoor-material'), source: { ...source, width: 4000, height: 4000 }, scale: 2 }, model, run, vi.fn(), vi.fn())).rejects.toThrow('1600 万像素');
        expect(run).not.toHaveBeenCalled();
    });
    it('resizes the actual stored image to the source scale instead of merely writing a prompt', async () => {
        const original = new Blob(['model-output']), resized = new Blob(['resized-png'], { type: 'image/png' });
        const bitmap = { width: 1600, height: 1200, close: vi.fn() }, ctx = { drawImage: vi.fn(), imageSmoothingEnabled: false, imageSmoothingQuality: '' };
        const canvas = { width: 0, height: 0, getContext: () => ctx, toBlob: (callback: BlobCallback) => callback(resized) };
        vi.mocked(getBlobFromUrl).mockResolvedValue(original);
        vi.mocked(storeLayerSplitBlobs).mockResolvedValue({ layerUrls: ['blob:stored'], remoteUrls: [''], thumbnailUrls: [''], assetIds: ['scaled-result'], usedOss: false });
        vi.stubGlobal('createImageBitmap', vi.fn(async () => bitmap)); vi.stubGlobal('document', { createElement: () => canvas });
        try {
            const size = materialOutputSize({ ...interiorDraft('outdoor-material'), source, scale: 2 })!;
            const result = await storeInteriorResult('https://output.test/material.png', '材质优化', 'material-id', size);
            expect(canvas).toMatchObject({ width: 2400, height: 1800 });
            expect(ctx.drawImage).toHaveBeenCalledWith(bitmap, 0, 0, 2400, 1800);
            expect(vi.mocked(storeLayerSplitBlobs).mock.calls.at(-1)?.[0]).toEqual([resized]);
            expect(result).toMatchObject({ width: 2400, height: 1800, _assetId: 'scaled-result' });
            expect(bitmap.close).toHaveBeenCalledOnce();
        } finally { vi.unstubAllGlobals(); }
    });
});

describe('interior design uses the existing image runner', () => {
    it('captures inputs before waiting, passes the style image second, and waits for the actual result', async () => {
        const draft = { ...interiorDraft('interior-style'), source: { ...source }, reference: { ...reference }, model: model.id, platformGroup: 'saved-key:chosen' };
        let finish!: (urls: string[]) => void;
        const run = vi.fn(() => new Promise<string[]>(resolve => { finish = resolve; })), progress = vi.fn(), task = vi.fn();
        const output = runInteriorDesign('interior-style', draft, model, run, progress, task);
        draft.source.assetId = 'later-source'; draft.reference.assetId = 'later-reference'; draft.ratio = '1:1';
        await vi.waitFor(() => expect(run).toHaveBeenCalledOnce());
        const args = run.mock.calls[0] as unknown as Parameters<EditImageRunner>;
        expect(args[0]).toBe('https://local.test/room-original.png');
        expect(args[3]).toBe('Auto'); expect(args[4]).toBe('2K');
        expect(args[5]).toMatchObject({ refImages: ['https://local.test/style-original.png'], rawPrompt: true, preserveImageDimensions: true, platformGroup: 'saved-key:chosen' });
        args[5]?.onRemoteTaskId?.('remote-original'); expect(task).toHaveBeenCalledWith('remote-original');
        args[5]?.onProgress?.(35); expect(progress).toHaveBeenCalledWith(35);
        let completed = false; void output.then(() => { completed = true; }); await Promise.resolve(); expect(completed).toBe(false);
        finish(['https://output.test/design.png']); expect((await output).url).toBe('https://output.test/design.png');
        args[5]?.onProgress?.(50); expect(progress).toHaveBeenCalledTimes(1);
    });
    it('does not send unused references or automatically retry a failure', async () => {
        const run = vi.fn(async () => { throw new Error('remote task failed'); });
        await expect(runInteriorDesign('interior-lighting', { ...interiorDraft('interior-lighting'), source, reference }, model, run, vi.fn(), vi.fn())).rejects.toThrow('remote task failed');
        expect(run).toHaveBeenCalledOnce();
        expect((run.mock.calls[0] as unknown as unknown[])[5]).toMatchObject({ refImages: [] });
        const missing = vi.fn();
        await expect(runInteriorDesign('interior-style', { ...interiorDraft('interior-style'), source }, model, missing, vi.fn(), vi.fn())).rejects.toThrow('风格参考图');
        expect(missing).not.toHaveBeenCalled();
    });
});

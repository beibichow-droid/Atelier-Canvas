import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CanvasNode, HistoryItem } from '../../types';
import { getCompactGenResultEntries } from '../../utils/compactGenVersions';
import { studioGenerationHistoryIndex, studioGenerationTaskView } from './studioGenerationTask';
import { buildStudioGenerationRound, studioGenerationDraft } from './studioGeneration';
import { DEFAULT_API_CONFIGS } from '../../config/api.constants';
import { buildStudioMultiAngleDraft, markStudioImageToolNodes, mergeStudioImageToolHistory, resolveStudioImageToolSource, tagStudioImageToolHistory, studioImageToolResultId, type StudioImageToolRequest } from './studioImageTools';

const sourceIo = vi.hoisted(() => ({ local: vi.fn(), fetch: vi.fn(), dimensions: vi.fn() }));
vi.mock('../../utils/historyLocalAssetResolve', async original => ({ ...await original<typeof import('../../utils/historyLocalAssetResolve')>(), readLocalOriginalAssetAsUrl: sourceIo.local }));
vi.mock('../../utils/chatLocalMedia', () => ({ fetchMediaUrlAsBlobForChat: sourceIo.fetch }));
vi.mock('../../utils/image', async original => ({ ...await original<typeof import('../../utils/image')>(), getImageDimensions: sourceIo.dimensions }));

const request: StudioImageToolRequest = { id: 'request-2', tool: 'region', sourceId: 'frozen-slot-2', toolNodeId: 'frozen-slot-2', sessionId: 'session', createdAt: 123 };
const node = (id: string, type: CanvasNode['type'] = 'input-image'): CanvasNode => ({ id, type, x: 0, y: 0, width: 300, height: 200 });
const history = (patch: Partial<HistoryItem> = {}): HistoryItem => ({ id: 'task-1', type: 'image', url: '', time: '', status: 'generating', progress: 17,
    modelName: 'Model', startTime: 123, studioImageTool: { sessionId: 'session', sourceNodeId: 'frozen-slot-2', requestId: 'request-2', tool: 'region', modelId: 'model' }, ...patch });

describe('multi-angle composer draft', () => {
    const image = DEFAULT_API_CONFIGS.find(model => model.id === 'gpt-image-2')!;
    const jimeng = DEFAULT_API_CONFIGS.find(model => model.id === 'jimeng-cli-5.0-pro')!;
    const config = { rotation: 45, tilt: 30, scale: 2, isActive: true, viewMode: 'subject' as const, angleProtocol: 'wavespeed-v1' as const };

    it('fills an editable Jimeng draft with exact angles while keeping existing text and references', () => {
        const draft = { ...studioGenerationDraft(image), prompt: '保留 @4 的背景', count: 4, references: [{ nodeId: 'background', label: 4, port: 'default' as const }] };
        const next = buildStudioMultiAngleDraft(draft, [image, jimeng], 'selected-original', config);
        expect(next).toMatchObject({ kind: 'image', model: jimeng.id, count: 1 });
        expect(next.prompt).toContain('保留 @4 的背景');
        expect(next.prompt).toContain('以 @5 为原图');
        expect(next.prompt).toContain('view_control yaw 315°');
        expect(next.prompt).toContain('view_control pitch 30°');
        expect(next.prompt).toContain('distance 2 (wide shot)');
        expect(next.references).toEqual([...draft.references, { nodeId: 'selected-original', label: 5, port: 'default' }]);
        expect(draft).toMatchObject({ model: image.id, prompt: '保留 @4 的背景', count: 4 });
        expect(draft.references).toHaveLength(1);

        const material = (id: string) => ({ ...node(id), content: `https://example.com/${id}.png` });
        let sequence = 0;
        const graph = buildStudioGenerationRound({ draft: next, model: jimeng, nodes: [material('background'), material('selected-original')], sessionId: 'session', id: () => `manual-${++sequence}` });
        expect(graph.nodes).toHaveLength(1);
        expect(graph.nodes[0].settings?.studioImageToolRequestId).toBeUndefined();
        expect(graph.connections.map(edge => edge.from)).toEqual(['background', 'selected-original']);
        expect(graph.nodes[0].prompt).toContain('以 @2 为原图');
    });

    it('keeps the selected Jimeng model and maps camera rotation without mirroring', () => {
        const next = buildStudioMultiAngleDraft(studioGenerationDraft(jimeng), [image, { ...jimeng, id: 'jimeng-cli-other' }, jimeng], 'original', { ...config, viewMode: 'camera' });
        expect(next.model).toBe(jimeng.id);
        expect(next.prompt).toContain('view_control yaw 45°');
    });

    it('leaves an editable image draft when Jimeng is disabled or no image model is available', () => {
        const draft = studioGenerationDraft(image);
        expect(buildStudioMultiAngleDraft(draft, [image, { ...jimeng, enabled: false }], 'original', config).model).toBe(image.id);
        expect(buildStudioMultiAngleDraft(draft, [], 'original', config)).toMatchObject({ kind: 'image', model: '', references: [{ nodeId: 'original', label: 1 }] });
    });
});

describe('Studio image tools document adapter', () => {
    it('keeps the tool route when Canvas publication replaces the entire completed history item', () => {
        const pending = history(), unrelated = history({ id: 'canvas-other', studioImageTool: undefined });
        const completed = { ...pending, studioImageTool: undefined, status: 'completed' as const, url: 'https://example.com/full.png', progress: 100 };
        const next = tagStudioImageToolHistory([pending, unrelated], [completed, unrelated], pending.studioImageTool!);
        expect(next[0].studioImageTool).toBe(pending.studioImageTool);
        expect(next[1].studioImageTool).toBeUndefined();
        const card = mergeStudioImageToolHistory([], next)[0];
        expect(studioGenerationTaskView(card, next[0])).toMatchObject({ running: false, progress: 100 });
    });
    it('tags only newly dispatched generators and binds the exact frozen result', () => {
        const old = node('old', 'gen-image'), source = node('frozen-slot-2');
        const dispatched = { ...node('new', 'gen-image'), settings: { multiAngle: { isActive: true, angle: 90 } } };
        const next = markStudioImageToolNodes([old, source], [old, source, dispatched, node('preview', 'preview')], { ...request, tool: 'angle' });
        expect(next[0]).toBe(old); expect(next[1]).toBe(source);
        expect(next[2].settings?.multiAngle).toEqual(dispatched.settings.multiAngle);
        expect(next[2].settings?.studioGeneration).toMatchObject({ sessionId: 'session', references: [{ nodeId: source.id, label: 1, port: 'default' }] });
        expect(next[2].settings?.studioImageToolRequestId).toBe(request.id);
        expect(next[3].settings?.studioImageToolAux).toBe(true);
        expect(next[3].settings?.studioGeneration).toBeUndefined();
    });
    it('indexes a pending tool task independently of its auxiliary Canvas preview', () => {
        const item = history({ sourceNodeId: 'aux-source', targetPreviewId: 'canvas-preview' });
        const nodes = mergeStudioImageToolHistory([node('frozen-slot-2')], [item]);
        const card = nodes.find(value => value.id === studioImageToolResultId(item.id))!;
        expect(card.isGenerating).toBe(true);
        expect(card.settings?.resolution).toBeUndefined();
        expect(card.settings?.ratio).toBeUndefined();
        expect(studioGenerationTaskView(card, studioGenerationHistoryIndex([item]).get(card.id))).toMatchObject({ running: true, progress: 17 });
        expect(card.settings?.studioImageToolSourceId).toBe('frozen-slot-2');
    });
    it('persists each completed original and retains favorites without duplicate feed cards', () => {
        const item = history({ status: 'completed', progress: 100, mjImages: ['https://example.com/full-1.png', 'https://example.com/full-2.png'],
            mjThumbnails: ['https://example.com/thumb-1.png', 'https://example.com/thumb-2.png'], _mjAssetIds: ['asset-1', 'asset-2'] });
        const first = mergeStudioImageToolHistory([], [item]);
        first[0].settings!.studioGenerationFavorite = true;
        expect(getCompactGenResultEntries(first[0]).map(entry => [entry.assetId, entry.originalUrl])).toEqual([
            ['asset-1', item.mjImages![0]], ['asset-2', item.mjImages![1]],
        ]);
        expect(mergeStudioImageToolHistory(first, [item])).toBe(first);
        const changed = mergeStudioImageToolHistory(first, [{ ...item, prompt: '修复细节' }]);
        expect(changed).toHaveLength(1);
        expect(changed[0].settings?.studioGenerationFavorite).toBe(true);
        expect(getCompactGenResultEntries(changed[0])).toHaveLength(2);
    });
    it('preserves failures and does not resurrect dismissed tasks or adopt unrelated Canvas history', () => {
        const failed = history({ status: 'failed', errorMsg: '模型请求失败' });
        expect(mergeStudioImageToolHistory([], [failed])[0].errorMsg).toBe('模型请求失败');
        expect(mergeStudioImageToolHistory([], [{ ...failed, studioImageTool: { ...failed.studioImageTool!, dismissed: true } }])).toEqual([]);
        expect(mergeStudioImageToolHistory([], [{ ...failed, studioImageTool: undefined }])).toEqual([]);
    });
});

describe('Studio editable original ownership', () => {
    const entry = { id: 'slot-2', createdAt: 123, mediaType: 'image' as const, content: 'https://example.test/thumb-2.png',
        originalUrl: 'https://example.test/original-2.png', thumbnailUrl: 'https://example.test/thumb-2.png', assetId: 'asset-2', generatedImages: [] };
    beforeEach(() => {
        vi.clearAllMocks();
        sourceIo.fetch.mockResolvedValue(new Blob(['original pixels'], { type: 'image/png' }));
        sourceIo.dimensions.mockResolvedValue({ w: 3840, h: 2160 });
        vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:owned-original');
        vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    });
    afterEach(() => vi.restoreAllMocks());

    it.each(['http://asset.localhost/cache/images/result.png', 'asset://localhost/cache/images/result.png',
        'https://cdn.example.test/original.png', 'blob:borrowed-original'])('owns canvas-safe pixels for %s rather than a display URL', async url => {
        sourceIo.local.mockResolvedValue(url);
        const result = await resolveStudioImageToolSource(node('source', 'gen-image'), entry);
        expect(sourceIo.local).toHaveBeenCalledWith('asset-2');
        expect(sourceIo.fetch).toHaveBeenCalledWith(url);
        expect(sourceIo.dimensions).toHaveBeenCalledWith('blob:owned-original');
        expect(result).toEqual({ original: 'blob:owned-original', ownedUrl: 'blob:owned-original', size: { w: 3840, h: 2160 } });
        expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    });
    it('releases only its own URL when decoded pixels are unavailable', async () => {
        sourceIo.local.mockResolvedValue('blob:borrowed-original');
        sourceIo.dimensions.mockRejectedValueOnce(new Error('image unavailable'));
        await expect(resolveStudioImageToolSource(node('source', 'gen-image'), entry)).rejects.toThrow('image unavailable');
        expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:owned-original');
    });
    it('rejects an empty native read before opening any editor', async () => {
        sourceIo.local.mockResolvedValue('http://asset.localhost/cache/images/missing.png');
        sourceIo.fetch.mockResolvedValueOnce(new Blob([]));
        await expect(resolveStudioImageToolSource(node('source', 'gen-image'), entry)).rejects.toThrow('原图内容为空');
        expect(URL.createObjectURL).not.toHaveBeenCalled();
    });
});

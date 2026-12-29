import { afterEach, expect, it, vi } from 'vitest';
import type { CanvasNode, HistoryItem } from '../../../types';
import { DEFAULT_API_CONFIGS } from '../../../config/api.constants';
import { JIMENG_CANVAS_3D_MODELS } from '../../../utils/jimengCanvasModels';
import { isJimengCliImageModel, queryJimengCliMedia } from '../../../utils/jimengCliUrl';
import { resolveGenModelChannel } from '../../../utils/genModelChannel';
import { refreshJimeng3D } from '../../../services/jimengCliGeneration';
import { assetStore } from '../../../utils/assetStore';
import { startThreeDGeneration } from '../startThreeDGeneration';
import { buildThreeDGenerationRequest, listThreeDPickerModels, resolvePreviewAsset, validateThreeDGeneration } from '../threeDModel';

vi.mock('../../../utils/jimengCliUrl', async importOriginal => ({
    ...await importOriginal<typeof import('../../../utils/jimengCliUrl')>(),
    ensureJimengCliProxy: vi.fn(), queryJimengCliMedia: vi.fn(),
}));
vi.mock('../../../utils/assetStore', () => ({ assetStore: { saveAsset: vi.fn().mockResolvedValue(true) } }));
vi.mock('../threeDOss', () => ({ persistThreeDAssetsToOss: vi.fn().mockResolvedValue(null) }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ ask: vi.fn().mockResolvedValue(true) }));
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

it.each(JIMENG_CANVAS_3D_MODELS)('keeps $model on the Jimeng channel with its own 3D input limits', model => {
    const picker = listThreeDPickerModels({ apiConfigs: DEFAULT_API_CONFIGS });
    expect(picker.some(item => item.id === model.id)).toBe(true);
    expect(isJimengCliImageModel(model.id)).toBe(false);
    expect(resolveGenModelChannel(model.id)).toBe('jimengCli');
    const build = (count: number, prompt = '') => buildThreeDGenerationRequest({
        nodeId: 'mesh', prompt, settings: { model: model.id, threeDMaterial: 'pbr', jimeng3DQuality: 'high' },
        imageUrls: Array.from({ length: count }, (_, i) => i + '.png'),
    });
    const req = build(model.maxImages);
    expect(req.model).toBe(model.id);
    expect(req.material).toBe(model.textures.includes('detailed') ? 'pbr' : 'texture');
    expect(req.jimengQuality).toBe(model.qualities.includes('high') ? 'high' : 'medium');
    expect(validateThreeDGeneration(req).ok).toBe(true);
    expect(validateThreeDGeneration(build(model.maxImages + 1)).ok).toBe(false);
    expect(validateThreeDGeneration(build(1, '模型')).ok).toBe(false);
    expect(validateThreeDGeneration(build(0, '模型')).ok).toBe(model.maxChars > 0);
    expect(validateThreeDGeneration(build(0, 'a'.repeat(1025))).ok).toBe(false);
});

it('sends Tripo P2 through the CLI without API keys and reuses the same approved task for history and preview', async () => {
    const submit_id = 'canvas-generation:model3d:project:submit';
    const node = { id: 'mesh', type: 'gen-3d', prompt: '青瓷小碗', settings: { model: 'jimeng-cli-3d-tripo-p2' } } as CanvasNode;
    const fetcher = vi.fn()
        .mockResolvedValueOnce(Response.json({ status: 'confirmation_required', kind: 'model3d', submit_id, node_id: 'node_mesh', credit_ceiling: 8 }))
        .mockResolvedValueOnce(Response.json({ status: 'pending', submit_id }));
    vi.stubGlobal('fetch', fetcher);
    vi.mocked(queryJimengCliMedia).mockResolvedValue({ status: 'succeeded', urls: ['/output/mesh.glb'] });
    let history: HistoryItem[] = [];
    const updateNode = vi.fn();
    const error = await startThreeDGeneration({ node, nodes: [node], connections: [], apiConfigs: DEFAULT_API_CONFIGS,
        globalApiKey: '', fromQueue: true, updateNode, setHistory: value => { history = typeof value === 'function' ? value(history) : value; } });
    expect(error).toBeUndefined();
    expect(fetcher.mock.calls[0][0]).toBe('http://127.0.0.1:9531/api/jimeng/generate/model3d');
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ model: 'tripo_p2', images: [], quality: 'medium', texture: 'standard', prompt: '青瓷小碗' });
    expect(JSON.parse(fetcher.mock.calls[1][1].body)).toMatchObject({ submit_id, credit_ceiling: 8 });
    const meta = updateNode.mock.calls.at(-1)![1].settings.threedMeta;
    expect(assetStore.saveAsset).toHaveBeenCalledWith(meta.source_asset_id, 'http://127.0.0.1:9531/output/mesh.glb');
    expect(resolvePreviewAsset(meta)).toEqual({ kind: 'glb', url: meta.source_url });
    expect(history[0]).toMatchObject({ remoteTaskId: submit_id, status: 'completed', threeDFormat: 'glb', _assetId: meta.source_asset_id });
    await refreshJimeng3D(submit_id, '青瓷小碗');
    expect(queryJimengCliMedia).toHaveBeenCalledWith(submit_id, 'model3d');
    expect(fetcher).toHaveBeenCalledTimes(2);
});

it('supports Seed3D 3.0 smoothness, view slots, and add_texture mode', () => {
    const base = buildThreeDGenerationRequest({
        nodeId: 's3d', prompt: '',
        settings: {
            model: 'jimeng-cli-3d-seed3d-3.0', threeDMaterial: 'pbr',
            jimeng3DQuality: 'high', jimeng3DSmoothness: 'micro',
            jimeng3DViewSlots: ['front', 'back'],
        },
        imageUrls: ['f.png', 'b.png'],
    });
    expect(base.jimengSmoothness).toBe('micro');
    expect(base.jimengViewSlots).toEqual(['front', 'back']);
    expect(validateThreeDGeneration(base).ok).toBe(true);

    const texInvalid = buildThreeDGenerationRequest({
        nodeId: 's3d', prompt: '',
        settings: { model: 'jimeng-cli-3d-seed3d-3.0', jimeng3DMode: 'add_texture', threeDMaterial: 'geometry' },
        imageUrls: ['tex.png'],
    });
    expect(texInvalid.material).toBe('texture');
    expect(validateThreeDGeneration(texInvalid).ok).toBe(false);

    const texValid = buildThreeDGenerationRequest({
        nodeId: 's3d', prompt: '',
        settings: {
            model: 'jimeng-cli-3d-seed3d-3.0', jimeng3DMode: 'add_texture', threeDMaterial: 'pbr',
            threedMeta: { source_url: 'http://127.0.0.1:9531/output/base.glb' },
        },
        imageUrls: ['tex.png'],
    });
    expect(validateThreeDGeneration(texValid).ok).toBe(true);
});

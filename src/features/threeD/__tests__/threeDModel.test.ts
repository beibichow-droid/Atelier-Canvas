import { describe, expect, it, vi } from 'vitest';
import { fetchThreeDPreviewBuffer } from '../useThreeDViewers';
import {
    applyThreeDGenerationResult,
    buildThreeDGenerationRequest,
    DEFAULT_3D_MODEL,
    defaultOutputType,
    listHunyuan3dGenerateVariants,
    listThreeDPickerModels,
    isObjectAsset,
    isPanorama,
    normalizeThreeDModel,
    resolveKind,
    resolvePreviewAsset,
    showsThreeDInputImageType,
    showsThreeDMaterial,
    toSourceKind,
    validateThreeDGeneration,
    type ThreedMeta,
} from '../threeDModel';
import {
    HUNYUAN_3D_PRO_FAL_MODEL_ID,
    HUNYUAN_3D_RAPID_FAL_MODEL_ID,
    HUNYUAN_3D_SMART_TOPOLOGY_FAL_MODEL_ID,
} from '../../../utils/hunyuan3dFal';
import { isValidEntry as isValidOverlayEntry, makeAssetPreviewEntry, makeEntryFromMeta, makePanoramaEntry } from '../threeDOverlayStore';

describe('threeDModel', () => {
    it('defaults to Hunyuan Pro Fal and keeps Hunyuan / Tripo / WorldLabs ids', () => {
        expect(DEFAULT_3D_MODEL).toBe(HUNYUAN_3D_PRO_FAL_MODEL_ID);
        expect(normalizeThreeDModel(undefined)).toBe(HUNYUAN_3D_PRO_FAL_MODEL_ID);
        expect(normalizeThreeDModel('unknown-3d')).toBe(HUNYUAN_3D_PRO_FAL_MODEL_ID);
        expect(normalizeThreeDModel(HUNYUAN_3D_RAPID_FAL_MODEL_ID)).toBe(HUNYUAN_3D_RAPID_FAL_MODEL_ID);
        expect(normalizeThreeDModel(HUNYUAN_3D_SMART_TOPOLOGY_FAL_MODEL_ID)).toBe(
            HUNYUAN_3D_SMART_TOPOLOGY_FAL_MODEL_ID,
        );
        expect(normalizeThreeDModel('tripo_text_to_model_h3')).toBe('tripo-h3');
        expect(defaultOutputType(HUNYUAN_3D_PRO_FAL_MODEL_ID)).toBe('asset');
        expect(defaultOutputType('tripo-h3')).toBe('asset');
        expect(defaultOutputType('worldlabs_marble_1_1')).toBe('world');
        expect(showsThreeDMaterial(HUNYUAN_3D_PRO_FAL_MODEL_ID)).toBe(true);
        expect(showsThreeDMaterial(HUNYUAN_3D_SMART_TOPOLOGY_FAL_MODEL_ID)).toBe(false);
        expect(showsThreeDInputImageType(HUNYUAN_3D_PRO_FAL_MODEL_ID)).toBe(false);
        expect(showsThreeDInputImageType('worldlabs_marble_1_1')).toBe(true);
        const hunyuanFamily = listThreeDPickerModels({
            apiConfigs: [
                { id: HUNYUAN_3D_PRO_FAL_MODEL_ID, type: '3D', provider: 'Hunyuan 3D Pro - Fal' },
                { id: HUNYUAN_3D_RAPID_FAL_MODEL_ID, type: '3D', provider: 'Hunyuan 3D Rapid - Fal' },
                { id: 'custom-3d', type: '3D', provider: 'Custom 3D' },
            ],
            currentModel: HUNYUAN_3D_PRO_FAL_MODEL_ID,
            isModelHidden: (id) => id === HUNYUAN_3D_RAPID_FAL_MODEL_ID,
        });
        expect(hunyuanFamily.map((item) => item.id)).toEqual([
            HUNYUAN_3D_PRO_FAL_MODEL_ID,
            HUNYUAN_3D_SMART_TOPOLOGY_FAL_MODEL_ID,
            'tripo-h3',
            'custom-3d',
        ]);
        expect(hunyuanFamily[0].label).toBe('Hunyuan 3D - Fal');
        expect(
            listThreeDPickerModels({
                apiConfigs: [
                    { id: HUNYUAN_3D_PRO_FAL_MODEL_ID, type: '3D', provider: 'Hunyuan 3D Pro - Fal' },
                    { id: HUNYUAN_3D_RAPID_FAL_MODEL_ID, type: '3D', provider: 'Hunyuan 3D Rapid - Fal' },
                ],
                currentModel: HUNYUAN_3D_RAPID_FAL_MODEL_ID,
            }).map((item) => item.id),
        ).toEqual([
            HUNYUAN_3D_RAPID_FAL_MODEL_ID,
            HUNYUAN_3D_SMART_TOPOLOGY_FAL_MODEL_ID,
            'tripo-h3',
        ]);
        expect(
            listThreeDPickerModels({
                currentModel: 'worldlabs_marble_1_1',
            }).map((item) => item.id),
        ).toContain('worldlabs_marble_1_1');
        expect(
            listHunyuan3dGenerateVariants({
                apiConfigs: [
                    { id: HUNYUAN_3D_PRO_FAL_MODEL_ID, type: '3D' },
                    { id: HUNYUAN_3D_RAPID_FAL_MODEL_ID, type: '3D' },
                ],
                currentModel: HUNYUAN_3D_PRO_FAL_MODEL_ID,
                isModelHidden: (id) => id === HUNYUAN_3D_RAPID_FAL_MODEL_ID,
            }).map((item) => item.id),
        ).toEqual([HUNYUAN_3D_PRO_FAL_MODEL_ID]);
    });

    it('classifies object / panorama / scene from threedMeta', () => {
        const objectMeta: ThreedMeta = {
            asset_source: 'generated',
            imported_asset_kind: 'object',
            source_url: 'https://cdn.example/model.glb',
            source_format: 'glb',
            rendered_image_url: 'https://cdn.example/front.png',
        };
        const panoMeta: ThreedMeta = { pano_url: 'https://cdn.example/pano.jpg' };
        expect(isObjectAsset(objectMeta)).toBe(true);
        expect(resolveKind({ threedMeta: objectMeta })).toBe('object');
        expect(isPanorama(panoMeta)).toBe(true);
        expect(toSourceKind(panoMeta)).toBe('panorama');
        expect(resolvePreviewAsset(objectMeta)).toEqual({ kind: 'glb', url: 'https://cdn.example/model.glb' });
        expect(
            resolvePreviewAsset({
                source_url: 'https://v3.fal.media/files/elephant/abc123',
                source_format: 'glb',
            }),
        ).toEqual({ kind: 'glb', url: 'https://v3.fal.media/files/elephant/abc123' });
    });

    it('builds and validates a generation request', () => {
        const request = buildThreeDGenerationRequest({
            nodeId: 'n1',
            prompt: '',
            settings: { model: 'tripo-h3', threeDMaterial: 'pbr' },
            imageUrls: [],
        });
        expect(request.outputType).toBe('asset');
        expect(request.material).toBe('pbr');
        expect(validateThreeDGeneration(request).ok).toBe(false);

        const ok = buildThreeDGenerationRequest({
            nodeId: 'n1',
            prompt: 'a red cup',
            settings: { model: 'tripo-h3' },
        });
        expect(validateThreeDGeneration(ok)).toEqual({ ok: true });
        expect(validateThreeDGeneration({ ...ok, imageUrls: ['a', 'b'] }).ok).toBe(true);
        expect(validateThreeDGeneration({ ...ok, imageUrls: ['a', 'b', 'c', 'd'] }).ok).toBe(true);
        expect(validateThreeDGeneration({ ...ok, imageUrls: ['a', 'b', 'c', 'd', 'e'] }).ok).toBe(false);

        const hunyuanEmpty = buildThreeDGenerationRequest({
            nodeId: 'n1',
            prompt: '',
            settings: { model: HUNYUAN_3D_PRO_FAL_MODEL_ID },
        });
        expect(validateThreeDGeneration(hunyuanEmpty).ok).toBe(false);
        expect(validateThreeDGeneration({ ...hunyuanEmpty, imageUrls: ['a', 'b'] }).ok).toBe(true);

        const topology = buildThreeDGenerationRequest({
            nodeId: 'n1',
            prompt: '',
            settings: {
                model: HUNYUAN_3D_SMART_TOPOLOGY_FAL_MODEL_ID,
                threedMeta: { source_url: 'https://cdn.example/model.glb' },
            },
        });
        expect(topology.sourceFileUrl).toBe('https://cdn.example/model.glb');
        expect(validateThreeDGeneration(topology)).toEqual({ ok: true });
        expect(validateThreeDGeneration({ ...topology, sourceFileUrl: undefined }).ok).toBe(false);
    });

    it('writes threedMeta back onto settings for the later API hook', () => {
        const next = applyThreeDGenerationResult(
            { model: 'tripo-h3', pendingThreeDRequest: { nodeId: 'n1' } },
            { rendered_image_url: 'https://cdn.example/front.png', asset_source: 'generated', imported_asset_kind: 'object', source_url: 'https://cdn.example/a.glb' },
        );
        expect(next.pendingThreeDRequest).toBeUndefined();
        expect((next.threedMeta as ThreedMeta).rendered_image_url).toBe('https://cdn.example/front.png');
        expect(next.threeDOutputType).toBe('asset');
    });
});

describe('threeD overlay entries', () => {
    it('reads a generated Hunyuan 3D model as binary without changing its signed URL', async () => {
        const url = 'https://cdn.example.com/models/head.glb?Signature=a%2Bb%2Fc%3D&Expires=2112685683';
        const result = applyThreeDGenerationResult({ model: HUNYUAN_3D_PRO_FAL_MODEL_ID }, {
            source_url: url,
            source_format: 'glb',
            lod_assets: [{ format: 'glb', level: 'full_res', url }],
            rendered_image_url: 'https://cdn.example/cover.png',
        });
        const preview = resolvePreviewAsset(result.threedMeta as ThreedMeta);
        if (preview?.kind !== 'glb') throw new Error('Expected a GLB preview');
        const bytes = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 0, 0xff, 0x80]);
        const invoke = vi.fn().mockResolvedValue(bytes.buffer);
        vi.stubGlobal('window', { __TAURI_INTERNALS__: { invoke } });
        vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('CORS')));
        try {
            expect(new Uint8Array(await fetchThreeDPreviewBuffer(preview.url))).toEqual(bytes);
            expect(invoke.mock.calls[0].slice(0, 2)).toEqual(['download_file_bypass_cors', { url }]);
            expect(fetch).not.toHaveBeenCalled();
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('builds preview entries from meta and rejects invalid history state', () => {
        const objectMeta: ThreedMeta = {
            asset_source: 'generated',
            imported_asset_kind: 'object',
            source_url: 'https://cdn.example/a.glb',
            display_name: 'Cup',
        };
        const entry = makeEntryFromMeta({
            sourceKind: 'world-object',
            sourceMeta: objectMeta,
            sourceNodeId: 'n1',
        });
        expect(entry?.kind).toBe('asset-preview');
        expect(isValidOverlayEntry(entry)).toBe(true);
        expect(isValidOverlayEntry({ kind: 'asset-preview' })).toBe(false);
        expect(makePanoramaEntry({ sourceNodeId: 'n1', src: 'https://cdn.example/p.jpg', title: 'Pano' }).kind).toBe(
            'panorama-preview',
        );
        expect(makeAssetPreviewEntry({ sourceNodeId: 'n1', resourceKind: 'object', sourceMeta: objectMeta, title: 'Cup' }).canCreateStudio).toBe(true);
    });
});

import { describe, expect, it } from 'vitest';
import { resolveHunyuan3dFalHistoryModelPath } from '../../features/threeD/refreshHunyuan3dFalHistory';
import {
    HUNYUAN_3D_PRO_FACE_COUNT_DEFAULT,
    HUNYUAN_3D_PRO_FAL_MODEL_ID,
    HUNYUAN_3D_PRO_IMAGE_FAL_API_PATH,
    HUNYUAN_3D_PRO_TEXT_FAL_API_PATH,
    HUNYUAN_3D_RAPID_FAL_MODEL_ID,
    HUNYUAN_3D_RAPID_IMAGE_FAL_API_PATH,
    HUNYUAN_3D_RAPID_TEXT_FAL_API_PATH,
    HUNYUAN_3D_SMART_TOPOLOGY_FAL_API_PATH,
    HUNYUAN_3D_SMART_TOPOLOGY_FAL_MODEL_ID,
    buildHunyuan3dFalPayload,
    extractFalRequestId,
    pickHunyuan3dFalResult,
    resolveHunyuan3dFalApiPath,
    resolveHunyuan3dFalMode,
} from '../hunyuan3dFal';

describe('hunyuan3dFal', () => {
    it('routes Pro / Rapid by image count and Topology independently', () => {
        expect(resolveHunyuan3dFalMode({ modelId: HUNYUAN_3D_PRO_FAL_MODEL_ID })).toBe('text');
        expect(resolveHunyuan3dFalMode({ modelId: HUNYUAN_3D_PRO_FAL_MODEL_ID, imageCount: 1 })).toBe('image');
        expect(resolveHunyuan3dFalMode({ modelId: HUNYUAN_3D_RAPID_FAL_MODEL_ID, imageCount: 0 })).toBe('text');
        expect(resolveHunyuan3dFalMode({ modelId: HUNYUAN_3D_SMART_TOPOLOGY_FAL_MODEL_ID, imageCount: 3 })).toBe(
            'topology',
        );
        expect(resolveHunyuan3dFalApiPath({ modelId: HUNYUAN_3D_PRO_FAL_MODEL_ID })).toBe(
            HUNYUAN_3D_PRO_TEXT_FAL_API_PATH,
        );
        expect(resolveHunyuan3dFalApiPath({ modelId: HUNYUAN_3D_PRO_FAL_MODEL_ID, imageCount: 1 })).toBe(
            HUNYUAN_3D_PRO_IMAGE_FAL_API_PATH,
        );
        expect(resolveHunyuan3dFalApiPath({ modelId: HUNYUAN_3D_RAPID_FAL_MODEL_ID, imageCount: 1 })).toBe(
            HUNYUAN_3D_RAPID_IMAGE_FAL_API_PATH,
        );
        expect(resolveHunyuan3dFalApiPath({ modelId: HUNYUAN_3D_RAPID_FAL_MODEL_ID })).toBe(
            HUNYUAN_3D_RAPID_TEXT_FAL_API_PATH,
        );
        expect(resolveHunyuan3dFalApiPath({ modelId: HUNYUAN_3D_SMART_TOPOLOGY_FAL_MODEL_ID })).toBe(
            HUNYUAN_3D_SMART_TOPOLOGY_FAL_API_PATH,
        );
    });

    it('builds Pro / Rapid / Topology payloads from existing 3D material + inputs', () => {
        expect(
            buildHunyuan3dFalPayload({
                modelId: HUNYUAN_3D_PRO_FAL_MODEL_ID,
                prompt: 'A super cool space ship with details',
                material: 'texture',
            }),
        ).toEqual({
            prompt: 'A super cool space ship with details',
            generate_type: 'Normal',
            enable_pbr: false,
            face_count: HUNYUAN_3D_PRO_FACE_COUNT_DEFAULT,
        });

        expect(
            buildHunyuan3dFalPayload({
                modelId: HUNYUAN_3D_PRO_FAL_MODEL_ID,
                material: 'pbr',
                imageUrls: [
                    'https://cdn.example/front.png',
                    'https://cdn.example/back.png',
                    'https://cdn.example/left.png',
                ],
            }),
        ).toEqual({
            input_image_url: 'https://cdn.example/front.png',
            back_image_url: 'https://cdn.example/back.png',
            left_image_url: 'https://cdn.example/left.png',
            generate_type: 'Normal',
            enable_pbr: true,
            face_count: HUNYUAN_3D_PRO_FACE_COUNT_DEFAULT,
        });

        expect(
            buildHunyuan3dFalPayload({
                modelId: HUNYUAN_3D_PRO_FAL_MODEL_ID,
                prompt: 'white mesh',
                material: 'geometry',
            }),
        ).toMatchObject({
            generate_type: 'Geometry',
            enable_pbr: false,
        });

        expect(
            buildHunyuan3dFalPayload({
                modelId: HUNYUAN_3D_RAPID_FAL_MODEL_ID,
                prompt: 'A rustic wooden treasure chest with metal bands and ornate lock',
                material: 'geometry',
            }),
        ).toEqual({
            prompt: 'A rustic wooden treasure chest with metal bands and ornate lock',
            enable_geometry: true,
            enable_pbr: false,
        });

        expect(
            buildHunyuan3dFalPayload({
                modelId: HUNYUAN_3D_RAPID_FAL_MODEL_ID,
                material: 'pbr',
                imageUrls: ['https://cdn.example/front.png'],
            }),
        ).toEqual({
            input_image_url: 'https://cdn.example/front.png',
            enable_geometry: false,
            enable_pbr: true,
        });

        expect(
            buildHunyuan3dFalPayload({
                modelId: HUNYUAN_3D_SMART_TOPOLOGY_FAL_MODEL_ID,
                sourceFileUrl: 'https://cdn.example/model.glb',
            }),
        ).toEqual({
            input_file_url: 'https://cdn.example/model.glb',
            input_file_type: 'glb',
            polygon_type: 'triangle',
            face_level: 'medium',
        });
        expect(
            buildHunyuan3dFalPayload({
                modelId: HUNYUAN_3D_SMART_TOPOLOGY_FAL_MODEL_ID,
                sourceFileUrl: 'https://cdn.example/mesh.obj?token=1',
            }).input_file_type,
        ).toBe('obj');
    });

    it('prefers GLB over OBJ and unwraps nested Fal data', () => {
        expect(
            pickHunyuan3dFalResult({
                model_glb: {
                    url: 'https://cdn.example/fallback.obj',
                    file_name: 'fallback.obj',
                },
                thumbnail: { url: 'https://cdn.example/preview.png' },
                model_urls: {
                    obj: { url: 'https://cdn.example/model.obj' },
                    glb: { url: 'https://cdn.example/model.glb' },
                },
            }),
        ).toEqual({
            sourceUrl: 'https://cdn.example/model.glb',
            format: 'glb',
            thumbnailUrl: 'https://cdn.example/preview.png',
            extras: [
                { format: 'obj', url: 'https://cdn.example/model.obj' },
                { format: 'glb', url: 'https://cdn.example/fallback.obj', fileName: 'fallback.obj' },
            ],
        });

        expect(
            pickHunyuan3dFalResult({
                model_glb: { url: 'https://v3.fal.media/files/elephant/abc123' },
                model_urls: {
                    obj: { url: 'https://cdn.example/ship.obj' },
                },
                thumbnail: { url: 'https://cdn.example/ship.png' },
            }),
        ).toMatchObject({
            sourceUrl: 'https://v3.fal.media/files/elephant/abc123',
            format: 'glb',
            thumbnailUrl: 'https://cdn.example/ship.png',
        });

        expect(
            pickHunyuan3dFalResult({
                data: {
                    model_glb: {
                        url: 'https://cdn.example/only.obj',
                        file_name: 'only.obj',
                    },
                    model_urls: {
                        obj: { url: 'https://cdn.example/only.obj' },
                    },
                },
            }),
        ).toMatchObject({
            sourceUrl: 'https://cdn.example/only.obj',
            format: 'obj',
            thumbnailUrl: '',
        });

        expect(pickHunyuan3dFalResult({ model_urls: {} })).toBeNull();
        expect(extractFalRequestId({ request_id: 'req-1' })).toBe('req-1');
        expect(extractFalRequestId({ data: { requestId: 'req-2' } })).toBe('req-2');
        expect(extractFalRequestId({ task_id: '01a0b839-6716-7cf1-bd90-60091b90713b' })).toBe(
            '01a0b839-6716-7cf1-bd90-60091b90713b',
        );
        expect(
            resolveHunyuan3dFalHistoryModelPath({
                falModelPath: 'fal-ai/hunyuan-3d/v3.1/pro/text-to-3d',
                apiConfig: { modelId: HUNYUAN_3D_PRO_FAL_MODEL_ID, baseUrl: '', apiKey: '' },
            } as never),
        ).toBe('fal-ai/hunyuan-3d/v3.1/pro/text-to-3d');
    });
});

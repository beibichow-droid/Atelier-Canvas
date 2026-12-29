import { describe, expect, it } from 'vitest';
import { resolveHunyuan3dFalHistoryModelPath } from '../../features/threeD/refreshHunyuan3dFalHistory';
import { pickHunyuan3dFalResult } from '../hunyuan3dFal';
import {
    TRIPO_H3_FAL_MODEL_ID,
    TRIPO_H3_IMAGE_FAL_API_PATH,
    TRIPO_H3_MULTIVIEW_FAL_API_PATH,
    TRIPO_H3_TEXT_FAL_API_PATH,
    buildTripo3dFalPayload,
    resolveTripo3dFalApiPath,
    resolveTripo3dFalMode,
} from '../tripo3dFal';

describe('tripo3dFal', () => {
    it('routes text / single image / multiview by image count', () => {
        expect(resolveTripo3dFalMode({})).toBe('text');
        expect(resolveTripo3dFalMode({ imageCount: 0 })).toBe('text');
        expect(resolveTripo3dFalMode({ imageCount: 1 })).toBe('image');
        expect(resolveTripo3dFalMode({ imageCount: 2 })).toBe('multiview');
        expect(resolveTripo3dFalMode({ imageCount: 4 })).toBe('multiview');
        expect(resolveTripo3dFalApiPath({})).toBe(TRIPO_H3_TEXT_FAL_API_PATH);
        expect(resolveTripo3dFalApiPath({ imageCount: 1 })).toBe(TRIPO_H3_IMAGE_FAL_API_PATH);
        expect(resolveTripo3dFalApiPath({ imageCount: 3 })).toBe(TRIPO_H3_MULTIVIEW_FAL_API_PATH);
    });

    it('builds payloads from existing 3D material + inputs', () => {
        expect(
            buildTripo3dFalPayload({
                prompt: 'A small house with a red roof and white walls',
                material: 'texture',
            }),
        ).toEqual({
            prompt: 'A small house with a red roof and white walls',
            texture: true,
            pbr: false,
            texture_quality: 'standard',
            geometry_quality: 'standard',
        });

        expect(
            buildTripo3dFalPayload({
                material: 'pbr',
                imageUrls: ['https://cdn.example/front.png'],
            }),
        ).toEqual({
            image_url: 'https://cdn.example/front.png',
            texture: true,
            pbr: true,
            texture_quality: 'standard',
            geometry_quality: 'standard',
            texture_alignment: 'original_image',
            orientation: 'default',
        });

        expect(
            buildTripo3dFalPayload({
                material: 'geometry',
                imageUrls: [
                    'https://cdn.example/front.png',
                    'https://cdn.example/left.png',
                    'https://cdn.example/back.png',
                    'https://cdn.example/right.png',
                    'https://cdn.example/extra.png',
                ],
            }),
        ).toEqual({
            image_urls: [
                'https://cdn.example/front.png',
                'https://cdn.example/left.png',
                'https://cdn.example/back.png',
                'https://cdn.example/right.png',
            ],
            texture: false,
            pbr: false,
            texture_quality: 'standard',
            geometry_quality: 'standard',
            texture_alignment: 'original_image',
            orientation: 'default',
        });
    });

    it('reads Tripo model_mesh / rendered_image and keeps history path', () => {
        expect(
            pickHunyuan3dFalResult({
                model_mesh: {
                    url: 'https://v3.fal.media/files/lion/model.glb',
                    file_name: 'model.glb',
                },
                model_urls: {},
                rendered_image: { url: 'https://cdn.example/preview.png' },
            }),
        ).toEqual({
            sourceUrl: 'https://v3.fal.media/files/lion/model.glb',
            format: 'glb',
            thumbnailUrl: 'https://cdn.example/preview.png',
        });

        expect(
            pickHunyuan3dFalResult({
                model_mesh: {
                    url: 'https://v3.fal.media/files/lion/model.fbx',
                    file_name: 'model.fbx',
                },
                model_urls: {
                    fbx: { url: 'https://v3.fal.media/files/lion/model.fbx' },
                },
            }),
        ).toMatchObject({
            sourceUrl: 'https://v3.fal.media/files/lion/model.fbx',
            format: 'fbx',
        });

        expect(
            resolveHunyuan3dFalHistoryModelPath({
                falModelPath: 'tripo3d/h3.1/image-to-3d',
                apiConfig: { modelId: TRIPO_H3_FAL_MODEL_ID, baseUrl: '', apiKey: '' },
            } as never),
        ).toBe('tripo3d/h3.1/image-to-3d');
        expect(
            resolveHunyuan3dFalHistoryModelPath({
                falModelPath: '',
                apiConfig: { modelId: TRIPO_H3_FAL_MODEL_ID, baseUrl: '', apiKey: '' },
            } as never),
        ).toBe(TRIPO_H3_TEXT_FAL_API_PATH);
    });
});

import { describe, expect, it } from 'vitest';
import {
    BRIA_FIBO_EDIT_FAL_API_PATH,
    BRIA_FIBO_EDIT_FAL_MODEL_ID,
    BRIA_PRODUCT_HOLDING_FAL_API_PATH,
    BRIA_PRODUCT_HOLDING_FAL_MODEL_ID,
    BRIA_VIRTUAL_TRY_ON_FAL_API_PATH,
    BRIA_VIRTUAL_TRY_ON_FAL_MODEL_ID,
    VIRTUAL_TRY_ON_FAL_API_PATH,
    VIRTUAL_TRY_ON_FAL_MODEL_ID,
    VIRTUAL_TRY_ON_MODE_OPTIONS,
    buildBriaFiboEditFalPayload,
    buildBriaProductHoldingFalPayload,
    buildBriaVirtualTryOnFalPayload,
    buildVirtualTryOnFalPayload,
    clampVirtualTryOnNumImages,
    collectVirtualTryOnRefUrls,
    isBriaFiboEditFalModel,
    isBriaProductHoldingFalModel,
    isBriaVirtualTryOnFalModel,
    isFiboEditVirtualTryOnMode,
    isProductHoldingVirtualTryOnMode,
    isVirtualTryOnFalModel,
    normalizeVirtualTryOnMode,
    normalizeVirtualTryOnNodeSettings,
    resolveVirtualTryOnFalApiPath,
    resolveVirtualTryOnFalModelId,
} from '../virtualTryOnFal';

describe('virtualTryOnFal', () => {
    it('recognizes both Fal canvas model ids', () => {
        expect(isVirtualTryOnFalModel(VIRTUAL_TRY_ON_FAL_MODEL_ID)).toBe(true);
        expect(isVirtualTryOnFalModel(BRIA_VIRTUAL_TRY_ON_FAL_MODEL_ID)).toBe(true);
        expect(isVirtualTryOnFalModel(BRIA_FIBO_EDIT_FAL_MODEL_ID)).toBe(true);
        expect(isVirtualTryOnFalModel(BRIA_PRODUCT_HOLDING_FAL_MODEL_ID)).toBe(true);
        expect(isBriaVirtualTryOnFalModel(BRIA_VIRTUAL_TRY_ON_FAL_MODEL_ID)).toBe(true);
        expect(isBriaFiboEditFalModel(BRIA_FIBO_EDIT_FAL_MODEL_ID)).toBe(true);
        expect(isBriaProductHoldingFalModel(BRIA_PRODUCT_HOLDING_FAL_MODEL_ID)).toBe(true);
        expect(isVirtualTryOnFalModel('nano-banana-fal')).toBe(false);
    });

    it('uses Chinese mode labels', () => {
        expect(VIRTUAL_TRY_ON_MODE_OPTIONS.map((m) => m.label)).toEqual([
            '虚拟试穿',
            '多图编辑',
            '手持产品',
        ]);
    });

    it('resolves Fal API paths by model and mode', () => {
        expect(resolveVirtualTryOnFalApiPath(VIRTUAL_TRY_ON_FAL_MODEL_ID)).toBe(VIRTUAL_TRY_ON_FAL_API_PATH);
        expect(resolveVirtualTryOnFalApiPath(BRIA_VIRTUAL_TRY_ON_FAL_MODEL_ID)).toBe(BRIA_VIRTUAL_TRY_ON_FAL_API_PATH);
        expect(resolveVirtualTryOnFalApiPath(VIRTUAL_TRY_ON_FAL_MODEL_ID, 'fibo-edit')).toBe(
            BRIA_FIBO_EDIT_FAL_API_PATH,
        );
        expect(resolveVirtualTryOnFalApiPath(VIRTUAL_TRY_ON_FAL_MODEL_ID, 'product-holding')).toBe(
            BRIA_PRODUCT_HOLDING_FAL_API_PATH,
        );
        expect(resolveVirtualTryOnFalApiPath(BRIA_FIBO_EDIT_FAL_MODEL_ID)).toBe(BRIA_FIBO_EDIT_FAL_API_PATH);
        expect(resolveVirtualTryOnFalApiPath(BRIA_PRODUCT_HOLDING_FAL_MODEL_ID)).toBe(
            BRIA_PRODUCT_HOLDING_FAL_API_PATH,
        );
    });

    it('pairs try-on slots into Fibo Edit image_urls', () => {
        expect(
            collectVirtualTryOnRefUrls({
                personImageUrl: 'https://example.com/person.jpg',
                garmentImageUrls: ['https://example.com/jacket.jpg', 'https://example.com/pants.jpg'],
            }),
        ).toEqual([
            'https://example.com/person.jpg',
            'https://example.com/jacket.jpg',
            'https://example.com/pants.jpg',
        ]);
        expect(normalizeVirtualTryOnMode('fibo-edit')).toBe('fibo-edit');
        expect(normalizeVirtualTryOnMode('product-holding')).toBe('product-holding');
        expect(isFiboEditVirtualTryOnMode('try-on')).toBe(false);
        expect(isProductHoldingVirtualTryOnMode('product-holding')).toBe(true);
    });

    it('clamps num_images to 1–4', () => {
        expect(clampVirtualTryOnNumImages(undefined)).toBe(1);
        expect(clampVirtualTryOnNumImages(0)).toBe(1);
        expect(clampVirtualTryOnNumImages(3)).toBe(3);
        expect(clampVirtualTryOnNumImages(9)).toBe(4);
    });

    it('builds the Google Fal request payload', () => {
        expect(
            buildVirtualTryOnFalPayload({
                personImageUrl: 'https://example.com/person.jpg',
                productImageUrl: 'https://example.com/shirt.jpg',
                numImages: 2,
            }),
        ).toEqual({
            person_image_url: 'https://example.com/person.jpg',
            product_image_url: 'https://example.com/shirt.jpg',
            num_images: 2,
        });
    });

    it('builds the Bria Fal request payload', () => {
        expect(
            buildBriaVirtualTryOnFalPayload({
                personImageUrl: 'https://example.com/person.jpg',
                garmentImageUrls: [
                    'https://example.com/jacket.jpg',
                    'https://example.com/pants.jpg',
                    'https://example.com/extra.jpg',
                    'https://example.com/overflow.jpg',
                ],
                instruction: 'Keep the sneakers.',
                aspectRatio: '9:16',
                seed: 12,
            }),
        ).toEqual({
            person_image_url: 'https://example.com/person.jpg',
            garment_image_urls: [
                'https://example.com/jacket.jpg',
                'https://example.com/pants.jpg',
                'https://example.com/extra.jpg',
            ],
            seed: 12,
            sync_mode: false,
            instruction: 'Keep the sneakers.',
            aspect_ratio: '9:16',
        });
    });

    it('omits Bria Auto aspect ratio and empty instruction', () => {
        expect(
            buildBriaVirtualTryOnFalPayload({
                personImageUrl: 'https://example.com/person.jpg',
                garmentImageUrls: ['https://example.com/shirt.jpg'],
                instruction: '  ',
                aspectRatio: 'Auto',
            }),
        ).toEqual({
            person_image_url: 'https://example.com/person.jpg',
            garment_image_urls: ['https://example.com/shirt.jpg'],
            seed: 5555,
            sync_mode: false,
        });
    });

    it('requires both image urls', () => {
        expect(() =>
            buildVirtualTryOnFalPayload({
                personImageUrl: '',
                productImageUrl: 'https://example.com/shirt.jpg',
            }),
        ).toThrow('请提供人物图');
        expect(() =>
            buildBriaVirtualTryOnFalPayload({
                personImageUrl: 'https://example.com/person.jpg',
                garmentImageUrls: [],
            }),
        ).toThrow('请提供至少 1 张服装图');
        expect(() =>
            buildBriaFiboEditFalPayload({
                imageUrls: [],
            }),
        ).toThrow('请提供至少 1 张参考图');
        expect(() =>
            buildBriaProductHoldingFalPayload({
                personImageUrl: 'https://example.com/person.jpg',
                productImageUrls: [],
            }),
        ).toThrow('请提供至少 1 张产品图');
    });

    it('builds the Fibo Edit Fal request payload', () => {
        expect(
            buildBriaFiboEditFalPayload({
                imageUrls: [
                    'https://example.com/person.jpg',
                    'https://example.com/jacket.jpg',
                    'https://example.com/bg.jpg',
                    'https://example.com/style.jpg',
                    'https://example.com/overflow.jpg',
                ],
                instruction: 'Put the jacket from image 2 on the person in image 1.',
                aspectRatio: '9:16',
                seed: 12,
            }),
        ).toEqual({
            image_urls: [
                'https://example.com/person.jpg',
                'https://example.com/jacket.jpg',
                'https://example.com/bg.jpg',
                'https://example.com/style.jpg',
            ],
            seed: 12,
            sync_mode: false,
            instruction: 'Put the jacket from image 2 on the person in image 1.',
            aspect_ratio: '9:16',
        });
    });

    it('omits Fibo Edit Auto ratio, empty instruction, and single-image ratio', () => {
        expect(
            buildBriaFiboEditFalPayload({
                imageUrls: ['https://example.com/person.jpg'],
                instruction: '  ',
                aspectRatio: '9:16',
            }),
        ).toEqual({
            image_urls: ['https://example.com/person.jpg'],
            seed: 5555,
            sync_mode: false,
        });
    });

    it('normalizes node settings', () => {
        const settings: Record<string, unknown> = {
            virtualTryOnNumImages: 8,
            virtualTryOnProductImageUrl: 'https://example.com/shirt.jpg',
            virtualTryOnAspectRatio: '21:9',
        };
        normalizeVirtualTryOnNodeSettings(settings);
        expect(settings.virtualTryOnNumImages).toBe(4);
        expect(settings.model).toBe(VIRTUAL_TRY_ON_FAL_MODEL_ID);
        expect(settings.virtualTryOnMode).toBe('try-on');
        expect(settings.virtualTryOnGarmentImageUrls).toEqual(['https://example.com/shirt.jpg']);
        expect(settings.virtualTryOnAspectRatio).toBe('Auto');
        expect(settings.virtualTryOnSeed).toBe(5555);
    });

    it('builds the product-holding Fal request payload', () => {
        expect(
            buildBriaProductHoldingFalPayload({
                personImageUrl: 'https://example.com/person.jpg',
                productImageUrls: [
                    'https://example.com/can.jpg',
                    'https://example.com/pack.jpg',
                    'https://example.com/extra.jpg',
                    'https://example.com/overflow.jpg',
                ],
                instruction: 'Hold the can in the right hand, logo facing the camera.',
                aspectRatio: '9:16',
                seed: 12,
            }),
        ).toEqual({
            person_image_url: 'https://example.com/person.jpg',
            product_image_urls: [
                'https://example.com/can.jpg',
                'https://example.com/pack.jpg',
                'https://example.com/extra.jpg',
            ],
            seed: 12,
            sync_mode: false,
            instruction: 'Hold the can in the right hand, logo facing the camera.',
            aspect_ratio: '9:16',
        });
    });

    it('maps a stored Fibo Edit model id onto edit mode + Bria', () => {
        const settings: Record<string, unknown> = {
            model: BRIA_FIBO_EDIT_FAL_MODEL_ID,
        };
        normalizeVirtualTryOnNodeSettings(settings);
        expect(settings.virtualTryOnMode).toBe('fibo-edit');
        expect(settings.model).toBe(BRIA_VIRTUAL_TRY_ON_FAL_MODEL_ID);
        expect(resolveVirtualTryOnFalModelId(BRIA_FIBO_EDIT_FAL_MODEL_ID)).toBe(
            BRIA_VIRTUAL_TRY_ON_FAL_MODEL_ID,
        );
    });

    it('maps a stored product-holding model id onto holding mode + Bria', () => {
        const settings: Record<string, unknown> = {
            model: BRIA_PRODUCT_HOLDING_FAL_MODEL_ID,
        };
        normalizeVirtualTryOnNodeSettings(settings);
        expect(settings.virtualTryOnMode).toBe('product-holding');
        expect(settings.model).toBe(BRIA_VIRTUAL_TRY_ON_FAL_MODEL_ID);
    });
});

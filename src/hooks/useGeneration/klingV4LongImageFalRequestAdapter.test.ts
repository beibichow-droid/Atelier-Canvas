import { describe, expect, it } from 'vitest';
import {
    buildKlingV4LongImageFalPayload,
    pickKlingV4LongImageFalSourceImages,
    planKlingV4LongImageFalRequest,
} from './klingV4LongImageFalRequestAdapter';
import { KLING_V4_LONG_IMAGE_FAL_MODEL_ID } from '../../utils/klingV4LongImageFal';

describe('klingV4LongImageFalRequestAdapter', () => {
    it('plans webpage and ecommerce requests against Comfly /fal prefix', () => {
        expect(
            planKlingV4LongImageFalRequest({
                currentModel: 'other-model',
                baseUrl: 'https://ai.comfly.org',
            }),
        ).toBeNull();

        const plan = planKlingV4LongImageFalRequest({
            currentModel: KLING_V4_LONG_IMAGE_FAL_MODEL_ID,
            baseUrl: 'https://ai.comfly.org',
            resolution: '2K',
            settings: {
                klingLongImageSkill: 'ecommerce',
                klingLongImageLength: 'long',
                falSyncMode: true,
            },
        });
        expect(plan).toEqual({
            endpoint: 'https://ai.comfly.org/fal/kling/v4/long-image',
            skill: 'ecommerce',
            length: 'long',
            resolution: '2K',
            refOrder: 'style-subject',
            syncMode: true,
        });
    });

    it('caps source images by skill', () => {
        const refs = ['a', 'b', 'c', 'd'];
        expect(
            pickKlingV4LongImageFalSourceImages({
                hasReferenceImage: true,
                refImages: refs,
                skill: 'ecommerce',
            }),
        ).toEqual(['a', 'b', 'c']);
        expect(
            pickKlingV4LongImageFalSourceImages({
                hasReferenceImage: true,
                refImages: refs,
                skill: 'webpage',
            }),
        ).toEqual(['a', 'b']);
        expect(
            pickKlingV4LongImageFalSourceImages({
                hasReferenceImage: false,
                refImages: refs,
                skill: 'ecommerce',
            }),
        ).toEqual([]);
    });

    it('builds webpage payload without image_urls or length', () => {
        const payload = buildKlingV4LongImageFalPayload({
            prompt: '参考 @1 的版式，突出 @2 咖啡机',
            skill: 'webpage',
            length: 'long',
            resolution: '2K',
            syncMode: false,
            refOrder: 'style-subject',
            imageUrls: ['https://cdn.example/style.png', 'https://cdn.example/subject.png'],
        });
        expect(payload).toEqual({
            prompt: '参考 @StyleImage 的版式，突出 @SubjectImage 咖啡机',
            skill: 'webpage',
            style_image_url: 'https://cdn.example/style.png',
            subject_image_url: 'https://cdn.example/subject.png',
            resolution: '2K',
            sync_mode: false,
        });
        expect(payload).not.toHaveProperty('image_urls');
        expect(payload).not.toHaveProperty('length');
    });

    it('swaps webpage style/subject URLs when refOrder is subject-style', () => {
        const payload = buildKlingV4LongImageFalPayload({
            prompt: '以 @1 为主体',
            skill: 'webpage',
            length: 'medium',
            resolution: '1K',
            syncMode: false,
            refOrder: 'subject-style',
            imageUrls: ['https://cdn.example/only-subject.png'],
        });
        expect(payload).toEqual({
            prompt: '以 @SubjectImage 为主体',
            skill: 'webpage',
            subject_image_url: 'https://cdn.example/only-subject.png',
            resolution: '1K',
            sync_mode: false,
        });
        expect(payload).not.toHaveProperty('style_image_url');
    });

    it('builds ecommerce payload with image_urls and length, without webpage fields', () => {
        const payload = buildKlingV4LongImageFalPayload({
            prompt: '为 @1 和 @图片2 制作电商详情页',
            skill: 'ecommerce',
            length: 'short',
            resolution: '1K',
            syncMode: true,
            imageUrls: ['https://cdn.example/p1.png', 'https://cdn.example/p2.png'],
        });
        expect(payload).toEqual({
            prompt: '为 @Image1 和 @Image2 制作电商详情页',
            skill: 'ecommerce',
            image_urls: ['https://cdn.example/p1.png', 'https://cdn.example/p2.png'],
            length: 'short',
            resolution: '1K',
            sync_mode: true,
        });
        expect(payload).not.toHaveProperty('style_image_url');
        expect(payload).not.toHaveProperty('subject_image_url');
    });
});

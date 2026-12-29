import { describe, expect, it } from 'vitest';
import {
    buildNanoBanana3FalSvgLayeringPayload,
    buildNanoBanana3FalVideoToImagePayload,
    nanoBanana3FalPathForMode,
    planNanoBanana3FalRequest,
    resolveNanoBanana3FalMode,
} from './nanoBanana3FalRequestAdapter';
import { buildNb3DensePerceptionInput, normalizeNb3DenseTask } from '../../utils/nanoBanana3ToolsFal';
import { pickFalImageUrls, pickFalSvgUrl } from '../../utils/falComflyApi';

const plan = planNanoBanana3FalRequest({
    currentModel: 'nano-banana-3-fal',
    baseUrl: 'https://example.test',
    isEdit: false,
    ratio: '16:9',
    resolution: '2K',
    settings: {},
})!;

describe('nano banana 3 fal modes', () => {
    it('picks mode by svg toggle, video, images', () => {
        expect(resolveNanoBanana3FalMode({ settings: { nb3SvgLayering: true }, hasVideo: true, hasImages: true })).toBe('svg-layering');
        expect(resolveNanoBanana3FalMode({ settings: {}, hasVideo: true, hasImages: true })).toBe('video-to-image');
        expect(resolveNanoBanana3FalMode({ settings: {}, hasVideo: false, hasImages: true })).toBe('edit');
        expect(resolveNanoBanana3FalMode({ settings: {}, hasVideo: false, hasImages: false })).toBe('generate');
        expect(nanoBanana3FalPathForMode('video-to-image')).toBe('google/nano-banana-3/video-to-image');
        expect(nanoBanana3FalPathForMode('svg-layering')).toBe('google/nano-banana-3/svg-layering');
    });

    it('builds video-to-image body', () => {
        const body = buildNanoBanana3FalVideoToImagePayload({ prompt: ' p ', plan, videoUrl: 'https://v.mp4', imageUrls: ['https://i.png'] });
        expect(body).toMatchObject({ prompt: 'p', video_url: 'https://v.mp4', image_urls: ['https://i.png'], aspect_ratio: '16:9', resolution: '2K' });
        expect(body).not.toHaveProperty('background');
    });

    it('builds svg-layering body without num_images/output_format', () => {
        const body = buildNanoBanana3FalSvgLayeringPayload({ prompt: 'logo', plan });
        expect(body).toMatchObject({ prompt: 'logo', aspect_ratio: '16:9', resolution: '2K' });
        expect(body).not.toHaveProperty('num_images');
        expect(body).not.toHaveProperty('output_format');
        expect(body).not.toHaveProperty('image_urls');
    });

    it('reads svg-layering and dense-perception outputs', () => {
        const svgOut = { svg: { url: 'https://a.svg' }, preview_image: { url: 'https://a.png' } };
        expect(pickFalImageUrls(svgOut)).toEqual(['https://a.png']);
        expect(pickFalSvgUrl(svgOut)).toBe('https://a.svg');
        expect(pickFalSvgUrl({ data: svgOut })).toBe('https://a.svg');
        expect(pickFalImageUrls({ image: { url: 'https://d.png' }, task: 'metric_depth' })).toEqual(['https://d.png']);
    });

    it('builds dense-perception body', () => {
        expect(normalizeNb3DenseTask('bad')).toBe('metric_depth');
        expect(buildNb3DensePerceptionInput({ imageUrl: 'u', task: 'surface_normals' })).toEqual({ image_url: 'u', task: 'surface_normals', resolution: '2K' });
        expect(buildNb3DensePerceptionInput({ imageUrl: 'u', task: 'instance_segmentation', target: 'cat' })).toMatchObject({ target: 'cat' });
        expect(() => buildNb3DensePerceptionInput({ imageUrl: '', task: 'metric_depth' })).toThrow();
    });
});

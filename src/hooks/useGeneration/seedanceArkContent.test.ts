import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    assertSdolsMaterialReadableUrl,
    buildSeedanceMaterialContentItem,
    buildSeedanceOpeningTextContent,
    getSeedanceSdolsInlineImageProfile,
    normalizeVolcArkImageDataUrl,
    pickSeedanceMaterialSubmitUrl,
    planSeedanceFrameContent,
    seedanceImageLooksLikeVideo,
} from './seedanceArkContent';

it('normalizes jpg data urls and picks sdols vs official submit urls', () => {
    expect(normalizeVolcArkImageDataUrl('data:image/JPG;base64,abc')).toBe('data:image/jpeg;base64,abc');
    expect(normalizeVolcArkImageDataUrl('https://cdn.invalid/a.png')).toBe('https://cdn.invalid/a.png');
    expect(getSeedanceSdolsInlineImageProfile(false)).toEqual({
        maxBytes: 28 * 1024 * 1024,
        maxDim: 1536,
        jpegQuality: 0.85,
    });
    expect(pickSeedanceMaterialSubmitUrl({ type: 'image', url: 'blob:1', assetUrl: 'asset://x' }, true)).toBe('blob:1');
    expect(pickSeedanceMaterialSubmitUrl({ type: 'image', url: 'blob:1', assetUrl: 'asset://x' }, false)).toBe('asset://x');
    expect(pickSeedanceMaterialSubmitUrl({ type: 'video', url: 'https://v.invalid/a.mp4' }, false)).toBe('https://v.invalid/a.mp4');
});

it('classifies mislabeled videos and builds content items without generate()', () => {
    expect(seedanceImageLooksLikeVideo('image', 'https://cdn.invalid/doc_video/a.mp4')).toBe(true);
    expect(seedanceImageLooksLikeVideo('image', 'https://cdn.invalid/a.png')).toBe(false);
    const seen = new Set<string>();
    const image = buildSeedanceMaterialContentItem({
        type: 'image',
        submitUrl: 'blob:1',
        resolvedUrl: 'Asset://abc',
        finalImageUrl: 'data:image/jpeg;base64,xx',
        isSeedance20MultiMaterial: true,
        seenVideoKeys: seen,
    });
    expect(image).toEqual({
        item: {
            type: 'image_url',
            image_url: { url: 'data:image/jpeg;base64,xx' },
            role: 'reference_image',
        },
    });
    const video = buildSeedanceMaterialContentItem({
        type: 'video',
        submitUrl: 'https://cdn.invalid/a.mp4?x=1',
        resolvedUrl: 'https://cdn.invalid/a.mp4?x=1',
        isSeedance20MultiMaterial: true,
        seenVideoKeys: seen,
    });
    expect(video).toMatchObject({ item: { type: 'video_url', role: 'reference_video' } });
    const dup = buildSeedanceMaterialContentItem({
        type: 'video',
        submitUrl: 'https://cdn.invalid/a.mp4',
        resolvedUrl: 'https://cdn.invalid/a.mp4',
        isSeedance20MultiMaterial: true,
        seenVideoKeys: seen,
    });
    expect(dup).toEqual({ skip: true });
    expect(() => buildSeedanceMaterialContentItem({
        type: 'video',
        submitUrl: 'data:video/mp4,aaa',
        resolvedUrl: 'data:video/mp4,aaa',
        isSeedance20MultiMaterial: true,
        seenVideoKeys: new Set(),
    })).toThrow(/不支持 Base64/);
    expect('generate' in image).toBe(false);
});

it('plans first-last vs first-only roles and skips lite t2v', () => {
    expect(planSeedanceFrameContent({
        isLiteT2v: true,
        supportsFrames: true,
        isFramesMode: true,
        startUrl: 'a',
        endUrl: 'b',
        hasReferenceImage: true,
        isSeedance20MultiMaterial: false,
        currentModel: 'seedance-1.5-pro',
    })).toEqual({ kind: 'none' });
    expect(planSeedanceFrameContent({
        isLiteT2v: false,
        supportsFrames: true,
        isFramesMode: true,
        startUrl: 'start.png',
        endUrl: 'end.png',
        hasReferenceImage: false,
        isSeedance20MultiMaterial: false,
        currentModel: 'seedance-1.5-pro',
    })).toEqual({ kind: 'first-last', startUrl: 'start.png', endUrl: 'end.png' });
    expect(planSeedanceFrameContent({
        isLiteT2v: false,
        supportsFrames: true,
        isFramesMode: false,
        hasReferenceImage: true,
        firstRefImage: 'ref.png',
        isSeedance20MultiMaterial: true,
        currentModel: 'seedance-2-0-260128',
    })).toEqual({ kind: 'first-only', imgUrl: 'ref.png', role: 'first_frame' });
    expect(planSeedanceFrameContent({
        isLiteT2v: false,
        supportsFrames: true,
        isFramesMode: false,
        hasReferenceImage: true,
        firstRefImage: 'ref.png',
        isSeedance20MultiMaterial: true,
        currentModel: 'seedance-2.0-sdols',
    })).toEqual({ kind: 'first-only', imgUrl: 'ref.png' });
    expect(buildSeedanceOpeningTextContent('a @1 walk @图片2', true)).toEqual({
        type: 'text',
        text: 'a walk',
    });
    expect(() => assertSdolsMaterialReadableUrl({ type: 'image', url: '', assetUrl: 'asset://x' }, true)).toThrow(/可读取的 url/);
});

it('useGeneration assembles Seedance content through the protocol helpers', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planSeedanceFrameContent');
    expect(source).toContain('pickSeedanceMaterialSubmitUrl');
    expect(source).toContain('buildSeedanceMaterialContentItem');
    expect(source).not.toMatch(/const normalizeVolcArkImageDataUrl = /);
});

it.each(['seedance-2.5-sdols', 'seedance-2-5-260628'])('gives %s single images the selected reference or frame role', (currentModel) => {
    const params = { currentModel, isLiteT2v: false, supportsFrames: true, hasReferenceImage: true,
        firstRefImage: 'ref.png', isSeedance20MultiMaterial: true };
    expect(planSeedanceFrameContent({ ...params, isFramesMode: true })).toMatchObject({ role: 'first_frame' });
    expect(planSeedanceFrameContent({ ...params, isFramesMode: false })).toMatchObject({ role: 'reference_image' });
});

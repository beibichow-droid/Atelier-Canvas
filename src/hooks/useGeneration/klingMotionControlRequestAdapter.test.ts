import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    buildKlingOfficialMotionControlPayload,
    isKlingMotionLikelyImageContent,
    isKlingMotionLikelyVideoContent,
    isKlingMotionPureBase64,
    isKlingOfficialMotionControlModel,
    pickKlingMotionConnectedImageUrl,
    pickKlingMotionConnectedVideoUrl,
    planKlingOfficialMotionControlRequest,
    resolveKlingMotionUploadedFileUrl,
    resolveKlingOfficialMotionMode,
    shouldOfferKlingMotionVideoUrlFallback,
    shouldReuseKlingMotionHttpUrl,
} from './klingMotionControlRequestAdapter';

it('classifies media and picks connected urls without generate()', () => {
    expect(isKlingMotionLikelyVideoContent('https://cdn.invalid/a.mp4')).toBe(true);
    expect(isKlingMotionLikelyVideoContent('blob:https://x/1?force_video_display=true')).toBe(true);
    expect(isKlingMotionLikelyVideoContent('https://cdn.invalid/preview.png')).toBe(false);
    expect(isKlingMotionLikelyImageContent('data:image/png;base64,xx')).toBe(true);
    expect(isKlingOfficialMotionControlModel('kling-v3-fal')).toBe(false);
    expect(planKlingOfficialMotionControlRequest('https://comfly.invalid').endpoint)
        .toBe('https://comfly.invalid/kling/v1/videos/motion-control');

    const nodes = [
        { id: 'img', type: 'input-image', content: 'https://cdn.invalid/a.png' },
        { id: 'vid', type: 'video-input', content: 'https://cdn.invalid/a.mp4' },
        { id: 'mc', type: 'motion-control' },
    ];
    const connections = [
        { from: 'img', to: 'mc' },
        { from: 'vid', to: 'mc' },
    ];
    expect(pickKlingMotionConnectedImageUrl(nodes, connections, 'mc')).toBe('https://cdn.invalid/a.png');
    expect(pickKlingMotionConnectedVideoUrl(nodes, connections, 'mc')).toBe('https://cdn.invalid/a.mp4');
    expect('generate' in planKlingOfficialMotionControlRequest('https://x')).toBe(false);

    const ossNodes = [
        {
            id: 'gv',
            type: 'gen-video',
            content: 'https://cdn.oss.invalid/thumbnails/poster.jpg',
            settings: { _ossRemoteUrl: 'https://cdn.oss.invalid/videos/walk.mp4' },
        },
        { id: 'mc2', type: 'motion-control' },
    ];
    expect(pickKlingMotionConnectedVideoUrl(ossNodes, [{ from: 'gv', to: 'mc2' }], 'mc2'))
        .toBe('https://cdn.oss.invalid/videos/walk.mp4');
    expect(pickKlingMotionConnectedImageUrl(ossNodes, [{ from: 'gv', to: 'mc2' }], 'mc2')).toBeUndefined();
});

it('parses upload receipts and builds official motion payload', () => {
    expect(resolveKlingMotionUploadedFileUrl({
        data: { url: 'https://files.invalid/a.jpg' },
        fileKind: 'image',
        baseUrl: 'https://comfly.invalid',
    })).toBe('https://files.invalid/a.jpg');
    expect(resolveKlingMotionUploadedFileUrl({
        data: { id: 'file-9', url: 'https://files.invalid/a.bin' },
        fileKind: 'video',
        baseUrl: 'https://comfly.invalid',
    })).toBe('https://comfly.invalid/v1/files/file-9/content');
    expect(resolveKlingMotionUploadedFileUrl({
        data: { url: 'https://files.invalid/a.mp4' },
        fileKind: 'video',
        baseUrl: 'https://comfly.invalid',
    })).toBe('https://files.invalid/a.mp4');
    expect(shouldReuseKlingMotionHttpUrl('https://comfly.invalid/v1/files/1', 'https://comfly.invalid')).toBe(true);
    expect(shouldReuseKlingMotionHttpUrl('https://other.invalid/a.mp4', 'https://comfly.invalid')).toBe(false);
    expect(shouldOfferKlingMotionVideoUrlFallback(new Error('文件过大（>20MB）'))).toBe(false);
    expect(isKlingMotionPureBase64('A'.repeat(50) + '==')).toBe(true);
    expect(resolveKlingOfficialMotionMode('4k')).toBe('4k');

    const payload = buildKlingOfficialMotionControlPayload({
        modelName: 'kling-v2-6',
        prompt: 'walk',
        imageBase64: 'abc',
        videoUrl: 'https://cdn.invalid/a.mp4',
        characterOrientation: 'video',
        mode: 'pro',
        keepOriginalSound: 'no',
        watermarkEnabled: true,
    });
    expect(payload).toMatchObject({
        model_name: 'kling-v2-6',
        prompt: 'walk',
        image_url: 'abc',
        video_url: 'https://cdn.invalid/a.mp4',
        character_orientation: 'video',
        mode: 'pro',
        keep_original_sound: 'no',
        watermark_info: { enabled: true },
    });
    expect('setNodes' in payload).toBe(false);
});

it('useGeneration wires official Kling motion-control protocol helpers', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planKlingOfficialMotionControlRequest');
    expect(source).toContain('buildKlingOfficialMotionControlPayload');
    expect(source).toContain('pickKlingMotionConnectedImageUrl');
    expect(source).not.toMatch(/const isLikelyVideoContent = /);
    expect(source).not.toMatch(/const klingMotionControlPayload: Record<string, unknown> = /);
});

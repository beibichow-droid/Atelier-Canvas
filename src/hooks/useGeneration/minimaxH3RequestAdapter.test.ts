import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { MINIMAX_H3_API_MODEL } from '../../config/api.constants';
import {
    buildMiniMaxH3FormFields,
    buildSoonMiniMaxH3Payload,
    clampMiniMaxH3Seconds,
    isSoonMiniMaxH3BaseUrl,
    isSoonMiniMaxH3Url,
    planMiniMaxH3Request,
    soonMiniMaxH3PollUrl,
} from './minimaxH3RequestAdapter';
import { flattenMiniMaxH3MetasoPoll } from './minimaxH3MetasoRequestAdapter';

it('plans MiniMax H3 /v1/videos and clamps seconds / aspect', () => {
    const t2v = planMiniMaxH3Request({
        currentModel: 'minimax-h3',
        baseUrl: 'https://ai.comfly.invalid',
        durationNum: 3,
        ratio: 'Auto',
        resolution: '2K',
        imageCount: 0,
        videoCount: 0,
        audioCount: 0,
    });
    expect(t2v?.protocol).toBe('comfly-multipart');
    expect(t2v?.useMultipart).toBe(true);
    expect(t2v?.endpoint).toBe('https://ai.comfly.invalid/v1/videos');
    expect(t2v?.model).toBe(MINIMAX_H3_API_MODEL);
    expect(t2v?.seconds).toBe(5);
    expect(t2v?.resolution).toBe('2K');
    expect(t2v?.aspectRatio).toBe('16:9');
    expect('generate' in (t2v || {})).toBe(false);

    const refs = planMiniMaxH3Request({
        currentModel: 'minimax-h3',
        baseUrl: 'https://ai.comfly.invalid',
        modelName: 'MiniMax-H3-custom',
        durationNum: 20,
        ratio: 'Auto',
        resolution: '768p',
        imageCount: 2,
        videoCount: 0,
        audioCount: 1,
    });
    expect(refs?.protocol).toBe('comfly-multipart');
    expect(refs?.seconds).toBe(15);
    expect(refs?.resolution).toBe('768P');
    expect(refs?.aspectRatio).toBe('adaptive');
    expect(refs?.model).toBe('MiniMax-H3-custom');
    expect(clampMiniMaxH3Seconds(8)).toBe(8);

    expect(planMiniMaxH3Request({
        currentModel: 'hailuo-2.3',
        baseUrl: 'https://ai.comfly.invalid',
        durationNum: 8,
        ratio: '16:9',
        imageCount: 0,
        videoCount: 0,
        audioCount: 0,
    })).toBeNull();
    expect(planMiniMaxH3Request({
        currentModel: 'minimax-h3-max-fal',
        baseUrl: 'https://ai.comfly.invalid',
        durationNum: 8,
        ratio: '16:9',
        imageCount: 0,
        videoCount: 0,
        audioCount: 0,
    })).toBeNull();
    expect(planMiniMaxH3Request({
        currentModel: 'minimax-h3-max-fal',
        baseUrl: 'https://ai.comfly.invalid',
        durationNum: 8,
        ratio: '16:9',
        imageCount: 0,
        videoCount: 0,
        audioCount: 0,
    })).toBeNull();
});

it('plans SoonStudio MiniMax H3 V2 JSON requests, headers, and poll URLs', () => {
    expect(isSoonMiniMaxH3BaseUrl('https://soonstudio.ai')).toBe(true);
    expect(isSoonMiniMaxH3BaseUrl('https://api-hk.soonstudio.ai/v1')).toBe(true);
    expect(isSoonMiniMaxH3BaseUrl('https://ai.comfly.org')).toBe(false);

    const soonDefault = planMiniMaxH3Request({
        currentModel: 'minimax-h3',
        baseUrl: 'https://soonstudio.ai',
        durationNum: 6,
        ratio: 'Auto',
        resolution: '2K',
        imageCount: 0,
        videoCount: 0,
        audioCount: 0,
        apiKey: 'sk-soon_fixture',
        platformGroup: '__auto__',
    });
    expect(soonDefault).toMatchObject({
        protocol: 'soon-v2',
        useMultipart: false,
        endpoint: 'https://api.soonstudio.ai/minimax/v2/video_generation',
        model: MINIMAX_H3_API_MODEL,
        seconds: 6,
        resolution: '2K',
        aspectRatio: '16:9',
        headers: {
            Authorization: 'Bearer sk-soon_fixture',
            'x-studio-channel-group': 'default',
            'x-studio-request-model': MINIMAX_H3_API_MODEL,
        },
    });

    const soonHkGroup = planMiniMaxH3Request({
        currentModel: 'minimax-h3',
        baseUrl: 'https://api-hk.soonstudio.ai/v1',
        durationNum: 10,
        ratio: 'Auto',
        resolution: '2K',
        imageCount: 1,
        videoCount: 0,
        audioCount: 0,
        apiKey: 'sk-soon_fixture',
        platformGroup: 'sd-global',
    });
    expect(soonHkGroup).toMatchObject({
        protocol: 'soon-v2',
        useMultipart: false,
        endpoint: 'https://api-hk.soonstudio.ai/minimax/v2/video_generation',
        aspectRatio: 'adaptive',
        headers: {
            Authorization: 'Bearer sk-soon_fixture',
            'x-studio-channel-group': 'sd-global',
            'x-studio-request-model': MINIMAX_H3_API_MODEL,
        },
    });

    expect(isSoonMiniMaxH3Url(soonHkGroup?.endpoint)).toBe(true);
    expect(soonMiniMaxH3PollUrl('task/42', soonHkGroup?.endpoint)).toBe(
        'https://api-hk.soonstudio.ai/minimax/v2/query/video_generation/task%2F42',
    );
    expect(soonMiniMaxH3PollUrl('task_1', 'https://soonstudio.ai')).toBe(
        'https://api.soonstudio.ai/minimax/v2/query/video_generation/task_1',
    );
});

it('builds Soon MiniMax H3 V2 multimodal content[] payload and flattens task.content.url', () => {
    const t2v = buildSoonMiniMaxH3Payload({
        model: MINIMAX_H3_API_MODEL,
        prompt: '   ',
        seconds: 6,
        resolution: '2K',
        aspectRatio: 'adaptive',
    });
    expect(t2v).toEqual({
        model: MINIMAX_H3_API_MODEL,
        content: [{ type: 'text', text: '生成视频' }],
        resolution: '2K',
        duration: 6,
        ratio: '16:9',
    });

    const r2v = buildSoonMiniMaxH3Payload({
        model: MINIMAX_H3_API_MODEL,
        prompt: 'slow dolly',
        seconds: 8,
        resolution: '2K',
        aspectRatio: 'adaptive',
        imageUrls: ['data:image/png;base64,abc'],
        videoUrls: ['https://cdn.invalid/ref.mp4'],
        audioUrls: ['https://cdn.invalid/ref.mp3'],
    });
    expect(r2v).toEqual({
        model: MINIMAX_H3_API_MODEL,
        content: [
            { type: 'text', text: 'slow dolly' },
            { type: 'image_url', image_url: { url: 'data:image/png;base64,abc' }, role: 'reference_image' },
            { type: 'video_url', video_url: { url: 'https://cdn.invalid/ref.mp4' }, role: 'reference_video' },
            { type: 'audio_url', audio_url: { url: 'https://cdn.invalid/ref.mp3' }, role: 'reference_audio' },
        ],
        resolution: '2K',
        duration: 8,
        ratio: 'adaptive',
    });

    const frames = buildSoonMiniMaxH3Payload({
        model: MINIMAX_H3_API_MODEL,
        prompt: 'push in',
        seconds: 5,
        resolution: '2K',
        aspectRatio: '16:9',
        framesMode: true,
        startImage: 'https://cdn.invalid/first.jpg',
        endImage: 'https://cdn.invalid/last.jpg',
    });
    expect(frames).toEqual({
        model: MINIMAX_H3_API_MODEL,
        content: [
            { type: 'text', text: 'push in' },
            { type: 'image_url', image_url: { url: 'https://cdn.invalid/first.jpg' }, role: 'first_frame' },
            { type: 'image_url', image_url: { url: 'https://cdn.invalid/last.jpg' }, role: 'last_frame' },
        ],
        resolution: '2K',
        duration: 5,
        ratio: 'adaptive',
    });

    expect(flattenMiniMaxH3MetasoPoll({
        task: { status: 'succeeded', content: { url: 'https://cdn.soon.invalid/out.mp4' } },
    })).toMatchObject({ status: 'SUCCESS', url: 'https://cdn.soon.invalid/out.mp4' });
    expect(flattenMiniMaxH3MetasoPoll({
        task: { status: 'failed', error: 'upstream error' },
    })).toMatchObject({ status: 'FAILED', error: 'upstream error' });
});

it('builds multipart fields without FormData or generate()', () => {
    const fields = buildMiniMaxH3FormFields({
        model: MINIMAX_H3_API_MODEL,
        prompt: 'walk',
        seconds: 8,
        resolution: '2K',
        aspectRatio: '16:9',
        imageUrls: ['https://cdn.invalid/a.png'],
        videoUrls: ['https://cdn.invalid/a.mp4'],
    });
    expect(fields).toMatchObject({
        model: MINIMAX_H3_API_MODEL,
        prompt: 'walk',
        seconds: '8',
        resolution: '2K',
        aspect_ratio: '16:9',
        imageUrls: ['https://cdn.invalid/a.png'],
        videoUrls: ['https://cdn.invalid/a.mp4'],
        audioUrls: [],
    });
    expect('setNodes' in fields).toBe(false);
});

it('adapter stays protocol-only', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/minimaxH3RequestAdapter.ts'), 'utf8');
    expect(source).not.toContain('new FormData');
    expect(source).not.toContain('setNodes');
});

it('useGeneration, useTaskRefresh, and useStoryboard wire MiniMax H3 Soon V2 helpers', () => {
    const genSource = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(genSource).toContain('planMiniMaxH3Request');
    expect(genSource).toContain('buildMiniMaxH3FormFields');
    expect(genSource).toContain('buildSoonMiniMaxH3Payload');
    expect(genSource).toContain('soonMiniMaxH3PollUrl');
    expect(genSource).not.toMatch(/const h3FormData = new FormData\(\)/);

    const refreshSource = fs.readFileSync(path.resolve('src/hooks/useTaskRefresh.ts'), 'utf8');
    expect(refreshSource).toContain('soonMiniMaxH3PollUrl');
    expect(refreshSource).toContain('isSoonMiniMaxH3Url');

    const storyboardSource = fs.readFileSync(path.resolve('src/hooks/useStoryboard.ts'), 'utf8');
    expect(storyboardSource).toContain('buildSoonMiniMaxH3Payload');
    expect(storyboardSource).toContain('soonMiniMaxH3PollUrl');
});

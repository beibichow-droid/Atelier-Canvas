import { expect, it } from 'vitest';
import {
    MINIMAX_H3_METASO_BASE_URL,
    getDurationsForModel,
    getRatiosForModel,
    getResolutionsForModel,
    supportsStartEndFrames,
} from '../../config/api.constants';
import {
    buildMiniMaxH3MetasoPayload,
    flattenMiniMaxH3MetasoPoll,
    planMiniMaxH3MetasoRequest,
    readMiniMaxH3MetasoCreateError,
    readMiniMaxH3MetasoTaskId,
    readMiniMaxH3MetasoUploadRef,
    buildMetasoRegenerationPayload,
    readMetasoContextIrPoll,
    metasoContextIrEndpoint,
} from './minimaxH3MetasoRequestAdapter';

it('plans metaso v2 video generation from canvas settings', () => {
    const t2v = planMiniMaxH3MetasoRequest({
        currentModel: 'minimax-h3-metaso',
        baseUrl: `${MINIMAX_H3_METASO_BASE_URL}/`,
        durationNum: 2,
        ratio: 'Auto',
        resolution: '2K',
        hasMedia: false,
    });
    expect(t2v?.endpoint).toBe(`${MINIMAX_H3_METASO_BASE_URL}/v2/video_generation`);
    expect(t2v?.model).toBe('MiniMax-H3');
    expect(t2v?.duration).toBe(4);
    expect(t2v?.resolution).toBe('2K');
    expect(t2v?.ratio).toBe('16:9');

    const refs = planMiniMaxH3MetasoRequest({
        currentModel: 'minimax-h3-metaso',
        baseUrl: MINIMAX_H3_METASO_BASE_URL,
        durationNum: 40,
        ratio: 'Auto',
        resolution: '768P',
        hasMedia: true,
    });
    expect(refs?.duration).toBe(30);
    expect(refs?.ratio).toBe('adaptive');

    const capped = planMiniMaxH3MetasoRequest({
        currentModel: 'minimax-h3-metaso',
        baseUrl: MINIMAX_H3_METASO_BASE_URL,
        durationNum: 30,
        ratio: '9:16',
        resolution: '1080p',
    });
    expect(capped?.duration).toBe(30);
    expect(capped?.resolution).toBe('1080p');
    expect(capped?.ratio).toBe('9:16');

    const twoK = planMiniMaxH3MetasoRequest({
        currentModel: 'minimax-h3-metaso',
        baseUrl: MINIMAX_H3_METASO_BASE_URL,
        durationNum: 30,
        ratio: '16:9',
        resolution: '2K',
    });
    expect(twoK?.duration).toBe(15);

    const frames = planMiniMaxH3MetasoRequest({
        currentModel: 'minimax-h3-metaso',
        baseUrl: MINIMAX_H3_METASO_BASE_URL,
        durationNum: 5,
        ratio: '16:9',
        framesMode: true,
    });
    expect(frames?.ratio).toBeUndefined();
    expect(planMiniMaxH3MetasoRequest({
        currentModel: 'minimax-h3',
        baseUrl: MINIMAX_H3_METASO_BASE_URL,
        durationNum: 5,
        ratio: '16:9',
    })).toBeNull();
});

it('builds the v2 content array for text, frames, and references', () => {
    expect(buildMiniMaxH3MetasoPayload({
        model: 'MiniMax-H3',
        prompt: 'walk',
        duration: 5,
        resolution: '768P',
        ratio: '16:9',
    })).toEqual({
        model: 'MiniMax-H3',
        content: [{ type: 'text', text: 'walk' }],
        resolution: '768P',
        duration: 5,
        ratio: '16:9',
    });

    const frames = buildMiniMaxH3MetasoPayload({
        model: 'MiniMax-H3',
        prompt: 'walk',
        duration: 5,
        resolution: '768P',
        framesMode: true,
        startImage: 'https://cdn.invalid/a.png',
        endImage: 'https://cdn.invalid/b.png',
    });
    expect(frames.ratio).toBeUndefined();
    expect(frames.content).toEqual([
        { type: 'text', text: 'walk' },
        { type: 'image_url', image_url: { url: 'https://cdn.invalid/a.png' }, role: 'first_frame' },
        { type: 'image_url', image_url: { url: 'https://cdn.invalid/b.png' }, role: 'last_frame' },
    ]);

    const refs = buildMiniMaxH3MetasoPayload({
        model: 'MiniMax-H3',
        prompt: 'Image 1',
        duration: 6,
        resolution: '480p',
        ratio: 'adaptive',
        imageUrls: ['https://cdn.invalid/a.png'],
        videoUrls: ['https://cdn.invalid/a.mp4'],
        audioUrls: ['https://cdn.invalid/a.mp3'],
    });
    expect(refs.content.map((item) => item.type)).toEqual(['text', 'image_url', 'video_url', 'audio_url']);
});

it('reads a metaso file upload as mm_file', () => {
    expect(readMiniMaxH3MetasoUploadRef({
        base_resp: { status_code: 0 },
        file: { file_id: 42, download_url: 'https://cdn.invalid/a.png' },
    })).toBe('mm_file://42');
    expect(readMiniMaxH3MetasoUploadRef({
        file: { download_url: 'https://cdn.invalid/a.png' },
    })).toBe('https://cdn.invalid/a.png');
    expect(readMiniMaxH3MetasoUploadRef({
        base_resp: { status_code: 1004, status_msg: 'bad key' },
        file: { file_id: 1 },
    })).toBeNull();
});

it('reads task id and flattens poll status', () => {
    expect(readMiniMaxH3MetasoCreateError({ base_resp: { status_code: 1004, status_msg: 'bad key' } })).toBe('bad key');
    expect(readMiniMaxH3MetasoTaskId({ task_id: 'task_1' })).toBe('task_1');
    expect(flattenMiniMaxH3MetasoPoll({
        task: { status: 'processing', content: {} },
    }).status).toBe('processing');
    expect(flattenMiniMaxH3MetasoPoll({
        task: { status: 'success', content: { url: 'https://cdn.invalid/out.mp4' } },
    })).toMatchObject({ status: 'SUCCESS', url: 'https://cdn.invalid/out.mp4' });
    expect(flattenMiniMaxH3MetasoPoll({
        task: { status: 'failed', error: { message: 'rejected' } },
    })).toMatchObject({ status: 'FAILED', error: 'rejected' });
});

it('exposes canvas ratio, resolution, duration, and frames', () => {
    expect(getRatiosForModel('minimax-h3-metaso')).toEqual(['Auto', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16']);
    expect(getResolutionsForModel('minimax-h3-metaso')).toEqual(['768P', '480p', '1080p', '2K']);
    expect(getDurationsForModel('minimax-h3-metaso', '768P')).toContain('30s');
    expect(getDurationsForModel('minimax-h3-metaso', '1080p')).toContain('30s');
    expect(getDurationsForModel('minimax-h3-metaso', '1080p')).toHaveLength(27);
    expect(getDurationsForModel('minimax-h3-metaso', '2K')).not.toContain('16s');
    expect(getDurationsForModel('minimax-h3-metaso', '2K')[0]).toBe('4s');
    expect(supportsStartEndFrames('minimax-h3-metaso')).toBe(true);
    expect(supportsStartEndFrames('minimax-h3')).toBe(false);
});

it('keeps frame and reference roles together and sends explicit channel/IR choices', () => {
    const payload = buildMiniMaxH3MetasoPayload({
        model: 'MiniMax-H3', prompt: 'walk', duration: 8, resolution: '768P', framesMode: true,
        mixedReferences: true, startImage: 'first', endImage: 'last', imageUrls: ['reference'],
        fastMode: true, contextIr: 'off',
    });
    expect(payload.content.map((item) => 'role' in item ? item.role : item.type)).toEqual(['text', 'first_frame', 'last_frame', 'reference_image']);
    expect(payload).toMatchObject({ fast_mode: true, context_ir_enabled: false });
    expect(buildMiniMaxH3MetasoPayload({ model: 'MiniMax-H3', prompt: 'walk', duration: 5, resolution: '768P', contextIr: 'default' })).not.toHaveProperty('context_ir_enabled');
});

it('regenerates by exactly one source, without generation-only parameters', () => {
    expect(buildMetasoRegenerationPayload({ model: 'MiniMax-H3', sourceTaskId: '123' })).toEqual({ model: 'MiniMax-H3', source_task_id: '123', resolution: '2K' });
    expect(() => buildMetasoRegenerationPayload({ model: 'MiniMax-H3', sourceTaskId: '123', baseVideo: 'video' })).toThrow('只能选一种');
    expect(() => buildMetasoRegenerationPayload({ model: 'MiniMax-H3', baseVideo: 'video' })).toThrow('最终提示词');
    const result = buildMetasoRegenerationPayload({ model: 'MiniMax-H3', baseVideo: 'video', content: [{ type: 'text', text: 'original prompt' }] });
    expect(result).toEqual({ model: 'MiniMax-H3', resolution: '2K', content: [{ type: 'text', text: 'original prompt' }, { type: 'video_url', video_url: { url: 'video' }, role: 'base_video' }] });
});

it('keeps the API prefix for IR and handles empty, failed, and successful results', () => {
    expect(metasoContextIrEndpoint('https://metaso.cn/api/minimax/')).toBe('https://metaso.cn/api/minimax/v2/h3_context_ir');
    expect(metasoContextIrEndpoint('https://gateway.example/api/minimax')).toBe('https://gateway.example/api/minimax/v2/h3_context_ir');
    expect(readMetasoContextIrPoll({ task: { status: 'succeeded', content: { prompt: 'optimized' } } })).toMatchObject({ status: 'succeeded', prompt: 'optimized' });
    expect(readMetasoContextIrPoll({ task: { status: 'succeeded', content: {} } })).toMatchObject({ status: 'failed', error: 'Context IR 返回为空，原提示词已保留' });
    expect(readMetasoContextIrPoll({ task: { status: 'failed', error: { message: 'rejected' } } })).toMatchObject({ status: 'failed', error: 'rejected' });
});

import { expect, it } from 'vitest';
import { getDefaultDurationForModel, getDurationsForModel, getRatiosForModel, getResolutionsForModel, supportsStartEndFrames } from '../../config/api.constants';
import { resolveVideoToolbarParamOptions } from '../genVideoSettingsParams';
import {
    clampGeminiOmniFlashSoonDuration,
    isGeminiOmniFlashSoonQueueUrl,
    withGeminiOmniFlashSoonChannel,
} from '../geminiOmniFlashSoon';
import {
    buildGeminiOmniFlashSoonVideoPayload,
    extractGeminiOmniFlashSoonRequestId,
    geminiOmniFlashSoonPollUrl,
    pickGeminiOmniFlashSoonVideoUrl,
    planGeminiOmniFlashSoonRequest,
} from '../geminiOmniFlashSoonRequest';

it('plans POST /v1/videos with gemini-omni-1.2-flash and 3–15s duration', () => {
    const plan = planGeminiOmniFlashSoonRequest({
        currentModel: 'gemini-omni-flash',
        apiKey: 'sk-soon_fixture',
        settings: { resolution: '1080p', geminiOmniFlashWorkflowMode: 't2v' },
        durationNum: '15s',
        ratio: '9:16',
        imageCount: 0,
        hasStart: false,
        hasEnd: false,
    });
    expect(plan?.endpoint).toBe('https://api.soonstudio.ai/v1/videos');
    expect(plan?.durationSec).toBe(15);
    expect(plan?.aspectRatio).toBe('9:16');
    expect(plan?.resolutionStr).toBe('1080P');
    expect(plan?.headers).toMatchObject({
        Authorization: 'Bearer sk-soon_fixture',
        'Content-Type': 'application/json',
        'x-studio-channel-group': 'default',
        'x-studio-request-model': 'gemini-omni-1.2-flash',
    });
    expect(clampGeminiOmniFlashSoonDuration(2)).toBe(5);
    expect(clampGeminiOmniFlashSoonDuration(16)).toBe(15);

    const frames = planGeminiOmniFlashSoonRequest({
        currentModel: 'gemini-omni-flash',
        apiKey: 'sk-soon_fixture',
        settings: { veoFramesMode: true },
        durationNum: 8,
        ratio: '16:9',
        imageCount: 1,
        hasStart: true,
        hasEnd: true,
    });
    expect(frames?.mode).toBe('i2v');
    expect(frames?.isFramesMode).toBe(true);
    expect(frames?.endpoint).toBe('https://api.soonstudio.ai/v1/videos');

    const refs = planGeminiOmniFlashSoonRequest({
        currentModel: 'gemini-omni-flash',
        apiKey: 'sk-soon_fixture',
        settings: { geminiOmniFlashWorkflowMode: 'r2v' },
        durationNum: 8,
        ratio: '16:9',
        imageCount: 2,
        hasStart: false,
        hasEnd: false,
    });
    expect(refs?.mode).toBe('r2v');
    expect(refs?.endpoint).toBe('https://api.soonstudio.ai/v1/videos');
    expect(planGeminiOmniFlashSoonRequest({
        currentModel: 'gemini-omini-flash-fal',
        apiKey: 'sk-soon_fixture',
        durationNum: 8,
        ratio: '16:9',
        imageCount: 0,
        hasStart: false,
        hasEnd: false,
    })).toBeNull();
});

it('keeps the canvas video controls and does not stamp /v1/videos with leftover Fal headers', () => {
    expect(getDurationsForModel('gemini-omni-flash')).toEqual([
        '3s', '4s', '5s', '6s', '7s', '8s', '9s', '10s', '11s', '12s', '13s', '14s', '15s',
    ]);
    expect(getDefaultDurationForModel('gemini-omni-flash')).toBe('5s');
    expect(getRatiosForModel('gemini-omni-flash')).toEqual(['16:9', '9:16', 'auto']);
    expect(getResolutionsForModel('gemini-omni-flash')).toEqual(['360p', '720p', '1080p', '4K']);
    expect(supportsStartEndFrames('gemini-omni-flash')).toBe(true);
    const toolbar = resolveVideoToolbarParamOptions('gemini-omni-flash', {
        geminiOmniFlashWorkflowMode: 't2v',
        duration: '15s',
        ratio: '16:9',
        resolution: '720p',
    });
    expect(toolbar.grok15ModeOptions.map((item) => item.label)).toEqual(['常规生产', '视频参考', '编辑视频']);
    expect(toolbar.durationOptions).toContain('15s');
    expect(toolbar.showDurationSection).toBe(true);
    expect(toolbar.showRatioSection).toBe(true);

    const leftover = withGeminiOmniFlashSoonChannel(
        'https://api.soonstudio.ai/google/gemini-omni-flash/v1.1/text-to-video/requests/job/status',
        { headers: { Authorization: 'Bearer sk-soon_fixture' } },
    );
    const leftoverHeaders = new Headers(leftover.headers);
    expect(leftoverHeaders.get('x-studio-request-model')).toBe('gemini-omni-1.2-flash');
    const videos = withGeminiOmniFlashSoonChannel(
        'https://api.soonstudio.ai/v1/videos/task-1',
        { headers: { Authorization: 'Bearer sk-soon_fixture' } },
    );
    expect(new Headers(videos.headers).has('x-studio-request-model')).toBe(false);
    expect(isGeminiOmniFlashSoonQueueUrl('https://api.soonstudio.ai/fal/google/gemini-omni-flash/v1.1/text-to-video')).toBe(false);
    expect(isGeminiOmniFlashSoonQueueUrl('https://api.soonstudio.ai/v1/videos')).toBe(false);
});

it('builds the documented /v1/videos body and polls GET /v1/videos/{id}', () => {
    expect(buildGeminiOmniFlashSoonVideoPayload({
        prompt: '面对镜头唱歌',
        durationSec: 5,
        aspectRatio: '16:9',
        resolution: '360p',
        mode: 'i2v',
        isFramesMode: false,
        imageUrls: ['https://cdn.test/a.png'],
    })).toEqual({
        model: 'gemini-omni-1.2-flash',
        prompt: '面对镜头唱歌',
        aspect_ratio: '16:9',
        duration: 5,
        resolution: '360P',
        reference_image_urls: ['https://cdn.test/a.png'],
    });
    expect(buildGeminiOmniFlashSoonVideoPayload({
        prompt: '首尾帧',
        durationSec: 5,
        aspectRatio: '9:16',
        resolution: '720p',
        mode: 'i2v',
        isFramesMode: true,
        imageUrl: 'https://cdn.test/first.png',
        endImageUrl: 'https://cdn.test/last.png',
    })).toMatchObject({
        first_image_url: 'https://cdn.test/first.png',
        last_image_url: 'https://cdn.test/last.png',
    });
    expect(() => buildGeminiOmniFlashSoonVideoPayload({
        prompt: 'mix',
        durationSec: 5,
        aspectRatio: '16:9',
        resolution: '720p',
        mode: 'i2v',
        isFramesMode: true,
        imageUrl: 'https://cdn.test/first.png',
        imageUrls: ['https://cdn.test/ref.png'],
    })).toThrow('首尾帧不能和参考图、参考视频一起传');

    expect(extractGeminiOmniFlashSoonRequestId({ id: 'b782261a9374f' })).toBe('b782261a9374f');
    expect(extractGeminiOmniFlashSoonRequestId({ task_id: 'task-2' })).toBe('task-2');
    expect(geminiOmniFlashSoonPollUrl('task-2', 'https://api.soonstudio.ai/v1/videos'))
        .toBe('https://api.soonstudio.ai/v1/videos/task-2');
    expect(pickGeminiOmniFlashSoonVideoUrl({ url: 'https://cdn.test/a.mp4' })).toBe('https://cdn.test/a.mp4');
    expect(pickGeminiOmniFlashSoonVideoUrl({ video: { url: 'https://cdn.test/b.mp4' } })).toBe('https://cdn.test/b.mp4');
    expect(pickGeminiOmniFlashSoonVideoUrl({ data: [{ url: 'https://cdn.test/c.mp4' }] })).toBe('https://cdn.test/c.mp4');
});

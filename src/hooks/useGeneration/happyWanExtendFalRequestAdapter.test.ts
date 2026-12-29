import { expect, it } from 'vitest';
import {
    buildHappyWanExtendFalPayload,
    collectHappyWanExtendFalVideoRefs,
    HAPPY_WAN_EXTEND_FAL_EMPTY_PROMPT,
    planHappyWanExtendFalRequest,
    resolveHappyWanExtendFalSubmitPrompt,
} from './happyWanExtendFalRequestAdapter';
import { resolveHappyWanExtendFalDuration } from '../../utils/happyWanExtendFal';

it('plans the extend-video endpoint and clamps params', () => {
    const plan = planHappyWanExtendFalRequest({
        currentModel: 'happy-wan-extend-fal',
        baseUrl: 'https://comfly.invalid',
        durationUi: '12s',
        resolutionUi: '720P',
        settings: { wanAudio: false },
    });
    expect(plan?.endpoint).toBe('https://comfly.invalid/fal/alibaba/happy-wan/prime/extend-video');
    expect(plan?.durationSec).toBe(12);
    expect(plan?.resolutionStr).toBe('720p');
    expect(plan?.audio).toBe(false);
    expect(planHappyWanExtendFalRequest({ currentModel: 'wan-3.0-fal', baseUrl: '', durationUi: '5s', resolutionUi: '' })).toBeNull();
});

it('maps durations: auto → null, out of range → 5, 45 ok', () => {
    expect(resolveHappyWanExtendFalDuration('自适应')).toBeNull();
    expect(resolveHappyWanExtendFalDuration('45s')).toBe(45);
    expect(resolveHappyWanExtendFalDuration('60s')).toBe(5);
    expect(resolveHappyWanExtendFalDuration('1s')).toBe(5);
});

it('uses first video as source, rest as references, ignores images', () => {
    const meta = new Map([
        ['a.png', { type: 'image' }],
        ['v1.mp4', { type: 'video' }],
        ['v2.mp4', { type: 'video' }],
    ]);
    const refs = collectHappyWanExtendFalVideoRefs({ refImages: ['a.png', 'v1.mp4', 'v2.mp4'], refMetaByRawUrl: meta });
    expect(refs.sourceVideo).toBe('v1.mp4');
    expect(refs.referenceVideos).toEqual(['v2.mp4']);
    expect(resolveHappyWanExtendFalSubmitPrompt({ prompt: '@2 继续走，参考@3', strip: refs.strip })).toBe('Video 1 继续走，参考Video 2');
    expect(resolveHappyWanExtendFalSubmitPrompt({ prompt: '  ', strip: [] })).toBe(HAPPY_WAN_EXTEND_FAL_EMPTY_PROMPT);
});

it('builds the fal payload per schema', () => {
    const payload = buildHappyWanExtendFalPayload({
        prompt: 'go on',
        videoUrl: 'https://x/v1.mp4',
        referenceVideoUrls: ['https://x/v2.mp4'],
        durationSec: null,
        resolutionStr: '1080p',
        audio: true,
    });
    expect(payload).toEqual({
        prompt: 'go on',
        video_url: 'https://x/v1.mp4',
        reference_video_urls: ['https://x/v2.mp4'],
        resolution: '1080p',
        duration: null,
        audio: true,
        enable_safety_checker: true,
    });
    expect('reference_video_urls' in buildHappyWanExtendFalPayload({ prompt: '', videoUrl: 'u', durationSec: 5, resolutionStr: '480p', audio: true })).toBe(false);
});

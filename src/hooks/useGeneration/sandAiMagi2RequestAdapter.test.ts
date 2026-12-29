import { describe, expect, it } from 'vitest';
import {
    planSandAiMagi2Request,
    sandAiMagi2PollUrl,
} from './sandAiMagi2RequestAdapter';
import {
    DEFAULT_API_CONFIGS,
    getDefaultDurationForModel,
    getDurationsForModel,
    getRatiosForModel,
    getResolutionsForModel,
    supportsStartEndFrames,
} from '../../config/api.constants';
import {
    SAND_AI_MAGI2_MODEL_ID,
    clampSandAiMagi2Duration,
    isSandAiMagi2Model,
    sandAiMagi2Mode,
} from '../../utils/sandAiMagi2Soon';
import { resolveGenModelChannel } from '../../utils/genModelChannel';
import { getVideoModelLogoUrl } from '../../utils/videoModelLogo';
import { resolveVideoToolbarParamOptions } from '../../utils/genVideoSettingsParams';
import { listVideoGenModeOptions } from '../../components/nodes/genImageVideo/prepareGenVideoModeChange';

describe('sandAiMagi2RequestAdapter', () => {
    it('registers MAGI-2 in DEFAULT_API_CONFIGS under platform (Soon) channel', () => {
        expect(isSandAiMagi2Model(SAND_AI_MAGI2_MODEL_ID)).toBe(true);
        const entry = DEFAULT_API_CONFIGS.find((c) => c.id === SAND_AI_MAGI2_MODEL_ID);
        expect(entry?.provider).toBe('MAGI-2');
        expect(entry?.modelName).toBe('sand-ai/magi-2');
        expect(entry?.type).toBe('Video');
        expect(entry?.url).toBe('https://api.soonstudio.ai');
        expect(resolveGenModelChannel(entry)).toBe('platform');
        expect(getRatiosForModel(SAND_AI_MAGI2_MODEL_ID)).toEqual(['Auto', '16:9', '9:16', '1:1', '4:3', '3:4', '21:9']);
        expect(getResolutionsForModel(SAND_AI_MAGI2_MODEL_ID)).toEqual(['1080p']);
        expect(getDurationsForModel(SAND_AI_MAGI2_MODEL_ID)).toHaveLength(27);
        expect(getDefaultDurationForModel(SAND_AI_MAGI2_MODEL_ID)).toBe('5s');
        expect(supportsStartEndFrames(SAND_AI_MAGI2_MODEL_ID)).toBe(true);
        expect(getVideoModelLogoUrl(SAND_AI_MAGI2_MODEL_ID, true)).toContain('sand-ai-bai.svg');
        expect(getVideoModelLogoUrl(SAND_AI_MAGI2_MODEL_ID, false)).toContain('sand-ai.svg');
        expect(listVideoGenModeOptions(SAND_AI_MAGI2_MODEL_ID).map((m) => m.value)).toEqual(['text', 'frames', 'reference']);
    });

    it('plans text-to-video request with required Soon headers and omits aspect_ratio on Auto', () => {
        const plan = planSandAiMagi2Request({
            currentModel: SAND_AI_MAGI2_MODEL_ID,
            apiKey: 'sk-soon_test',
            mode: 'text',
            prompt: 'A lighthouse keeper climbs a spiral staircase',
            duration: '35s',
            ratio: 'Auto',
            generateAudio: true,
            seed: 42,
            clientTaskId: '11111111-2222-4333-8444-555555555555',
        });
        expect(plan).not.toBeNull();
        expect(plan!.endpoint).toBe('https://api.soonstudio.ai/sand-ai/v1/magi-2/text-to-video');
        expect(plan!.headers['x-studio-request-model']).toBe('sand-ai/magi-2/text-to-video');
        expect(plan!.headers['x-studio-client-task']).toBe('11111111-2222-4333-8444-555555555555');
        expect(plan!.headers.Authorization).toBe('Bearer sk-soon_test');
        expect(plan!.payload).toEqual({
            prompt: 'A lighthouse keeper climbs a spiral staircase',
            duration: 30,
            generate_audio: true,
            seed: 42,
        });
        expect(plan!.payload).not.toHaveProperty('aspect_ratio');
    });

    it('plans image-to-video (frames) request with image and optional last_image', () => {
        expect(() =>
            planSandAiMagi2Request({
                currentModel: SAND_AI_MAGI2_MODEL_ID,
                apiKey: 'sk-soon_test',
                mode: 'frames',
                prompt: 'Slow push in',
            }),
        ).toThrow('请连接 MAGI-2 首帧图片');

        const plan = planSandAiMagi2Request({
            currentModel: SAND_AI_MAGI2_MODEL_ID,
            apiKey: 'sk-soon_test',
            mode: 'frames',
            prompt: '',
            duration: '2s',
            ratio: '16:9',
            generateAudio: false,
            firstImage: 'https://cdn.example/first.png',
            lastImage: 'https://cdn.example/last.png',
            clientTaskId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
        })!;
        expect(plan.endpoint).toBe('https://api.soonstudio.ai/sand-ai/v1/magi-2/image-to-video');
        expect(plan.headers['x-studio-request-model']).toBe('sand-ai/magi-2/image-to-video');
        expect(plan.payload).toEqual({
            image: 'https://cdn.example/first.png',
            last_image: 'https://cdn.example/last.png',
            aspect_ratio: '16:9',
            duration: 4,
            generate_audio: false,
        });
        expect(plan.payload).not.toHaveProperty('prompt');
    });

    it('plans reference-to-video request with images/videos/audios, falling back to text-to-video when empty', () => {
        const refPlan = planSandAiMagi2Request({
            currentModel: SAND_AI_MAGI2_MODEL_ID,
            apiKey: 'sk-soon_test',
            mode: 'reference',
            prompt: 'Keep the characters walking',
            duration: '10s',
            ratio: '9:16',
            referenceImages: ['https://cdn.example/i1.png', 'https://cdn.example/i2.png'],
            referenceVideos: ['https://cdn.example/v1.mp4'],
            referenceAudios: ['https://cdn.example/a1.mp3'],
        })!;
        expect(refPlan.endpoint).toBe('https://api.soonstudio.ai/sand-ai/v1/magi-2/reference-to-video');
        expect(refPlan.headers['x-studio-request-model']).toBe('sand-ai/magi-2/reference-to-video');
        expect(refPlan.payload).toEqual({
            prompt: 'Keep the characters walking',
            images: ['https://cdn.example/i1.png', 'https://cdn.example/i2.png'],
            videos: ['https://cdn.example/v1.mp4'],
            audios: ['https://cdn.example/a1.mp3'],
            aspect_ratio: '9:16',
            duration: 10,
            generate_audio: true,
        });

        const fallbackPlan = planSandAiMagi2Request({
            currentModel: SAND_AI_MAGI2_MODEL_ID,
            apiKey: 'sk-soon_test',
            mode: 'reference',
            prompt: 'Pure text prompt',
        })!;
        expect(fallbackPlan.endpoint).toBe('https://api.soonstudio.ai/sand-ai/v1/magi-2/text-to-video');
    });

    it('builds poll URL and toolbar params accurately', () => {
        expect(sandAiMagi2PollUrl('req-123', 'https://api-hk.soonstudio.ai/sand-ai/v1/magi-2/text-to-video')).toBe(
            'https://api-hk.soonstudio.ai/sand-ai/requests/req-123',
        );
        expect(clampSandAiMagi2Duration('12s')).toBe(12);
        expect(sandAiMagi2Mode({ veoFramesMode: true })).toBe('frames');

        const toolbar = resolveVideoToolbarParamOptions(SAND_AI_MAGI2_MODEL_ID, {
            sandAiMagi2Mode: 'frames',
            duration: '8s',
            customVideoAudio: false,
        });
        expect(toolbar.framesMode).toBe(true);
        expect(toolbar.selectedDuration).toBe('8s');
        expect(toolbar.customDurationSeconds).toEqual({ min: 4, max: 30 });
        expect(toolbar.showAudio).toBe(true);
        expect(toolbar.audioEnabled).toBe(false);
        expect(toolbar.resolutionOptions).toEqual(['1080p']);
    });
});

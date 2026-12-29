import { afterEach, describe, expect, it, vi } from 'vitest';
import { ENDPOINT_CONNECTIONS_STORAGE_KEY } from '../../config/endpointConnections';
import {
    listSelectablePlatformGroups,
    resolveAutoPlatformGroup,
    type PricingCache,
} from '../../utils/platformGroupTokens';
import {
    DEFAULT_API_CONFIGS,
    DEFAULT_BASE_URL,
    getDurationsForModel,
    getRatiosForModel,
    getResolutionsForModel,
    supportsStartEndFrames,
} from '../../config/api.constants';
import { resolveGenModelChannel } from '../../utils/genModelChannel';
import { resolveSettingsModelVendor } from '../../components/settings/settingsModelVendor';
import {
    HAPPY_WAN_COMFLY_MODEL_ID,
    HAPPY_WAN_PRIME_COMFLY_MODEL_ID,
    isHappyWanComflyModel,
    normalizeHappyWanComflyDuration,
    normalizeHappyWanComflyResolution,
    resolveHappyWanComflyTextSize,
} from '../../utils/happyWanComfly';
import {
    buildHappyWanComflyPayload,
    buildSoonAliyunHappyWanPayload,
    buildSoonHappyWanPayload,
    HAPPY_WAN_COMFLY_FRAMES_MISSING_START_ERROR,
    isSoonAliyunHappyWanModel,
    isSoonHappyWanBaseUrl,
    isSoonHappyWanUrl,
    planHappyWanComflyRequest,
    resolveSoonHappyWanApiKey,
    resolveSoonHappyWanModelSlug,
    soonHappyWanPollUrl,
    soonHappyWanRequestHeaders,
    soonHappyWanSubmitUrl,
} from './happyWanComflyRequestAdapter';

describe('Comfly HappyWan / HappyWan Prime', () => {
    it('registers happywan and happywan-prime in DEFAULT_API_CONFIGS under Comfly API channel', () => {
        for (const [id, provider] of [
            [HAPPY_WAN_COMFLY_MODEL_ID, 'HappyWan'],
            [HAPPY_WAN_PRIME_COMFLY_MODEL_ID, 'HappyWan Prime'],
        ] as const) {
            const cfg = DEFAULT_API_CONFIGS.find((item) => item.id === id);
            expect(cfg).toBeDefined();
            expect(cfg?.provider).toBe(provider);
            expect(cfg?.modelName).toBe(id);
            expect(cfg?.type).toBe('Video');
            expect(cfg?.url).toBe(DEFAULT_BASE_URL);
            expect(resolveGenModelChannel(cfg)).toBe('platform');
            expect(resolveSettingsModelVendor(cfg!, 'Video', true).id).toBe('qwen');
            expect(isHappyWanComflyModel(id)).toBe(true);
            expect(supportsStartEndFrames(id)).toBe(true);
            expect(getResolutionsForModel(id)).toEqual(['480P', '720P', '1080P']);
            expect(getRatiosForModel(id)).toEqual(['Auto', '16:9', '9:16', '1:1', '4:3', '3:4']);
            const durations = getDurationsForModel(id);
            expect(durations[0]).toBe('自适应');
            expect(durations[1]).toBe('2s');
            expect(durations[durations.length - 1]).toBe('45s');
        }
    });

    it('plans Comfly /v1/videos requests for happywan and happywan-prime', () => {
        const standard = planHappyWanComflyRequest({
            currentModel: 'happywan',
            baseUrl: 'https://ai.comfly.org/',
            prompt: '一只小猫在月光下奔跑',
            durationUi: '10s',
            resolutionUi: '1080P',
            ratioUi: '16:9',
            settings: { promptExtend: false, wanWatermark: true, seed: 42 },
        });
        expect(standard).toEqual({
            endpoint: 'https://ai.comfly.org/v1/videos',
            model: 'happywan',
            prompt: '一只小猫在月光下奔跑',
            resolution: '1080P',
            duration: 10,
            ratio: '16:9',
            framesMode: false,
            promptExtend: false,
            watermark: true,
            negativePrompt: undefined,
            seed: 42,
        });

        const prime = planHappyWanComflyRequest({
            currentModel: 'happywan-prime',
            baseUrl: 'https://ai.comfly.org',
            prompt: '',
            durationUi: '自适应',
            resolutionUi: '480p',
            ratioUi: 'Auto',
            settings: { veoFramesMode: true },
        });
        expect(prime).toEqual({
            endpoint: 'https://ai.comfly.org/v1/videos',
            model: 'happywan-prime',
            prompt: '生成视频',
            resolution: '480P',
            duration: undefined,
            ratio: 'Auto',
            framesMode: true,
            promptExtend: true,
            watermark: false,
            negativePrompt: undefined,
            seed: undefined,
        });

        expect(planHappyWanComflyRequest({
            currentModel: 'wan-2.6',
            baseUrl: 'https://ai.comfly.org',
            prompt: 'test',
        })).toBeNull();
    });

    it('builds /v1/videos text-to-video, image-to-video, reference, and start-end frame payloads', () => {
        const t2v = buildHappyWanComflyPayload({
            model: 'happywan-prime',
            prompt: 'A kitten running in the moonlight.',
            resolution: '720P',
            duration: 5,
            ratio: '16:9',
            framesMode: false,
        });
        expect(t2v).toEqual({
            model: 'happywan-prime',
            prompt: 'A kitten running in the moonlight.',
            resolution: '720P',
            duration: 5,
            aspect_ratio: '16:9',
            watermark: false,
        });

        const t2vAuto = buildHappyWanComflyPayload({
            model: 'happywan',
            prompt: 'Auto ratio test',
            resolution: '1080P',
            ratio: 'Auto',
            framesMode: false,
        });
        expect(t2vAuto.aspect_ratio).toBe('adaptive');
        expect(t2vAuto.duration).toBe(-1);

        const i2v = buildHappyWanComflyPayload({
            model: 'happywan',
            prompt: 'Camera dolly in',
            resolution: '720P',
            duration: 8,
            framesMode: false,
            images: ['https://example.com/ref.png'],
        });
        expect(i2v).toEqual({
            model: 'happywan',
            prompt: 'Camera dolly in',
            resolution: '720P',
            duration: 8,
            aspect_ratio: 'adaptive',
            watermark: false,
            first_frame_url: 'https://example.com/ref.png',
        });

        const ref = buildHappyWanComflyPayload({
            model: 'happywan',
            prompt: '图1 和 图2 一起跳舞',
            resolution: '720P',
            ratio: '9:16',
            framesMode: false,
            images: ['https://example.com/a.png', 'https://example.com/b.png'],
        });
        expect(ref.image_urls).toEqual(['https://example.com/a.png', 'https://example.com/b.png']);
        expect(ref.reference_task_type).toBe('reference');
        expect(ref.aspect_ratio).toBe('9:16');
        expect(ref.first_frame_url).toBeUndefined();

        const kf2v = buildHappyWanComflyPayload({
            model: 'happywan-prime',
            prompt: 'Smooth transition',
            resolution: '1080P',
            duration: 6,
            ratio: '16:9',
            framesMode: true,
            startImage: 'https://example.com/start.png',
            endImage: 'https://example.com/end.png',
        });
        expect(kf2v.first_frame_url).toBe('https://example.com/start.png');
        expect(kf2v.last_frame_url).toBe('https://example.com/end.png');
        expect(kf2v.aspect_ratio).toBe('adaptive');
        expect(kf2v.image_urls).toBeUndefined();

        expect(() =>
            buildHappyWanComflyPayload({
                model: 'happywan',
                prompt: 'Missing start',
                resolution: '720P',
                framesMode: true,
            }),
        ).toThrow(HAPPY_WAN_COMFLY_FRAMES_MISSING_START_ERROR);
    });

    it('normalizes resolution, duration, and text size mapping', () => {
        expect(normalizeHappyWanComflyResolution('480p')).toBe('480P');
        expect(normalizeHappyWanComflyResolution('1080P')).toBe('1080P');
        expect(normalizeHappyWanComflyResolution('')).toBe('720P');
        expect(normalizeHappyWanComflyDuration('自适应')).toBeUndefined();
        expect(normalizeHappyWanComflyDuration('1s')).toBe(2);
        expect(normalizeHappyWanComflyDuration('60s')).toBe(45);
        expect(resolveHappyWanComflyTextSize('480P', '16:9')).toBe('832*480');
        expect(resolveHappyWanComflyTextSize('1080P', '3:4')).toBe('1248*1632');
        expect(resolveHappyWanComflyTextSize('720P', 'Auto')).toBeUndefined();
    });

    describe('SoonStudio OpenRouter routing for happywan / happywan-prime', () => {
        afterEach(() => {
            vi.restoreAllMocks();
            vi.unstubAllGlobals();
        });

        it('routes Soon happywan to Aliyun /v1/videos (default group) and happywan-prime to OpenRouter /openrouter/v1/videos', () => {
            expect(isSoonHappyWanBaseUrl('https://soonstudio.ai')).toBe(true);
            expect(isSoonHappyWanBaseUrl('https://api-hk.soonstudio.ai/v1')).toBe(true);
            expect(isSoonHappyWanBaseUrl('https://ai.comfly.org')).toBe(false);
            expect(isSoonHappyWanUrl('https://api.soonstudio.ai/openrouter/v1/videos')).toBe(true);
            expect(isSoonAliyunHappyWanModel('happywan')).toBe(true);
            expect(isSoonAliyunHappyWanModel('happywan-prime')).toBe(false);

            expect(resolveSoonHappyWanModelSlug('happywan')).toBe('alibaba/happywan');
            expect(resolveSoonHappyWanModelSlug('happywan-prime')).toBe('alibaba/happywan-prime');

            expect(soonHappyWanSubmitUrl('https://soonstudio.ai', 'happywan')).toBe('https://api.soonstudio.ai/v1/videos');
            expect(soonHappyWanSubmitUrl('https://api-hk.soonstudio.ai', 'happywan')).toBe('https://api-hk.soonstudio.ai/v1/videos');
            expect(soonHappyWanPollUrl('job-42', 'https://api.soonstudio.ai/v1/videos', 'happywan'))
                .toBe('https://api.soonstudio.ai/v2/videos/generations/job-42');

            expect(soonHappyWanSubmitUrl('https://soonstudio.ai', 'happywan-prime')).toBe('https://api.soonstudio.ai/openrouter/v1/videos');
            expect(soonHappyWanPollUrl('job-42', 'https://api.soonstudio.ai/openrouter/v1/videos', 'happywan-prime'))
                .toBe('https://api.soonstudio.ai/openrouter/v1/videos/job-42');

            expect(soonHappyWanRequestHeaders('happywan')).toEqual({
                'x-studio-channel-group': 'default',
                'x-studio-request-model': 'happywan',
            });
            expect(soonHappyWanRequestHeaders('happywan-prime')).toEqual({
                'x-studio-channel-group': 'openrouter',
                'x-studio-request-model': 'alibaba/happywan-prime',
            });
            expect(soonHappyWanRequestHeaders('happywan-prime', 'default')).toEqual({
                'x-studio-channel-group': 'default',
                'x-studio-request-model': 'alibaba/happywan-prime',
            });
        });

        it('builds Soon Aliyun /model/aliyun/happywan camelCase payloads for t2v, i2v, and r2v', () => {
            expect(buildSoonAliyunHappyWanPayload({
                prompt: '海边日落',
                resolution: '720P',
                duration: 10,
                ratio: 'Auto',
                framesMode: false,
            })).toEqual({
                model: 'happywan',
                mode: 'text-to-video',
                prompt: '海边日落',
                resolution: '720p',
                aspectRatio: '16:9',
                duration: '10',
                audio: true,
                returnLastFrame: false,
                outputFormat: 'mp4',
                watermark: false,
            });

            expect(buildSoonAliyunHappyWanPayload({
                prompt: '20张图全能参考',
                resolution: '1080P',
                duration: 44,
                ratio: 'Auto',
                framesMode: false,
                images: Array.from({ length: 20 }, (_, i) => `https://cdn.example/${i + 1}.png`),
                videos: ['https://cdn.example/ref.mp4'],
            })).toEqual({
                model: 'happywan',
                mode: 'reference-to-video',
                prompt: '20张图全能参考',
                resolution: '1080p',
                aspectRatio: 'adaptive',
                duration: '44',
                audio: true,
                returnLastFrame: false,
                outputFormat: 'mp4',
                watermark: false,
                imageUrls: Array.from({ length: 20 }, (_, i) => `https://cdn.example/${i + 1}.png`),
                referenceTaskType: 'reference',
                video: 'https://cdn.example/ref.mp4',
            });

            expect(buildSoonAliyunHappyWanPayload({
                prompt: '单图图生',
                resolution: '720P',
                framesMode: false,
                images: ['https://cdn.example/first.png'],
            })).toEqual({
                model: 'happywan',
                mode: 'image-to-video',
                prompt: '单图图生',
                resolution: '720p',
                aspectRatio: 'adaptive',
                duration: 'auto',
                audio: true,
                returnLastFrame: false,
                outputFormat: 'mp4',
                watermark: false,
                firstFrameUrl: 'https://cdn.example/first.png',
            });
        });

        it('builds Soon OpenRouter video payloads for reference, single-image, and frame modes', () => {
            const refPayload = buildSoonHappyWanPayload({
                currentModel: 'happywan',
                prompt: '猫和狗在草地上奔跑',
                resolution: '1080P',
                duration: 44,
                ratio: '21:9',
                framesMode: false,
                generateAudio: true,
                seed: 7,
                images: ['https://cdn.example/1.png', 'https://cdn.example/2.png'],
                videos: ['https://cdn.example/clip.mp4'],
                audios: ['https://cdn.example/bgm.mp3'],
            });
            expect(refPayload).toEqual({
                model: 'alibaba/happywan',
                prompt: '猫和狗在草地上奔跑',
                resolution: '1080p',
                aspect_ratio: '21:9',
                duration: 44,
                generate_audio: true,
                seed: 7,
                input_references: [
                    { type: 'image_url', image_url: { url: 'https://cdn.example/1.png' } },
                    { type: 'image_url', image_url: { url: 'https://cdn.example/2.png' } },
                    { type: 'video_url', video_url: { url: 'https://cdn.example/clip.mp4' } },
                    { type: 'audio_url', audio_url: { url: 'https://cdn.example/bgm.mp3' } },
                ],
            });

            const singleImgPayload = buildSoonHappyWanPayload({
                currentModel: 'happywan-prime',
                prompt: 'Slow zoom in',
                resolution: '720P',
                ratio: 'Auto',
                framesMode: false,
                images: ['https://cdn.example/start.png'],
            });
            expect(singleImgPayload).toEqual({
                model: 'alibaba/happywan-prime',
                prompt: 'Slow zoom in',
                resolution: '720p',
                frame_images: [
                    { type: 'image_url', image_url: { url: 'https://cdn.example/start.png' }, frame_type: 'first_frame' },
                ],
            });

            const framesPayload = buildSoonHappyWanPayload({
                currentModel: 'happywan',
                prompt: 'Transition',
                resolution: '480P',
                duration: 6,
                framesMode: true,
                startImage: 'https://cdn.example/a.png',
                endImage: 'https://cdn.example/b.png',
            });
            expect(framesPayload).toEqual({
                model: 'alibaba/happywan',
                prompt: 'Transition',
                resolution: '480p',
                duration: 6,
                frame_images: [
                    { type: 'image_url', image_url: { url: 'https://cdn.example/a.png' }, frame_type: 'first_frame' },
                    { type: 'image_url', image_url: { url: 'https://cdn.example/b.png' }, frame_type: 'last_frame' },
                ],
            });
        });

        it('auto-selects Soon openrouter group token instead of stale default group token', () => {
            const store = new Map<string, string>();
            store.set(ENDPOINT_CONNECTIONS_STORAGE_KEY, JSON.stringify({
                soonstudio: {
                    baseUrl: 'https://soonstudio.ai',
                    globalApiKey: 'sk-soon_global',
                    modelKeys: {},
                    platform: {
                        systemToken: 'sys',
                        userId: '1',
                        groupTokens: [
                            { group: 'default', key: 'sk-soon_default', name: 'qdm-default', updatedAt: 1 },
                            { group: 'openrouter', key: 'sk-soon_openrouter', name: 'qdm-openrouter', updatedAt: 1 },
                        ],
                        pricing: null,
                        userSelf: null,
                        savedKeys: [],
                        deletedGroupKeyIds: [],
                    },
                },
            }));
            vi.stubGlobal('localStorage', {
                getItem: (key: string) => store.get(key) ?? null,
                setItem: (key: string, value: string) => { store.set(key, value); },
                removeItem: (key: string) => { store.delete(key); },
            });

            expect(resolveSoonHappyWanApiKey('sk-soon_openrouter', '__auto__', 'happywan')).toBe('sk-soon_default');
            expect(resolveSoonHappyWanApiKey('sk-soon_default', '__auto__', 'happywan-prime')).toBe('sk-soon_openrouter');
            expect(resolveSoonHappyWanApiKey('sk-soon_default', 'default', 'happywan-prime')).toBe('sk-soon_default');
            expect(resolveSoonHappyWanApiKey('sk-soon_openrouter', 'openrouter', 'happywan-prime')).toBe('sk-soon_openrouter');
            expect(resolveSoonHappyWanApiKey('sk-custom_user', '__saved_key__:user-1', 'happywan')).toBe('sk-custom_user');

            const tokens = [
                { group: 'default', key: 'sk-soon_default', name: 'qdm-default', updatedAt: 1 },
                { group: 'openrouter', key: 'sk-soon_openrouter', name: 'qdm-openrouter', updatedAt: 1 },
            ];
            const soonCache: PricingCache = {
                source: 'soonstudio',
                fetchedAt: 1,
                autoGroups: ['default', 'openrouter'],
                allGroups: ['default', 'openrouter'],
                usableGroups: [],
                usableGroupLabels: {},
                groupRatio: {},
                models: [],
            };
            expect(listSelectablePlatformGroups(tokens, soonCache, 'happywan', 'happywan')).toEqual(['default']);
            expect(resolveAutoPlatformGroup('happywan', { tokens, pricing: soonCache, configId: 'happywan' })).toBe('default');
            expect(listSelectablePlatformGroups(tokens, soonCache, 'happywan-prime', 'happywan-prime')).toEqual(['openrouter', 'default']);
            expect(resolveAutoPlatformGroup('happywan-prime', { tokens, pricing: soonCache, configId: 'happywan-prime' })).toBe('openrouter');
        });
    });
});

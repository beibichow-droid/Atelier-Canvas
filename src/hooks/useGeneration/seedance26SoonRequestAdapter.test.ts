import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    DEFAULT_API_CONFIGS,
    getDefaultDurationForModel,
    getDurationsForModel,
    getRatiosForModel,
    getResolutionsForModel,
    isSeedance25ApiWorkflowModel,
    isSeedance25FamilyModel,
    isSeedanceApiModel,
    isSeedanceModel,
    isSeedanceOfficialModel,
    supportsStartEndFrames,
} from '../../config/api.constants';
import { DEFAULT_API_CONFIGS as LEGACY_API_CONFIGS } from '../../config/api.config';
import {
    SEEDANCE_26_FLASH_SOON_API_MODEL,
    SEEDANCE_26_FLASH_SOON_MODEL_ID,
    SEEDANCE_26_SOON_API_MODEL,
    SEEDANCE_26_SOON_BASE_URL,
    SEEDANCE_26_SOON_DURATIONS,
    SEEDANCE_26_SOON_MODEL_ID,
    SEEDANCE_26_SOON_RATIOS,
    SEEDANCE_26_SOON_RESOLUTIONS,
    SEEDANCE_26_FLASH_SOON_RESOLUTIONS,
    isSeedance26FlashSoonModel,
    isSeedance26SoonModel,
    resolveSeedance26SoonDuration,
    resolveSeedance26SoonResolution,
} from '../../utils/seedance26Soon';
import {
    planSeedance26SoonRequest,
    resolveSeedance26SoonChannelGroup,
    seedance26SoonPollUrl,
    seedance26SoonRequestHeaders,
} from './seedance26SoonRequestAdapter';
import { resolveGenModelChannel } from '../../utils/genModelChannel';
import { getVideoModelLogoUrl } from '../../utils/videoModelLogo';
import { resolveVideoToolbarParamOptions } from '../../utils/genVideoSettingsParams';
import { listVideoGenModeOptions } from '../../components/nodes/genImageVideo/prepareGenVideoModeChange';
import { normalizeGenVideoModelSelection } from '../../components/nodes/genImageVideo/normalizeGenVideoModelSelection';
import { isGenVideoFramesMode } from '../../utils/genVideoFramesConnection';
import { parseSeedanceVideoTaskPoll } from '../../utils/seedancePoll';
import {
    SEEDANCE_LAST_FRAME_REMOTE_URL_KEY,
    SEEDANCE_LAST_FRAME_SOURCE_NODE_KEY,
    SEEDANCE_LAST_FRAME_URL_SETTING,
    materializeSeedanceLastFrameNode,
} from '../../utils/seedanceLastFrameNode';
import { PLATFORM_GROUP_TOKENS_STORAGE_KEY } from '../../utils/platformGroupTokens';
import type { CanvasNode } from '../../types';

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('seedance26SoonRequestAdapter', () => {
    it('registers both Soon Seedance 2.6 models cleanly without entering Ark/Official routes', () => {
        expect(isSeedance26SoonModel(SEEDANCE_26_SOON_MODEL_ID)).toBe(true);
        expect(isSeedance26SoonModel(SEEDANCE_26_FLASH_SOON_MODEL_ID)).toBe(true);
        expect(isSeedance26FlashSoonModel(SEEDANCE_26_SOON_MODEL_ID)).toBe(false);
        expect(isSeedance26FlashSoonModel(SEEDANCE_26_FLASH_SOON_MODEL_ID)).toBe(true);

        for (const [id, apiModel, provider, resolutions] of [
            [SEEDANCE_26_SOON_MODEL_ID, SEEDANCE_26_SOON_API_MODEL, 'Seedance 2.6 - Soon', SEEDANCE_26_SOON_RESOLUTIONS],
            [SEEDANCE_26_FLASH_SOON_MODEL_ID, SEEDANCE_26_FLASH_SOON_API_MODEL, 'Seedance 2.6 Flash - Soon', SEEDANCE_26_FLASH_SOON_RESOLUTIONS],
        ] as const) {
            const entry = DEFAULT_API_CONFIGS.find((c) => c.id === id);
            const legacy = LEGACY_API_CONFIGS.find((c) => c.id === id);
            expect(entry).toMatchObject({
                provider,
                modelName: apiModel,
                type: 'Video',
                url: SEEDANCE_26_SOON_BASE_URL,
                followGlobalBaseUrl: false,
            });
            expect(legacy).toMatchObject({
                provider,
                modelName: apiModel,
                type: 'Video',
                url: SEEDANCE_26_SOON_BASE_URL,
                followGlobalBaseUrl: false,
            });
            expect(resolveGenModelChannel(entry)).toBe('platform');
            expect(isSeedanceModel(id)).toBe(false);
            expect(isSeedanceApiModel(id)).toBe(false);
            expect(isSeedanceOfficialModel(id)).toBe(false);
            expect(isSeedance25FamilyModel(id)).toBe(true);
            expect(isSeedance25ApiWorkflowModel(id)).toBe(true);
            expect(supportsStartEndFrames(id)).toBe(true);
            expect(getRatiosForModel(id)).toEqual([...SEEDANCE_26_SOON_RATIOS]);
            expect(getResolutionsForModel(id)).toEqual([...resolutions]);
            expect(getDurationsForModel(id)).toEqual([...SEEDANCE_26_SOON_DURATIONS]);
            expect(getDefaultDurationForModel(id)).toBe('5s');
            expect(getVideoModelLogoUrl(id, false)).toContain('doubao-color.webp');
            expect(listVideoGenModeOptions(id).map((m) => m.value)).toEqual([
                'frames',
                'auto',
                'reference',
                'edit',
                'extend',
            ]);
        }
    });

    it('builds exact SoonStudio Playground JSON types and default channel groups', () => {
        const flagship = planSeedance26SoonRequest({
            currentModel: SEEDANCE_26_SOON_MODEL_ID,
            apiKey: 'sk-soon_fixture',
            prompt: 'Slow dolly through neon city at night',
        })!;
        expect(flagship.endpoint).toBe('https://api.soonstudio.ai/seedance/v3/contents/generations/tasks');
        expect(flagship.headers).toEqual({
            Authorization: 'Bearer sk-soon_fixture',
            'Content-Type': 'application/json',
            'x-studio-channel-group': 'sd-global',
            'x-studio-request-model': 'doubao-seedance-2.6',
        });
        expect(flagship.payload).toEqual({
            model: 'doubao-seedance-2.6',
            prompt: 'Slow dolly through neon city at night',
            duration: 5,
            ratio: 'adaptive',
            resolution: '720p',
            generateAudio: true,
            returnLastFrame: false,
            bitrateMode: 'standard',
            outputFormat: 'mp4',
            webSearch: 'false',
            omniReferenceTaskType: 'auto',
            seed: '-1',
            watermark: 'false',
        });

        const flash = planSeedance26SoonRequest({
            currentModel: SEEDANCE_26_FLASH_SOON_MODEL_ID,
            apiKey: 'sk-soon_fixture',
            prompt: 'Fast storyboard clip',
            duration: '自适应',
            ratio: '16:9',
            resolution: 'native4k',
            settings: {
                seedanceGenerateAudio: false,
                seedanceReturnLastFrame: true,
                seedanceBitrateMode: 'high',
                seedanceOutputFormat: 'mov',
                seedanceVolcMcpWebSearch: true,
                seedanceWatermark: true,
                seedance25WorkflowMode: 'reference',
                seed: '42',
            },
        })!;
        expect(flash.headers['x-studio-channel-group']).toBe('default');
        expect(flash.headers['x-studio-request-model']).toBe('doubao-seedance-2.6-flash');
        expect(flash.payload).toEqual({
            model: 'doubao-seedance-2.6-flash',
            prompt: 'Fast storyboard clip',
            duration: -1,
            ratio: '16:9',
            resolution: 'native1080p',
            generateAudio: false,
            returnLastFrame: true,
            bitrateMode: 'high',
            outputFormat: 'mov',
            webSearch: 'true',
            omniReferenceTaskType: 'reference',
            seed: '42',
            watermark: 'true',
        });
    });

    it('handles explicit platformGroup and key-bound channel groups', () => {
        const groupKey = 'sk-soon_group_0123456789abcdef';
        const store = new Map<string, string>([
            [
                PLATFORM_GROUP_TOKENS_STORAGE_KEY,
                JSON.stringify([{ group: 'sd-global', key: groupKey, name: 'SD', updatedAt: 0 }]),
            ],
        ]);
        vi.stubGlobal('localStorage', {
            getItem: (k: string) => store.get(k) ?? null,
            setItem: (k: string, v: string) => { store.set(k, v); },
        });
        expect(resolveSeedance26SoonChannelGroup(SEEDANCE_26_FLASH_SOON_MODEL_ID, '__auto__', groupKey)).toBe('sd-global');
        expect(resolveSeedance26SoonChannelGroup(SEEDANCE_26_SOON_MODEL_ID, 'default', groupKey)).toBe('default');
        expect(seedance26SoonRequestHeaders(SEEDANCE_26_SOON_MODEL_ID, 'sk-soon_other_0123456789abcdef')).toEqual({
            'x-studio-channel-group': 'sd-global',
            'x-studio-request-model': 'doubao-seedance-2.6',
        });
    });

    it('routes frames mode to firstFrameUrl/lastFrameUrl with adaptive ratio and validates edit/extend/limits', () => {
        expect(() =>
            planSeedance26SoonRequest({
                currentModel: SEEDANCE_26_SOON_MODEL_ID,
                apiKey: 'sk-soon_fixture',
                prompt: 'push in',
                settings: { seedance25WorkflowMode: 'frames' },
            }),
        ).toThrow('请连接 doubao-seedance-2.6 首帧图片');

        const frames = planSeedance26SoonRequest({
            currentModel: SEEDANCE_26_SOON_MODEL_ID,
            apiKey: 'sk-soon_fixture',
            prompt: 'Smooth transition',
            ratio: '9:16',
            resolution: 'native4k',
            settings: { seedance25WorkflowMode: 'frames' },
            firstFrameUrl: 'https://cdn.example/first.png',
            lastFrameUrl: 'https://cdn.example/last.png',
        })!;
        expect(frames.payload).toMatchObject({
            ratio: 'adaptive',
            resolution: 'native4k',
            omniReferenceTaskType: 'auto',
            firstFrameUrl: 'https://cdn.example/first.png',
            lastFrameUrl: 'https://cdn.example/last.png',
        });
        expect(frames.payload).not.toHaveProperty('imageUrls');

        const edit = planSeedance26SoonRequest({
            currentModel: SEEDANCE_26_SOON_MODEL_ID,
            apiKey: 'sk-soon_fixture',
            prompt: 'Change sky to sunset',
            ratio: '16:9',
            duration: '12s',
            settings: { seedance25WorkflowMode: 'edit' },
            videoUrls: ['https://cdn.example/src.mp4'],
            imageUrls: ['https://cdn.example/ref.png'],
            audioUrls: ['https://cdn.example/bgm.mp3'],
        })!;
        expect(edit.payload).toMatchObject({
            ratio: 'adaptive',
            duration: -1,
            omniReferenceTaskType: 'edit',
            imageUrls: ['https://cdn.example/ref.png'],
            videoUrls: ['https://cdn.example/src.mp4'],
            audioUrls: ['https://cdn.example/bgm.mp3'],
        });

        expect(() =>
            planSeedance26SoonRequest({
                currentModel: SEEDANCE_26_FLASH_SOON_MODEL_ID,
                apiKey: 'sk-soon_fixture',
                prompt: 'Too many images',
                imageUrls: Array.from({ length: 11 }, (_, i) => `https://cdn.example/${i}.png`),
            }),
        ).toThrow('最多支持 10 张图片、5 个视频、5 段音频，合计 20 个素材');

        expect(() =>
            planSeedance26SoonRequest({
                currentModel: SEEDANCE_26_SOON_MODEL_ID,
                apiKey: 'sk-soon_fixture',
                prompt: '',
                settings: { seedance25WorkflowMode: 'extend' },
                videoUrls: ['https://cdn.example/src.mp4'],
            }),
        ).toThrow('请输入视频延长后的内容');
    });

    it('normalizes toolbar settings, poll URLs, and ApiConfigManager persistence', async () => {
        expect(resolveSeedance26SoonDuration('35s')).toBe(30);
        expect(resolveSeedance26SoonDuration('2s')).toBe(4);
        expect(resolveSeedance26SoonDuration('自适应')).toBe(-1);
        expect(resolveSeedance26SoonResolution('4k', SEEDANCE_26_SOON_MODEL_ID)).toBe('4k');
        expect(resolveSeedance26SoonResolution('4k', SEEDANCE_26_FLASH_SOON_MODEL_ID)).toBe('native1080p');

        const settings: Record<string, unknown> = { resolution: '4k', ratio: '16:9', duration: '99s' };
        normalizeGenVideoModelSelection(settings, SEEDANCE_26_FLASH_SOON_MODEL_ID);
        expect(settings).toMatchObject({
            resolution: 'native1080p',
            ratio: '16:9',
            duration: '5s',
            seedanceGenerateAudio: true,
            seedanceBitrateMode: 'standard',
            seedanceOutputFormat: 'mp4',
            seedanceReturnLastFrame: false,
            seedanceVolcMcpWebSearch: false,
            seedanceWatermark: false,
            seedance25WorkflowMode: 'auto',
            veoFramesMode: false,
        });

        const toolbar = resolveVideoToolbarParamOptions(SEEDANCE_26_SOON_MODEL_ID, {
            resolution: 'native4k',
            duration: '12s',
            seedanceGenerateAudio: false,
            seedance25WorkflowMode: 'frames',
        });
        expect(toolbar.selectedResolution).toBe('native4k');
        expect(toolbar.resolutionOptions).toEqual([...SEEDANCE_26_SOON_RESOLUTIONS]);
        expect(toolbar.customDurationSeconds).toEqual({ min: 4, max: 30 });
        expect(toolbar.showAudio).toBe(true);
        expect(toolbar.audioEnabled).toBe(false);
        expect(toolbar.framesMode).toBe(true);
        expect(
            isGenVideoFramesMode({
                id: 'n1',
                type: 'gen-video',
                settings: { model: SEEDANCE_26_SOON_MODEL_ID, seedance25WorkflowMode: 'frames' },
            } as CanvasNode),
        ).toBe(true);

        expect(
            seedance26SoonPollUrl('task 1', 'https://api-hk.soonstudio.ai/seedance/v3/contents/generations/tasks'),
        ).toBe('https://api-hk.soonstudio.ai/seedance/v3/contents/generations/tasks/task%201');
        expect(
            parseSeedanceVideoTaskPoll({ status: 'succeeded', content: { video_url: 'https://cdn.example/out.mp4' } }),
        ).toEqual({ terminal: 'success', videoUrl: 'https://cdn.example/out.mp4' });

        const values = new Map<string, string>([
            [
                'qiaodoumayi_endpoint_connections_v1',
                JSON.stringify({
                    soonstudio: { baseUrl: 'https://api-hk.soonstudio.ai', globalApiKey: 'sk-soon_saved', modelKeys: {} },
                }),
            ],
        ]);
        const storage = {
            getItem: (key: string) => values.get(key) ?? null,
            setItem: (key: string, value: string) => { values.set(key, value); },
            removeItem: (key: string) => { values.delete(key); },
        };
        vi.stubGlobal('localStorage', storage);
        vi.stubGlobal('window', { localStorage: storage, addEventListener: vi.fn(), removeEventListener: vi.fn() });
        const { ApiConfigManager } = await import('../../config/api.manager');
        const manager = new ApiConfigManager();
        expect(manager.getConfigById(SEEDANCE_26_SOON_MODEL_ID)).toMatchObject({
            url: SEEDANCE_26_SOON_BASE_URL,
            followGlobalBaseUrl: false,
        });
        expect(manager.getConfigById(SEEDANCE_26_FLASH_SOON_MODEL_ID)).toMatchObject({
            url: SEEDANCE_26_SOON_BASE_URL,
            followGlobalBaseUrl: false,
        });
    });

    it('extracts last_frame_url without confusing it for videoUrl and materializes a deduplicated canvas node', async () => {
        expect(
            parseSeedanceVideoTaskPoll({
                status: 'succeeded',
                content: {
                    video_url: 'https://cdn.example/out.mp4',
                    last_frame_url: 'https://cdn.example/last.png',
                },
            }),
        ).toEqual({
            terminal: 'success',
            videoUrl: 'https://cdn.example/out.mp4',
            lastFrameUrl: 'https://cdn.example/last.png',
        });

        const missingVideo = parseSeedanceVideoTaskPoll({
            status: 'succeeded',
            data: {
                status: 'succeeded',
                lastFrameUrl: 'https://cdn.example/last-camel.png',
            },
        });
        expect(missingVideo.terminal).toBe('failed');
        expect(missingVideo.videoUrl).toBeUndefined();

        expect(
            parseSeedanceVideoTaskPoll({
                status: 'succeeded',
                content: {
                    last_frame_url: 'https://cdn.example/only-last.png',
                },
                video_url: 'https://cdn.example/real.mp4',
            }),
        ).toEqual({
            terminal: 'success',
            videoUrl: 'https://cdn.example/real.mp4',
            lastFrameUrl: 'https://cdn.example/only-last.png',
        });

        let nodesState: CanvasNode[] = [
            {
                id: 'video-1',
                type: 'gen-video',
                x: 100,
                y: 200,
                width: 320,
                height: 180,
                nodeName: '视频',
                content: 'https://cdn.example/out.mp4',
                settings: { model: SEEDANCE_26_SOON_MODEL_ID },
            } as CanvasNode,
        ];
        const setNodes = (updater: CanvasNode[] | ((prev: CanvasNode[]) => CanvasNode[])) => {
            nodesState = typeof updater === 'function' ? updater(nodesState) : updater;
        };
        const persistImage = vi.fn(async (url: string) => ({
            content: 'asset://last-frame-local',
            settings: { imageUrl: url, mediaType: 'image' },
        }));

        const firstCreated = await materializeSeedanceLastFrameNode({
            sourceNodeId: 'video-1',
            lastFrameUrl: 'https://cdn.example/last.png',
            taskId: 'task-1',
            setNodes,
            generateId: () => 'img-last-1',
            persistImage,
        });
        expect(firstCreated).toBe(true);
        expect(nodesState).toHaveLength(2);
        expect(nodesState[0].settings?.[SEEDANCE_LAST_FRAME_URL_SETTING]).toBe('https://cdn.example/last.png');
        expect(nodesState[1]).toMatchObject({
            id: 'img-last-1',
            type: 'input-image',
            nodeName: '尾帧',
            content: 'asset://last-frame-local',
            x: 100 + 320 + 24,
            y: 200,
        });
        expect(nodesState[1].settings?.[SEEDANCE_LAST_FRAME_SOURCE_NODE_KEY]).toBe('video-1');
        expect(nodesState[1].settings?.[SEEDANCE_LAST_FRAME_REMOTE_URL_KEY]).toBe('https://cdn.example/last.png');

        const secondCreated = await materializeSeedanceLastFrameNode({
            sourceNodeId: 'video-1',
            lastFrameUrl: 'https://cdn.example/last.png',
            taskId: 'task-1',
            setNodes,
            generateId: () => 'img-last-2',
            persistImage,
        });
        expect(secondCreated).toBe(false);
        expect(nodesState).toHaveLength(2);
    });
});

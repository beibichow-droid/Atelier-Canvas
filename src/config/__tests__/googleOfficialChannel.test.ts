import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_API_CONFIGS } from '../api.constants';
import {
    GOOGLE_NANO_BANANA_3_OFFICIAL_ID,
    GOOGLE_OFFICIAL_BASE_URL,
    GOOGLE_OFFICIAL_CHAT_CONFIGS,
    GOOGLE_OFFICIAL_IMAGE_CONFIGS,
    GOOGLE_OFFICIAL_VIDEO_CONFIGS,
    GOOGLE_OMNI_12_FLASH_OFFICIAL_ID,
    GOOGLE_VEO_31_FAST_OFFICIAL_ID,
    GOOGLE_VEO_31_LITE_OFFICIAL_ID,
    GOOGLE_VEO_31_OFFICIAL_ID,
    getGoogleOfficialChatEfforts,
} from '../googleOfficialModels';
import {
    CHAT_MODEL_CHANNEL_TABS,
    GEN_MODEL_CHANNEL_TABS,
    IMAGE_NODE_CHANNEL_TABS,
    filterModelsBySelectedChatChannel,
    filterModelsBySelectedGenChannel,
    formatChannelModelLabel,
    parseSelectedChatModelChannel,
    resolveChatModelChannel,
    resolveGenModelChannel,
} from '../../utils/genModelChannel';
import { MODEL_CHANNEL_CATALOG } from '../../utils/modelChannelVisibility';
import { canvasAgentModelChannel, resolveCanvasAgentModelSelection } from '../../utils/canvasAgentModelSelection';
import { resolveCustomChatProtocol, getEffectiveModelNativeChat } from '../customModelTemplates';
import { isGeminiChatModel } from '../../utils/geminiChatApi';
import {
    applyReasoningEffortToChatCompletionsBody,
    getReasoningEffortOptionsForModel,
    normalizeReasoningEffortForModel,
    resolveThinkingSendModelName,
} from '../../utils/reasoningEffort';
import { shouldUseResponsesApiProtocol, supportsWebSearchForModel } from '../../utils/webSearchChat';
import { resolveModelBrandLogoUrl } from '../../utils/resolveModelBrandLogo';
import { buildNativeChatRequest, nativeCompletion } from '../../features/apiAccess/nativeChatTransport';
import {
    buildGeminiOmniOfficialPayload,
    convertGeminiOmniOfficialPromptTags,
    extractGeminiOmniOfficialVideoResult,
    planGeminiOmniOfficialRequest,
} from '../../hooks/useGeneration/geminiOmniOfficialRequestAdapter';

afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
});

describe('Google official channel & full image/video API integration', () => {
    it('places Google channel right between OpenAI and Flow in image, video, and visibility catalogs', () => {
        const imageIds = IMAGE_NODE_CHANNEL_TABS.map((t) => t.id);
        expect(imageIds.indexOf('google')).toBe(imageIds.indexOf('openai') + 1);
        expect(imageIds.indexOf('flow-web')).toBe(imageIds.indexOf('google') + 1);

        const videoIds = GEN_MODEL_CHANNEL_TABS.map((t) => t.id);
        expect(videoIds.indexOf('google')).toBe(videoIds.indexOf('openai') + 1);
        expect(videoIds.indexOf('flow-web')).toBe(videoIds.indexOf('google') + 1);

        const catalogValues = MODEL_CHANNEL_CATALOG.map((c) => c.value);
        expect(catalogValues.indexOf('google')).toBe(catalogValues.indexOf('openai') + 1);

        const chatIds = CHAT_MODEL_CHANNEL_TABS.map((t) => t.id);
        expect(chatIds.indexOf('google')).toBe(chatIds.indexOf('openai') + 1);
        expect(parseSelectedChatModelChannel('google')).toBe('google');
    });

    it('registers all 10 Google official Chat LLMs with native Gemini protocol, brand logos, and zero gateway leakage', () => {
        const googleChats = filterModelsBySelectedChatChannel(
            DEFAULT_API_CONFIGS.filter((c) => c.type === 'Chat'),
            'google',
        );
        expect(googleChats.map((c) => c.id)).toEqual(GOOGLE_OFFICIAL_CHAT_CONFIGS.map((c) => c.id));
        expect(googleChats.map((c) => formatChannelModelLabel(c.provider, 'google'))).toEqual([
            'Gemini 4 Carbon',
            'Gemini 4 Neon',
            'Gemini 4 Helium',
            'Gemini 4 Hydrogen',
            'Gemini 3.8 Flash',
            'Gemini 3.5 Flash',
            'Gemini 3.1 Pro',
            'Gemini 3.1 Flash Lite',
            'Gemma 4 31B',
            'Gemma 4 26B MoE',
        ]);

        for (const model of GOOGLE_OFFICIAL_CHAT_CONFIGS) {
            expect(resolveChatModelChannel(model)).toBe('google');
            expect(filterModelsBySelectedChatChannel([model], 'platform')).toEqual([]);
            expect(filterModelsBySelectedChatChannel([model], 'openai')).toEqual([]);
            expect(filterModelsBySelectedChatChannel([model], 'openrouter')).toEqual([]);
            expect(model.url).toBe(GOOGLE_OFFICIAL_BASE_URL);
            expect(model.followGlobalBaseUrl).toBe(false);
            expect(model.nativeChat).toEqual({ protocol: 'gemini' });
            expect(getEffectiveModelNativeChat(model.id)).toEqual({ protocol: 'gemini' });
            expect(resolveCustomChatProtocol(model, 'responses')).toBe('chat');
            expect(
                shouldUseResponsesApiProtocol({
                    modelId: model.id,
                    baseUrl: model.url,
                    protocol: 'responses',
                    webSearchEnabled: true,
                }),
            ).toBe(false);
            expect(supportsWebSearchForModel(model.id, model.modelName)).toBe(true);
            expect(isGeminiChatModel(model.id, model.modelName)).toBe(false);
            expect(resolveModelBrandLogoUrl(model.id, 'chat', true, { config: model, isHidden: false })).toContain(
                'gemini',
            );
        }
    });

    it('registers all 6 Google official image models and 4 Google official video models with clean labels', () => {
        const googleImages = filterModelsBySelectedGenChannel(
            DEFAULT_API_CONFIGS.filter((c) => c.type === 'Image'),
            'google',
        );
        expect(googleImages.map((c) => c.id)).toEqual(GOOGLE_OFFICIAL_IMAGE_CONFIGS.map((c) => c.id));
        expect(googleImages.map((c) => formatChannelModelLabel(c.provider, 'google'))).toEqual([
            'Nano Banana 3',
            'Nano Banana 2.1',
            'Nano Banana 2',
            'Nano Banana 2 Lite',
            'Nano Banana Pro',
            'Nano Banana',
        ]);

        const googleVideos = filterModelsBySelectedGenChannel(
            DEFAULT_API_CONFIGS.filter((c) => c.type === 'Video'),
            'google',
        );
        expect(googleVideos.map((c) => c.id)).toEqual(GOOGLE_OFFICIAL_VIDEO_CONFIGS.map((c) => c.id));
        expect(googleVideos.map((c) => formatChannelModelLabel(c.provider, 'google'))).toEqual([
            'Omni 1.2 Flash',
            'Veo 3.1',
            'Veo 3.1 Fast',
            'Veo 3.1 Lite',
        ]);

        for (const cfg of [...GOOGLE_OFFICIAL_IMAGE_CONFIGS, ...GOOGLE_OFFICIAL_VIDEO_CONFIGS]) {
            expect(resolveGenModelChannel(cfg)).toBe('google');
            expect(canvasAgentModelChannel(cfg)).toEqual({ channel: 'google', channelLabel: 'Google' });
        }
    });

    it('syncs a single Google AI Studio API Key across all 10 Google official image & video models without leaking gateway keys', async () => {
        const values = new Map<string, string>();
        const storage = {
            getItem: (key: string) => values.get(key) ?? null,
            setItem: (key: string, value: string) => values.set(key, value),
            removeItem: (key: string) => values.delete(key),
        };
        vi.stubGlobal('localStorage', storage);
        vi.stubGlobal('window', { localStorage: storage, addEventListener: vi.fn(), removeEventListener: vi.fn() });

        const { apiConfigManager } = await import('../api.manager');
        apiConfigManager.setGlobalApiKey('sk-third-party-gateway-token');
        apiConfigManager.setGlobalBaseUrl('https://ai.comfly.chat');

        // Unconfigured Google official models never fall back to global gateway key or base URL
        expect(apiConfigManager.getEffectiveApiKey(GOOGLE_NANO_BANANA_3_OFFICIAL_ID)).toBe('');
        expect(apiConfigManager.getEffectiveModelBaseUrl(GOOGLE_NANO_BANANA_3_OFFICIAL_ID)).toBe(
            'https://generativelanguage.googleapis.com',
        );

        // Configuring key on any single Google model syncs to all 20 Google Chat, Image & Video models
        apiConfigManager.updateConfig('google:gemini-4-neon', { key: 'AIzaSyTestGoogleOfficialKey' });
        for (const cfg of [
            ...GOOGLE_OFFICIAL_CHAT_CONFIGS,
            ...GOOGLE_OFFICIAL_IMAGE_CONFIGS,
            ...GOOGLE_OFFICIAL_VIDEO_CONFIGS,
        ]) {
            expect(apiConfigManager.getConfigById(cfg.id)?.key).toBe('AIzaSyTestGoogleOfficialKey');
            expect(apiConfigManager.getEffectiveApiKey(cfg.id)).toBe('AIzaSyTestGoogleOfficialKey');
            expect(apiConfigManager.getEffectiveModelBaseUrl(cfg.id)).toBe(
                'https://generativelanguage.googleapis.com',
            );
        }
        // Never leaks to third-party gateway Gemini models
        expect(apiConfigManager.getConfigById('gemini-4-neon')?.key).not.toBe('AIzaSyTestGoogleOfficialKey');
        expect(apiConfigManager.getConfigById('gemini-3.8-flash')?.key).not.toBe('AIzaSyTestGoogleOfficialKey');

        const { getConfiguredChannelMap } = await import('../../utils/modelChannelVisibility');
        const configuredMap = getConfiguredChannelMap();
        expect(configuredMap.google).toBe(true);

        // Clearing key on a Google video model clears the shared Google channel key cleanly across all 20 models
        apiConfigManager.updateConfig(GOOGLE_VEO_31_OFFICIAL_ID, { key: '' });
        for (const cfg of [
            ...GOOGLE_OFFICIAL_CHAT_CONFIGS,
            ...GOOGLE_OFFICIAL_IMAGE_CONFIGS,
            ...GOOGLE_OFFICIAL_VIDEO_CONFIGS,
        ]) {
            expect(apiConfigManager.getConfigById(cfg.id)?.key).toBe('');
        }
    });

    it('enforces per-model thinkingLevel bounds, preserves exact official model IDs, and translates native Gemini search/JSON/multimodal/tool payloads', async () => {
        expect(getGoogleOfficialChatEfforts('google:gemini-4-carbon')).toEqual(['low', 'medium', 'high']);
        expect(getGoogleOfficialChatEfforts('google:gemini-4-neon')).toEqual(['low', 'medium', 'high', 'xhigh']);
        expect(getGoogleOfficialChatEfforts('google:gemini-helium')).toEqual([
            'minimal',
            'low',
            'medium',
            'high',
            'xhigh',
        ]);
        expect(getGoogleOfficialChatEfforts('google:gemma-4-31b-it')).toEqual(['minimal', 'high']);

        // Per-model clamping avoids HTTP 400 on unsupported MINIMAL or XHIGH levels
        expect(normalizeReasoningEffortForModel('google:gemini-4-carbon', 'minimal')).toBe('low');
        expect(normalizeReasoningEffortForModel('google:gemini-4-carbon', 'xhigh')).toBe('high');
        expect(normalizeReasoningEffortForModel('google:gemini-4-neon', 'minimal')).toBe('low');
        expect(normalizeReasoningEffortForModel('google:gemini-4-neon', 'max')).toBe('xhigh');
        expect(normalizeReasoningEffortForModel('google:gemini-helium', 'minimal')).toBe('minimal');
        expect(normalizeReasoningEffortForModel('google:gemini-helium', 'max')).toBe('xhigh');
        expect(normalizeReasoningEffortForModel('google:gemma-4-31b-it', 'low')).toBe('minimal');
        expect(normalizeReasoningEffortForModel('google:gemma-4-31b-it', 'medium')).toBe('high');

        for (const model of GOOGLE_OFFICIAL_CHAT_CONFIGS) {
            expect(getReasoningEffortOptionsForModel(model.id, model.modelName).map((o) => o.value)).toEqual(
                getGoogleOfficialChatEfforts(model.id),
            );
            // Official models must NEVER be rewritten to third-party `-thinking-high` or `-flash-lite` aliases
            expect(resolveThinkingSendModelName(model.id, model.modelName, 'low', GOOGLE_OFFICIAL_BASE_URL)).toBe(
                model.modelName,
            );
            expect(resolveThinkingSendModelName(undefined, model.modelName, 'high', GOOGLE_OFFICIAL_BASE_URL)).toBe(
                model.modelName,
            );
        }

        // 1. Native Google Search Grounding + XHIGH thinking + JSON output + Files API video & YouTube URL
        const chatBody = applyReasoningEffortToChatCompletionsBody(
            {
                model: 'gemini-4-neon',
                messages: [
                    { role: 'system', content: '你是一位资深视觉导演' },
                    {
                        role: 'user',
                        content: [
                            { type: 'text', text: '结合视频输出 JSON 镜头表' },
                            {
                                type: 'image_url',
                                image_url: { url: 'https://generativelanguage.googleapis.com/v1beta/files/vid_abc123' },
                            },
                            {
                                type: 'video_url',
                                video_url: { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
                            },
                        ],
                    },
                ],
                stream: true,
                max_tokens: 16000,
                temperature: 0.6,
                response_format: { type: 'json_object' },
            },
            'max',
            {
                modelId: 'google:gemini-4-neon',
                baseUrl: GOOGLE_OFFICIAL_BASE_URL,
                webSearchEnabled: true,
            },
        );
        expect(chatBody.model).toBe('gemini-4-neon');
        expect(chatBody.reasoning_effort).toBe('xhigh');
        expect(chatBody.google_search).toBe(true);

        const nativeReq = await buildNativeChatRequest(
            { protocol: 'gemini' },
            GOOGLE_OFFICIAL_BASE_URL,
            'AIzaSyOfficialKey',
            chatBody,
        );
        expect(nativeReq.url).toBe(
            'https://generativelanguage.googleapis.com/v1beta/models/gemini-4-neon:streamGenerateContent?alt=sse',
        );
        expect(nativeReq.headers).toEqual({
            'Content-Type': 'application/json',
            'x-goog-api-key': 'AIzaSyOfficialKey',
        });
        expect(nativeReq.body.systemInstruction).toEqual({
            parts: [{ text: '你是一位资深视觉导演' }],
        });
        expect(nativeReq.body.generationConfig).toEqual({
            maxOutputTokens: 16000,
            temperature: 0.6,
            responseMimeType: 'application/json',
            thinkingConfig: {
                thinkingLevel: 'XHIGH',
                includeThoughts: true,
            },
        });
        expect(nativeReq.body.tools).toEqual([{ google_search: {} }]);
        expect(nativeReq.body.contents[0].parts).toEqual([
            { text: '结合视频输出 JSON 镜头表' },
            {
                fileData: {
                    mimeType: 'video/mp4',
                    fileUri: 'https://generativelanguage.googleapis.com/v1beta/files/vid_abc123',
                },
            },
            {
                fileData: {
                    mimeType: 'video/mp4',
                    fileUri: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
                },
            },
        ]);

        // 2. Multi-turn Agent Function Calling preserves Gemini 3/4 thoughtSignature & clamps Carbon thinkingLevel
        const toolTurn = nativeCompletion('gemini', {
            candidates: [
                {
                    content: {
                        parts: [
                            { thought: true, text: '先检查画布节点' },
                            {
                                functionCall: { name: 'find_canvas_nodes', args: { query: '主角' }, id: 'fc_1' },
                                thoughtSignature: 'sig_gemini4_carbon',
                            },
                        ],
                    },
                    finishReason: 'STOP',
                },
            ],
        });
        const toolCall = toolTurn.choices[0].message.tool_calls[0];
        const followUpBody = applyReasoningEffortToChatCompletionsBody(
            {
                model: 'gemini-4-carbon',
                messages: [
                    { role: 'user', content: '查找主角节点' },
                    toolTurn.choices[0].message,
                    { role: 'tool', tool_call_id: toolCall.id, content: '{"nodes":[{"id":"n1"}]}' },
                ],
                tools: [
                    {
                        type: 'function',
                        function: {
                            name: 'find_canvas_nodes',
                            description: 'Find nodes',
                            parameters: {
                                type: 'object',
                                properties: { query: { type: 'string' } },
                                additionalProperties: false,
                            },
                        },
                    },
                ],
                stream: true,
            },
            'xhigh',
            { baseUrl: GOOGLE_OFFICIAL_BASE_URL, webSearchEnabled: true },
        );
        const followUpReq = await buildNativeChatRequest(
            { protocol: 'gemini' },
            GOOGLE_OFFICIAL_BASE_URL,
            'AIzaSyOfficialKey',
            followUpBody,
        );
        expect(followUpReq.body.generationConfig.thinkingConfig).toEqual({
            thinkingLevel: 'HIGH',
            includeThoughts: true,
        });
        expect(followUpReq.body.tools).toEqual([
            {
                functionDeclarations: [
                    {
                        name: 'find_canvas_nodes',
                        description: 'Find nodes',
                        parametersJsonSchema: {
                            type: 'object',
                            properties: { query: { type: 'string' } },
                        },
                    },
                ],
            },
        ]);
        expect(followUpReq.body.contents[1].parts[0].thoughtSignature).toBe('sig_gemini4_carbon');
        expect(followUpReq.body.contents[2].parts[0].functionResponse).toEqual({
            name: 'find_canvas_nodes',
            id: 'fc_1',
            response: { result: '{"nodes":[{"id":"n1"}]}' },
        });
    });

    it('plans and builds Gemini Omni 1.2 Flash Interactions API payloads across all 5 workflow modes', () => {
        // 1. t2v
        const t2vPlan = planGeminiOmniOfficialRequest({
            currentModel: GOOGLE_OMNI_12_FLASH_OFFICIAL_ID,
            baseUrl: 'https://generativelanguage.googleapis.com',
            durationNum: 12,
            ratio: '16:9',
            resolution: '1080p',
            imageCount: 0,
            settings: { geminiOmniFlashWorkflowMode: 't2v' },
        })!;
        expect(t2vPlan.endpoint).toBe('https://generativelanguage.googleapis.com/v1beta/interactions');
        expect(t2vPlan.mode).toBe('t2v');
        expect(t2vPlan.durationSec).toBe(12);
        expect(
            buildGeminiOmniOfficialPayload({
                modelName: t2vPlan.modelName,
                mode: t2vPlan.mode,
                prompt: 'cinematic ocean sunset',
                aspectRatio: t2vPlan.aspectRatio,
                resolution: t2vPlan.resolutionStr,
                durationSec: t2vPlan.durationSec,
            }),
        ).toEqual({
            model: 'gemini-omni-1.2-flash',
            input: 'cinematic ocean sunset',
            response_format: {
                type: 'video',
                aspect_ratio: '16:9',
                resolution: '1080p',
                duration: '12s',
            },
        });

        // 2. First + last frame interpolation (clamped to <= 10s)
        const flfPlan = planGeminiOmniOfficialRequest({
            currentModel: GOOGLE_OMNI_12_FLASH_OFFICIAL_ID,
            baseUrl: 'https://generativelanguage.googleapis.com',
            durationNum: 15,
            ratio: '9:16',
            resolution: '4K',
            imageCount: 0,
            hasStart: true,
            hasEnd: true,
            settings: { geminiOmniFlashWorkflowMode: 't2v', veoFramesMode: true },
        })!;
        expect(flfPlan.mode).toBe('i2v');
        expect(flfPlan.durationSec).toBe(10);
        expect(flfPlan.resolutionStr).toBe('4k');
        const flfPayload = buildGeminiOmniOfficialPayload({
            modelName: flfPlan.modelName,
            mode: flfPlan.mode,
            prompt: 'character turns around',
            aspectRatio: flfPlan.aspectRatio,
            resolution: flfPlan.resolutionStr,
            durationSec: flfPlan.durationSec,
            startImage: { type: 'image', data: 's64', mime_type: 'image/png' },
            endImage: { type: 'image', data: 'e64', mime_type: 'image/png' },
        });
        expect((flfPayload.input as unknown[]).length).toBe(3);
        expect(flfPayload).not.toHaveProperty('generation_config');

        // 3. r2v (11-15s caps maxRefVideos to 1, <=10s allows 3, maxRefImages = 6)
        const r2vLong = planGeminiOmniOfficialRequest({
            currentModel: GOOGLE_OMNI_12_FLASH_OFFICIAL_ID,
            baseUrl: 'https://generativelanguage.googleapis.com',
            durationNum: 14,
            imageCount: 4,
            settings: { geminiOmniFlashWorkflowMode: 'r2v' },
        })!;
        expect(r2vLong.maxRefImages).toBe(6);
        expect(r2vLong.maxRefVideos).toBe(1);
        expect(
            convertGeminiOmniOfficialPromptTags('@1 与 @2 跟着 @3 的运镜动作', [
                { type: 'image' },
                { type: 'image' },
                { type: 'video' },
            ]),
        ).toBe('参考图1 与 参考图2 跟着 参考视频1 的运镜动作');

        // 4. extend & upscale
        const extendPlan = planGeminiOmniOfficialRequest({
            currentModel: GOOGLE_OMNI_12_FLASH_OFFICIAL_ID,
            baseUrl: 'https://generativelanguage.googleapis.com',
            durationNum: 14,
            resolution: '720p',
            imageCount: 0,
            settings: { geminiOmniFlashWorkflowMode: 'extend' },
        })!;
        expect(extendPlan.mode).toBe('extend');
        expect(extendPlan.durationSec).toBe(10);
        expect(extendPlan.needsSourceVideo).toBe(true);
        const extendPayload = buildGeminiOmniOfficialPayload({
            modelName: extendPlan.modelName,
            mode: extendPlan.mode,
            prompt: 'camera flies up into clouds',
            aspectRatio: extendPlan.aspectRatio,
            resolution: extendPlan.resolutionStr,
            durationSec: extendPlan.durationSec,
            sourceVideo: { type: 'video', uri: 'https://generativelanguage.googleapis.com/v1beta/files/f1' },
        });
        expect(extendPayload).toMatchObject({
            model: 'gemini-omni-1.2-flash',
            response_format: { type: 'video', resolution: '720p', duration: '10s' },
            generation_config: { video_config: { task: 'extend' } },
        });

        const upscalePlan = planGeminiOmniOfficialRequest({
            currentModel: GOOGLE_OMNI_12_FLASH_OFFICIAL_ID,
            baseUrl: 'https://generativelanguage.googleapis.com',
            durationNum: 8,
            resolution: '360p',
            imageCount: 0,
            settings: { geminiOmniFlashWorkflowMode: 'upscale' },
        })!;
        expect(upscalePlan.resolutionStr).toBe('1080p');

        // 5. Response extraction (inline base64, URI in steps, and pending status)
        expect(
            extractGeminiOmniOfficialVideoResult({
                id: 'inter_1',
                steps: [
                    {
                        type: 'model_output',
                        content: [{ type: 'video', data: 'bXA0', mime_type: 'video/mp4' }],
                    },
                ],
            }),
        ).toEqual({
            interactionId: 'inter_1',
            status: undefined,
            isPending: false,
            videoBase64: 'bXA0',
            mimeType: 'video/mp4',
        });

        expect(
            extractGeminiOmniOfficialVideoResult({
                id: 'inter_2',
                steps: [
                    {
                        type: 'model_output',
                        content: [{ type: 'video', uri: 'files/abc123' }],
                    },
                ],
            }),
        ).toEqual({
            interactionId: 'inter_2',
            status: undefined,
            isPending: false,
            videoUri: 'files/abc123',
            mimeType: 'video/mp4',
        });

        expect(
            extractGeminiOmniOfficialVideoResult({
                id: 'inter_3',
                status: 'in_progress',
            }),
        ).toEqual({
            interactionId: 'inter_3',
            status: 'in_progress',
            isPending: true,
        });
    });

    it('resolves MCP / Canvas Agent channel="Google" strictly to Google official models', () => {
        const visibleModels = [...GOOGLE_OFFICIAL_IMAGE_CONFIGS, ...GOOGLE_OFFICIAL_VIDEO_CONFIGS].map((cfg) => ({
            id: cfg.id,
            provider: cfg.provider,
            modelName: cfg.modelName,
            type: cfg.type,
            ...canvasAgentModelChannel(cfg),
        }));
        const state = { nodes: [], connections: [], visibleModels } as any;
        expect(
            resolveCanvasAgentModelSelection(
                'create_node',
                { channel: 'Google', model: 'gemini-nano-banana-3' },
                state,
            ),
        ).toMatchObject({ model: GOOGLE_NANO_BANANA_3_OFFICIAL_ID });
        expect(
            resolveCanvasAgentModelSelection(
                'create_node',
                { channel: 'Google', model: GOOGLE_VEO_31_FAST_OFFICIAL_ID },
                state,
            ),
        ).toMatchObject({ model: GOOGLE_VEO_31_FAST_OFFICIAL_ID });
        expect(
            resolveCanvasAgentModelSelection(
                'create_node',
                { channel: 'Google', model: GOOGLE_VEO_31_LITE_OFFICIAL_ID },
                state,
            ),
        ).toMatchObject({ model: GOOGLE_VEO_31_LITE_OFFICIAL_ID });
    });
});

import { describe, expect, it } from 'vitest';
import { DEFAULT_API_CONFIGS } from '../../config/api.constants';
import {
    MIMO_OFFICIAL_BASE_URL,
    MIMO_TOKEN_PLAN_BASE_URL,
    applyMimoOfficialChatMode,
    buildMimoOfficialSystemPrompt,
    formatMimoOfficialRequestError,
    isMimoOfficialMediaDownloadError,
    toMimoOfficialMediaPart,
    findSharedMimoOfficialToken,
    isMimoOfficialApiConfig,
    isMimoOfficialChatModel,
    isMimoOfficialUrl,
    mimoOfficialAuthHeaders,
    parseMimoOfficialUsage,
    parseMimoOfficialVideoSendMode,
    shouldShowMimoOfficialVideoSendMode,
    toMimoOfficialMessages,
} from '../mimoOfficial';
import { getChatModelLogoUrl } from '../chatModelLogo';
import { resolveOpenAiCompatChatCompletionsUrl, resolveOpenAiCompatModelsUrl } from '../deepseekOfficial';
import { shouldShowBrandModelLogo } from '../modelBrandLogoGate';
import { isThirdPartyGatewayApiConfig } from '../platformGroupTokens';

describe('mimoOfficial', () => {
    it('detects official hosts, token-plan hosts, and chat models', () => {
        expect(isMimoOfficialUrl(MIMO_OFFICIAL_BASE_URL)).toBe(true);
        expect(isMimoOfficialUrl(MIMO_TOKEN_PLAN_BASE_URL)).toBe(true);
        expect(isMimoOfficialUrl('https://api.xiaomimimo.com/v1/chat/completions')).toBe(true);
        expect(isMimoOfficialUrl('https://ai.comfly.org')).toBe(false);
        expect(isMimoOfficialUrl('https://api.xiaomimimo.com')).toBe(true);
        expect(parseMimoOfficialVideoSendMode('b64')).toBe('b64');
        expect(parseMimoOfficialVideoSendMode('url')).toBe('url');
        expect(shouldShowMimoOfficialVideoSendMode({
            modelId: 'mimo-v2.6-flash-official',
            hasVideo: true,
        })).toBe(true);
        expect(shouldShowMimoOfficialVideoSendMode({
            modelId: 'mimo-v2.6-flash-official',
            hasVideo: false,
        })).toBe(false);
        expect(isMimoOfficialChatModel('mimo-v2.6-pro-official')).toBe(true);
        expect(isMimoOfficialChatModel('mimo-v2.6-flash-official')).toBe(true);
        expect(isMimoOfficialChatModel('mimo-v2.6-pro')).toBe(false);
        expect(isMimoOfficialApiConfig({ id: 'mimo-v2.6-pro-official' })).toBe(true);
        expect(isMimoOfficialApiConfig({ url: MIMO_OFFICIAL_BASE_URL })).toBe(true);
        expect(isThirdPartyGatewayApiConfig(
            { id: 'mimo-v2.6-pro-official', url: MIMO_OFFICIAL_BASE_URL },
            'https://ai.comfly.org',
        )).toBe(false);
        expect(isThirdPartyGatewayApiConfig(
            { id: 'mimo-v2.6-flash-official', url: 'https://ai.comfly.org' },
            'https://ai.comfly.org',
        )).toBe(false);
    });

    it('keeps official /v1/chat/completions', () => {
        expect(resolveOpenAiCompatChatCompletionsUrl(MIMO_OFFICIAL_BASE_URL)).toBe(
            'https://api.xiaomimimo.com/v1/chat/completions',
        );
        expect(resolveOpenAiCompatChatCompletionsUrl('https://api.xiaomimimo.com')).toBe(
            'https://api.xiaomimimo.com/v1/chat/completions',
        );
        expect(resolveOpenAiCompatChatCompletionsUrl(MIMO_TOKEN_PLAN_BASE_URL)).toBe(
            'https://token-plan-cn.xiaomimimo.com/v1/chat/completions',
        );
        expect(resolveOpenAiCompatModelsUrl(MIMO_OFFICIAL_BASE_URL)).toBe(
            'https://api.xiaomimimo.com/v1/models',
        );
        expect(resolveOpenAiCompatModelsUrl('https://api.xiaomimimo.com')).toBe(
            'https://api.xiaomimimo.com/v1/models',
        );
        expect(resolveOpenAiCompatModelsUrl(MIMO_TOKEN_PLAN_BASE_URL)).toBe(
            'https://token-plan-cn.xiaomimimo.com/v1/models',
        );
    });

    it('registers both official chat models on the official channel', () => {
        const pro = DEFAULT_API_CONFIGS.find((c) => c.id === 'mimo-v2.6-pro-official');
        const flash = DEFAULT_API_CONFIGS.find((c) => c.id === 'mimo-v2.6-flash-official');
        expect(pro).toMatchObject({
            provider: 'MiMo V2.6 Pro 官',
            modelName: 'mimo-v2.6-pro',
            type: 'Chat',
            url: MIMO_OFFICIAL_BASE_URL,
        });
        expect(flash).toMatchObject({
            provider: 'MiMo V2.6 Flash 官',
            modelName: 'mimo-v2.6-flash',
            type: 'Chat',
            url: MIMO_OFFICIAL_BASE_URL,
        });
    });

    it('shows the Xiaomi logo for official MiMo chat models', () => {
        expect(getChatModelLogoUrl('mimo-v2.6-pro-official', true)).toContain('xiaomi');
        expect(getChatModelLogoUrl('mimo-v2.6-flash-official', false)).toContain('xiaomi');
        expect(shouldShowBrandModelLogo('mimo-v2.6-pro-official', { isHidden: false })).toBe(true);
    });

    it('shares a configured official key across sibling models', () => {
        expect(
            findSharedMimoOfficialToken('mimo-v2.6-flash-official', [
                { id: 'mimo-v2.6-pro-official', provider: 'MiMo V2.6 Pro 官', modelName: 'mimo-v2.6-pro', type: 'Chat', key: 'sk-mimo', url: MIMO_OFFICIAL_BASE_URL },
                { id: 'mimo-v2.6-flash-official', provider: 'MiMo V2.6 Flash 官', modelName: 'mimo-v2.6-flash', type: 'Chat', key: '', url: MIMO_OFFICIAL_BASE_URL },
            ]),
        ).toEqual({ key: 'sk-mimo', savedApiKeyId: undefined });
    });

    it('flattens text-only parts and drops empty messages', () => {
        expect(toMimoOfficialMessages([
            { role: 'system', content: [{ type: 'text', text: '你是MiMo' }] },
            { role: 'user', content: [{ type: 'text', text: '你好' }] },
            { role: 'assistant', content: '   ' },
            { role: 'user', content: '' },
        ])).toEqual([
            { role: 'system', content: '你是MiMo' },
            { role: 'user', content: '你好' },
        ]);
        expect(toMimoOfficialMessages([
            {
                role: 'user',
                content: [
                    { type: 'text', text: '看图' },
                    { type: 'image_url', image_url: { url: 'https://cdn.example/a.png' } },
                ],
            },
        ])).toEqual([
            {
                role: 'user',
                content: [
                    { type: 'text', text: '看图' },
                    { type: 'image_url', image_url: { url: 'https://cdn.example/a.png' } },
                ],
            },
        ]);
        expect(toMimoOfficialMessages([
            {
                role: 'assistant',
                content: '',
                tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'lookup', arguments: '{}' } }],
            },
            { role: 'tool', tool_call_id: 'call_1', content: '{"ok":true}' },
        ])).toEqual([
            {
                role: 'assistant',
                content: '',
                tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'lookup', arguments: '{}' } }],
            },
            { role: 'tool', tool_call_id: 'call_1', content: '{"ok":true}' },
        ]);
    });

    it('writes official thinking.type and keeps a cloned messages array', () => {
        const source = [
            { role: 'system', content: [{ type: 'text', text: '系统' }] },
            { role: 'user', content: [{ type: 'text', text: '问' }] },
        ];
        const on = applyMimoOfficialChatMode(
            { model: 'mimo-v2.6-pro', messages: source, stream: true, temperature: 0.7, max_tokens: 8000 },
            'high',
        );
        expect(on.thinking).toEqual({ type: 'enabled' });
        expect(on.max_completion_tokens).toBe(8000);
        expect(on.max_tokens).toBeUndefined();
        expect(on.temperature).toBeUndefined();
        expect(on.reasoning_effort).toBeUndefined();
        expect(on.stream_options).toEqual({ include_usage: true });
        expect(on.messages).toEqual([
            { role: 'system', content: '系统' },
            { role: 'user', content: '问' },
        ]);
        source.length = 0;
        expect((on.messages as unknown[]).length).toBe(2);

        const off = applyMimoOfficialChatMode(
            { model: 'mimo-v2.6-flash', messages: [{ role: 'user', content: 'hi' }], temperature: 0.2 },
            'none',
        );
        expect(off.thinking).toEqual({ type: 'disabled' });
        expect(off.temperature).toBe(0.2);
        expect(off.tools).toBeUndefined();

        const web = applyMimoOfficialChatMode(
            { model: 'mimo-v2.6-pro', messages: [{ role: 'user', content: '北京天气' }], stream: true },
            'xhigh',
        );
        expect(web.thinking).toEqual({ type: 'enabled' });
        expect(web.tools).toEqual([{ type: 'web_search', max_keyword: 3, force_search: true }]);
        expect(web.tool_choice).toBe('auto');
    });

    it('reads cached_tokens from official usage', () => {
        expect(parseMimoOfficialUsage({
            prompt_tokens: 1200,
            prompt_tokens_details: { cached_tokens: 800 },
        })).toEqual({
            promptTokens: 1200,
            cacheHitTokens: 800,
            cacheMissTokens: 400,
        });
        expect(parseMimoOfficialUsage(null)).toBeNull();
    });

    it('uses the official Chinese system prompt and dual auth headers', () => {
        const prompt = buildMimoOfficialSystemPrompt(new Date(2026, 8, 23));
        expect(prompt).toContain('你是MiMo（中文名称也是MiMo），是小米公司研发的AI智能助手。');
        expect(prompt).toContain('2026年9月23日');
        expect(mimoOfficialAuthHeaders('sk-test')).toEqual({
            Authorization: 'Bearer sk-test',
            'api-key': 'sk-test',
            'Content-Type': 'application/json',
        });
        expect(toMimoOfficialMediaPart('video', 'https://cdn.example/a.mp4')).toEqual({
            type: 'video_url',
            video_url: { url: 'https://cdn.example/a.mp4' },
            fps: 2,
            media_resolution: 'default',
        });
        expect(toMimoOfficialMessages([
            {
                role: 'user',
                content: [
                    { type: 'video_url', video_url: { url: 'https://cdn.example/a.mp4' }, fps: 2, media_resolution: 'default' },
                    { type: 'text', text: '分析视频' },
                ],
            },
        ])).toEqual([
            {
                role: 'user',
                content: [
                    { type: 'text', text: '分析视频' },
                    { type: 'video_url', video_url: { url: 'https://cdn.example/a.mp4' }, fps: 2, media_resolution: 'default' },
                ],
            },
        ]);
        expect(formatMimoOfficialRequestError(400, '{"error":{"code":"4000","message":"Param Incorrect","param":"invalid image format, only bmp/gif/png/jpeg/webp are supported"}}'))
            .toContain('invalid image format');
        expect(isMimoOfficialMediaDownloadError(400, '{"error":{"code":"4000","message":"Param Incorrect","param":"failed to download or process media content"}}'))
            .toBe(true);
        expect(formatMimoOfficialRequestError(400, '{"error":{"code":"4000","message":"Param Incorrect","param":"failed to download or process media content"}}'))
            .toContain('图床');
    });
});

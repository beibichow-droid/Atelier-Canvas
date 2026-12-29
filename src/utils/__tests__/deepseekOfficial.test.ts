import { describe, expect, it } from 'vitest';
import { DEFAULT_API_CONFIGS, DELETED_MODEL_IDS } from '../../config/api.constants';
import {
    applyDeepSeekOfficialChatMode,
    DEEPSEEK_OFFICIAL_BASE_URL,
    formatDeepSeekTokenCount,
    isDeepSeekChatModel,
    isDeepSeekOfficialChatModel,
    isDeepSeekOfficialUrl,
    parseDeepSeekOfficialUsage,
    resolveOpenAiCompatChatCompletionsUrl,
    resolveOpenAiCompatModelsUrl,
    resolveOpenAiCompatResponsesUrl,
} from '../deepseekOfficial';
import { getChatModelLogoUrl } from '../chatModelLogo';
import { resolveModelBrandLogoUrl } from '../resolveModelBrandLogo';
import { shouldShowBrandModelLogo } from '../modelBrandLogoGate';

describe('deepseekOfficial', () => {
    it('detects official host and chat models', () => {
        expect(isDeepSeekOfficialUrl('https://api.deepseek.com')).toBe(true);
        expect(isDeepSeekOfficialUrl('https://api.deepseek.com/v1')).toBe(true);
        expect(isDeepSeekOfficialUrl('https://ai.comfly.org')).toBe(false);
        expect(isDeepSeekChatModel('deepseek-v4-flash', 'deepseek-v4-flash')).toBe(true);
        expect(isDeepSeekOfficialChatModel('deepseek-v4-flash-official')).toBe(true);
        expect(isDeepSeekOfficialChatModel('deepseek-v4-flash')).toBe(false);
        expect(isDeepSeekChatModel('gpt-5.6-sol')).toBe(false);
    });

    it('shows the DeepSeek logo on official chat models', () => {
        const official = {
            id: 'deepseek-v4-flash-official',
            url: DEEPSEEK_OFFICIAL_BASE_URL,
        };
        expect(getChatModelLogoUrl('deepseek-v4-flash-official', true)).toContain('deepseek');
        expect(getChatModelLogoUrl('deepseek-v4-pro-official', false)).toContain('deepseek');
        expect(shouldShowBrandModelLogo('deepseek-v4-exp-official', {
            isHidden: false,
            config: official,
        })).toBe(true);
        expect(resolveModelBrandLogoUrl('deepseek-v4-flash-official', 'chat', true, {
            isHidden: false,
            config: official,
        })).toContain('deepseek');
    });

    it('keeps the stable Flash and Pro API names and declares official capabilities only on their channel', () => {
        const official = DEFAULT_API_CONFIGS.filter(c => c.id.startsWith('deepseek') && c.id.endsWith('-official'));
        const shared = { contextWindow: 1_000_000, maxOutputTokens: 393_216, tools: true, videos: false };
        expect(official).toMatchObject([
            { id: 'deepseek-v4-flash-official', provider: 'DeepSeek V4.1 Flash-1214 官', modelName: 'deepseek-flash',
                url: DEEPSEEK_OFFICIAL_BASE_URL, chatCapabilities: { ...shared, images: true } },
            { id: 'deepseek-v4-pro-official', provider: 'DeepSeek V4 Pro-0813 官', modelName: 'deepseek-v4-pro',
                url: DEEPSEEK_OFFICIAL_BASE_URL, chatCapabilities: { ...shared, images: false } },
        ]);
        expect(DEFAULT_API_CONFIGS.find(c => c.id === 'deepseek-v4-pro')!.chatCapabilities).toBeUndefined();
        const runware = DEFAULT_API_CONFIGS.find(c => c.id === 'runware:deepseek-v4-flash')!;
        expect(runware.chatCapabilities).not.toHaveProperty('maxOutputTokens');
        expect(runware.chatCapabilities).not.toHaveProperty('contextWindow');
        expect(DELETED_MODEL_IDS).toContain('deepseek-v4-exp-official');
    });

    it('uses official /chat/completions and /responses without a second /v1', () => {
        expect(resolveOpenAiCompatChatCompletionsUrl('https://api.deepseek.com')).toBe(
            'https://api.deepseek.com/chat/completions',
        );
        expect(resolveOpenAiCompatChatCompletionsUrl('https://api.deepseek.com/v1')).toBe(
            'https://api.deepseek.com/chat/completions',
        );
        expect(resolveOpenAiCompatResponsesUrl('https://api.deepseek.com')).toBe(
            'https://api.deepseek.com/responses',
        );
        expect(resolveOpenAiCompatChatCompletionsUrl('https://ai.comfly.org')).toBe(
            'https://ai.comfly.org/v1/chat/completions',
        );
        expect(resolveOpenAiCompatModelsUrl('https://api.deepseek.com')).toBe(
            'https://api.deepseek.com/models',
        );
        expect(resolveOpenAiCompatModelsUrl('https://ai.comfly.org')).toBe(
            'https://ai.comfly.org/v1/models',
        );
    });

    it('preserves the configured model name and writes official thinking mode', () => {
        const body = applyDeepSeekOfficialChatMode(
            { model: 'deepseek-v4-flash', messages: [] },
            'high',
        );
        expect(body).toEqual({
            model: 'deepseek-v4-flash',
            messages: [],
            thinking: { type: 'enabled' },
            reasoning_effort: 'high',
        });
        const off = applyDeepSeekOfficialChatMode({ model: 'deepseek-flash', reasoning_effort: 'high' }, 'none');
        expect(off.thinking).toEqual({ type: 'disabled' });
        expect(off.reasoning_effort).toBeUndefined();
        expect(applyDeepSeekOfficialChatMode({ model: 'deepseek-flash' }, 'ultra').reasoning_effort).toBe('max');
        expect(
            applyDeepSeekOfficialChatMode({ model: 'deepseek-flash', stream: true }, 'high').stream_options,
        ).toEqual({ include_usage: true });
    });

    it('parses official usage and formats token counts', () => {
        expect(parseDeepSeekOfficialUsage({
            prompt_tokens: 12800,
            prompt_cache_hit_tokens: 10000,
            prompt_cache_miss_tokens: 2800,
        })).toEqual({
            promptTokens: 12800,
            cacheHitTokens: 10000,
            cacheMissTokens: 2800,
        });
        expect(parseDeepSeekOfficialUsage(null)).toBeNull();
        expect(formatDeepSeekTokenCount(1_000_000)).toBe('1M');
        expect(formatDeepSeekTokenCount(12800)).toBe('12.8K');
        expect(formatDeepSeekTokenCount(80)).toBe('80');
    });
});

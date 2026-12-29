import { describe, expect, it } from 'vitest';
import { PROVIDER_PRESETS, PROVIDER_LOGOS, presetRestriction, providerFromPreset } from './providerCatalog';
import { createProviderModel, providerModelsUrl, validateProvider } from './providerConfig';
import { normalizeCustomModelBaseUrl } from '../../config/customModelTemplates';
import { resolveOpenAiCompatChatCompletionsUrl } from '../../utils/deepseekOfficial';

describe('服务商预设', () => {
    it('移除 Soullens 入口，原生预设创建对应协议而不是兼容协议', () => {
        expect(PROVIDER_PRESETS.some((p) => p.id === 'preset-soullens')).toBe(false);
        for (const [id, protocol] of [['preset-gemini', 'gemini'], ['preset-anthropic', 'anthropic'], ['preset-azure-openai', 'azure']]) {
            const preset = PROVIDER_PRESETS.find((p) => p.id === id)!;
            const provider = providerFromPreset(preset);
            expect(presetRestriction(preset)).toBeUndefined();
            expect(createProviderModel(provider, 'Chat', 'deployment').nativeChat?.protocol).toBe(protocol);
            expect(provider.website).toBe(preset.websites.official);
        }
    });
    it('全部预设具备本地图标，实例互相独立且不包含凭据', () => {
        expect(PROVIDER_PRESETS).toHaveLength(54);
        expect(new Set(PROVIDER_PRESETS.map((p) => p.id)).size).toBe(54);
        for (const preset of PROVIDER_PRESETS) {
            const a = providerFromPreset(preset), b = providerFromPreset(preset);
            expect(a.id).not.toBe(b.id); expect(a.key).toBe('');
            expect(PROVIDER_LOGOS[a.icon!], preset.name).toBeTruthy();
            expect(PROVIDER_LOGOS[a.icon!]).not.toMatch(/^https?:/);
        }
    });
    it('优先采用源码中的操作端点，画布请求不额外插入 v1', () => {
        for (const [id, expected] of [
            ['preset-openrouter', 'https://openrouter.ai/api/v1/chat/completions'],
            ['preset-zhipu', 'https://open.bigmodel.cn/api/paas/v4/chat/completions'],
            ['preset-ppio', 'https://api.ppinfra.com/v3/openai/chat/completions'],
            ['preset-dashscope', 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions'],
            ['preset-deepseek', 'https://api.deepseek.com/chat/completions'],
        ]) {
            const provider = providerFromPreset(PROVIDER_PRESETS.find((p) => p.id === id)!);
            const model = createProviderModel(provider, 'Chat', 'fixture-model');
            expect(model.chatProtocol).toBe('chat');
            expect(resolveOpenAiCompatChatCompletionsUrl(normalizeCustomModelBaseUrl(model, model.url))).toBe(expected);
            expect(providerModelsUrl(provider)).not.toContain('/v1/v1/');
        }
    });
    it('账号及专用协议预设不冒充已适配的兼容接口', () => {
        for (const id of ['preset-jimeng', 'preset-xyq']) {
            const preset = PROVIDER_PRESETS.find((p) => p.id === id)!;
            const provider = providerFromPreset(preset);
            expect(presetRestriction(preset)).toBeUndefined();
            expect(provider.kind).toBe('account');
            expect(provider.url).toBe('');
            expect(validateProvider(provider)).toBeNull();
            expect(() => createProviderModel(provider, 'Chat')).toThrow('账号服务');
        }
        expect(presetRestriction(PROVIDER_PRESETS.find((p) => p.id === 'preset-comfyui'))).toBeTruthy();
        expect(presetRestriction(PROVIDER_PRESETS.find((p) => p.id === 'preset-openai'))).toBeUndefined();
    });
});

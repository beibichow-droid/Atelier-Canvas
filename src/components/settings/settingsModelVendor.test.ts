import { expect, it } from 'vitest';
import { DEFAULT_API_CONFIGS } from '../../config/api.constants';
import { resolveChatModelChannel } from '../../utils/genModelChannel';
import { resolveSettingsModelVendor, sortModelsByVendor } from './settingsModelVendor';

const mixed = [
    ['deepseek-v4.1-flash', 'DeepSeek V4.1 Flash', 'deepseek/deepseek-v4.1-flash'],
    ['gpt-6.1-sol', 'GPT 6.1 Sol', 'gpt-6.1-sol'],
    ['claude-sonnet-5-5', 'Claude Sonnet 5.5', 'claude-sonnet-5-5'],
    ['grok-4.7', 'Grok 4.7', 'xai/grok-4.7'],
    ['glm-5.3-flash', 'GLM 5.3 Flash', 'z-ai/glm-5.3-flash'],
    ['mimo-v2.6-pro', 'MiMo V2.6 Pro', 'xiaomi/mimo-v2.6-pro'],
    ['deepseek-flash', 'DeepSeek Flash', 'deepseek/deepseek-flash'],
    ['gemini-3.8-flash', 'Gemini 3.8 Flash', 'google/gemini-3.8-flash'],
    ['deepseek-v4.1-flash-0910', 'DeepSeek V4.1 Flash 0910', 'deepseek/deepseek-v4.1-flash-0910'],
    ['gpt-6.1-terra', 'GPT 6.1 Terra', 'gpt-6.1-terra'],
    ['gemini-3.7-flash', 'Gemini 3.7 Flash', 'google/gemini-3.7-flash'],
    ['gemini-4-argon', 'Gemini 4 Argon', 'google/gemini-4-argon'],
    ['gpt-6-luna', 'GPT 6 Luna', 'gpt-6-luna'],
    ['gpt-5.4', 'GPT 5.4', 'openai/gpt-5.4'],
].map(([id, provider, modelName]) => ({ id, provider, modelName }));

it('groups mixed chat models by vendor, then by model name', () => {
    expect(sortModelsByVendor(mixed).map((model) => model.id)).toEqual([
        'gemini-3.7-flash',
        'gemini-3.8-flash',
        'gemini-4-argon',
        'gpt-5.4',
        'gpt-6-luna',
        'gpt-6.1-sol',
        'gpt-6.1-terra',
        'claude-sonnet-5-5',
        'deepseek-flash',
        'deepseek-v4.1-flash',
        'deepseek-v4.1-flash-0910',
        'grok-4.7',
        'glm-5.3-flash',
        'mimo-v2.6-pro',
    ]);
});

it('keeps each vendor in one contiguous block in the platform chat catalog', () => {
    const platform = DEFAULT_API_CONFIGS.filter((config) => config.type === 'Chat' && resolveChatModelChannel(config) === 'platform');
    const vendors = sortModelsByVendor(platform).map((config) => resolveSettingsModelVendor(config, 'Chat', true).id);
    const seen = new Set<string>();
    let previous = '';
    for (const vendor of vendors) {
        if (vendor === previous) continue;
        expect(seen.has(vendor)).toBe(false);
        seen.add(vendor);
        previous = vendor;
    }
    expect(vendors.filter((vendor) => vendor === 'gemini').length).toBeGreaterThan(1);
    expect(vendors.filter((vendor) => vendor === 'openai').length).toBeGreaterThan(1);
    expect(vendors.filter((vendor) => vendor === 'deepseek').length).toBeGreaterThan(1);
});

for (const type of ['Chat', 'Image', 'Video'] as const) it(`groups Runware ${type} models into contiguous vendor blocks`, () => {
    const models = DEFAULT_API_CONFIGS.filter(config => config.id.startsWith('runware:') && config.type === type);
    const vendors = sortModelsByVendor(models).map(config => resolveSettingsModelVendor(config, type, true).id);
    const blocks = vendors.filter((vendor, index) => index === 0 || vendor !== vendors[index - 1]);
    expect(new Set(blocks).size).toBe(blocks.length);
    expect(blocks[0]).toBe('gemini');
    if (type === 'Chat') expect(blocks).toEqual(['gemini', 'openai', 'claude', 'deepseek', 'moonshot', 'grok', 'minimax', 'zhipu', 'qwen']);
    expect(sortModelsByVendor(models).map(model => model.id).sort()).toEqual(models.map(model => model.id).sort());
});

it('classifies Runware Kling O1 and O3 under Kling', () => {
    for (const model of DEFAULT_API_CONFIGS.filter(config => /^runware:klingai-.*(?:o1|omni)/.test(config.id))) {
        expect(resolveSettingsModelVendor(model, model.type, true).id).toBe('kling');
    }
});

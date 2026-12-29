import { afterEach, expect, it, vi } from 'vitest';
import { DEFAULT_API_CONFIGS, getRatiosForModel, getResolutionsForModel } from '../../config/api.constants';
import {
    GPT_IMAGE_26_SOON_MODEL_ID,
    GPT_IMAGE_26_1K_SOON_MODEL_ID,
    GPT_IMAGE_26_1K_SOON_RATIOS,
    gptImage26SoonPollUrl,
    isGptImage26SoonModel,
    isGptImage26_1kSoonModel,
    isSoonGptImageModel,
    planGptImage26SoonRequest,
    resolveGptImage26SoonSize,
} from '../gptImage26Soon';
import { isSoonGatewayOnlyGenModel } from '../gptImage26SoonIds';
import { resolveGenQualityControls } from '../../components/nodes/genImageVideo/resolveGenQualityControls';
import { resolveChatAgentImagePolicyControls } from '../chatAgentGenPrefs';
import { shouldPreserveAnimatedImageDisplay } from '../animatedImageDisplay';

afterEach(() => vi.unstubAllGlobals());

function installStorage() {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (key: string) => data.get(key) ?? null,
        setItem: (key: string, value: string) => { data.set(key, value); },
        removeItem: (key: string) => { data.delete(key); },
    });
}

const base = { apiKey: 'sk-soon_fixture', prompt: ' 一只猫 ' };

it('registers the Soon model with ratio-only sizes and a fixed Soon URL', () => {
    const config = DEFAULT_API_CONFIGS.find(c => c.id === GPT_IMAGE_26_SOON_MODEL_ID);
    expect(config).toMatchObject({ modelName: 'gpt-image-2.6', type: 'Image', url: 'https://api.soonstudio.ai', followGlobalBaseUrl: false, resolutions: [] });
    expect(config?.ratios).toEqual(expect.arrayContaining(['Auto', '1:1', '16:9', '9:16', '3:1', '1:3']));
    expect(config?.provider).toBe('GPT Image 2.6');
    expect(isGptImage26SoonModel('gpt-image-2.6-flare')).toBe(false);
    expect(isSoonGatewayOnlyGenModel(GPT_IMAGE_26_SOON_MODEL_ID)).toBe(true);
    expect(isSoonGatewayOnlyGenModel('gpt-image-2.6-flare')).toBe(false);
});

it('sends the documented JSON body and Soon headers, without quality', () => {
    installStorage();
    const plan = planGptImage26SoonRequest({ ...base, ratio: '16:9', settings: {} });
    expect(plan.endpoint).toBe('https://api.soonstudio.ai/v1/images/generations');
    expect(plan.headers).toMatchObject({ Authorization: 'Bearer sk-soon_fixture', 'x-studio-request-model': 'gpt-image-2.6',
        'x-studio-channel-group': 'default' });
    expect(plan.payload).toEqual({ model: 'gpt-image-2.6', prompt: '一只猫', n: 1, size: '16:9', background: 'auto', output_format: 'png' });
});

it('maps Auto and WIDTHxHEIGHT sizes', () => {
    expect(resolveGptImage26SoonSize('Auto')).toBe('auto');
    expect(resolveGptImage26SoonSize('1536x1024')).toBe('1536x1024');
    expect(resolveGptImage26SoonSize('21:9')).toBe('21:9');
});

it('adds GIF frame fields only for gif and clamps them', () => {
    installStorage();
    const gif = planGptImage26SoonRequest({ ...base, settings: { ratio: 'Auto', gptImage26OutputFormat: 'gif', gptImageFrameCount: 99, gptImageFrameDurationMs: 5 } });
    expect(gif.payload).toMatchObject({ output_format: 'gif', size: 'auto', frame_count: 64, frame_duration_ms: 20 });
    const png = planGptImage26SoonRequest({ ...base, settings: { gptImage26OutputFormat: 'png', gptImageFrameCount: 9 } });
    expect(png.payload).not.toHaveProperty('frame_count');
    expect(planGptImage26SoonRequest({ ...base, settings: { gptImage26OutputFormat: 'svg' } }).payload.output_format).toBe('png');
});

it('forces PNG for transparent background', () => {
    installStorage();
    const plan = planGptImage26SoonRequest({ ...base, settings: { gptImageBackground: 'transparent', gptImage26OutputFormat: 'jpeg' } });
    expect(plan.payload).toMatchObject({ background: 'transparent', output_format: 'png' });
});

it('passes reference images, caps them at 9, and rejects masks', () => {
    installStorage();
    const images = ['https://example.com/a.png', 'data:image/png;base64,AA'];
    expect(planGptImage26SoonRequest({ ...base, images }).payload.images).toEqual(images);
    expect(() => planGptImage26SoonRequest({ ...base, images: Array(10).fill(images[0]) })).toThrow('9 张');
    expect(() => planGptImage26SoonRequest({ ...base, hasMask: true })).toThrow('蒙版');
});

it('polls /v1/images/tasks on the submit origin', () => {
    expect(gptImage26SoonPollUrl('t/1', 'https://api-hk.soonstudio.ai/v1/images/generations'))
        .toBe('https://api-hk.soonstudio.ai/v1/images/tasks/t%2F1');
});

it('hides the quality picker and keeps GIF results animated', () => {
    const quality = resolveGenQualityControls('gen-image', GPT_IMAGE_26_SOON_MODEL_ID, {});
    expect(quality.options ?? []).toHaveLength(0);
    expect(shouldPreserveAnimatedImageDisplay({ settings: { gptImage26OutputFormat: 'gif' } })).toBe(true);
});

it('registers Soon gpt-image-2.6-1k locked to 1K with documented ratios and fixed Soon URL', () => {
    const config = DEFAULT_API_CONFIGS.find(c => c.id === GPT_IMAGE_26_1K_SOON_MODEL_ID);
    expect(config).toMatchObject({
        provider: 'GPT Image 2.6 1K',
        modelName: 'gpt-image-2.6-1k',
        type: 'Image',
        url: 'https://api.soonstudio.ai',
        followGlobalBaseUrl: false,
        resolutions: [],
    });
    expect(config?.ratios).toEqual([...GPT_IMAGE_26_1K_SOON_RATIOS]);
    expect(getRatiosForModel(GPT_IMAGE_26_1K_SOON_MODEL_ID)).toEqual([...GPT_IMAGE_26_1K_SOON_RATIOS]);
    expect(getResolutionsForModel(GPT_IMAGE_26_1K_SOON_MODEL_ID)).toEqual([]);
    expect(isGptImage26_1kSoonModel(GPT_IMAGE_26_1K_SOON_MODEL_ID)).toBe(true);
    expect(isSoonGptImageModel(GPT_IMAGE_26_1K_SOON_MODEL_ID)).toBe(true);
    expect(isSoonGatewayOnlyGenModel(GPT_IMAGE_26_1K_SOON_MODEL_ID)).toBe(true);
});

it('plans Soon gpt-image-2.6-1k generations and edits requests per SoonStudio docs', () => {
    installStorage();
    const gen = planGptImage26SoonRequest({
        ...base,
        currentModel: GPT_IMAGE_26_1K_SOON_MODEL_ID,
        ratio: '16:9',
        settings: { gptImageQuality: 'low', gptImage26OutputFormat: 'webp', gptImageBackground: 'opaque' },
    });
    expect(gen.endpoint).toBe('https://api.soonstudio.ai/v1/images/generations');
    expect(gen.headers).toMatchObject({
        Authorization: 'Bearer sk-soon_fixture',
        'x-studio-request-model': 'gpt-image-2.6-1k',
        'x-studio-channel-group': 'default',
    });
    expect(gen.payload).toEqual({
        model: 'gpt-image-2.6-1k',
        prompt: '一只猫',
        n: 1,
        resolution: '1K',
        ratio: '16:9',
        quality: 'low',
        background: 'opaque',
        output_format: 'webp',
        response_format: 'url',
    });

    const fallback = planGptImage26SoonRequest({
        ...base,
        currentModel: GPT_IMAGE_26_1K_SOON_MODEL_ID,
        ratio: 'Auto',
        settings: { gptImageQuality: 'high', gptImage26OutputFormat: 'gif', gptImageBackground: 'transparent' },
    });
    expect(fallback.payload).toMatchObject({
        ratio: '1:1',
        quality: 'auto',
        background: 'transparent',
        output_format: 'png',
    });

    const refs = Array.from({ length: 16 }, (_, i) => `https://example.com/${i}.png`);
    const edit = planGptImage26SoonRequest({
        ...base,
        currentModel: GPT_IMAGE_26_1K_SOON_MODEL_ID,
        images: refs,
        settings: {},
    });
    expect(edit.endpoint).toBe('https://api.soonstudio.ai/v1/images/edits');
    expect(edit.payload.images).toEqual(refs);
    expect(gptImage26SoonPollUrl('t/1', 'https://api-hk.soonstudio.ai/v1/images/edits'))
        .toBe('https://api-hk.soonstudio.ai/v1/images/tasks/t%2F1');
    expect(() => planGptImage26SoonRequest({
        ...base,
        currentModel: GPT_IMAGE_26_1K_SOON_MODEL_ID,
        images: [...refs, 'https://example.com/16.png'],
    })).toThrow('16 张');
    expect(() => planGptImage26SoonRequest({
        ...base,
        currentModel: GPT_IMAGE_26_1K_SOON_MODEL_ID,
        hasMask: true,
    })).toThrow('蒙版');
});

it('exposes auto/low quality and Soon background controls for gpt-image-2.6-1k', () => {
    const quality = resolveGenQualityControls('gen-image', GPT_IMAGE_26_1K_SOON_MODEL_ID, {});
    expect(quality.options).toEqual([{ value: 'auto', label: '自动' }, { value: 'low', label: '低' }]);
    expect(quality.selected).toBe('auto');
    expect(resolveGenQualityControls('gen-image', GPT_IMAGE_26_1K_SOON_MODEL_ID, { gptImageQuality: 'low' }).selected).toBe('low');
    expect(resolveGenQualityControls('gen-image', GPT_IMAGE_26_1K_SOON_MODEL_ID, { gptImageQuality: 'high' }).selected).toBe('auto');
    const policy = resolveChatAgentImagePolicyControls(GPT_IMAGE_26_1K_SOON_MODEL_ID);
    expect(policy.background?.options.map(o => o.value)).toEqual(['auto', 'opaque', 'transparent']);
});

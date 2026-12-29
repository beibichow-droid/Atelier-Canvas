import { afterEach, expect, it } from 'vitest';
import { parseModelList } from './modelDiscovery';
import { createProvider } from './providerConfig';
import { createDiscoveredModel } from './discoveredModelConfig';
import { DEFAULT_API_CONFIGS, getResolutionsForModel, getDurationsForModel } from '../../config/api.constants';
import { resolveModelTemplateId, suggestCanvasUiTemplate, syncCustomModelTemplates, validateCustomModel } from '../../config/customModelTemplates';
import { isGptImage2OfficialSizeUiModel, isGptImage2ApiModel } from '../../utils/gptImage2OfficialSize';
import { buildCustomMediaRequest } from '../../hooks/useGeneration/customMediaRequest';
import { normalizeGenProviderModelSelection } from '../../components/nodes/genImageVideo/normalizeGenProviderModelSelection';
import { resolveGenQualityControls } from '../../components/nodes/genImageVideo/resolveGenQualityControls';

const provider = { ...createProvider(), url: 'https://vendor.test/v1', key: 'fixture-provider' };
const row = () => ({ id: 'vendor/gpt-image-2.5-flare-fast', endpoint: '/v1/image/generations', type: 'image',
    input_schema: { type: 'object', properties: {
        model: { type: 'string' }, prompt: { type: 'string' }, image: { type: 'array', items: { type: 'string' } },
        resolution: { type: 'string', enum: ['1K', '2K'] }, quality: { type: 'string', enum: ['low', 'high'] },
        size: { type: 'string' }, input: { type: 'object', properties: { aspect_ratio: { type: 'string', enum: ['16:9', '9:16'] } } },
        vendor_style: { type: 'string', default: 'cinema' }, watermark: { type: 'boolean', default: false },
    } }, result_paths: ['data.images.*.url'] });
afterEach(() => syncCustomModelTemplates([]));

it('Responses 生图标记不会被静默套用 Images 模板；对话仍沿用 Responses', () => {
    for (const patch of [{ api_format: 'responses' }, { supported_endpoints: ['/v1/responses'] }]) {
        const row = parseModelList({ data: [{ id: 'gpt-image-2', ...patch }] })[0];
        const image = createDiscoveredModel(provider, row, 'Image');
        expect(image.templateId).toBeUndefined();
        expect(image.customProtocol?.path).toBe('');
        expect(image.discoveredMetadata?.note).toContain('Responses');
        expect(validateCustomModel(image)).not.toBeNull();
        expect(createDiscoveredModel(provider, row, 'Chat').chatProtocol).toBe('responses');
    }
});

it('目录 Schema、枚举、固定参数和路径进入模型；GPT UI 不改变供应商字段与实际模型 ID', async () => {
    const discovered = parseModelList({ data: [row()] })[0];
    const config = createDiscoveredModel(provider, discovered, 'Image');
    expect(config.canvasUiTemplateId).toBe('gpt-image-2.5-flare');
    expect(config.templateId).toBeUndefined();
    expect(config.customProtocol?.path).toBe('/v1/image/generations');
    expect(config.customProtocol?.body).toMatchObject({ image: '$images', watermark: false, vendor_style: 'cinema' });
    expect(config.qualities).toEqual(['low', 'high']);
    expect(validateCustomModel(config)).toBeNull();
    syncCustomModelTemplates([config]);
    expect(isGptImage2OfficialSizeUiModel(config.id)).toBe(true);
    expect(isGptImage2ApiModel(config.id)).toBe(false);
    expect(resolveModelTemplateId(config, config.id)).toBe(config.id);
    expect(getResolutionsForModel(config.id)).toEqual(['1K', '2K']);
    expect(resolveGenQualityControls('gen-image', config.id).options?.map((v) => v.value)).toEqual(['low', 'high']);
    const settings: Record<string, unknown> = { ratio: '1:1' };
    normalizeGenProviderModelSelection(settings, 'gen-image', config.id, undefined);
    expect(settings.gptImage2AspectRatio).toBe('16:9');
    expect(settings.gptImage2Resolution).toBe('1k');
    const request = await buildCustomMediaRequest({ protocol: config.customProtocol!, baseUrl: config.url,
        modelName: config.modelName, prompt: 'test', ratio: '16:9', resolution: '2k',
        canvasUiTemplateId: config.canvasUiTemplateId, settings: { gptImage2AspectRatio: '16:9', gptImage2Resolution: '2k' },
        quality: 'high', refImages: ['https://assets.test/one.png', 'https://assets.test/two.png'],
    }, { getBlob: async () => { throw Error('Unexpected read'); }, toDataUrl: async () => '', toRemoteUrl: async (url) => url });
    expect(request.endpoint).toBe('https://vendor.test/v1/image/generations');
    expect(request.payload).toMatchObject({ model: row().id, image: ['https://assets.test/one.png', 'https://assets.test/two.png'], resolution: '2K', quality: 'high', vendor_style: 'cinema', watermark: false, input: { aspect_ratio: '16:9' } });
    expect((request.payload as Record<string, unknown>).size).not.toBe('1024x1024');
});

it('相近名称只推荐 UI；未声明协议不改成 GPT 请求，重名映射不随意选择', () => {
    expect(suggestCanvasUiTemplate('openai/gpt-image-2.5-flare-v3', 'Image', DEFAULT_API_CONFIGS)).toBe('openrouter:openai/gpt-image-2.5-flare');
    expect(suggestCanvasUiTemplate('gpt-image-20', 'Image', DEFAULT_API_CONFIGS)).not.toBe('gpt-image-2');
    const model = createDiscoveredModel(provider, parseModelList({ data: ['openai/gpt-image-2.5-flare-v3'] })[0], 'Image');
    expect(model.customProtocol).toBeDefined();
    expect(model.templateId).toBeUndefined();
    expect(model.modelName).toBe('openai/gpt-image-2.5-flare-v3');
    const template = DEFAULT_API_CONFIGS.find(item => item.id === 'openrouter:openai/gpt-image-2.5-flare')!;
    expect(suggestCanvasUiTemplate('openai/gpt-image-2.5-flare-v3', 'Image', [template, { ...template, id: 'another-channel' }])).toBeUndefined();
});

it('手动视频 UI 映射只提供时长和分辨率，HTTP 提交路径不变', () => {
    const model = createDiscoveredModel(provider, { id: 'my-video', name: 'My video' }, 'Video');
    model.canvasUiTemplateId = 'sora-2-pro'; model.resolutions = undefined; model.durations = undefined;
    syncCustomModelTemplates([model]);
    expect(getDurationsForModel(model.id)).toEqual(getDurationsForModel('sora-2-pro'));
    expect(getResolutionsForModel(model.id)).toEqual(getResolutionsForModel('sora-2-pro'));
    expect(model.customProtocol?.path).toBe('/v1/videos');
});

it('目录视频时长保留自适应枚举，保存并发参时维持服务商的类型', async () => {
    for (const [type, durations] of [['string', ['auto', '1', '2.5', '20']], ['number', [-1, 0, 1, 20]]] as const) {
        const discovered = parseModelList({ data: [{ id: 'custom-durations', type: 'video', endpoint: '/videos',
            input_schema: { type: 'object', properties: { duration: { type, enum: durations } } }, result_paths: ['data.url'] }] })[0];
        const model = createDiscoveredModel(provider, discovered, 'Video');
        expect(validateCustomModel(model)).toBeNull();
        expect(model.durations).toEqual(type === 'string' ? ['auto', '1s', '2.5s', '20s'] : ['-1', '0', '1s', '20s']);
        for (const [index, duration] of model.durations!.entries()) {
            const request = await buildCustomMediaRequest({ protocol: model.customProtocol!, baseUrl: model.url, modelName: model.modelName,
                prompt: '', ratio: '16:9', resolution: '720p', duration, refImages: [] },
                { getBlob: async () => new Blob(), toDataUrl: async () => '', toRemoteUrl: async url => url });
            expect(request.payload).toEqual({ duration: durations[index] });
        }
    }
});

it('目录协议属于模型；同一服务商的 Chat 和 Responses 分别保存', () => {
    const models = parseModelList({ data: [{ id: 'a', api_format: 'responses' }, { id: 'b', supported_endpoints: ['/v1/chat/completions'] }] });
    expect(createDiscoveredModel(provider, models[0], 'Chat').chatProtocol).toBe('responses');
    expect(createDiscoveredModel(provider, models[1], 'Chat').chatProtocol).toBe('chat');
});

it('缺少路径须补充；外部地址和不能解析的 Schema 不会默默套用内置请求', () => {
    for (const patch of [{ endpoint: undefined }, { endpoint: 'https://other.test/generate' }, { request_format: 'xml' }, { input_schema: { $ref: 'https://other.test/schema' } }]) {
        const model = createDiscoveredModel(provider, parseModelList({ data: [{ ...row(), ...patch }] })[0], 'Image');
        expect(model.discoveredMetadata?.note).toBeTruthy();
        expect(validateCustomModel(model)).not.toBeNull();
        expect(model.templateId).toBeUndefined();
    }
});

it('无元数据目录照常使用；多种协议标记保持服务商选择，必填未知字段提示补充', () => {
    expect(parseModelList({ data: ['my-model'] })[0].metadata).toBeUndefined();
    const model = createDiscoveredModel(provider, parseModelList({ data: [{ id: 'a', supported_endpoint_types: ['openai', 'openai-response'] }] })[0], 'Chat');
    expect(model.chatProtocol).toBe('chat');
    const required = { ...row(), input_schema: { required: ['extra'], properties: { extra: { type: 'string' } } } };
    expect(parseModelList({ data: [required] })[0].metadata?.note).toContain('extra');
    expect(parseModelList({ data: [required] })[0].metadata?.request?.body).toEqual({ extra: '' });
});

it('目录中的 cURL 只解析参数，同源可导入，示例密钥不覆盖服务商，跨域须确认', () => {
    const example = { id: 'custom-image', request_example: 'curl https://vendor.test/v1/special -H "Authorization: Bearer EXAMPLE_ONLY" -d \'{"model":"ignored","prompt":"test","quality":"low"}\'' };
    const discovered = parseModelList({ data: [example] })[0];
    const model = createDiscoveredModel(provider, discovered, 'Image');
    expect(model.key).toBe('fixture-provider');
    expect(model.modelName).toBe('custom-image');
    expect(model.customProtocol?.path).toBe('/v1/special');
    expect(model.customProtocol?.body.quality).toBe('low');
    expect(JSON.stringify(model)).not.toContain('EXAMPLE_ONLY');
    const crossOrigin = createDiscoveredModel({ ...provider, url: 'https://different.test' }, discovered, 'Image');
    expect(crossOrigin.customProtocol?.path).toBe('');
    expect(validateCustomModel(crossOrigin)).not.toBeNull();
});

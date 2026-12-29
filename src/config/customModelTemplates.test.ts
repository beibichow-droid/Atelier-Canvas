import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_API_CONFIGS, getDurationsForModel, getRatiosForModel, getResolutionsForModel } from './api.constants';
import { copyModelTemplate, normalizeCustomModelBaseUrl, resolveCustomChatProtocol, resolveModelTemplateId, syncCustomModelTemplates, validateCustomModel } from './customModelTemplates';
import { buildSoraGatewayVideoPayload, planSoraGatewayRequest } from '../hooks/useGeneration/soraGatewayRequestAdapter';
import { createCustomMediaProtocol } from './customMediaProtocol';

const copy = (id: string) => copyModelTemplate(DEFAULT_API_CONFIGS.find((c) => c.id === id)!, `custom-test-${id}`);
afterEach(() => syncCustomModelTemplates([]));

describe('自定义模型模板', () => {
    it('绘图兼容模板保存分辨率选项，恢复后供画布读取', () => {
        for (const id of ['gpt-image-2', 'gpt-image-2.5-flare', 'gpt-image-2.6-sunburst']) {
            const config = JSON.parse(JSON.stringify({ ...copy(id), resolutions: ['auto', '2K', '4K', 'custom'] }));
            expect(validateCustomModel(config)).toBeNull();
            syncCustomModelTemplates([config]);
            expect(getResolutionsForModel(config.id)).toEqual(config.resolutions);
            expect(validateCustomModel({ ...config, resolutions: ['8K'] })).not.toBeNull();
        }
        expect(validateCustomModel({ ...copy('gpt-image-1.5'), resolutions: ['4K'] })).not.toBeNull();
    });
    it('各类模型允许 ID 内的空格，仍拒绝空值、换行、制表符和空字符', () => {
        const configs = [copy('gemini-3.1-pro'), copy('gpt-image-1.5'), copy('sora-2'),
            { ...copy('gpt-image-1.5'), templateId: undefined, customProtocol: createCustomMediaProtocol() }];
        for (const config of configs) {
            for (const modelName of ['Nano Banana 2', 'Nano  Banana  2']) {
                expect(validateCustomModel({ ...config, modelName })).toBeNull();
            }
            for (const modelName of ['', '   ', 'Nano\nBanana 2', 'Nano\rBanana 2', 'Nano\tBanana 2', 'Nano\0Banana 2']) {
                expect(validateCustomModel({ ...config, modelName })).not.toBeNull();
            }
        }
    });
    it('对话模型保存各自协议，不串用全局协议或其他模型的设置', () => {
        const chat = copy('gemini-3.1-pro');
        const responses = { ...chat, id: 'custom-responses', chatProtocol: 'responses' as const };
        expect(validateCustomModel(chat)).toBeNull();
        expect(validateCustomModel(responses)).toBeNull();
        expect(resolveCustomChatProtocol(chat, 'responses')).toBe('chat');
        expect(resolveCustomChatProtocol(responses, 'chat')).toBe('responses');
        expect(copyModelTemplate(responses, 'custom-copy').chatProtocol).toBe('responses');
        expect(resolveCustomChatProtocol({ ...chat, chatProtocol: undefined }, 'responses')).toBe('responses');
        expect(resolveCustomChatProtocol({ ...chat, isCustom: false }, 'responses')).toBe('responses');
        expect(normalizeCustomModelBaseUrl(responses, 'https://example.test/proxy/v1/')).toBe('https://example.test/proxy');
        expect(validateCustomModel({ ...copy('gpt-image-1.5'), chatProtocol: 'responses' })).not.toBeNull();
    });
    it('复制独立身份，不复制模板密钥或共享数组', () => {
        const source = { ...DEFAULT_API_CONFIGS.find((c) => c.id === 'sora-2')!, key: 'fixture-secret', savedApiKeyId: 'fixture-key' };
        const custom = copyModelTemplate(source, 'custom-a');
        expect(custom.key).toBe(''); expect(custom.savedApiKeyId).toBeUndefined();
        expect(custom.followGlobalBaseUrl).toBe(false);
        expect(custom.durations).not.toBe(source.durations);
        expect(validateCustomModel(custom)).toBeNull();
    });
    it('wire model 名字不改变图片模板协议，旧模型不受影响', () => {
        const custom = { ...copy('gpt-image-1.5'), modelName: 'fal/new-model', provider: 'My images' };
        expect(resolveModelTemplateId(custom, custom.id)).toBe('gpt-image-1.5');
        expect(resolveModelTemplateId(undefined, 'old-id')).toBe('old-id');
        expect(() => copy('sora-2-fal')).toThrow();
    });
    it('节点能力读取独立配置，删除后清除注册', () => {
        const custom = { ...copy('sora-2-pro'), durations: ['7s', '11s'], resolutions: ['1080P'] };
        syncCustomModelTemplates([custom]);
        expect(getDurationsForModel(custom.id)).toEqual(['7s', '11s']);
        expect(getResolutionsForModel(custom.id)).toEqual(['1080P']);
        expect(getRatiosForModel(custom.id)).toEqual(getRatiosForModel('sora-2-pro'));
        syncCustomModelTemplates([]);
        expect(getDurationsForModel(custom.id)).not.toEqual(['7s', '11s']);
    });
    it('通用视频接口保存映射的自适应、逐秒选项及服务商原始时长取值', () => {
        const config = { ...copy('sora-2'), templateId: undefined,
            customProtocol: { ...createCustomMediaProtocol(), base64Paths: [] } };
        const durations = ['自适应', ...Array.from({ length: 20 }, (_, i) => `${i + 1}s`), '1', '2.5', 'auto', '-1', '0'];
        const restored = JSON.parse(JSON.stringify({ ...config, durations }));
        expect(validateCustomModel(restored)).toBeNull();
        syncCustomModelTemplates([restored]);
        expect(getDurationsForModel(config.id)).toEqual(durations);
        for (const duration of ['', '   ', '5s\n', 'auto\0', 5, null]) {
            expect(validateCustomModel({ ...config, durations: [duration] as string[] })).not.toBeNull();
        }
    });
    it('拒绝非法地址、换行 Key、不支持的能力和类别', () => {
        const config = copy('sora-2');
        for (const patch of [{ url: 'javascript:alert(1)' }, { url: 'https://u:p@example.test' }, { url: 'https://example.test?key=secret' }, { key: 'abc\r\nInjected: x' }, { durations: ['0s'] }, { resolutions: ['4K'] }, { type: 'Image' as const }]) {
            expect(validateCustomModel({ ...config, ...patch })).not.toBeNull();
        }
    });
    it('规范化自定义 Base URL，保持内置模型原有地址', () => {
        expect(normalizeCustomModelBaseUrl(copy('gpt-image-1.5'), 'https://example.test/proxy/v1/')).toBe('https://example.test/proxy');
        expect(normalizeCustomModelBaseUrl(copy('sora-2'), 'https://example.test/v2')).toBe('https://example.test');
        expect(normalizeCustomModelBaseUrl(copy('sora-2'), 'https://api.openai.com')).toBe('https://api.openai.com/v1');
        expect(normalizeCustomModelBaseUrl(undefined, 'https://example.test/v1')).toBe('https://example.test/v1');
    });
    it('Sora 模板向独立地址发送用户 model、时长、参考图和高清参数', () => {
        const custom = { ...copy('sora-2-pro'), modelName: 'my-video-v3', url: 'https://example.test/proxy' };
        const plan = planSoraGatewayRequest({ currentModel: resolveModelTemplateId(custom, custom.id), baseUrl: custom.url, modelName: custom.modelName, ratio: '9:16', durationNum: 7, isHd: true })!;
        expect(plan.endpoint).toBe('https://example.test/proxy/v2/videos/generations');
        expect(buildSoraGatewayVideoPayload({ model: plan.model, prompt: 'test', aspectRatio: plan.aspectRatio, duration: plan.duration, enableHd: plan.enableHd, images: ['https://example.test/ref.png'] })).toEqual({ model: 'my-video-v3', prompt: 'test', aspect_ratio: '9:16', duration: '7', hd: true, images: ['https://example.test/ref.png'] });
    });
});

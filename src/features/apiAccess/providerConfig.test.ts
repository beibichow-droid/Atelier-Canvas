import { describe, expect, it, vi } from 'vitest';
import { API_PROVIDERS_STORAGE_KEY, applyProvider, createProvider, createProviderModel, migrateCustomProviders, normalizeProvider, normalizeProviderBaseUrl, providerModelsUrl, readStoredProvider, validateProvider } from './providerConfig';
import { parseModelList } from './modelDiscovery';
import { adaptLegacyProviderModel, resolveModelTemplateId, syncCustomModelTemplates, validateCustomModel } from '../../config/customModelTemplates';
import { isGptImage2OfficialSizeUiModel, getGptImageFamilyQualityOptions } from '../../utils/gptImage2OfficialSize';
import { buildOpenAiImageRequest } from '../../hooks/useGeneration/openAiImageRequestAdapter';

const provider = () => ({ ...createProvider(), name: 'Test service', url: 'https://example.test/proxy/v1', key: 'fixture' });
describe('API 接入配置与模型目录', () => {
    it('粘贴完整端点与省略协议的地址能整理基础路径，并沿用到画布模型', () => {
        for (const endpoint of ['chat/completions', 'responses', 'images/generations', 'images/edits', 'models']) {
            const p = normalizeProvider({ ...provider(), url: `https://example.test/proxy/v1/${endpoint}/` });
            expect(p.url).toBe('https://example.test/proxy/v1');
            expect(providerModelsUrl(p)).toBe('https://example.test/proxy/v1/models');
            expect(createProviderModel(p, 'Image', 'gpt-image-2').url).toBe(p.url);
        }
        expect(normalizeProviderBaseUrl('api.example.test:8443/gateway')).toBe('https://api.example.test:8443/gateway');
        expect(normalizeProviderBaseUrl('localhost:1234/v1')).toBe('http://localhost:1234/v1');
        expect(normalizeProviderBaseUrl('https://example.test/gateway/custom/generate')).toBe('https://example.test/gateway/custom/generate');
        for (const url of ['https://user:key@example.test', 'https://example.test/v1?key=secret', 'https://example.test/#secret', 'file:///tmp', 'https://example.test/a b']) expect(() => normalizeProviderBaseUrl(url)).toThrow();
    });
    it('服务商 GPT 2.5 自动继承尺寸和画质，并向该服务商发送参考图和实际模型 ID', async () => {
        const model = createProviderModel(provider(), 'Image', 'gpt-image-2.5-flare');
        expect(model.templateId).toBe('gpt-image-2.5-flare');
        expect(model.customProtocol).toBeUndefined();
        expect(validateCustomModel(model)).toBeNull();
        syncCustomModelTemplates([model]);
        try {
            expect(isGptImage2OfficialSizeUiModel(model.id)).toBe(true);
            expect(getGptImageFamilyQualityOptions(model.id)).toContain('xhigh');
            const templateId = resolveModelTemplateId(model, model.id);
            const request = await buildOpenAiImageRequest({ currentModel: templateId,
                config: { ...model, id: templateId }, baseUrl: 'https://example.test/proxy',
                prompt: '三视图', ratio: '16:9', resolution: '2k',
                settings: { useAsyncMode: false, gptImage2Resolution: '2k', gptImageQuality: 'xhigh' },
                refImages: ['https://assets.test/ref.png'], hasReferenceImage: true,
                canComflyOssUrlJsonGenerations: true, comflyOssRefUrls: ['https://assets.test/ref.png'], shopComflyNoRemoteImageUrl: false,
            }, { getBlob: async () => { throw Error('Unexpected download'); }, prepareReference: async () => { throw Error('Unexpected download'); }, processImage: async () => { throw Error('Unexpected download'); } });
            expect(request.endpoint).toBe('https://example.test/proxy/v1/images/generations');
            expect(request.payload).toMatchObject({ model: 'gpt-image-2.5-flare', quality: 'xhigh', image: 'https://assets.test/ref.png' });
            expect((request.payload as Record<string, unknown>).size).not.toBe('auto');
        } finally { syncCustomModelTemplates([]); }
    });
    it('修复旧导入的默认 GPT HTTP，保留身份、凭据；显式 HTTP 和改过的请求不覆盖', () => {
        const http = createProviderModel(provider(), 'Image', 'gpt-image-2.5-flare', 'http');
        const old = { ...http, autoMatchTemplate: undefined };
        const fixed = adaptLegacyProviderModel(old);
        expect(fixed).toMatchObject({ id: old.id, modelName: old.modelName, key: old.key, url: old.url, apiProviderId: old.apiProviderId, templateId: 'gpt-image-2.5-flare' });
        expect(fixed.customProtocol).toBeUndefined();
        expect(adaptLegacyProviderModel(fixed)).toBe(fixed);
        expect(adaptLegacyProviderModel(http)).toBe(http);
        const edited = { ...old, customProtocol: { ...old.customProtocol!, path: '/v1/image/generations' } };
        expect(adaptLegacyProviderModel(edited)).toBe(edited);
        expect(createProviderModel(provider(), 'Video', 'sora-2-pro').templateId).toBe('sora-2-pro');
    });
    it('reads the live provider key from storage for inherited custom models', () => {
        const store = new Map<string, string>();
        const fake = {
            getItem: (key: string) => store.get(key) ?? null,
            setItem: (key: string, value: string) => { store.set(key, String(value)); },
            removeItem: (key: string) => { store.delete(key); },
        };
        vi.stubGlobal('localStorage', fake);
        const p = { ...provider(), id: 'provider-soom', url: 'https://api.soomstudio.ai', key: 'soom-live' };
        fake.setItem(API_PROVIDERS_STORAGE_KEY, JSON.stringify([p]));
        try {
            expect(readStoredProvider('provider-soom')?.key).toBe('soom-live');
            expect(readStoredProvider('missing')).toBeUndefined();
        } finally {
            vi.unstubAllGlobals();
        }
    });
    it('新模型复用画布协议模板并绑定服务商，不复制内置密钥', () => {
        const p = provider();
        for (const type of ['Chat', 'Image', 'Video'] as const) {
            const model = createProviderModel(p, type, 'my-model');
            expect(model.type).toBe(type); expect(model.url).toBe(p.url); expect(model.key).toBe('fixture');
            expect(model.apiProviderId).toBe(p.id); expect(model.followGlobalBaseUrl).toBe(false);
            expect(validateCustomModel(model)).toBeNull();
        }
        expect(createProviderModel({ ...p, kind: 'responses' }, 'Chat').chatProtocol).toBe('responses');
        expect(createProviderModel(p, 'Image', 'image', 'http').customProtocol).toBeDefined();
        expect(createProviderModel(p, 'Image', 'image', 'http').url).toBe('https://example.test/proxy');
        expect(createProviderModel(p, 'Video', 'video', 'http').customProtocol?.base64Paths).toEqual([]);
    });
    it('旧模型迁移保留 ID、数据与凭据，只给相同连接归组，重复迁移无变化', () => {
        const p = provider(), a = createProviderModel(p, 'Chat', 'a'), b = createProviderModel(p, 'Image', 'b');
        delete a.apiProviderId; delete b.apiProviderId;
        const c = { ...a, id: 'different-key', key: 'other' };
        const result = migrateCustomProviders([a, b, c], [], (() => { let n = 0; return () => `p${++n}`; })());
        expect(result.providers).toHaveLength(2); expect(result.configs[0].apiProviderId).toBe(result.configs[1].apiProviderId);
        expect(result.configs.map((m) => m.id)).toEqual([a.id, b.id, c.id]);
        expect(result.configs[0]).toMatchObject({ key: a.key, url: a.url, modelName: 'a', inheritProviderConnection: false });
        expect(migrateCustomProviders(result.configs, result.providers).changed).toBe(false);
    });
    it('服务商更新只覆盖继承连接，不改变模型协议和独立端点', () => {
        const p = provider(), model = createProviderModel(p, 'Chat', 'a');
        const next = { ...p, url: 'https://new.test', key: 'new', kind: 'responses' as const };
        expect(applyProvider(model, next)).toMatchObject({ url: next.url, key: 'new', chatProtocol: 'chat' });
        expect(applyProvider({ ...model, inheritProviderConnection: false }, next)).toMatchObject({ url: model.url, key: model.key });
    });
    it('停用及重启保留各模型自己的启用状态，重复停用不覆盖快照', () => {
        const p = provider();
        for (const enabled of [true, false]) {
            const original = { ...createProviderModel(p, 'Chat'), enabled };
            const paused = applyProvider(applyProvider(original, { ...p, enabled: false }), { ...p, enabled: false });
            expect(paused.enabled).toBe(false); expect(paused.providerPausedEnabled).toBe(enabled);
            const resumed = applyProvider(paused, p); expect(resumed.enabled).toBe(enabled); expect(resumed.providerPausedEnabled).toBeUndefined();
        }
    });
    it('模型目录 URL 保留网关路径，避免重复 v1 或把密钥发往路径中的另一个域名', () => {
        expect(providerModelsUrl(provider())).toBe('https://example.test/proxy/v1/models');
        expect(providerModelsUrl({ ...provider(), modelsPath: '/catalog/models?page=1' })).toBe('https://example.test/proxy/v1/catalog/models?page=1');
        for (const patch of [{ url: 'file:///a' }, { url: 'https://user:pass@example.test' }, { modelsPath: '//other.test/models' }, { modelsPath: 'https://other.test' }, { modelsPath: '/a/../models' }]) expect(validateProvider({ ...provider(), ...patch })).not.toBeNull();
    });
    it('归一化模型目录并去重，空目录有效，错误结构不会假报连接成功', () => {
        expect(parseModelList({ data: [{ id: 'a' }, { id: 'a' }, { id: 'b', display_name: 'B' }] })).toEqual([{ id: 'a', name: 'a', kind: 'Unknown', group: '其他' }, { id: 'b', name: 'B', kind: 'Unknown', group: '其他' }]);
        expect(parseModelList({ models: [{ name: 'model-c', displayName: 'C' }] })).toEqual([{ id: 'model-c', name: 'C', kind: 'Unknown', group: '其他' }]);
        expect(parseModelList({ data: { items: ['d'] } })).toEqual([{ id: 'd', name: 'd', kind: 'Unknown', group: '其他' }]);
        expect(parseModelList({ data: [] })).toEqual([]);
        expect(() => parseModelList({ error: 'bad' })).toThrow();
        expect(() => parseModelList({ data: [{ displayName: 'no id' }] })).toThrow();
    });
});

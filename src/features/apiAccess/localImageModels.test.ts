import { afterEach, expect, it, vi } from 'vitest';
import { createLocalImageModel, createProvider, LOCAL_IMAGE_MODELS } from './providerConfig';
import { buildCustomMediaRequest } from '../../hooks/useGeneration/customMediaRequest';
import { syncCustomModelTemplates, validateCustomModel } from '../../config/customModelTemplates';
import { buildEditImageConfigList, buildExpandToolImageConfigList } from '../../utils/paintToolModelIds';
import { validateLocalImageReferences } from '../../utils/localGenerationOptions';
import { normalizeCustomMediaResponse } from '../../config/customMediaProtocol';

afterEach(() => syncCustomModelTemplates([]));
const provider = { ...createProvider(), kind: 'local-comfyui' as const, url: 'http://127.0.0.1' };

it('三套模型沿用本地绘画请求和回图协议，十张参考图顺序、蒙版与 seed 保留', async () => {
    const models = Object.keys(LOCAL_IMAGE_MODELS).map((id) => createLocalImageModel(provider, id as keyof typeof LOCAL_IMAGE_MODELS));
    syncCustomModelTemplates(models);
    const remote = vi.fn();
    for (const model of models) {
        expect(validateCustomModel(model)).toBeNull();
        const refs = model.localComfy?.model === 'moss-image' ? [] : Array.from({ length: 10 }, (_, i) => `reference-${i}`);
        const request = await buildCustomMediaRequest({ protocol: model.customProtocol!, baseUrl: model.url, modelName: model.modelName,
            prompt: '改变杯子的颜色', ratio: '9:16', resolution: '2K', seed: 0, refImages: refs, mask: refs.length ? 'mask' : undefined },
        { getBlob: async (url) => new Blob([url]), toDataUrl: async (blob) => `data:image/png;base64,${await blob.text()}`, toRemoteUrl: remote });
        expect(request.payload).toMatchObject({ prompt: '改变杯子的颜色', ratio: '9:16', resolution: '2K', seed: 0 });
        if (refs.length) expect(request.payload).toMatchObject({ images: refs.map((ref) => `data:image/png;base64,${ref}`), mask: 'data:image/png;base64,mask' });
        expect(normalizeCustomMediaResponse({ data: [{ url: 'data:image/png;base64,cGl4ZWxz' }] }, model.customProtocol!)).toMatchObject({ status: 'SUCCESS' });
    }
    expect(remote).not.toHaveBeenCalled();
    for (const list of [buildEditImageConfigList(models, false), buildExpandToolImageConfigList(models, false)]) {
        expect(list.map((c) => c.id)).toContain(models[0].id);
        expect(list.map((c) => c.id)).toContain(models[1].id);
        expect(list.map((c) => c.id)).not.toContain(models[2].id);
    }
});

it('拒绝超量参考图和 MOSS 编辑输入，保留 Flux 限制', () => {
    expect(() => validateLocalImageReferences('qwen-image-2.1', 10, true)).not.toThrow();
    expect(() => validateLocalImageReferences('qwen-image-2.1-turbo', 11)).toThrow('10');
    expect(() => validateLocalImageReferences('flux', 3)).toThrow('2');
    expect(() => validateLocalImageReferences('moss-image', 1)).toThrow('仅支持文生图');
    expect(() => validateLocalImageReferences('moss-image', 0, true)).toThrow('仅支持文生图');
});

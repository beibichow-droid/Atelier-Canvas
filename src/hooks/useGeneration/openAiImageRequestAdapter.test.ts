import { createServer, type Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { buildOpenAiImageRequest, pickOpenAiImageSourceImages, type OpenAiImageRequestInput } from './openAiImageRequestAdapter';
import { makeImageSquare } from '../../utils/markerMask';
import { makeMaskSquareLikeImage } from '../../services/generation/imageRequestAssets';
import { fetchWithTauriProxy } from '../../utils/tauriProxy';
import { buildCanvasAgentSettings } from '../../app/canvasAgent/canvasAgentSettings';
import { normalizeB64JsonFieldToDataUrl } from '../../utils/helpers';
import { createProviderModel } from '../../features/apiAccess/providerConfig';
import { normalizeCustomModelBaseUrl, resolveModelTemplateId } from '../../config/customModelTemplates';

vi.mock('./helpers', () => ({ blobToDataURL: async (blob: Blob) => `data:${blob.type};base64,${Buffer.from(await blob.arrayBuffer()).toString('base64')}` }));
vi.mock('../../utils/markerMask', () => ({ makeImageSquare: vi.fn(async (blob: Blob) => blob),
    base64ToBlob: vi.fn((value: string, type: string) => new Blob([value], { type })) }));
vi.mock('../../services/generation/imageRequestAssets', async importOriginal => ({
    ...await importOriginal<typeof import('../../services/generation/imageRequestAssets')>(),
    getBlobDimensions: async () => ({ w: 8, h: 4 }), makeMaskSquareLikeImage: vi.fn(async (blob: Blob) => blob),
}));
const blob = (text: string, type = 'image/png') => new Blob([text], { type });
function setup(patch: Partial<OpenAiImageRequestInput> = {}) {
    const input: OpenAiImageRequestInput = { currentModel: 'gpt-image-1', baseUrl: 'https://model.invalid', prompt: ' 中文提示词 ',
        ratio: '16:9', resolution: '1K', refImages: [], hasReferenceImage: false,
        canComflyOssUrlJsonGenerations: false, comflyOssRefUrls: [], shopComflyNoRemoteImageUrl: false, ...patch };
    const assets = { prepareReference: vi.fn(async (url: string) => blob(url)),
        processImage: vi.fn(async (url: string) => blob(`fallback:${url}`)), getBlob: vi.fn(async (url: string) => blob(url)) };
    return { input, assets, build: () => buildOpenAiImageRequest(input, assets) };
}

describe('official GPT Image 2.6', () => {
    const official = { currentModel: 'gpt-image-2.6-sunburst-official', config: { modelName: 'gpt-image-2.6-sunburst' }, baseUrl: 'https://api.openai.com' };
    it('sends official GIF controls for generations and reference edits, with a 16-frame limit', async () => {
        for (const hasReferenceImage of [false, true]) {
            const result = await setup({ ...official, hasReferenceImage, refImages: hasReferenceImage ? ['reference'] : [],
                settings: { gptImage26OutputFormat: 'gif', gptImageFrameCount: 64, gptImageFrameDurationMs: 500, gptImage26Complexity: 'medium' } }).build();
            const body = result.payload instanceof FormData ? Object.fromEntries(result.payload.entries()) : result.payload;
            expect(result.endpoint).toBe(`https://api.openai.com/v1/images/${hasReferenceImage ? 'edits' : 'generations'}`);
            expect(body).toMatchObject({ output_format: 'gif', complexity: 'medium' });
            expect(Number(body.frame_count)).toBe(16);
            expect(Number(body.frame_duration_ms)).toBe(500);
            expect(body).not.toHaveProperty('response_format');
        }
    });
    it('supports SVG generation and rejects unsupported edits and transparency before sending', async () => {
        const result = await setup({ ...official, settings: { gptImage26OutputFormat: 'svg' } }).build();
        expect(result.payload).toMatchObject({ output_format: 'svg', n: 1 });
        expect(result.payload).not.toHaveProperty('frame_count');
        await expect(setup({ ...official, settings: { gptImage26OutputFormat: 'svg' }, hasReferenceImage: true, refImages: ['ref'] }).build()).rejects.toThrow('仅支持文生图');
        await expect(setup({ ...official, settings: { gptImage26OutputFormat: 'gif' }, hasReferenceImage: true, refImages: ['ref'], markerMasks: [{ mask: 'fixture', width: 8, height: 4 }] }).build()).rejects.toThrow('不支持蒙版');
        await expect(setup({ ...official, settings: { gptImage26OutputFormat: 'gif', gptImageBackground: 'transparent' } }).build()).rejects.toThrow('透明背景请使用 PNG');
    });
});

describe('custom image template', () => {
    it('uses the configured wire ID without inferring another protocol from its name', async () => {
        const result = await setup({ currentModel: 'gpt-image-1.5', config: { id: 'gpt-image-1.5', modelName: 'gpt-image-2-custom-alias', isCustom: true }, settings: { useAsyncMode: false } }).build();
        expect(result.endpoint).toBe('https://model.invalid/v1/images/generations');
        expect(result.payload).toMatchObject({ model: 'gpt-image-2-custom-alias', size: '1792x1024', quality: 'standard' });
    });
    it('passes a custom wire ID and reference image to multipart edits', async () => {
        const result = await setup({ currentModel: 'gpt-image-1.5', config: { id: 'gpt-image-1.5', modelName: 'my-image-v3', isCustom: true }, settings: { useAsyncMode: false }, hasReferenceImage: true, refImages: ['https://ref.invalid/a.png'] }).build();
        expect(result.endpoint).toBe('https://model.invalid/v1/images/edits');
        expect(result.useMultipart).toBe(true);
        expect((result.payload as FormData).get('model')).toBe('my-image-v3');
        expect([...((result.payload as FormData).values())].some((v) => v instanceof Blob)).toBe(true);
    });
});
const gpt2 = (patch: Partial<OpenAiImageRequestInput> = {}) => setup({ currentModel: 'gpt-image-2', ...patch });
let server: Server | undefined;
beforeEach(() => { vi.clearAllMocks(); });
afterEach(async () => { if (server) { server.closeAllConnections(); await new Promise<void>(resolve => server!.close(() => resolve())); server = undefined; } });

describe('OpenAI 官方自定义图像请求', () => {
    it.each(['gpt-image-1', 'gpt-image-1-mini', 'gpt-image-1.5', 'gpt-image-2', 'gpt-image-2-2026-04-21',
        'gpt-image-2.5-flare-2026-09-08', 'chatgpt-image-latest'])('%s 使用官方参数，模型 ID 保持原样', async modelName => {
        const f = setup({ currentModel: 'gpt-image-2', baseUrl: 'https://api.openai.com/v1/',
            config: { id: 'gpt-image-2', modelName, isCustom: true },
            settings: { useAsyncMode: true, gptImage2Resolution: 'auto', gptImageQuality: 'hd' } });
        const result = await f.build();
        expect(result).toEqual({ endpoint: 'https://api.openai.com/v1/images/generations', useMultipart: false,
            payload: { model: modelName, prompt: ' 中文提示词 ', n: 1, size: modelName.startsWith('gpt-image-2') ? 'auto' : '1536x1024',
                quality: 'auto', background: 'auto', output_format: 'png', moderation: 'auto' } });
        expect(f.assets.prepareReference).not.toHaveBeenCalled();
    });
    it('官方多图和蒙版走 edits 文件上传，保留原图顺序、MIME 和尺寸', async () => {
        const f = gpt2({ baseUrl: 'https://api.openai.com', hasReferenceImage: true, refImages: ['first', 'second'],
            canComflyOssUrlJsonGenerations: true, comflyOssRefUrls: ['https://oss.invalid/first', 'https://oss.invalid/second'],
            settings: { useAsyncMode: true, gptImageQuality: 'medium' }, markerMasks: [{ mask: 'mask', width: 8, height: 4 }] });
        f.assets.prepareReference.mockImplementation(async url => blob(url, url === 'first' ? 'image/jpeg' : 'image/webp'));
        const result = await f.build(), form = result.payload as FormData;
        expect(result.endpoint).toBe('https://api.openai.com/v1/images/edits');
        expect(result.useMultipart).toBe(true); expect(form.has('response_format')).toBe(false);
        expect(form.get('quality')).toBe('medium'); expect(form.get('n')).toBe('1');
        expect(await Promise.all(form.getAll('image[]').map(async part => [(part as File).name, (part as File).type, await (part as Blob).text()])))
            .toEqual([['input_0.jpg', 'image/jpeg', 'first'], ['input_1.webp', 'image/webp', 'second']]);
        expect(await (form.get('mask') as Blob).text()).toBe('mask');
        expect(makeImageSquare).not.toHaveBeenCalled(); expect(makeMaskSquareLikeImage).not.toHaveBeenCalled();
    });
    it.each(['gpt-image-2', 'gpt-image-2.5-sunburst-2026-09-08'])('官方 %s 保留尺寸和支持的画质，透明底使用原提示词', async modelName => {
        const result = await gpt2({ baseUrl: 'https://api.openai.com/v1', config: { modelName, isCustom: true },
            settings: { gptImage2Resolution: 'custom', gptImage2CustomSize: '1536x1024', gptImageQuality: 'max',
                gptImageBackground: 'transparent', gptImageOutputFormat: 'jpeg', platformGroup: 'default' } }).build();
        expect(result.payload).toMatchObject({ model: modelName, prompt: ' 中文提示词 ', size: '1536x1024',
            quality: modelName.includes('2.5') ? 'max' : 'auto', background: 'transparent', output_format: 'png' });
        expect(result.payload).not.toHaveProperty('response_format');
    });
    it('官方编辑拒绝空文件、缺少原图或只有蒙版', async () => {
        const f = gpt2({ baseUrl: 'https://api.openai.com', hasReferenceImage: true, refImages: ['a'] });
        f.assets.prepareReference.mockResolvedValue(blob(''));
        await expect(f.build()).rejects.toThrow('第 1 张参考图为空');
        await expect(gpt2({ baseUrl: 'https://api.openai.com', hasReferenceImage: true }).build()).rejects.toThrow('参考图未装入');
        await expect(gpt2({ baseUrl: 'https://api.openai.com', markerMasks: [{ mask: 'mask', width: 8, height: 4 }] }).build()).rejects.toThrow('蒙版编辑需要参考图');
    });
    it('第三方相似域名保留网关协议，官方 Base64 结果可供现有回写流程读取', async () => {
        const result = await gpt2({ baseUrl: 'https://api.openai.com.proxy.invalid' }).build();
        expect(result.endpoint).toContain('?async=true'); expect(result.payload).toHaveProperty('response_format', 'url');
        for (const [encoded, mime] of [['iVBORw0KGgo=', 'png'], ['/9j/fixture', 'jpeg'], ['UklGRfixture', 'webp']]) {
            const response = { data: [{ b64_json: encoded }] };
            expect(normalizeB64JsonFieldToDataUrl(response.data[0].b64_json)).toBe(`data:image/${mime};base64,${encoded}`);
        }
    });
    it.each([false, true])('服务商配置到真实 HTTP 序列化兼容官方文生图/编辑 %s', async multipart => {
        const config = createProviderModel({ id: 'official-fixture', name: 'OpenAI', kind: 'openai', url: 'https://api.openai.com/v1',
            key: 'fixture-token', enabled: true, modelsPath: '/v1/models' }, 'Image', 'gpt-image-2');
        let recorded: { path?: string; auth?: string; type?: string; body?: any } = {};
        const responseBody = { output_format: 'png', data: [{ b64_json: 'iVBORw0KGgo=' }] };
        server = createServer(async (req, res) => {
            const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(chunk);
            const type = req.headers['content-type'] || '';
            const response = new Response(Buffer.concat(chunks), { headers: { 'Content-Type': type } });
            recorded = { path: req.url, auth: req.headers.authorization, type,
                body: multipart ? await response.formData() : await response.json() };
            res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(responseBody));
        });
        await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', resolve));
        const address = server.address(); if (!address || typeof address === 'string') throw new Error('无测试端口');
        const result = await setup({ currentModel: resolveModelTemplateId(config, config.id), config,
            baseUrl: normalizeCustomModelBaseUrl(config, config.url), hasReferenceImage: multipart, refImages: multipart ? ['first', 'second'] : [] }).build();
        expect(result.endpoint).toBe(`https://api.openai.com/v1/images/${multipart ? 'edits' : 'generations'}`);
        // 仅将构造后的官方请求发往本地 fixture，不调用收费 API。
        const response = await fetchWithTauriProxy(result.endpoint.replace('https://api.openai.com', `http://127.0.0.1:${address.port}`), {
            method: 'POST', headers: { Authorization: `Bearer ${config.key}`, ...(multipart ? {} : { 'Content-Type': 'application/json' }) },
            body: result.payload instanceof FormData ? result.payload : JSON.stringify(result.payload) });
        expect(await response.json()).toEqual(responseBody); expect(recorded.auth).toBe('Bearer fixture-token');
        expect(recorded.path).toBe(`/v1/images/${multipart ? 'edits' : 'generations'}`);
        if (multipart) {
            expect(recorded.type).toContain('multipart/form-data; boundary='); expect(recorded.body.has('response_format')).toBe(false);
            expect(recorded.body.get('model')).toBe(config.modelName);
            expect(await Promise.all(recorded.body.getAll('image[]').map((part: Blob) => part.text()))).toEqual(['first', 'second']);
        } else { expect(recorded.body.model).toBe(config.modelName); expect(recorded.body).not.toHaveProperty('response_format'); }
    });
});

describe('Soon GPT Image 2.5 专用协议', () => {
    beforeEach(() => {
        const store = new Map([['qiaodoumayi_platform_group_tokens', JSON.stringify([
            { group: 'default', key: 'sk-soon-default-abcdefghijklmnop', name: 'default', updatedAt: 1 },
            { group: 'image2-4k', key: 'sk-soon-image2-abcdefghijklmnop', name: 'image2-4k', updatedAt: 1 },
        ])]]);
        vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null });
    });
    afterEach(() => { vi.unstubAllGlobals(); });

    it('复现截图请求：Soon Flare 必须使用同步 JSON、API 域名和分组/模型头', async () => {
        const result = await setup({ currentModel: 'gpt-image-2.5-flare', baseUrl: 'https://soonstudio.ai', ratio: '4:3', resolution: '2K',
            settings: { useAsyncMode: true, platformGroup: 'default', gptImage2Resolution: '2k', gptImageQuality: 'high' } }).build();
        expect(result).toMatchObject({ endpoint: 'https://api.soonstudio.ai/v1/images/generations', useMultipart: false,
            headers: { 'x-studio-channel-group': 'default', 'x-studio-request-model': 'gpt-image-2.5-flare' },
            payload: { model: 'gpt-image-2.5-flare', size: '2304x1728', quality: 'high', n: 1 },
        });
        expect(result.payload).not.toHaveProperty('response_format');
        expect(result.payload).not.toHaveProperty('image');
        expect(result.payload).not.toHaveProperty('image_size');
    });

    it.each(['api.soonstudio.ai', 'api-hk.soonstudio.ai', 'api-us.soonstudio.ai'])('Sunburst 保留用户选择的 API 线路 %s', async host => {
        const result = await setup({ currentModel: 'gpt-image-2.5-sunburst', baseUrl: `https://${host}/v1`,
            settings: { useAsyncMode: true, platformGroup: 'image2-4k', gptImageQuality: 'max' } }).build();
        expect(result).toMatchObject({ endpoint: `https://${host}/v1/images/generations`,
            headers: { 'x-studio-channel-group': 'image2-4k', 'x-studio-request-model': 'gpt-image-2.5-sunburst' },
            payload: { model: 'gpt-image-2.5-sunburst', quality: 'max' },
        });
    });

    it('参考图走同步 edits 原图文件，不复用 generations JSON/OSS URL', async () => {
        const fixture = setup({ currentModel: 'gpt-image-2.5-flare', baseUrl: 'https://soonstudio.ai',
            hasReferenceImage: true, refImages: ['first', 'second'], canComflyOssUrlJsonGenerations: true,
            comflyOssRefUrls: ['https://oss.invalid/first', 'https://oss.invalid/second'], settings: { useAsyncMode: true, platformGroup: 'default' } });
        fixture.assets.prepareReference.mockImplementation(async url => blob(url, url === 'first' ? 'image/jpeg' : 'image/png'));
        const result = await fixture.build();
        expect(result.endpoint).toBe('https://api.soonstudio.ai/v1/images/edits');
        expect(result.useMultipart).toBe(true);
        const images = (result.payload as FormData).getAll('image[]') as Blob[];
        expect(await Promise.all(images.map(part => part.text()))).toEqual(['first', 'second']);
        expect(images.map(part => part.type)).toEqual(['image/jpeg', 'image/png']);
        expect((result.payload as FormData).has('response_format')).toBe(false);
    });

    it('模型 Key 使用已知密钥对应的 Soon 分组，而非自动填 default', async () => {
        const result = await setup({ currentModel: 'gpt-image-2.5-flare', baseUrl: 'https://soonstudio.ai',
            apiKey: 'sk-soon-image2-abcdefghijklmnop', settings: { platformGroup: '__model_key__' } }).build();
        expect(result).toMatchObject({ headers: { 'x-studio-channel-group': 'image2-4k' } });
    });

    it('相似域名及其他平台保留原有异步网关格式', async () => {
        for (const baseUrl of ['https://soonstudio.ai.attacker.invalid', 'https://ai.comfly.org', 'https://ai.t8star.org']) {
            const result = await setup({ currentModel: 'gpt-image-2.5-flare', baseUrl, settings: { useAsyncMode: true } }).build();
            expect(result.endpoint).toBe(`${baseUrl}/v1/images/generations?async=true`);
            expect(result).not.toHaveProperty('headers');
        }
    });
});

describe('OpenAI 风格图像请求兼容', () => {
    it('sends the MCP-requested ratio instead of the previous GPT Image 2.5 aspect', async () => {
        const previous = { model: 'gpt-image-2.5-flare', ratio: '1536x1152', resolution: '2K',
            gptImage2AspectRatio: '4:3', gptImage2Resolution: '2k', gptImageQuality: 'max' };
        const settings = { ...previous, ...buildCanvasAgentSettings({ ratio: '16:9' }, previous) };
        const result = await setup({ currentModel: previous.model, settings, ratio: settings.ratio, resolution: settings.resolution }).build();
        expect(result.payload).toMatchObject({ model: previous.model, size: '2560x1440', quality: 'max' });
    });
    it.each([true, false])('旧图像模型 JSON 保留字段与同步异步选择 %s', async useAsyncMode => {
        const f = setup({ settings: { useAsyncMode, gptImageQuality: 'hd' } });
        const request = await f.build();
        expect(request).toEqual({ endpoint: `https://model.invalid/v1/images/generations${useAsyncMode ? '?async=true' : ''}`,
            useMultipart: false, payload: { model: 'gpt-image-1', prompt: ' 中文提示词 ', n: 1, size: '1792x1024', quality: 'hd', response_format: 'url' } });
        expect(f.assets.prepareReference).not.toHaveBeenCalled();
    });
    it('GPT Image 2 默认 JSON 保留 size、PNG、审核字段，不额外添加 n', async () => {
        const result = await gpt2({ settings: { gptImage2Resolution: 'auto' } }).build();
        expect(result.payload).toEqual({ model: 'gpt-image-2', prompt: '中文提示词', response_format: 'url', size: 'auto',
            quality: 'high', output_format: 'png', moderation: 'auto', background: 'auto' });
    });
    it.each(['gpt-image-2.5-sunburst', 'gpt-image-2.5-flare', 'gpt-image-2.6-sunburst', 'gpt-image-2.6-flare'] as const)('%s 发送第三方 model 名，默认 quality=auto', async model => {
        const result = await setup({ currentModel: model, settings: { gptImage2Resolution: 'auto' } }).build();
        expect(result.endpoint).toBe('https://model.invalid/v1/images/generations?async=true');
        expect(result.payload).toMatchObject({ model, prompt: '中文提示词', size: 'auto', quality: 'auto' });
        expect((result.payload as Record<string, unknown>).quality).toBe('auto');
    });
    it('GPT 2.6 SVG 走异步 generations，n=1，不带 response_format / background', async () => {
        const result = await setup({ currentModel: 'gpt-image-2.6-flare',
            settings: { gptImage2Resolution: 'auto', gptImage26OutputFormat: 'svg' } }).build();
        expect(result.endpoint).toBe('https://model.invalid/v1/images/generations?async=true');
        expect(result.payload).toEqual({ model: 'gpt-image-2.6-flare', prompt: '中文提示词', n: 1, size: 'auto',
            quality: 'auto', output_format: 'svg', moderation: 'auto' });
    });
    it('GPT 2.6 GIF 带 frame_count / frame_duration_ms 并按官方范围取整', async () => {
        const result = await setup({ currentModel: 'gpt-image-2.6-sunburst',
            settings: { gptImage2Resolution: 'auto', gptImage26OutputFormat: 'gif', gptImageFrameCount: 99, gptImageFrameDurationMs: 123 } }).build();
        expect(result.payload).toMatchObject({ model: 'gpt-image-2.6-sunburst', output_format: 'gif', n: 1,
            frame_count: 64, frame_duration_ms: 120 });
    });
    it('GPT 2.6 GIF 默认 9 帧 × 200ms', async () => {
        const result = await setup({ currentModel: 'gpt-image-2.6-flare',
            settings: { gptImage2Resolution: 'auto', gptImage26OutputFormat: 'gif' } }).build();
        expect(result.payload).toMatchObject({ frame_count: 9, frame_duration_ms: 200 });
    });
    it('GPT 2.6 PNG 图生走 edits multipart，不走 generations', async () => {
        const result = await setup({ currentModel: 'gpt-image-2.6-flare', refImages: ['ref.png'], hasReferenceImage: true,
            canComflyOssUrlJsonGenerations: true, comflyOssRefUrls: ['https://oss.invalid/ref.png'],
            settings: { gptImage2Resolution: 'auto' } }).build();
        expect(result.endpoint).toBe('https://model.invalid/v1/images/edits?async=true');
        expect(result.useMultipart).toBe(true);
        const form = result.payload as FormData;
        expect(form.get('model')).toBe('gpt-image-2.6-flare');
        expect(form.getAll('image')).toHaveLength(1);
    });
    it('GPT 2.5 图生仍走 generations JSON image 字段', async () => {
        const result = await setup({ currentModel: 'gpt-image-2.5-flare', refImages: ['ref.png'], hasReferenceImage: true,
            canComflyOssUrlJsonGenerations: true, comflyOssRefUrls: ['https://oss.invalid/ref.png'],
            settings: { gptImage2Resolution: 'auto' } }).build();
        expect(result.endpoint).toBe('https://model.invalid/v1/images/generations?async=true');
        expect(result.payload).toMatchObject({ image: 'https://oss.invalid/ref.png' });
    });
    it('GPT 2.6 GIF 图生走 generations JSON image 字段，不走 edits', async () => {
        const result = await setup({ currentModel: 'gpt-image-2.6-flare', refImages: ['ref.png'], hasReferenceImage: true,
            canComflyOssUrlJsonGenerations: true, comflyOssRefUrls: ['https://oss.invalid/ref.png'],
            settings: { gptImage2Resolution: 'auto', gptImage26OutputFormat: 'gif' } }).build();
        expect(result.endpoint).toBe('https://model.invalid/v1/images/generations?async=true');
        expect(result.useMultipart).toBe(false);
        expect(result.payload).toMatchObject({ output_format: 'gif', frame_count: 9, frame_duration_ms: 200,
            image: 'https://oss.invalid/ref.png' });
    });
    it('GPT 2.6 SVG 有参考图时生成前报错，不发请求', async () => {
        await expect(setup({ currentModel: 'gpt-image-2.6-flare', refImages: ['ref.png'], hasReferenceImage: true,
            settings: { gptImage26OutputFormat: 'svg' } }).build()).rejects.toThrow('仅支持文生图');
    });
    it('GPT 2.6 GIF 有蒙版时报错', async () => {
        await expect(setup({ currentModel: 'gpt-image-2.6-flare', refImages: ['ref.png'], hasReferenceImage: true,
            markerMasks: [{ mask: 'm', width: 8, height: 4 }],
            settings: { gptImage26OutputFormat: 'gif' } }).build()).rejects.toThrow('不支持蒙版');
    });
    it('GPT 2.5 忽略 2.6 输出格式设置', async () => {
        const result = await setup({ currentModel: 'gpt-image-2.5-flare',
            settings: { gptImage2Resolution: 'auto', gptImage26OutputFormat: 'svg' } }).build();
        expect(result.payload).toMatchObject({ output_format: 'png' });
    });
    it('SVG 的 b64_json 识别为 image/svg+xml', () => {
        const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64');
        const xml = Buffer.from('<?xml version="1.0"?><svg/>').toString('base64');
        expect(normalizeB64JsonFieldToDataUrl(svg)).toBe(`data:image/svg+xml;base64,${svg}`);
        expect(normalizeB64JsonFieldToDataUrl(xml)).toBe(`data:image/svg+xml;base64,${xml}`);
    });
    it('GPT 2.5 自定义 size 与 max 画质按官方参数透传', async () => {
        const result = await setup({
            currentModel: 'gpt-image-2.5-sunburst',
            settings: { gptImage2Resolution: 'custom', gptImage2CustomSize: '1024x1536', gptImageQuality: 'max' },
        }).build();
        expect(result.payload).toMatchObject({
            model: 'gpt-image-2.5-sunburst',
            size: '1024x1536',
            quality: 'max',
        });
    });
    it('官方透明底强制同步并省略网关专属字段', async () => {
        const result = await gpt2({ settings: { gptImage2Resolution: 'auto', gptImageBackground: 'transparent', platformGroup: 'origin' } }).build();
        expect(result.endpoint).toBe('https://model.invalid/v1/images/generations');
        expect(result.payload).toEqual({ model: 'gpt-image-2', prompt: '中文提示词', background: 'transparent', output_format: 'png', size: 'auto', quality: 'high' });
    });
    it('本地透明底仍发送抠图提示词、PNG，不发送 background', async () => {
        const result = await gpt2({ settings: { gptImageBackground: 'transparent', platformGroup: 'default' } }).build();
        expect(result.endpoint).toContain('?async=true');
        expect(result.payload).toMatchObject({ output_format: 'png', response_format: 'url' });
        expect(result.payload).not.toHaveProperty('background');
        expect(String((result.payload as Record<string, unknown>).prompt)).toContain('中文提示词');
        expect(String((result.payload as Record<string, unknown>).prompt)).not.toBe('中文提示词');
    });
    it.each(['2k', '4k'])('All 分档 %s 保留 aspect_ratio，省略 size', async resolution => {
        const result = await gpt2({ currentModel: 'gpt-image-2-all', settings: { gptImage2Resolution: resolution, gptImage2AspectRatio: '16:9' } }).build();
        expect(result.payload).toMatchObject({ aspect_ratio: '16:9', model: `gpt-image-2-${resolution.toUpperCase()}` });
        expect(result.payload).not.toHaveProperty('size');
    });
    it.each([['https://oss.invalid/one.png'], ['https://oss.invalid/one.png', 'https://oss.invalid/two.png']])('OSS JSON 单图和多图沿用标量或数组 %j', async (...urls) => {
        const f = gpt2({ hasReferenceImage: true, refImages: urls, canComflyOssUrlJsonGenerations: true, comflyOssRefUrls: urls });
        const result = await f.build(); expect(result.payload).toHaveProperty('image', urls.length === 1 ? urls[0] : urls);
        expect(f.assets.prepareReference).not.toHaveBeenCalled();
    });
    it('JSON 原图读取乱序完成仍按引用顺序发送', async () => {
        const f = gpt2({ hasReferenceImage: true, refImages: ['a', 'b'] });
        let first!: (value: Blob) => void;
        f.assets.prepareReference.mockImplementation(url => url === 'a' ? new Promise(resolve => { first = resolve; }) : Promise.resolve(blob('b')));
        const pending = f.build(); await vi.waitFor(() => expect(f.assets.prepareReference).toHaveBeenCalledTimes(2)); first(blob('a'));
        expect((await pending).payload).toHaveProperty('image', ['data:image/png;base64,YQ==', 'data:image/png;base64,Yg==']);
    });
    it('等待素材时冻结设置、引用和蒙版快照', async () => {
        const f = setup({ hasReferenceImage: true, refImages: ['a', 'b'], settings: { useAsyncMode: false }, markerMasks: [{ mask: 'original', width: 8, height: 4 }] });
        let first!: (value: Blob) => void;
        f.assets.prepareReference.mockImplementationOnce(() => new Promise(resolve => { first = resolve; }));
        const pending = f.build(); f.input.refImages[1] = 'changed'; f.input.settings!.gptImageQuality = 'changed'; f.input.markerMasks![0].mask = 'changed'; first(blob('a'));
        const fd = (await pending).payload as FormData;
        expect(await Promise.all(fd.getAll('image').map(part => (part as Blob).text()))).toEqual(['a', 'b']);
        expect(await (fd.get('mask') as Blob).text()).toBe('original'); expect(fd.get('quality')).toBe('standard');
    });
    it('edits 保留多图字段顺序、文件名、MIME 和首图蒙版尺寸', async () => {
        const f = setup({ hasReferenceImage: true, refImages: ['a', 'b'], markerMasks: [{ mask: 'mask', width: 8, height: 4 }] });
        f.assets.prepareReference.mockImplementation(async url => blob(url, 'image/jpeg'));
        const result = await f.build(), fd = result.payload as FormData;
        expect(result.endpoint).toContain('/images/edits?async=true'); expect(result.useMultipart).toBe(true);
        expect(fd.getAll('image').map(part => [(part as File).name, (part as File).type])).toEqual([['input_0.png', 'image/jpeg'], ['input_1.png', 'image/jpeg']]);
        expect(makeMaskSquareLikeImage).toHaveBeenCalledWith(expect.any(Blob), 8, 4);
        expect(fd.get('n')).toBe('1'); expect(fd.get('size')).toBe('1792x1024');
    });
    it('扩图保留原始图像和蒙版，不进行正方形补边', async () => {
        const result = await setup({ hasReferenceImage: true, refImages: ['a'], expandMode: true, markerMasks: [{ mask: 'mask', width: 8, height: 4 }] }).build();
        expect(result.useMultipart).toBe(true); expect(makeImageSquare).not.toHaveBeenCalled(); expect(makeMaskSquareLikeImage).not.toHaveBeenCalled();
    });
    it('shop 网关参考图强制 edits；官方透明底 edits 仍同步', async () => {
        const result = await gpt2({ hasReferenceImage: true, refImages: ['a'], shopComflyNoRemoteImageUrl: true,
            settings: { gptImageBackground: 'transparent', platformGroup: 'origin' } }).build();
        const fd = result.payload as FormData;
        expect(result.endpoint).toBe('https://model.invalid/v1/images/edits');
        expect(fd.get('background')).toBe('transparent'); expect(fd.get('output_format')).toBe('png'); expect(fd.has('response_format')).toBe(false);
    });
    it('prepare 失败后按原顺序完整回退，不混入部分成功的文件', async () => {
        const f = setup({ hasReferenceImage: true, refImages: ['a', 'b'] });
        f.assets.prepareReference.mockImplementation(async url => { if (url === 'b') throw new Error('原图不可读'); return blob(url); });
        const fd = (await f.build()).payload as FormData;
        expect(await Promise.all(fd.getAll('image').map(part => (part as Blob).text()))).toEqual(['fallback:a', 'fallback:b']);
    });
    it('空 multipart 文件或缺少参考图在请求准备阶段失败', async () => {
        const f = setup({ hasReferenceImage: true, refImages: ['a'] }); f.assets.prepareReference.mockResolvedValue(blob(''));
        await expect(f.build()).rejects.toThrow('第 1 张参考图为空');
        await expect(setup({ hasReferenceImage: true }).build()).rejects.toThrow('参考图未装入');
    });
    it.each([false, true])('真实 HTTP 序列化和原代理入口兼容 JSON/Multipart %s', async multipart => {
        let recorded: { path?: string; auth?: string; type?: string; body?: unknown } = {};
        const responseBody = multipart ? { task_id: 'async-task' } : { data: [{ url: 'https://result.invalid/a.png' }, { b64_json: 'YQ==' }] };
        server = createServer(async (req, res) => {
            const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(chunk);
            const body = Buffer.concat(chunks), type = req.headers['content-type'] || '';
            const parsed = new Response(body, { headers: { 'Content-Type': type } });
            recorded = { path: req.url, auth: req.headers.authorization, type,
                body: multipart ? await parsed.formData() : await parsed.json() };
            res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(responseBody));
        });
        await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', resolve));
        const address = server.address(); if (!address || typeof address === 'string') throw new Error('无测试端口');
        const result = await setup({ baseUrl: `http://127.0.0.1:${address.port}`, hasReferenceImage: multipart, refImages: multipart ? ['a', 'b'] : [] }).build();
        const response = await fetchWithTauriProxy(result.endpoint, { method: 'POST',
            headers: { Authorization: 'Bearer fixture-token', ...(multipart ? {} : { 'Content-Type': 'application/json' }) },
            body: result.payload instanceof FormData ? result.payload : JSON.stringify(result.payload) });
        expect(await response.json()).toEqual(responseBody); expect(recorded.auth).toBe('Bearer fixture-token');
        if (multipart) {
            expect(recorded.type).toContain('multipart/form-data; boundary=');
            expect(await Promise.all((recorded.body as FormData).getAll('image').map(part => (part as Blob).text()))).toEqual(['a', 'b']);
        } else expect(recorded.body).toEqual(result.payload);
        expect(recorded.path).toBe(`/v1/images/${multipart ? 'edits' : 'generations'}?async=true`);
    });
});

it('picks official GPT Image refs only when marked i2i, whole strip', () => {
    const refs = ['https://cdn.invalid/a.png', 'https://cdn.invalid/b.png'];
    expect(pickOpenAiImageSourceImages({
        hasReferenceImage: true,
        refImages: refs,
    })).toEqual(refs);
    expect(pickOpenAiImageSourceImages({
        hasReferenceImage: false,
        refImages: refs,
    })).toEqual([]);
    expect(pickOpenAiImageSourceImages({
        hasReferenceImage: true,
        refImages: [],
    })).toEqual([]);
});

it('adapter picker stays isolated from Fal / App', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/openAiImageRequestAdapter.ts'), 'utf8');
    expect(source).toContain('pickOpenAiImageSourceImages');
    expect(source).not.toContain('pickGptImageFalSourceImages');
    expect(source).not.toContain("from '../../App'");
});

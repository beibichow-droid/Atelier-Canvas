import { describe, expect, it, afterEach, vi } from 'vitest';
import { applyCustomMediaSizeMode, computeCustomMediaPixelSize, createCustomMediaProtocol, createGeminiImageProtocol, customMediaHeaders, customMediaPollRequest, customMediaUrl, formatCustomMediaSizePreview, getCustomMediaSizeBindings, mapCustomMediaBody, normalizeCustomMediaResponse, readCustomMediaPath, validateCustomMediaProtocol } from './customMediaProtocol';
import { importCustomMediaExample } from './customMediaImport';
import { getDurationsForModel, getRatiosForModel, getResolutionsForModel } from './api.constants';
import { syncCustomModelTemplates, validateCustomModel } from './customModelTemplates';
import { getModelSettings } from '../utils/modelSettingsManager';

const asyncProtocol = () => ({ ...createCustomMediaProtocol(), resultPaths: ['data.assets.*.download'], poll: {
    path: '/v1/image/generations/{id}', method: 'GET' as const, taskIdPath: 'data.job_id', statusPath: 'data.state',
    successValues: ['SUCCESS'], failureValues: ['FAILED'], progressPath: 'data.percent',
} });
afterEach(() => { syncCustomModelTemplates([]); vi.unstubAllGlobals(); });

describe('custom media examples and mapping', () => {
    it('imports the screenshot request without inventing plural paths or losing fixed parameters', () => {
        const result = importCustomMediaExample(`curl https://api.example.test/v1/image/generations -H 'Authorization: Bearer $API_KEY' -H 'Content-Type: application/json' -d '{"model":"zhenzhen-image-g-v2.5-sunburst","prompt":"example","n":1,"resolution":"1k","quality":"low","output_format":"png","background":"auto","moderation":"low"}'`);
        expect(result.url).toBe('https://api.example.test'); expect(result.key).toBeUndefined();
        expect(result.modelName).toBe('zhenzhen-image-g-v2.5-sunburst'); expect(result.resolution).toBe('1k');
        expect(result.protocol.path).toBe('/v1/image/generations');
        expect(mapCustomMediaBody(result.protocol.body, { $model: result.modelName, $prompt: '画布提示词', $count: 1, $resolution: '2k' })).toEqual({
            model: result.modelName, prompt: '画布提示词', n: 1, resolution: '2k', quality: 'low', output_format: 'png', background: 'auto', moderation: 'low',
        });
    });
    it('imports nested JSON, number and string durations and custom key headers', () => {
        const result = importCustomMediaExample(`curl 'https://example.test/jobs?async=true' -H 'x-api-key: fixture-key' --json '{"input":{"prompt":"test","image_url":"https://example.test/ref.png"},"seconds":"10","style":{"detail":true}}'`);
        expect(result.protocol.authHeader).toBe('x-api-key'); expect(result.key).toBe('fixture-key');
        expect(result.duration).toBe('10s'); expect(result.protocol.body.seconds).toBe('$durationText');
        expect(result.protocol.body.input).toEqual({ prompt: '$prompt', image_url: '$firstImage' });
        expect(importCustomMediaExample('{"duration":5}').protocol.body.duration).toBe('$duration');
    });
    it('保留接口示例中的自适应和特殊时长值，不生成 NaNs', () => {
        for (const duration of ['auto', '自适应', '-1', '0', '2.5s']) {
            const result = importCustomMediaExample(JSON.stringify({ duration }));
            expect(result.duration).toBe(duration);
            expect(result.protocol.body.duration).toBe('$durationText');
        }
    });
    it('maps multipart file examples without reading their paths', () => {
        const result = importCustomMediaExample(`curl https://example.test/edit -F 'model=my-image' -F 'image[]=@C:/secret.png' -F 'mask=@/local/mask.png'`);
        expect(result.protocol.format).toBe('multipart'); expect(result.protocol.body['image[]']).toBe('$images');
        expect(result.protocol.body.mask).toBe('$mask'); expect(JSON.stringify(result)).not.toContain('secret.png');
    });
    it.each([`curl https://example.test -d @private.json`, `curl https://example.test ; echo secret`, `curl https://example.test -X DELETE`, `curl https://example.test --config local`, `curl https://example.test -H 'X-A: 1' -H 'x-a: 2'`, '[]'])('rejects unsupported examples: %s', (input) => {
        expect(() => importCustomMediaExample(input)).toThrow();
    });
    it('substitutes only exact named values and retains JSON types', () => {
        expect(mapCustomMediaBody({ input: { text: '$prompt', refs: '$images', mask: '$mask' }, seconds: '$duration', enabled: true, seed: '$seed', literal: 'hello $prompt' }, { $prompt: 'draw', $images: ['a', 'b'], $duration: 7, $seed: 0 })).toEqual({ input: { text: 'draw', refs: ['a', 'b'] }, seconds: 7, enabled: true, seed: 0, literal: 'hello $prompt' });
    });
});

describe('custom media protocol lifecycle', () => {
    it('preserves explicit base paths and encodes task IDs', () => {
        expect(customMediaUrl('https://example.test/proxy', '/v1/image/generations')).toBe('https://example.test/proxy/v1/image/generations');
        expect(customMediaPollRequest(asyncProtocol(), 'https://example.test', 'key', 'a/b?c').url).toBe('https://example.test/v1/image/generations/a%2Fb%3Fc');
    });
    it('supports POST query bodies and authentication without hardcoded provider URLs', () => {
        const protocol = asyncProtocol(); protocol.auth = 'header'; protocol.authHeader = 'x-token';
        const request = customMediaPollRequest({ ...protocol, poll: { ...protocol.poll, path: '/lookup', method: 'POST', body: { request: { id: '$taskId' } } } }, 'https://example.test', 'fixture', 'job');
        expect(request.options.method).toBe('POST'); expect(JSON.parse(request.options.body!)).toEqual({ request: { id: 'job' } });
        expect(request.options.headers['x-token']).toBe('fixture'); expect(request.options.headers.Authorization).toBeUndefined();
        expect(customMediaHeaders({ ...protocol, auth: 'none' }, 'unused', true)).toEqual({});
    });
    it('normalizes submit, progress, success, and failure for the existing task runner', () => {
        const p = asyncProtocol();
        expect(normalizeCustomMediaResponse({ data: { job_id: 12, state: 'queued' } }, p)).toEqual({ task_id: '12', status: 'PROCESSING' });
        expect(normalizeCustomMediaResponse({ data: { state: 'running', percent: 55 } }, p, true)).toEqual({ status: 'PROCESSING', progress: 55 });
        expect(normalizeCustomMediaResponse({ data: { state: 'success', assets: [{ download: 'https://example.test/a.png' }] } }, p, true)).toEqual({ status: 'SUCCESS', data: [{ url: 'https://example.test/a.png' }] });
        expect(normalizeCustomMediaResponse({ data: { state: 'failed', assets: [{ download: 'https://example.test/partial.png' }] }, error: { message: 'denied' } }, p, true)).toEqual({ status: 'FAILED', error: { message: 'denied' } });
    });
    it('does not treat billing-only success or pending preview URLs as finished media', () => {
        const p = asyncProtocol();
        expect(normalizeCustomMediaResponse({ data: { state: 'SUCCESS', usage: { amount: 8.75 } } }, p, true).status).toBe('FAILED');
        expect(normalizeCustomMediaResponse({ data: { state: 'running', assets: [{ download: 'https://example.test/preview.png' }] } }, p, true).status).toBe('PROCESSING');
        expect(() => normalizeCustomMediaResponse({ usage: { url: 'https://example.test/billing' } }, p)).toThrow();
    });
    it('normalizes base64 for both generation and history refresh and deduplicates matching paths', () => {
        const p = { ...createCustomMediaProtocol(), resultPaths: ['data.*.url', 'data.0.url'] };
        expect(normalizeCustomMediaResponse({ data: [{ url: 'https://example.test/a', b64_json: 'YWJj' }] }, p).data).toEqual([{ url: 'https://example.test/a' }, { url: 'data:image/png;base64,YWJj' }]);
        expect(readCustomMediaPath({ data: [{ url: 'a' }, { url: 'b' }] }, 'data.*.url')).toEqual(['a', 'b']);
        expect(readCustomMediaPath({}, '__proto__.toString')).toEqual([]);
    });
    it('validates dangerous or incomplete mappings without executing expressions', () => {
        const p = createCustomMediaProtocol();
        for (const patch of [{ path: '//other.test' }, { path: '/\\other.test' }, { body: { prompt: '$unknown' } }, { body: JSON.parse('{"__proto__":{}}') }, { headers: { Host: 'other.test' } }, { headers: { 'x-a': 'a\r\nb' } }, { resultPaths: ['data.__proto__.x'] }]) {
            expect(validateCustomMediaProtocol({ ...p, ...patch })).not.toBeNull();
        }
        const q = asyncProtocol();
        expect(validateCustomMediaProtocol({ ...q, poll: { ...q.poll, path: '/lookup', body: { id: '$taskId' } } })).not.toBeNull();
        expect(validateCustomMediaProtocol(q)).toBeNull();
    });
    it('registers canvas options independently of legacy model names', () => {
        const c = { id: 'custom-http', isCustom: true, provider: 'Custom', modelName: 'fal/arbitrary-new-video', type: 'Video' as const, key: '', url: 'https://example.test', customProtocol: { ...asyncProtocol(), base64Paths: [] }, ratios: ['4:3'], resolutions: ['540p'], durations: ['7s'] };
        expect(validateCustomModel(c)).toBeNull(); syncCustomModelTemplates([c]);
        expect(getRatiosForModel(c.id)).toEqual(['4:3']); expect(getResolutionsForModel(c.id)).toEqual(['540p']); expect(getDurationsForModel(c.id)).toEqual(['7s']);
        const named = { ...c, id: 'custom-named-ratio', ratios: ['portrait', 'landscape', '1:1'] };
        expect(validateCustomModel(named)).toBeNull(); syncCustomModelTemplates([c, named]);
        expect(getRatiosForModel(named.id)).toEqual(['portrait', 'landscape', '1:1']);
        vi.stubGlobal('localStorage', { getItem: () => null });
        expect(getModelSettings(c.id, 'Video')).toEqual({ model: c.id, ratio: '4:3', resolution: '540p' });
        vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ [c.id]: { ratio: '16:9', resolution: '1080P' } }) });
        expect(getModelSettings(c.id, 'Video')).toEqual({ model: c.id, ratio: '4:3', resolution: '540p' });
    });
});

describe('custom media size bindings and helpers', () => {
    it('detects top-level and nested size tokens and reports unmapped protocols', () => {
        const plain = createCustomMediaProtocol();
        expect(getCustomMediaSizeBindings(plain)).toMatchObject({ hasRatio: false, hasSize: false, hasResolution: false, hasAnySize: false });
        const gemini = createGeminiImageProtocol();
        expect(getCustomMediaSizeBindings(gemini)).toMatchObject({
            ratioPaths: ['generationConfig.imageConfig.aspectRatio'],
            hasRatio: true, hasSize: false, hasResolution: false, hasAnySize: true,
        });
        const combined = { ...plain, body: { ...plain.body, size: '$size', resolution: '$resolution' } };
        expect(getCustomMediaSizeBindings(combined)).toMatchObject({
            sizePaths: ['size'], resolutionPaths: ['resolution'], hasSize: true, hasResolution: true, hasAnySize: true,
        });
    });

    it('computes pixel sizes without turning Auto into a square', () => {
        expect(computeCustomMediaPixelSize('Auto', '4K')).toBe('auto');
        expect(computeCustomMediaPixelSize('自适应', '2k')).toBe('auto');
        expect(computeCustomMediaPixelSize('1536x1024', '4K')).toBe('1536x1024');
        expect(computeCustomMediaPixelSize('16:9', '1K')).toBe('1024x576');
        expect(computeCustomMediaPixelSize('16:9', '2K')).toBe('2048x1152');
        expect(computeCustomMediaPixelSize('16:9', '4K')).toBe('4096x2304');
    });

    it('switches between ratio, size, and none modes without losing unrelated body fields', () => {
        const start = {
            ...createCustomMediaProtocol(),
            body: { model: '$model', prompt: '$prompt', image: '$images', aspect_ratio: '$ratio', resolution: '$resolution' },
            valueOptions: { aspect_ratio: ['16:9', '9:16'], resolution: ['1K', '2K'] },
        };
        const toSize = applyCustomMediaSizeMode(start, 'size', 'size');
        expect(toSize.body).toEqual({ model: '$model', prompt: '$prompt', image: '$images', size: '$size', resolution: '$resolution' });
        expect(toSize.valueOptions).toEqual({ resolution: ['1K', '2K'] });

        const toRatioWithRes = applyCustomMediaSizeMode(toSize, 'ratio', 'size', { resolutionField: 'image_size' });
        expect(toRatioWithRes.body).toEqual({ model: '$model', prompt: '$prompt', image: '$images', size: '$ratio', image_size: '$resolution' });
        expect(toRatioWithRes.valueOptions).toBeUndefined();

        const toNone = applyCustomMediaSizeMode(toRatioWithRes, 'none', undefined, { resolutionField: null });
        expect(toNone.body).toEqual({ model: '$model', prompt: '$prompt', image: '$images' });
    });

    it('formats live outgoing size previews cleanly', () => {
        const plain = createCustomMediaProtocol();
        expect(formatCustomMediaSizePreview(plain, '16:9', '4K')).toMatchObject({ mapped: false });
        expect(formatCustomMediaSizePreview({ ...plain, body: { ...plain.body, size: '$ratio' } }, '16:9', '4K').summary).toBe('size: "16:9"');
        expect(formatCustomMediaSizePreview({ ...plain, body: { ...plain.body, size: '$size' } }, '16:9', '2K').summary).toBe('size: "2048x1152"');
        expect(formatCustomMediaSizePreview({ ...plain, body: { ...plain.body, size: '$size' } }, 'Auto', '4K').summary).toBe('size: "auto"');
        expect(formatCustomMediaSizePreview(createGeminiImageProtocol(), 'Auto', '2K').summary).toBe('generationConfig.imageConfig.aspectRatio: （自适应省略）');
    });
});

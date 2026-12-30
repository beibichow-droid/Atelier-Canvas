import { describe, expect, it } from 'vitest';
import {
    buildLayerSplitFalPayload,
    buildLayerSplitPrompt,
    clientPointToLocal,
    convertRefTokens,
    describeLayerSplitBadResponse,
    extractLayerSplitResultUrls,
    insertToken,
    isLayerSplit55Channel,
    isLayerSplitFalChannel,
    LAYER_SPLIT_FAL55_PATH,
    LAYER_SPLIT_FAL_PATH,
    layerSplitChannelEndpointLabel,
    layerSplitFalPath,
    layerSplitTaskStatus,
    layerSplitCredentialModelId,
    layerSplitHistoryModelName,
    layerSplitMissingKeyMessage,
    normalizeBox,
    normalizeLayerSplitChannel,
    resolveLayerSplitApiRoot,
    stripRegionToken,
    readLayerSplitChannel,
    writeLayerSplitChannel,
} from '../layerSplit';
import { vi } from 'vitest';

describe('layerSplit', () => {
    it('normalizes a screen rect to 0–1000 bbox', () => {
        expect(normalizeBox({ left: 100, top: 50, width: 200, height: 100 }, 1000, 500)).toEqual([
            100, 100, 300, 300,
        ]);
    });

    it('maps pointer to local pixels under canvas zoom', () => {
        expect(clientPointToLocal(50, 50, { left: 0, top: 0, width: 200, height: 200 }, 100, 100)).toEqual({
            x: 25,
            y: 25,
        });
    });

    it('replaces region tokens with <bbox> tags', () => {
        const prompt = convertRefTokens('拆出 [@region:rg1] 和 [@region:rg2]', [
            { refId: 'rg1', bbox: [10, 20, 30, 40] },
            { refId: 'rg2', bbox: [50, 60, 70, 80] },
        ]);
        expect(prompt).toBe('拆出 <bbox>10 20 30 40</bbox> 和 <bbox>50 60 70 80</bbox>');
    });

    it('inserts and strips region tokens', () => {
        const withToken = insertToken('hello', '[@region:rg1]', 5);
        expect(withToken).toContain('[@region:rg1]');
        expect(stripRegionToken(withToken, 'rg1').trim()).toBe('hello');
    });

    it('omits prompt when empty so Fal auto-separates major elements', () => {
        expect(buildLayerSplitPrompt('  ', [])).toBe('');
    });

    it('falls back to bbox tags when regions exist without tokens', () => {
        expect(buildLayerSplitPrompt('', [{ refId: 'rg1', bbox: [10, 20, 30, 40] }])).toBe(
            '<bbox>10 20 30 40</bbox>',
        );
    });

    it('reads openai-style data[].b64_json and results[].url', () => {
        expect(
            extractLayerSplitResultUrls({
                data: [{ b64_json: 'abc', url: 'https://skip.example/x.png' }],
            }),
        ).toEqual(['data:image/png;base64,abc']);
        expect(
            extractLayerSplitResultUrls({
                status: 'SUCCESS',
                results: [
                    { url: 'https://example.com/base.png', outputType: 'png' },
                    { url: 'https://example.com/layer.png', outputType: 'png' },
                ],
            }),
        ).toEqual(['https://example.com/base.png', 'https://example.com/layer.png']);
        expect(layerSplitTaskStatus({ status: 'RUNNING' })).toBe('RUNNING');
        expect(
            extractLayerSplitResultUrls({
                images: [{ url: 'https://example.com/base.png' }],
                layers: [
                    { image: { url: 'https://example.com/base.png' } },
                    { image: { url: 'https://example.com/cat.png' } },
                    { image: { url: 'https://example.com/books.png' } },
                ],
            }),
        ).toEqual([
            'https://example.com/base.png',
            'https://example.com/cat.png',
            'https://example.com/books.png',
        ]);
    });

    it('does not dump HTML as the API error', () => {
        expect(
            describeLayerSplitBadResponse(
                'https://example.com/openapi/v2/seedream-v5-pro/layer-decomposition',
                200,
                '<!doctype html><html lang="en"><head><link rel="icon" href="/logo.png" /></head>',
            ),
        ).toContain('返回了网页而不是 JSON');
        expect(resolveLayerSplitApiRoot('https://api.example.com/v1')).toBe('https://api.example.com');
    });

    it('uses the complete Soon urls list and only falls back to url without a list', () => {
        const layers = ['https://example.com/base.png', 'https://example.com/foreground.png'];
        expect(extractLayerSplitResultUrls({ data: { url: 'https://example.com/cover.png', urls: layers } })).toEqual(layers);
        expect(extractLayerSplitResultUrls({ data: { url: layers[0] } })).toEqual([layers[0]]);
        expect(extractLayerSplitResultUrls({ data: { urls: [layers[0], layers[0], '', layers[1]] } })).toEqual(layers);
    });

    it('normalizes layer-split channel to api or fal', () => {
        expect(normalizeLayerSplitChannel('fal')).toBe('fal');
        expect(normalizeLayerSplitChannel('FAL')).toBe('fal');
        expect(normalizeLayerSplitChannel('fal55')).toBe('fal55');
        expect(normalizeLayerSplitChannel('FAL55')).toBe('fal55');
        expect(normalizeLayerSplitChannel('api')).toBe('api');
        expect(normalizeLayerSplitChannel('')).toBe('api');
        expect(layerSplitCredentialModelId('fal')).toBe('nano-banana-fal');
        expect(layerSplitCredentialModelId('fal55')).toBe('nano-banana-fal');
        expect(layerSplitCredentialModelId('api')).toBe('seedream-5.0-pro-api');
        expect(layerSplitHistoryModelName('fal')).toBe('图层分解 · Fal');
        expect(layerSplitHistoryModelName('fal55')).toBe('图层分解 · Seedream 5.5 · Fal');
        expect(layerSplitMissingKeyMessage('fal')).toContain('Fal 渠道');
        expect(layerSplitMissingKeyMessage('fal55')).toContain('Fal 渠道');
        expect(isLayerSplitFalChannel('fal55')).toBe(true);
        expect(isLayerSplit55Channel('fal55')).toBe(true);
        expect(layerSplitFalPath('fal')).toBe(LAYER_SPLIT_FAL_PATH);
        expect(layerSplitFalPath('fal55')).toBe(LAYER_SPLIT_FAL55_PATH);
        expect(layerSplitChannelEndpointLabel('fal55')).toBe(LAYER_SPLIT_FAL55_PATH);
        expect(normalizeLayerSplitChannel('nb3-google')).toBe('nb3-google');
        expect(layerSplitCredentialModelId('nb3-google')).toBe('gemini-nano-banana-3-official');
        expect(layerSplitHistoryModelName('nb3-google')).toBe('图层分解 · Nano Banana 3 · Google');
        expect(layerSplitMissingKeyMessage('nb3-google')).toContain('Google');
        expect(isLayerSplitFalChannel('nb3-google')).toBe(false);
    });

    it('builds 5.0 and 5.5 Fal layerize payloads from the documented schema', () => {
        expect(buildLayerSplitFalPayload('fal', '人物', 'https://cdn.example/source.png')).toEqual({
            image_url: 'https://cdn.example/source.png',
            image_size: 'auto',
            enable_safety_checker: true,
            enhance_prompt_mode: 'standard',
            prompt: '人物',
        });
        expect(buildLayerSplitFalPayload('fal55', '', 'https://cdn.example/source.png')).toEqual({
            image_url: 'https://cdn.example/source.png',
            image_size: 'auto',
            enable_safety_checker: true,
            max_images: 30,
            output_format: 'png',
        });
        expect(buildLayerSplitFalPayload('fal55', '人物', 'https://cdn.example/source.png')).not.toHaveProperty('enhance_prompt_mode');
    });

    it('keeps Soon and legacy model choices distinct and remembers the selected model', () => {
        const stored = new Map<string, string>();
        vi.stubGlobal('localStorage', { getItem: (key: string) => stored.get(key), setItem: (key: string, value: string) => stored.set(key, value) });
        try {
            expect(readLayerSplitChannel()).toBe('api');
            writeLayerSplitChannel('soon');
            expect(readLayerSplitChannel()).toBe('soon');
            expect(normalizeLayerSplitChannel('Soon')).toBe('soon');
            expect(layerSplitCredentialModelId('soon')).toBe('seedream-5.5-soon');
            expect(layerSplitHistoryModelName('soon')).toContain('5.5 · Soon');
            expect(layerSplitMissingKeyMessage('soon')).toContain('Soon');
            writeLayerSplitChannel('runninghub');
            expect(readLayerSplitChannel()).toBe('runninghub');
            expect(layerSplitCredentialModelId('runninghub')).toBe('rh:498427798');
            writeLayerSplitChannel('fal55');
            expect(readLayerSplitChannel()).toBe('fal55');
            expect(layerSplitCredentialModelId('fal55')).toBe('nano-banana-fal');
        } finally { vi.unstubAllGlobals(); }
    });
});

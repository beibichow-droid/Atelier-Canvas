import { describe, expect, it } from 'vitest';
import {
    GREEN_KEY_COLOR,
    MAGENTA_KEY_COLOR,
    buildGptImage2LocalTransparentPrompt,
    detectKeyColorFromPixels,
    removeKeyedBackgroundFromPixels,
    shouldRoutePollImageThroughPreparedComplete,
    shouldUseGptImage2LocalTransparent,
    applyGptImage2LocalTransparentIfNeeded,
} from '../gptImage2LocalTransparent';

describe('GPT Image 2 local transparent routing', () => {
    it('uses local chroma key for cheap groups and gpt-image-2-all', () => {
        expect(
            shouldUseGptImage2LocalTransparent({
                background: 'transparent',
                platformGroup: 'default',
                modelId: 'gpt-image-2',
            }),
        ).toBe(true);
        expect(
            shouldUseGptImage2LocalTransparent({
                background: 'transparent',
                platformGroup: 'origin',
                modelId: 'gpt-image-2-all',
            }),
        ).toBe(true);
        expect(
            shouldUseGptImage2LocalTransparent({
                background: 'transparent',
                platformGroup: 'ssvip',
                modelId: 'gpt-image-2',
            }),
        ).toBe(false);
        expect(
            shouldUseGptImage2LocalTransparent({
                background: 'auto',
                platformGroup: 'default',
                modelId: 'gpt-image-2',
            }),
        ).toBe(false);
    });

    it('routes local-cache HTTPS poll through prepared complete so chroma key can run', () => {
        expect(
            shouldRoutePollImageThroughPreparedComplete({
                localCacheMode: true,
                globalOssMode: false,
                hasInlineBase64: false,
            }),
        ).toBe(true);
        expect(
            shouldRoutePollImageThroughPreparedComplete({
                localCacheMode: false,
                globalOssMode: false,
                hasInlineBase64: false,
            }),
        ).toBe(false);
        expect(
            shouldRoutePollImageThroughPreparedComplete({
                localCacheMode: true,
                isVideoGeneration: true,
            }),
        ).toBe(false);
        expect(
            shouldRoutePollImageThroughPreparedComplete({
                localCacheMode: true,
                needsMjGridSplit: true,
            }),
        ).toBe(false);
        expect(
            shouldRoutePollImageThroughPreparedComplete({
                globalOssMode: true,
            }),
        ).toBe(true);
        expect(
            shouldRoutePollImageThroughPreparedComplete({
                hasInlineBase64: true,
            }),
        ).toBe(true);
    });

    it('does not load blobs when local chroma key is not required', async () => {
        const urls = ['https://example.com/green.png'];
        await expect(
            applyGptImage2LocalTransparentIfNeeded(urls, {
                background: 'auto',
                platformGroup: 'default',
                modelId: 'gpt-image-2',
                loadBlob: async () => {
                    throw new Error('should not load');
                },
            }),
        ).resolves.toBe(urls);
        await expect(
            applyGptImage2LocalTransparentIfNeeded(urls, {
                background: 'transparent',
                platformGroup: 'default',
                modelId: 'flux',
                loadBlob: async () => {
                    throw new Error('should not load');
                },
            }),
        ).resolves.toBe(urls);
    });

    it('appends playground chroma-key prompt instructions', () => {
        const prompt = buildGptImage2LocalTransparentPrompt('一只红苹果');
        expect(prompt).toContain('一只红苹果');
        expect(prompt).toContain('#00FF00');
        expect(prompt).toContain('#FF00FF');
        expect(prompt).toContain('[背景指令]');
        expect(buildGptImage2LocalTransparentPrompt(prompt)).toBe(prompt);
    });
});

describe('key color auto-detection', () => {
    it('detects green and magenta borders', () => {
        const green = createImagePixels(5, 5, [0, 255, 0, 255]);
        setPixel(green, 2, 2, 5, [180, 20, 20, 255]);
        expect(detectKeyColorFromPixels(green, 5, 5)).toBe(GREEN_KEY_COLOR);

        const magenta = createImagePixels(5, 5, [255, 0, 255, 255]);
        setPixel(magenta, 2, 2, 5, [20, 190, 60, 255]);
        expect(detectKeyColorFromPixels(magenta, 5, 5)).toBe(MAGENTA_KEY_COLOR);
    });
});

describe('chroma key removal', () => {
    it('clears connected green background while keeping foreground', () => {
        const pixels = createImagePixels(5, 5, [0, 255, 0, 255]);
        setPixel(pixels, 2, 2, 5, [180, 20, 20, 255]);
        removeKeyedBackgroundFromPixels(pixels, 5, 5, GREEN_KEY_COLOR);
        expect(getPixel(pixels, 0, 0, 5)[3]).toBe(0);
        expect(getPixel(pixels, 2, 2, 5)[3]).toBeGreaterThan(0);
    });

    it('keeps green foreground when magenta is the key color', () => {
        const pixels = createImagePixels(3, 3, [255, 0, 255, 255]);
        setPixel(pixels, 1, 1, 3, [20, 190, 60, 255]);
        removeKeyedBackgroundFromPixels(pixels, 3, 3, MAGENTA_KEY_COLOR);
        expect(getPixel(pixels, 0, 0, 3)[3]).toBe(0);
        expect(getPixel(pixels, 1, 1, 3)[3]).toBe(255);
        expect(getPixel(pixels, 1, 1, 3).slice(0, 3)).toEqual([20, 190, 60]);
    });
});

function createImagePixels(width: number, height: number, rgba: [number, number, number, number]) {
    const pixels = new Uint8ClampedArray(width * height * 4);
    for (let index = 0; index < width * height; index += 1) {
        pixels.set(rgba, index * 4);
    }
    return pixels;
}

function setPixel(
    pixels: Uint8ClampedArray,
    x: number,
    y: number,
    width: number,
    rgba: [number, number, number, number],
) {
    pixels.set(rgba, (y * width + x) * 4);
}

function getPixel(pixels: Uint8ClampedArray, x: number, y: number, width: number) {
    return Array.from(pixels.slice((y * width + x) * 4, (y * width + x) * 4 + 4));
}

import { describe, expect, it } from 'vitest';
import { inflateSync } from 'node:zlib';
import { borderColor, DEFAULT_DUAL_ALPHA_OPTIONS, encodeDualAlphaPng, restoreDualAlpha } from './dualAlphaCore';

function pair(alphas: number[], foreground = [128, 64, 32], whiteBg = 255, blackBg = 0) {
    const white = new Uint8ClampedArray(alphas.length * 4), black = new Uint8ClampedArray(white.length);
    alphas.forEach((a, i) => {
        for (let ch = 0; ch < 3; ch++) { white[i * 4 + ch] = a * foreground[ch] + (1 - a) * whiteBg; black[i * 4 + ch] = a * foreground[ch] + (1 - a) * blackBg; }
        white[i * 4 + 3] = black[i * 4 + 3] = 255;
    });
    return { white, black };
}

describe('dual-background alpha recovery', () => {
    it('restores opaque, translucent and empty pixels without deleting a faint glow by default', () => {
        const alphas = [0, .02, .25, .5, .99, 1], { white, black } = pair(alphas);
        const { data } = restoreDualAlpha(white, black, alphas.length, 1);
        alphas.forEach((a, i) => expect(Math.abs(data[i * 4 + 3] - Math.round(a * 255))).toBeLessThanOrEqual(1));
        [128, 64, 32, 128].forEach((value, ch) => expect(Math.abs(data[12 + ch] - value)).toBeLessThanOrEqual(1));
        expect(data[7]).toBeGreaterThan(0);
        expect([...data.slice(0, 4)]).toEqual([0, 0, 0, 0]);
    });
    it('only clears the configured alpha band when haze removal is enabled', () => {
        const { white, black } = pair([0, 1 / 255, 12 / 255, 13 / 255, 1], [255, 255, 255]);
        const { data } = restoreDualAlpha(white, black, 5, 1, { ...DEFAULT_DUAL_ALPHA_OPTIONS, removeHaze: true });
        expect([...data.slice(0, 12)]).toEqual(new Array(12).fill(0));
        expect(data[15]).toBe(13); expect(data[19]).toBe(255);
    });
    it('corrects off-white and off-black backgrounds and handles one-pixel borders', () => {
        const alphas = [0, 0, 0, 0, .5, 0, 0, 0, 0], { white, black } = pair(alphas, [120, 80, 40], 250, 10);
        const result = restoreDualAlpha(white, black, 3, 3, { ...DEFAULT_DUAL_ALPHA_OPTIONS, correctBackground: true });
        expect([...result.data.slice(16, 20)]).toEqual([120, 80, 40, 128]);
        expect(borderColor(new Uint8ClampedArray([250, 249, 248, 255]), 1, 1)).toEqual([250, 249, 248]);
    });
    it('rejects reversed backgrounds, mismatched buffers and indistinguishable corrected backgrounds', () => {
        const { white, black } = pair([0, .5, 0]);
        expect(() => restoreDualAlpha(black, white, 3, 1)).toThrow('放反');
        expect(() => restoreDualAlpha(white, black.slice(4), 3, 1)).toThrow('尺寸');
        expect(() => restoreDualAlpha(white, white, 3, 1, { ...DEFAULT_DUAL_ALPHA_OPTIONS, correctBackground: true })).toThrow('太接近');
    });
    it('flags foreground changes instead of claiming to repair them', () => {
        const { white, black } = pair([0, 1, 0]);
        white[4] = 0; black[5] = 240;
        expect(restoreDualAlpha(white, black, 3, 1).inconsistentRatio).toBeGreaterThan(.1);
    });
    it('exports original RGBA bytes, including low-alpha colors, into a valid PNG stream', async () => {
        const pixels = new Uint8ClampedArray([200, 120, 60, 12, 128, 64, 32, 255]);
        const bytes = Buffer.from(await (await encodeDualAlphaPng(pixels, 2, 1)).arrayBuffer());
        expect([...bytes.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
        expect(bytes.readUInt32BE(16)).toBe(2); expect(bytes.readUInt32BE(20)).toBe(1);
        const idats: Buffer[] = [];
        for (let offset = 8; offset < bytes.length;) {
            const len = bytes.readUInt32BE(offset), type = bytes.toString('ascii', offset + 4, offset + 8);
            if (type === 'IDAT') idats.push(bytes.subarray(offset + 8, offset + 8 + len));
            offset += 12 + len;
        }
        expect([...inflateSync(Buffer.concat(idats))]).toEqual([0, ...pixels]);
    });
});

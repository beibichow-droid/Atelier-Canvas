import { describe, expect, it } from 'vitest';
import {
    FORMATS,
    FPS_OPTIONS,
    MAX_FRAMES,
    MIN_DURATION,
    QUALITY_OPTIONS,
    assembleAnimatedWebp,
    canConvert,
    canvasToWebpBytes,
    findFormat,
    fourCC,
    frameCount,
    frameDelayMs,
    frameTimestamps,
    formatTimecode,
    outputFileName,
    outputHeight,
    outputWidth,
    parseWebpSegments,
    previewHint,
    qualityForColors,
    resultLabel,
    riffChunk,
    u16le,
    u24le,
    u32le,
} from '../gifCore';

function makeWebp(chunks: Array<{ id: string; payload: number[] }>) {
    const body: number[] = [];
    for (const chunk of chunks) body.push(...riffChunk(chunk.id, chunk.payload));
    return new Uint8Array([...fourCC('RIFF'), ...u32le(4 + body.length), ...fourCC('WEBP'), ...body]);
}

const webpLossy = (n = 8) => makeWebp([{ id: 'VP8 ', payload: new Array(n).fill(0x11) }]);
const webpAlpha = (n = 6) =>
    makeWebp([
        { id: 'ALPH', payload: new Array(n).fill(0x22) },
        { id: 'VP8 ', payload: new Array(n).fill(0x33) },
    ]);
const webpLossless = (n = 7) => makeWebp([{ id: 'VP8L', payload: new Array(n).fill(0x44) }]);

const rd32 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24);
const rd24 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);
const rd16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const cc = (b: Uint8Array, o: number) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);

describe('videoToGif gifCore', () => {
    it('keeps the original constants and option tables', () => {
        expect(MIN_DURATION).toBe(0.1);
        expect(MAX_FRAMES).toBe(300);
        expect(FORMATS.map((item) => item.value)).toEqual(['gif', 'webp']);
        expect(FPS_OPTIONS.map((item) => item.value)).toEqual([8, 10, 12, 15, 20]);
        expect(QUALITY_OPTIONS.map((item) => item.value)).toEqual([256, 128, 64]);
    });

    it('maps colors to WebP quality and formats timecodes like the original', () => {
        expect(qualityForColors(256)).toBe(0.92);
        expect(qualityForColors(128)).toBe(0.8);
        expect(qualityForColors(64)).toBe(0.65);
        expect(formatTimecode(0)).toBe('0:00.0');
        expect(formatTimecode(5.9)).toBe('0:05.9');
        expect(formatTimecode(59.99)).toBe('0:59.9');
        expect(formatTimecode(83.4)).toBe('1:23.4');
        expect(formatTimecode(Number.NaN)).toBe('0:00.0');
    });

    it('clamps frame counts and keeps odd output heights', () => {
        expect(frameCount(0, 5, 10)).toBe(50);
        expect(frameCount(0, 0.1, 8)).toBe(1);
        expect(frameCount(0, 100, 10)).toBe(300);
        expect(frameCount(Number.NaN, Number.NaN, 10)).toBe(1);
        expect(outputHeight(480, 1920, 1080)).toBe(270);
        expect(outputHeight(480, 1080, 1920)).toBe(853);
        expect(outputWidth(480.6)).toBe(481);
        expect(canConvert(10, 1920, 0, 5, 480)).toBe(true);
        expect(canConvert(10, 1920, 0, 5, 79)).toBe(false);
    });

    it('builds seek timestamps and result labels', () => {
        expect(frameDelayMs(10)).toBe(100);
        expect(frameDelayMs(12)).toBe(83);
        expect(frameTimestamps(0, 10, 3, 100).map((t) => t.toFixed(2))).toEqual(['0.00', '0.10', '0.20']);
        expect(frameTimestamps(9.95, 20, 3, 10).every((t) => t <= 9.999)).toBe(true);
        expect(resultLabel(FORMATS[0], 480, 270, 50, 10, 512 * 1024)).toBe(
            'GIF · 480×270 · 50 帧 · 10fps · 512 KB',
        );
        expect(outputFileName(FORMATS[1], 1)).toBe('动图_1.webp');
        expect(previewHint(FORMATS[0], 480, 270, 300, 10)).toBe('GIF · 480×270 · 约 300 帧 · 10fps（已截断）');
        expect(findFormat('unknown').value).toBe('gif');
    });

    it('assembles animated WebP with VP8X/ANIM/ANMF and size-minus-one fields', () => {
        const out = assembleAnimatedWebp([webpLossy(), webpLossy(), webpLossy()], 480, 270, 100, 0);
        expect(cc(out, 0)).toBe('RIFF');
        expect(cc(out, 8)).toBe('WEBP');
        expect(rd32(out, 4)).toBe(out.length - 8);
        expect(cc(out, 12)).toBe('VP8X');
        expect(out[20]).toBe(2);
        expect(rd24(out, 24)).toBe(479);
        expect(rd24(out, 27)).toBe(269);
        expect(assembleAnimatedWebp([webpAlpha()], 100, 100, 50, 0)[20]).toBe(18);
        expect(assembleAnimatedWebp([webpLossless()], 100, 100, 50, 0)[20]).toBe(18);
        const loop5 = assembleAnimatedWebp([webpLossy()], 100, 100, 50, 5);
        expect(rd16(loop5, 42)).toBe(5);
    });

    it('parses VP8/ALPH/VP8L segments and skips unknown chunks', () => {
        const lossy = parseWebpSegments(webpLossy());
        expect(lossy.segments.length).toBe(1);
        expect(lossy.hasAlpha).toBe(false);
        expect(cc(lossy.segments[0], 0)).toBe('VP8 ');
        expect(parseWebpSegments(webpAlpha()).hasAlpha).toBe(true);
        expect(parseWebpSegments(webpLossless()).hasAlpha).toBe(true);
        const withJunk = makeWebp([
            { id: 'ICCP', payload: [9, 9, 9, 9] },
            { id: 'VP8 ', payload: [1, 2] },
        ]);
        expect(parseWebpSegments(withJunk).segments.length).toBe(1);
        expect(() => parseWebpSegments(new Uint8Array([1, 2, 3]))).not.toThrow();
    });

    it('rejects canvas blobs that silently fall back to PNG', async () => {
        await expect(
            canvasToWebpBytes({ toBlob: (cb) => cb(new Blob(['x'], { type: 'image/png' })) }, 0.8),
        ).rejects.toThrow('当前浏览器不支持 WebP 编码');
        const bytes = await canvasToWebpBytes(
            { toBlob: (cb) => cb(new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/webp' })) },
            0.8,
        );
        expect(bytes.length).toBe(4);
    });
});

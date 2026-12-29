import { describe, expect, it } from 'vitest';
import { encodeWithinTarget, fitImageDimensions, reducePngColors } from './imageProcess';

describe('图片缩图处理', () => {
    it('等比缩小、像素取整，小图不会放大', () => {
        expect(fitImageDimensions(3840, 2160, 1024)).toEqual({ width: 1024, height: 576 });
        expect(fitImageDimensions(100, 200, 1024)).toEqual({ width: 100, height: 200 });
        expect(fitImageDimensions(1, 2000, 512)).toEqual({ width: 1, height: 512 });
    });
    it('PNG 100 保留全色，降低色阶保留透明通道', () => {
        const pixels = new Uint8ClampedArray([123, 87, 233, 42, 65, 145, 10, 0]);
        const original = pixels.slice();
        reducePngColors(pixels, 100);
        expect(pixels).toEqual(original);
        reducePngColors(pixels, 1);
        expect(pixels).toEqual(new Uint8ClampedArray([0, 0, 255, 42, 0, 255, 0, 0]));
    });
    const encode = async (quality: number) => new Blob([new Uint8Array(quality * 100)]);
    it('达到目标时保留指定质量，超标时搜索且不改变目标上限', async () => {
        expect((await encodeWithinTarget(encode, 80)).quality).toBe(80);
        expect((await encodeWithinTarget(encode, 80, 8000)).quality).toBe(80);
        const result = await encodeWithinTarget(encode, 80, 3450);
        expect(result.quality).toBe(34);
        expect(result.blob.size).toBeLessThanOrEqual(3450);
    });
    it('无法达到目标时明确报错，不交付超标结果', async () => {
        await expect(encodeWithinTarget(encode, 80, 50)).rejects.toThrow('请减小尺寸');
    });
});

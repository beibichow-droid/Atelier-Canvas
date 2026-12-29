import { describe, expect, it } from 'vitest';
import type { Live2dLandmarks } from './characterLive2dSplit';
import { createEmptyRgba, findRgbaBBox } from './live2dMicroSplit';
import { closedEyeLayer, createSheetMatcher, expressionTransform, needsTransform } from './live2dRegistration';

// 同一块有纹理的部件，按连续坐标分别采样，模拟模型重画时的构图变化。
function sheet(cx: number, cy: number, scale = 1, angle = 0) {
    const img = createEmptyRgba(512, 420);
    const c = Math.cos(angle) / scale, s = Math.sin(angle) / scale;
    for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
        const u = c * (x - cx) + s * (y - cy), v = c * (y - cy) - s * (x - cx);
        if (Math.abs(u) > 58 || Math.abs(v) > 30) continue;
        const ink = Math.sin(0.5 * u + 0.01 * v * v) + Math.cos(0.32 * v - 0.005 * u * u) > 0.55;
        img.data.set(ink ? [41, 26, 58, 255] : [247, 180, 194, 255], (y * img.width + x) * 4);
    }
    return img;
}

describe('Live2D 母图配准', () => {
    const master = sheet(252, 92);
    const match = createSheetMatcher(master);
    it.each([[3.84, 250, 164, 0], [1.6, 348, 220, 0.06], [0.68, 147, 282, -0.04], [1, 195, 156, 0]])(
        '还原倍率为 %s 的部件及其旋转和平移', (scale, x, y, angle) => {
            const m = match(sheet(x, y, scale, angle))!;
            expect(m).toBeDefined();
            expect(Math.hypot(m.a, m.b) * scale).toBeCloseTo(1, 1);
            expect(Math.abs(Math.atan2(m.b, m.a) + angle)).toBeLessThan(0.035);
            expect(Math.abs(m.a * x - m.b * y + m.x - 252)).toBeLessThan(2);
            expect(Math.abs(m.b * x + m.a * y + m.y - 92)).toBeLessThan(2);
        },
    );
    it('已对齐时跳过重采样，按部件中心判断实际漂移', () => {
        expect(needsTransform(master, match(master)!)).toBe(false);
        expect(needsTransform(master, { a: 1, b: 0.01, x: 0.92, y: -2.52 })).toBe(false);
        expect(needsTransform(master, { a: 1, b: 0, x: 0, y: -6 })).toBe(true);
    });
    it('透明、无纹理和尺寸不符的图层不强行匹配', () => {
        expect(match(createEmptyRgba(512, 420))).toBeUndefined();
        const flat = createEmptyRgba(512, 420);
        flat.data.fill(255);
        expect(match(flat)).toBeUndefined();
        expect(match(createEmptyRgba(128, 128))).toBeUndefined();
    });

    it('相同纹理在两处重复时不猜测左右位置', () => {
        const left = sheet(125, 105), right = sheet(365, 105);
        for (let i = 0; i < right.data.length; i++) left.data[i] |= right.data[i];
        expect(createSheetMatcher(left)(sheet(256, 250))).toBeUndefined();
    });

    it('替换表情依据双眼和嘴定位，缺一只眼时不套用', () => {
        const img = createEmptyRgba(400, 400);
        const lm: Pick<Live2dLandmarks, 'eyeR' | 'eyeL' | 'mouth'> = {
            eyeR: [375, 175, 450, 225], eyeL: [550, 175, 625, 225], mouth: [475, 260, 525, 290],
        };
        function rect(x: number, y: number, w: number, h: number) {
            for (let j = y; j < y + h; j++) img.data.fill(255, 4 * (j * 400 + x), 4 * (j * 400 + x + w));
        }
        rect(50, 185, 90, 30);
        rect(170, 275, 60, 30);
        expect(expressionTransform(img, lm)).toBeUndefined();
        rect(260, 185, 90, 30);
        const m = expressionTransform(img, lm)!;
        expect(m.a).toBeCloseTo(1 / 3);
        expect(200 * m.a + m.y).toBeCloseTo(80);
        expect(290 * m.a + m.y).toBeCloseTo(110);
    });

    it('闭眼层不带上外扩眼框内的眉毛与嘴角', () => {
        const img = createEmptyRgba(100, 100);
        for (const y of [28, 39, 40, 41, 52]) {
            const x = y === 28 || y === 52 ? 40 : 27;
            img.data.fill(255, 4 * (y * 100 + x), 4 * (y * 100 + 55));
        }
        expect(findRgbaBBox(closedEyeLayer(img, [250, 300, 550, 500]))).toEqual({ x: 27, y: 39, width: 28, height: 3 });
    });
});

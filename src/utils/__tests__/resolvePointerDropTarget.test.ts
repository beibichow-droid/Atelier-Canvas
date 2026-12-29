import { describe, expect, it } from 'vitest';
import {
    isClientPointInsideElement,
    shouldTreatWireDropAsBlank,
} from '../resolvePointerDropTarget';

function fakeEl(rect: { left: number; top: number; right: number; bottom: number }) {
    return {
        getBoundingClientRect: () => ({
            ...rect,
            width: rect.right - rect.left,
            height: rect.bottom - rect.top,
            x: rect.left,
            y: rect.top,
            toJSON: () => rect,
        }),
    };
}

describe('shouldTreatWireDropAsBlank', () => {
    const origin = 'node-a';
    const box = fakeEl({ left: 100, top: 100, right: 200, bottom: 180 });

    it('落在其他节点上不视为空白', () => {
        expect(shouldTreatWireDropAsBlank('node-b', origin, box, 10, 10)).toBe(false);
    });

    it('命中源节点且点仍在盒子内：取消拉线，不弹菜单', () => {
        expect(shouldTreatWireDropAsBlank(origin, origin, box, 150, 140)).toBe(false);
    });

    it('命中源节点但点已离开盒子：视为空白，弹出创建菜单', () => {
        expect(shouldTreatWireDropAsBlank(origin, origin, box, 400, 300)).toBe(true);
    });

    it('没有命中元素时，同源 id 视为空白', () => {
        expect(shouldTreatWireDropAsBlank(origin, origin, null, 400, 300)).toBe(true);
    });
});

describe('isClientPointInsideElement', () => {
    const box = fakeEl({ left: 0, top: 0, right: 10, bottom: 10 });
    it('边界内为 true', () => {
        expect(isClientPointInsideElement(box, 0, 0)).toBe(true);
        expect(isClientPointInsideElement(box, 10, 10)).toBe(true);
    });
    it('盒子外为 false', () => {
        expect(isClientPointInsideElement(box, 11, 5)).toBe(false);
    });
});

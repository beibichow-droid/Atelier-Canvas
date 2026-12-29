import { expect, it } from 'vitest';
import { connectedSubject, maskPoint } from './maskSelection';

it('maps pointer coordinates correctly after canvas zoom and clamps at the picture edge', () => {
    expect(maskPoint(350, 200, { left: 100, top: 100, width: 500, height: 200 })).toEqual({ x: .5, y: .5 });
    expect(maskPoint(225, 150, { left: 100, top: 100, width: 250, height: 100 })).toEqual({ x: .5, y: .5 });
    expect(maskPoint(0, 900, { left: 100, top: 100, width: 500, height: 200 })).toEqual({ x: 0, y: 1 });
});
it('selects only the clicked connected subject while preserving its soft alpha', () => {
    const alpha = new Uint8ClampedArray([255, 100, 0, 255, 0, 255, 0, 255, 0, 0, 0, 255]);
    expect(Array.from(connectedSubject(alpha, 4, 3, 0, 0)!)).toEqual([255, 100, 0, 0, 0, 255, 0, 0, 0, 0, 0, 0]);
    expect(Array.from(connectedSubject(alpha, 4, 3, 3, 2)!)).toEqual([0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255]);
    expect(connectedSubject(alpha, 4, 3, 2, 0)).toBeNull();
    expect(connectedSubject(alpha, 4, 3, 4, 0)).toBeNull();
});

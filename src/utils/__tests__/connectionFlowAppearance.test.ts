import { describe, expect, it } from 'vitest';
import { CONNECTION_FLOW_DEFAULTS, getConnectionFlowPeakColor, getConnectionFlowSweep, normalizeConnectionFlowSettings } from '../connectionFlowAppearance';

describe('connection flow appearance', () => {
    it('separates the moving peak from the base color in both themes', () => {
        expect(getConnectionFlowPeakColor('#c59a55', true)).toBe('#eee1cc');
        expect(getConnectionFlowPeakColor('#c59a55', false)).toBe('#806437');
    });
    it('keeps stored custom colors and clamps speed without accepting invalid CSS', () => {
        expect(normalizeConnectionFlowSettings(null)).toEqual(CONNECTION_FLOW_DEFAULTS);
        expect(normalizeConnectionFlowSettings({ startColor: '#12AbCF', endColor: 'url(bad)', speed: 9 }))
            .toEqual({ startColor: '#12abcf', endColor: CONNECTION_FLOW_DEFAULTS.endColor, speed: 2 });
        expect(normalizeConnectionFlowSettings({ speed: NaN }).speed).toBe(1);
        expect(normalizeConnectionFlowSettings({ speed: 0 }).speed).toBe(0.5);
    });

    it('starts and ends beyond the line and retains the same screen-space sweep across zoom', () => {
        const normal = getConnectionFlowSweep(400, 1, 1);
        expect(normal).toEqual(getConnectionFlowSweep(800, 0.5, 1));
        expect(normal.duration).toBe('2.6s');
        expect(getConnectionFlowSweep(400, 1, 2).duration).toBe('1.3s');
        const offsets = normal.offsets.map(pair => pair.split(';').map(Number));
        expect(offsets.every(([start, end]) => start <= 0 && end > 1)).toBe(true);
        expect(offsets[4][0] - offsets[0][0]).toBeCloseTo(0.55);
        const long = getConnectionFlowSweep(4000, 1, 1).offsets.map(pair => Number(pair.split(';')[0]));
        expect((long[4] - long[0]) * 4000).toBeCloseTo(312);
    });
});

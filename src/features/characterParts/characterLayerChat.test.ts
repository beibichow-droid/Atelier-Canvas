import { describe, expect, it, vi } from 'vitest';

vi.mock('../../services/iterativeLayerSplit', () => ({ createNb3Splitter: vi.fn() }));
vi.mock('../../services/layerSplitIterativeImage', () => ({ canvasPng: vi.fn(), projectLayers: vi.fn(), subSplitInput: vi.fn() }));

import { planLayerSplit } from './characterLayerChat';

describe('planLayerSplit', () => {
    it('reads listed part names', () => {
        expect(planLayerSplit('拆成上臂、前臂和手', '左臂')).toEqual({ count: 3, names: ['上臂', '前臂', '手'] });
    });

    it('reads an explicit count and pads names', () => {
        expect(planLayerSplit('分成三块', '头发')).toEqual({ count: 3, names: ['头发 · 1', '头发 · 2', '头发 · 3'] });
        expect(planLayerSplit('拆 4 个部分', '裙子').count).toBe(4);
    });

    it('defaults to two pieces and clamps large counts', () => {
        expect(planLayerSplit('把披风单独拆出来', '身体').count).toBe(2);
        expect(planLayerSplit('拆成 9 块', '盔甲').count).toBe(5);
    });
});

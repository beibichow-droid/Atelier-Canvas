import { describe, expect, it } from 'vitest';
import type { PsdUiNode, PsdUiPlan } from './psdUi';
import { ancestors, countKinds, countUnityFeatures, filterIds, findNodeIdBySrc, hitTest, indexPlan, isShown, slicePlanForArtboard } from './psdUiModel';

const plan: PsdUiNode[] = [
    { type: 'image', name: 'bg', src: 10, bbox: [0, 0, 750, 1624], atlasGroup: 'big' },
    { type: 'group', name: '系统图标', src: 20, children: [
        { type: 'group', name: '冒险', src: 21, button: true, children: [
            { type: 'image', name: '冒险_Icon', src: 22, bbox: [10, 1500, 110, 1600], nineSlice: 'auto' },
            { type: 'text', name: '冒险', src: 23, bbox: [30, 1580, 90, 1610], text: { content: '冒险' } },
        ] },
    ] },
    { type: 'group', name: '挑战列表', src: 30, visible: false, children: [{ type: 'image', name: '挑战列表_Bg', src: 31, bbox: [100, 300, 400, 700], exportMode: 'solid', solidColor: '#000000CC' }] },
];

describe('psdUiModel', () => {
    const index = indexPlan(plan);
    it('numbers nodes by path and merges group boxes from children', () => {
        expect(index.roots).toEqual(['0', '1', '2']);
        expect(index.items.get('1.0')!.box).toEqual([10, 1500, 110, 1610]);
        expect(index.items.get('1')!.box).toEqual([10, 1500, 110, 1610]);
    });
    it('picks the smallest visible leaf under the cursor instead of the background', () => {
        expect(hitTest(index, 50, 1550, false)).toBe('1.0.0');
        expect(hitTest(index, 200, 400, false)).toBe('0');
        expect(hitTest(index, 200, 400, true)).toBe('2.0');
    });
    it('treats children of hidden groups as hidden and lists ancestors for tree expansion', () => {
        expect(isShown(index, '2.0')).toBe(false);
        expect(ancestors(index, '1.0.1')).toEqual(['1.0', '1']);
    });
    it('counts buttons separately and keeps ancestor paths when filtering', () => {
        expect(countKinds(index)).toEqual({ image: 3, text: 1, group: 2, button: 1 });
        expect(countUnityFeatures(index)).toEqual({ nineSlice: 1, solid: 1, big: 1, aiTouched: 0 });
        expect([...filterIds(index, '冒险')!].sort()).toEqual(['1', '1.0', '1.0.0', '1.0.1']);
        expect([...filterIds(index, '9宫')!].sort()).toEqual(['1', '1.0', '1.0.0']);
        expect(filterIds(index, '  ')).toBeNull();
    });
    it('locates nodes by PSD layer src and slices multi-artboard plans into local coordinates', () => {
        expect(findNodeIdBySrc(index, 22)).toBe('1.0.0');
        const multi: PsdUiPlan = {
            psd: 'multi.psd',
            canvas: [1600, 1624],
            artboards: [
                { id: 100, name: 'Left', bbox: [0, 0, 750, 1624], canvas: [750, 1624], scale: 1, preview: 'artboard_100.png' },
                { id: 200, name: 'Right', bbox: [850, 0, 1600, 1624], canvas: [750, 1624], scale: 1, preview: 'artboard_200.png' },
            ],
            nodes: [
                { type: 'group', name: 'Left', artboard: 100, artboardRoot: true, children: [{ type: 'image', name: 'A', bbox: [10, 20, 110, 120] }] },
                { type: 'group', name: 'Right', artboard: 200, artboardRoot: true, children: [{ type: 'image', name: 'B', bbox: [900, 100, 1100, 200] }] },
            ],
            warnings: [],
        };
        const right = slicePlanForArtboard(multi, 200);
        expect(right.canvas).toEqual([750, 1624]);
        expect(right.offset).toEqual([850, 0]);
        expect(right.nodes[0].bbox).toEqual([50, 100, 250, 200]);
    });
});

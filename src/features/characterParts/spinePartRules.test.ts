import { describe, expect, it } from 'vitest';
import type { CharacterPart, PartGroup } from './characterParts';
import {
    computeLocalExtractionCrop,
    findOccludingPartNames,
    inferDetailedSpineKind,
    spineRiggingRuleForPart,
} from './spinePartRules';

describe('游戏 Spine 部位拆件规范与遮挡推导', () => {
    it('classifies Spine body parts and returns game-specific anti-truncation rules', () => {
        expect(inferDetailedSpineKind('head', '头部')).toBe('head');
        expect(inferDetailedSpineKind('hair_back', '后发')).toBe('hair_back');
        expect(inferDetailedSpineKind('armL', '左上臂')).toBe('arm_upper');
        expect(inferDetailedSpineKind('forearmR', '右前臂与手')).toBe('arm_lower');
        expect(inferDetailedSpineKind('thighL', '左大腿')).toBe('leg_upper');
        expect(inferDetailedSpineKind('shinR', '右小腿与鞋')).toBe('leg_lower');

        expect(spineRiggingRuleForPart({ id: 'body', name: '躯干' })).toContain('完整脖子');
        expect(spineRiggingRuleForPart({ id: 'armL', name: '左上臂' })).toContain('圆弧关节球头');
        expect(spineRiggingRuleForPart({ id: 'head', name: '头部' })).toContain('去掉下方的脖子');
    });

    it('derives foreground occluding parts from draw order and overlapping bounds', () => {
        const parts: CharacterPart[] = [
            { id: 'body', name: '躯干', parent: null, pivot: [500, 500], polygon: [[350, 300], [650, 300], [650, 700], [350, 700]], detail: '' },
            { id: 'head', name: '头部', parent: 'body', pivot: [500, 290], polygon: [[380, 80], [620, 80], [620, 320], [380, 320]], detail: '' },
            { id: 'armR', name: '右上臂', parent: 'body', pivot: [640, 360], polygon: [[620, 340], [740, 340], [740, 520], [620, 520]], detail: '' },
            { id: 'shoeL', name: '左鞋', parent: null, pivot: [400, 920], polygon: [[360, 880], [440, 880], [440, 960], [360, 960]], detail: '' },
        ];
        const groups: PartGroup[] = parts.map(p => ({ id: p.id, name: p.name, members: [p.id], enabled: true, visible: true }));

        expect(findOccludingPartNames('body', parts, groups)).toEqual(['头部', '右上臂']);
        expect(findOccludingPartNames('armR', parts, groups)).toEqual([]);
    });

    it('computes a square local high-res crop clamped safely inside source bounds', () => {
        const crop = computeLocalExtractionCrop({ x: 920, y: 100, width: 120, height: 200 }, 1200, 1000, true);
        expect(crop.width).toBe(crop.height);
        expect(crop.width).toBeGreaterThanOrEqual(200 * 1.5);
        expect(crop.x).toBeGreaterThanOrEqual(0);
        expect(crop.y).toBeGreaterThanOrEqual(0);
        expect(crop.x + crop.width).toBeLessThanOrEqual(1200);
        expect(crop.y + crop.height).toBeLessThanOrEqual(1000);
    });
});

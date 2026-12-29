import { describe, expect, it } from 'vitest';
import {
    align16,
    alignSize,
    buildLayerPrompt,
    buildPlannerPrompt,
    catalogOf,
    clampLayerCount,
    cutoutDefaults,
    parseLayerPlan,
    plansFromOptions,
    smoothstep,
} from '../oneClickLayerSplit';

describe('oneClickLayerSplit', () => {
    it('aligns size to the nearest multiple of 16', () => {
        expect(align16(3264)).toBe(3264);
        expect(alignSize(1000, 769)).toEqual({ width: 992, height: 768 });
        expect(align16(8)).toBe(16);
    });

    it('clamps the automatic layer count to 2–8', () => {
        expect(clampLayerCount(3)).toBe(3);
        expect(clampLayerCount(1)).toBe(2);
        expect(clampLayerCount(20)).toBe(8);
        expect(clampLayerCount('4.6')).toBe(5);
    });

    it('parses a fenced layer plan and forces ids to 1..n', () => {
        const text = '```json\n{"layers":[{"id":9,"name":"标题","description":"顶部白字"},{"name":"背景"}]}\n```';
        expect(parseLayerPlan(text, 2)).toEqual([
            { id: 1, name: '标题', description: '顶部白字' },
            { id: 2, name: '背景', description: '背景' },
        ]);
    });

    it('pads a short plan up to the requested count', () => {
        const plan = parseLayerPlan('{"layers":[{"name":"角色","description":"居中人物"}]}', 2);
        expect(plan).toHaveLength(2);
        expect(plan[0].name).toBe('角色');
        expect(plan[1].id).toBe(2);
        expect(plan[1].name.length).toBeGreaterThan(0);
    });

    it('builds the automatic single-layer prompt from the full catalog', () => {
        const plan = [
            { id: 1, name: '角色', description: '居中人物' },
            { id: 2, name: '背景', description: '暖色房间' },
        ];
        const prompt = buildLayerPrompt({
            mode: 'auto',
            layer: plan[0],
            catalog: catalogOf(plan),
            width: 992,
            height: 768,
        });
        expect(prompt).toContain('ID 1「角色」');
        expect(prompt).toContain('只保留编号 1「角色」');
        expect(prompt).toContain('992×768');
        expect(buildPlannerPrompt(3)).toContain('恰好 3 层');
    });

    it('turns selected options into ordered plans', () => {
        expect(
            plansFromOptions([
                { id: 'text', label: '文字', selected: false },
                { id: 'character', label: '角色', selected: true },
            ]),
        ).toEqual([{ id: 1, name: '角色', description: '提取图片中的角色' }]);
    });

    it('keeps subject and effect cutout presets distinct', () => {
        expect(cutoutDefaults('subject').defringe).toBe(65);
        expect(cutoutDefaults('effect').feather).toBe(100);
        expect(smoothstep(0, 1, 0.5)).toBeCloseTo(0.5);
    });
});

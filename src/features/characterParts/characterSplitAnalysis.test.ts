import { describe, expect, it } from 'vitest';
import { breakParentCycles, buildLayerAnalysisPrompt, parseLayerAnalysis } from './characterSplitAnalysis';

describe('parseLayerAnalysis', () => {
    it('reads names, parents, pivots and missing areas within the batch', () => {
        const text = '```json\n{"layers":[{"index":2,"name":"左上臂","parent":1,"pivot":[420.4,380],"missing":"被躯干遮住的肩部"},{"index":1,"name":"躯干","parent":0,"pivot":[500,500],"missing":""}]}\n```';
        const rows = parseLayerAnalysis(text, 3);
        expect(rows).toEqual([
            { index: 1, name: '躯干', parent: null, pivot: [500, 500], missing: '' },
            { index: 2, name: '左上臂', parent: 1, pivot: [420, 380], missing: '被躯干遮住的肩部' },
        ]);
    });

    it('drops rows outside the batch, self parents and bad pivots', () => {
        const rows = parseLayerAnalysis('{"layers":[{"index":1},{"index":3,"parent":3,"pivot":[1]},{"index":3},{"index":9}]}', 4, 3, 4);
        expect(rows).toEqual([{ index: 3, name: '', parent: null, pivot: null, missing: '' }]);
    });

    it('throws on unreadable output', () => {
        expect(() => parseLayerAnalysis('不是 JSON', 2)).toThrow('部件分析返回格式无效');
    });
});

it('breaks parent cycles', () => {
    expect(breakParentCycles([2, 1, 1])).toEqual([null, 1, 1]);
    expect(breakParentCycles([null, 1, 2])).toEqual([null, 1, 2]);
});

it('lists every layer and limits the request to the batch', () => {
    const prompt = buildLayerAnalysisPrompt([{ name: '头部', bbox: [1, 2, 3, 4] }, { name: '', bbox: [5, 6, 7, 8] }], 2, 2, '尾巴单独');
    expect(prompt).toContain('1. 头部 <bbox>1 2 3 4</bbox>');
    expect(prompt).toContain('2. 未命名');
    expect(prompt).toContain('只分析第 2 到第 2 号图层');
    expect(prompt).toContain('用户拆件要求：尾巴单独');
});

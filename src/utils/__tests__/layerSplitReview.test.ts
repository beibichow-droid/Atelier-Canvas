import { describe, expect, it } from 'vitest';
import {
    buildLayerReviewPrompt,
    buildSubSplitRequest,
    clampIterativeRounds,
    parseLayerReview,
    ITERATIVE_SPLIT_ROUNDS_DEFAULT,
    ITERATIVE_SPLIT_ROUNDS_MAX,
} from '../layerSplitReview';

describe('parseLayerReview', () => {
    it('reads verdicts and keeps index order', () => {
        const text = '```json\n{"layers":[{"index":2,"name":"左臂","ok":false,"parts":["左上臂","左前臂与手"],"reason":"连在一起"},{"index":1,"name":"头部","ok":true}]}\n```';
        const v = parseLayerReview(text, 2);
        expect(v[0]).toMatchObject({ index: 1, name: '头部', ok: true, parts: [] });
        expect(v[1]).toMatchObject({ index: 2, ok: false, parts: ['左上臂', '左前臂与手'] });
    });

    it('treats missing layers and single-part rejections as accepted', () => {
        const v = parseLayerReview('{"layers":[{"index":1,"ok":false,"parts":["手"]}]}', 3);
        expect(v.map(x => x.ok)).toEqual([true, true, true]);
    });

    it('marks discards and ignores out-of-range or duplicate indexes', () => {
        const v = parseLayerReview('前缀 {"layers":[{"index":1,"discard":true},{"index":1,"ok":false,"parts":["a","b"]},{"index":9,"ok":false,"parts":["a","b"]}]} 后缀', 1);
        expect(v).toHaveLength(1);
        expect(v[0]).toMatchObject({ discard: true, ok: true });
    });

    it('caps and dedupes part lists', () => {
        const v = parseLayerReview('{"layers":[{"index":1,"ok":false,"parts":["a","a","b","c","d","e","f","g"]}]}', 1);
        expect(v[0].parts).toEqual(['a', 'b', 'c', 'd', 'e']);
    });

    it('throws on unreadable output', () => {
        expect(() => parseLayerReview('不是 JSON', 1)).toThrow('评审返回格式');
    });
});

describe('buildSubSplitRequest', () => {
    it('asks for parts + background, within NB3 3–6 layers', () => {
        expect(buildSubSplitRequest('左臂', ['左上臂', '左前臂']).numLayers).toBe(3);
        expect(buildSubSplitRequest('身体', ['a', 'b', 'c', 'd', 'e', 'f']).numLayers).toBe(6);
        const { prompt } = buildSubSplitRequest('左臂', ['左上臂', '左前臂'], '保留描边');
        expect(prompt).toContain('「左臂」');
        expect(prompt).toContain('1. 左上臂；2. 左前臂');
        expect(prompt).toContain('补充要求：保留描边');
    });
});

it('clamps rounds and builds a prompt covering every layer', () => {
    expect(clampIterativeRounds('x')).toBe(ITERATIVE_SPLIT_ROUNDS_DEFAULT);
    expect(clampIterativeRounds(99)).toBe(ITERATIVE_SPLIT_ROUNDS_MAX);
    expect(clampIterativeRounds(0)).toBe(1);
    expect(buildLayerReviewPrompt(4)).toContain('全部 4 个图层');
});

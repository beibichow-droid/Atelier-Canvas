import { describe, expect, it } from 'vitest';
import {
    applyReferenceStripOrder,
    buildReferenceStripFromConnections,
    dedupeReferenceStripUrls,
    mergeConnectedReferenceUrls,
} from '../connectedReferenceStripUtils';

describe('buildReferenceStripFromConnections', () => {
    const ref1 = {
        id: 'ref-1',
        type: 'input-image' as const,
        nodeName: '参考图1_UI风格与布局',
        content: 'https://cdn.example.com/ref1.png',
        settings: {},
    };
    const ref2 = {
        id: 'ref-2',
        type: 'input-image' as const,
        nodeName: '参考图2_角色主体',
        content: 'https://cdn.example.com/ref2.png',
        settings: {},
    };
    const ref3 = {
        id: 'ref-3',
        type: 'input-image' as const,
        nodeName: '参考图3_角色背景与3渲2材质',
        content: 'https://cdn.example.com/ref3.png',
        settings: {},
    };
    const gen1 = {
        id: 'gen-1',
        type: 'gen-image' as const,
        nodeName: '成品1_UI绿幕界面',
        prompt: 'UI',
        content: '',
        settings: {},
    };
    const gen2 = {
        id: 'gen-2',
        type: 'gen-image' as const,
        nodeName: '成品2_角色3渲2独立展示',
        prompt: '角色',
        content: '',
        settings: {},
    };

    it('按连线顺序重建参考条：图2+图3 → 成品2，序号 ①② 与 图2/图3 一致', () => {
        const { referenceImages, inputImageOrder } = buildReferenceStripFromConnections({
            nodes: [ref1, ref2, ref3, gen1, gen2],
            connections: [
                { id: 'c1', from: 'ref-2', to: 'gen-2' },
                { id: 'c2', from: 'ref-3', to: 'gen-2' },
            ],
            targetId: 'gen-2',
        });
        expect(referenceImages).toEqual([
            'https://cdn.example.com/ref2.png',
            'https://cdn.example.com/ref3.png',
        ]);
        expect(inputImageOrder).toEqual([
            'https://cdn.example.com/ref2.png',
            'https://cdn.example.com/ref3.png',
        ]);
    });

    it('UI 成品只连图1：参考条只有 style 参考，不被其他连线污染', () => {
        const { referenceImages } = buildReferenceStripFromConnections({
            nodes: [ref1, ref2, ref3, gen1, gen2],
            connections: [
                { id: 'c1', from: 'ref-1', to: 'gen-1' },
                { id: 'c2', from: 'ref-2', to: 'gen-2' },
                { id: 'c3', from: 'ref-3', to: 'gen-2' },
            ],
            targetId: 'gen-1',
        });
        expect(referenceImages).toEqual(['https://cdn.example.com/ref1.png']);
    });

    it('连线顺序决定序号：图3 先连则 ①=图3，图2 后连则 ②=图2', () => {
        const { referenceImages } = buildReferenceStripFromConnections({
            nodes: [ref2, ref3, gen2],
            connections: [
                { id: 'c1', from: 'ref-3', to: 'gen-2' },
                { id: 'c2', from: 'ref-2', to: 'gen-2' },
            ],
            targetId: 'gen-2',
        });
        expect(referenceImages).toEqual([
            'https://cdn.example.com/ref3.png',
            'https://cdn.example.com/ref2.png',
        ]);
    });

    it('无连线时返回空参考条', () => {
        const { referenceImages, inputImageOrder } = buildReferenceStripFromConnections({
            nodes: [ref2, gen2],
            connections: [],
            targetId: 'gen-2',
        });
        expect(referenceImages).toEqual([]);
        expect(inputImageOrder).toEqual([]);
    });
});

describe('applyReferenceStripOrder', () => {
    it('keeps slot when one URL is replaced (avoids 1↔2 swap)', () => {
        const order = ['old-a', 'b'];
        const base = ['new-a', 'b'];
        expect(applyReferenceStripOrder(base, order)).toEqual(['new-a', 'b']);
    });

    it('preserves custom drag order when first URL is replaced', () => {
        const order = ['b', 'old-a'];
        const base = ['new-a', 'b'];
        expect(applyReferenceStripOrder(base, order)).toEqual(['b', 'new-a']);
    });

    it('returns base when order is empty', () => {
        expect(applyReferenceStripOrder(['a', 'b'], [])).toEqual(['a', 'b']);
        expect(applyReferenceStripOrder(['a', 'b'], undefined)).toEqual(['a', 'b']);
    });

    it('keeps duplicate URLs as multiset', () => {
        const order = ['a', 'a', 'b'];
        const base = ['a', 'a', 'b'];
        expect(applyReferenceStripOrder(base, order)).toEqual(['a', 'a', 'b']);
    });

    it('deduplicates mirrored connection/settings URLs and cache query variants', () => {
        expect(
            dedupeReferenceStripUrls([
                'https://cdn.example.com/images/a.png?x-oss-process=image/resize,w_512',
                'https://cdn.example.com/images/a.png',
                '@asset:asset-1',
                'local-asset://asset-1',
                'https://cdn.example.com/images/b.png',
            ]),
        ).toEqual([
            'https://cdn.example.com/images/a.png?x-oss-process=image/resize,w_512',
            '@asset:asset-1',
            'https://cdn.example.com/images/b.png',
        ]);
    });
});

describe('mergeConnectedReferenceUrls', () => {
    it('drops 1:1 Agent settings mirror even when URL forms differ', () => {
        expect(
            mergeConnectedReferenceUrls({
                fromConnections: ['local-asset://asset-bear'],
                fromSettings: ['http://asset.localhost/C%3A/cache/images/bear.png'],
                connectionAssetIds: ['asset-bear'],
            }),
        ).toEqual(['local-asset://asset-bear']);
    });

    it('drops settings mirror when connection already carries same assetId', () => {
        expect(
            mergeConnectedReferenceUrls({
                fromConnections: ['local-asset://asset-bear'],
                fromSettings: ['local-asset://asset-bear', '@asset:asset-bear'],
                connectionAssetIds: ['asset-bear'],
            }),
        ).toEqual(['local-asset://asset-bear']);
    });

    it('keeps a second distinct settings reference', () => {
        expect(
            mergeConnectedReferenceUrls({
                fromConnections: ['local-asset://asset-a'],
                fromSettings: ['local-asset://asset-b'],
                connectionAssetIds: ['asset-a'],
            }),
        ).toEqual(['local-asset://asset-a', 'local-asset://asset-b']);
    });
});

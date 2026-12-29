import { describe, expect, it } from 'vitest';
import type { Connection } from '../../types';
import {
    collectStaticConnectionIds,
    collectHighlightConnectionIds,
    shouldRenderConnectionOnStaticCanvas,
    type StaticConnectionClassifyContext,
} from '../staticConnectionClassify';

function conn(id: string, from: string, to: string): Connection {
    return { id, from, to };
}

function makeCtx(
    overrides: Partial<StaticConnectionClassifyContext> = {},
): StaticConnectionClassifyContext {
    return {
        selectedConnectionId: null,
        selectedNodeId: null,
        selectedNodeIds: new Set(),
        boxSelectStraightConnectionIds: new Set(),
        taskActiveConnectionIds: new Set(),
        ...overrides,
    };
}

describe('staticConnectionClassify — 打组内连线不得下沉 Canvas2D', () => {
    const ab = conn('ab', 'a', 'b');
    const cd = conn('cd', 'c', 'd');

    it('开关关闭时不收集任何静态 id', () => {
        expect(collectStaticConnectionIds([ab], makeCtx(), false).size).toBe(0);
    });

    it('空闲连线下沉 Canvas2D', () => {
        expect(shouldRenderConnectionOnStaticCanvas(ab, makeCtx())).toBe(true);
        expect([...collectStaticConnectionIds([ab, cd], makeCtx(), true)].sort()).toEqual(['ab', 'cd']);
    });

    it('展开组内互连留在 SVG，不成组后静态层漏画', () => {
        const ctx = makeCtx({ intraGroupConnectionIds: new Set(['ab']) });
        expect(shouldRenderConnectionOnStaticCanvas(ab, ctx)).toBe(false);
        expect(shouldRenderConnectionOnStaticCanvas(cd, ctx)).toBe(true);
        expect([...collectStaticConnectionIds([ab, cd], ctx, true)]).toEqual(['cd']);
    });

    it('选中连线 / 拖动 / 生成流光仍走 SVG；选中端点留在 Canvas2D 高亮', () => {
        expect(
            shouldRenderConnectionOnStaticCanvas(ab, makeCtx({ selectedNodeId: 'a' })),
        ).toBe(true);
        expect(
            shouldRenderConnectionOnStaticCanvas(ab, makeCtx({ selectedNodeIds: new Set(['b']) })),
        ).toBe(true);
        expect(
            shouldRenderConnectionOnStaticCanvas(ab, makeCtx({ selectedConnectionId: 'ab' })),
        ).toBe(false);
        expect(
            shouldRenderConnectionOnStaticCanvas(ab, makeCtx({ draggedNodeIds: new Set(['b']) })),
        ).toBe(false);
        expect(
            shouldRenderConnectionOnStaticCanvas(
                ab,
                makeCtx({ taskActiveConnectionIds: new Set(['ab']) }),
            ),
        ).toBe(false);
    });

    it('选中节点的入/出线进入静态高亮集合', () => {
        expect([...collectHighlightConnectionIds(
            [ab, cd],
            { selectedNodeId: 'a', selectedNodeIds: new Set(['a']), boxSelectStraightConnectionIds: new Set() },
        )]).toEqual(['ab']);
        expect([...collectHighlightConnectionIds(
            [ab, cd],
            { selectedNodeId: null, selectedNodeIds: new Set(), boxSelectStraightConnectionIds: new Set(['cd']) },
        )]).toEqual(['cd']);
    });
});

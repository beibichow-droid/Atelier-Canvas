import { expect, it } from 'vitest';
import {
    applyGraphPositionOverrides,
    buildProjectMemoryGraph,
    categoryPositions,
    computeGraphViewportWindow,
    curvePath,
    editorPoint,
    GRAPH_FULL_RENDER_ITEM_LIMIT,
    graphPointByKey,
    isPointInGraphWindow,
} from './projectMemoryGraph';
import type { ProjectMemoryItem } from '../../../stores/projectMemoryStore';

const categories = [
    { id: 'brand' as const, label: '品牌' },
    { id: 'progress' as const, label: '进展' },
    { id: 'rules' as const, label: '规则' },
    { id: 'assets' as const, label: '素材' },
];

function item(id: string, category: ProjectMemoryItem['category'] = 'brand'): ProjectMemoryItem {
    return {
        id,
        scope: 'project',
        projectId: 'p',
        category,
        content: id,
        evidence: [{ id: `e-${id}`, type: 'chat', sourceId: id, label: id }],
        pinned: false,
        enabled: true,
        origin: 'manual',
        createdAt: 1,
        updatedAt: 1,
    };
}

it('places scatter categories in a circle and mindmap categories in a left column', () => {
    const scatter = categoryPositions('scatter', 4);
    const mindmap = categoryPositions('mindmap', 4);
    expect(scatter).toHaveLength(4);
    expect(scatter[0].x).toBeCloseTo(0);
    expect(scatter[0].y).toBeCloseTo(-210);
    expect(mindmap.map((point) => point.x)).toEqual([-220, -220, -220, -220]);
    expect(mindmap[0].y).toBeLessThan(mindmap[3].y);
});

it('builds center → category → memory → evidence edges and honors dragged overrides', () => {
    const base = buildProjectMemoryGraph('scatter', categories, [item('m1'), item('m2', 'rules')]);
    expect(base.center).toEqual({ x: 0, y: 0 });
    expect(base.memory.get('m1')).toBeTruthy();
    expect(base.evidence.get('m1:e-m1')).toBeTruthy();
    expect(base.edges.some((edge) => edge.id === 'center:brand')).toBe(true);
    expect(base.edges.some((edge) => edge.id === 'category:m1' && edge.fromKey === 'category:brand')).toBe(true);
    const moved = applyGraphPositionOverrides(base, { 'memory:m1': { x: 40, y: 50 } });
    expect(moved.memory.get('m1')).toEqual({ x: 40, y: 50 });
    expect(moved.edges.find((edge) => edge.toKey === 'memory:m1')?.to).toEqual({ x: 40, y: 50 });
    expect(graphPointByKey(moved, 'memory:m1')).toEqual({ x: 40, y: 50 });
});

it('anchors a new editor under the category and culls small graphs without a viewport window', () => {
    const graph = buildProjectMemoryGraph('mindmap', categories, [item('m1')]);
    expect(editorPoint(graph, { category: 'brand' })).toEqual({
        x: graph.category.get('brand')!.x,
        y: graph.category.get('brand')!.y + 102,
    });
    expect(computeGraphViewportWindow(12, { width: 800, height: 600 }, { x: 0, y: 0, zoom: 1 })).toBeNull();
    const window = computeGraphViewportWindow(GRAPH_FULL_RENDER_ITEM_LIMIT, { width: 800, height: 600 }, { x: 10, y: 20, zoom: 1 });
    expect(window).toBeTruthy();
    expect(isPointInGraphWindow({ x: 0, y: 0 }, window)).toBe(true);
    expect(isPointInGraphWindow({ x: 4000, y: 4000 }, window)).toBe(false);
});

it('draws a cubic curve that starts and ends on the node points', () => {
    expect(curvePath({ x: 0, y: 0 }, { x: 100, y: 20 })).toMatch(/^M 0 0 C /);
    expect(curvePath({ x: 0, y: 0 }, { x: 100, y: 20 }).endsWith('100 20')).toBe(true);
    expect(curvePath({ x: 0, y: 0 }, { x: 10, y: 180 })).toMatch(/^M 0 0 C 0 /);
    expect(curvePath({ x: 0, y: 0 }, { x: 10, y: 180 }).endsWith('10 180')).toBe(true);
});

it('prevents sibling memory card overlaps in both scatter and mindmap layouts', () => {
    const many = [
        ...Array.from({ length: 7 }, (_, i) => item(`u-${i}`, 'brand')),
        ...Array.from({ length: 6 }, (_, i) => item(`w-${i}`, 'progress')),
    ];
    for (const layout of ['scatter', 'mindmap'] as const) {
        const graph = buildProjectMemoryGraph(layout, categories, many);
        const points = [...graph.memory.values()];
        for (let i = 0; i < points.length; i += 1) {
            for (let j = i + 1; j < points.length; j += 1) {
                const overlapX = Math.abs(points[i].x - points[j].x) < 224;
                const overlapY = Math.abs(points[i].y - points[j].y) < 68;
                expect(overlapX && overlapY).toBe(false);
            }
        }
    }
});

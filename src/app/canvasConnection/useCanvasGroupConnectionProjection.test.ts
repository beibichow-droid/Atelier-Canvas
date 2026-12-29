import { describe, expect, it } from 'vitest';
import type { CanvasNode, NodeGroup } from '../../types';
import { buildCollectionConnectionEndpoints } from './useCanvasGroupConnectionProjection';

describe('分组连线端点投影', () => {
    it('仅为有坐标的收纳组建立共享输入输出端点', () => {
        const nodes = [{ id: 'node-1', width: 300, height: 180 } as CanvasNode];
        const groups = [
            {
                id: 'group-1',
                name: '叠卡',
                color: '#fff',
                nodeIds: ['node-1'],
                collapsed: true,
                collapsedX: 500,
                collapsedY: 240,
                stackMode: 'card',
            },
            {
                id: 'group-2',
                name: '展开组',
                color: '#fff',
                nodeIds: ['node-2'],
                collapsed: false,
            },
        ] as NodeGroup[];

        const endpoints = buildCollectionConnectionEndpoints(groups, nodes);
        expect(endpoints.size).toBe(1);
        expect(endpoints.get('node-1')).toEqual({
            input: { x: 350, y: 240 },
            output: { x: 650, y: 240 },
        });
        expect(endpoints.has('node-2')).toBe(false);
    });
});

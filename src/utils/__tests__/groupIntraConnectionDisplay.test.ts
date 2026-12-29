import { describe, expect, it } from 'vitest';
import type { CanvasNode, Connection, NodeGroup } from '../../types';
import {
    buildIntraExpandedGroupConnectionIdSet,
    filterConnectionsForGroupDisplay,
    getConnectionVirtualEndpoint,
    shareSameVirtualEndpointPair,
    shouldUseGroupFrameEndpointForConnection,
} from '../groupIntraConnectionDisplay';
import {
    buildExpandedGroupNodeToGroupIdMap,
    compactExpandedGroupOutputConnections,
    syncExpandedGroupOutputConnectionSources,
} from '../groupHelpers';

function makeNode(id: string, x: number, y: number): CanvasNode {
    return {
        id,
        type: 'input-image',
        x,
        y,
        width: 100,
        height: 100,
        nodeName: id,
    } as CanvasNode;
}

function makeGroup(id: string, nodeIds: string[], frame: { x: number; y: number; width: number; height: number }): NodeGroup {
    return {
        id,
        name: id,
        color: '#888',
        nodeIds,
        frameX: frame.x,
        frameY: frame.y,
        frameWidth: frame.width,
        frameHeight: frame.height,
        createdAt: 0,
        updatedAt: 0,
    };
}

describe('groupIntraConnectionDisplay — 打组后禁止横穿假直线', () => {
    const nodes = [
        makeNode('a', 0, 0),
        makeNode('b', 300, 0),
        makeNode('c', 600, 0),
    ];
    const group = makeGroup('g1', ['a', 'b'], { x: -20, y: -20, width: 440, height: 140 });
    const intraConn: Connection = { id: 'conn-ab', from: 'a', to: 'b' };
    const externalConn: Connection = { id: 'conn-bc', from: 'b', to: 'c' };

    const groupEndpoints = new Map([
        ['a', { output: { x: 420, y: 50 }, input: { x: -20, y: 50 } }],
        ['b', { output: { x: 420, y: 50 }, input: { x: -20, y: 50 } }],
    ]);

    it('组内互连 id 集合包含全部组内线（含将来蜘蛛网残留）', () => {
        const ids = buildIntraExpandedGroupConnectionIdSet([intraConn, externalConn], [group], nodes);
        expect(ids.has('conn-ab')).toBe(true);
        expect(ids.has('conn-bc')).toBe(false);
    });

    it('同组虚拟端点对判定：同组为 true，跨组为 false', () => {
        expect(
            shareSameVirtualEndpointPair(groupEndpoints.get('a'), groupEndpoints.get('b')),
        ).toBe(true);
        expect(
            shareSameVirtualEndpointPair(groupEndpoints.get('a'), {
                output: { x: 900, y: 50 },
                input: { x: 800, y: 50 },
            }),
        ).toBe(false);
    });

    it('组内互连即使未进 id 集合，也不使用组框左右中点', () => {
        // 模拟 id 集合漏标：仍应靠同端点对安全网拦截
        expect(shouldUseGroupFrameEndpointForConnection(intraConn, undefined, groupEndpoints)).toBe(false);
        expect(
            getConnectionVirtualEndpoint(intraConn, 'a', groupEndpoints, undefined, 'output'),
        ).toBeUndefined();
        expect(
            getConnectionVirtualEndpoint(intraConn, 'b', groupEndpoints, undefined, 'input'),
        ).toBeUndefined();
    });

    it('组对外连线仍使用组框右侧虚拟端点', () => {
        expect(
            shouldUseGroupFrameEndpointForConnection(externalConn, new Set(), groupEndpoints),
        ).toBe(true);
        expect(
            getConnectionVirtualEndpoint(externalConn, 'b', groupEndpoints, new Set(), 'output'),
        ).toEqual({ x: 420, y: 50 });
        expect(
            getConnectionVirtualEndpoint(externalConn, 'c', groupEndpoints, new Set(), 'input'),
        ).toBeUndefined();
    });

    it('组内多源同目标：小规模不合并，保留多条', () => {
        const nodes2 = [
            makeNode('a', 0, 0),
            makeNode('b', 0, 150),
            makeNode('t', 300, 50),
        ];
        const g = makeGroup('g2', ['a', 'b', 't'], { x: -20, y: -20, width: 440, height: 300 });
        const conns: Connection[] = [
            { id: 'c1', from: 'a', to: 't' },
            { id: 'c2', from: 'b', to: 't' },
        ];
        const nodeToGroup = new Map([
            ['a', 'g2'],
            ['b', 'g2'],
            ['t', 'g2'],
        ]);
        const filtered = filterConnectionsForGroupDisplay(conns, nodeToGroup);
        expect(filtered.map((c) => c.id).sort()).toEqual(['c1', 'c2']);
        const ids = buildIntraExpandedGroupConnectionIdSet(conns, [g], nodes2);
        expect(ids.has('c1')).toBe(true);
        expect(ids.has('c2')).toBe(true);
    });

    it('文字节点中心在框外但仍在 nodeIds 时，组内连线仍算互连、不合并', () => {
        const tallText = { ...makeNode('t', 300, 0), type: 'text-node' as const, height: 2000 };
        const nodes3 = [makeNode('v1', 0, 0), makeNode('v2', 0, 150), tallText];
        const g = makeGroup('g3', ['v1', 'v2', 't'], { x: -20, y: -20, width: 440, height: 200 });
        const conns: Connection[] = [
            { id: 'c1', from: 'v1', to: 't' },
            { id: 'c2', from: 'v2', to: 't' },
        ];
        const ids = buildIntraExpandedGroupConnectionIdSet(conns, [g], nodes3);
        expect(ids.has('c1')).toBe(true);
        expect(ids.has('c2')).toBe(true);
        const nodeToGroup = buildExpandedGroupNodeToGroupIdMap([g], nodes3);
        expect(nodeToGroup.get('t')).toBe('g3');
        const filtered = filterConnectionsForGroupDisplay(conns, nodeToGroup);
        expect(filtered.map((c) => c.id).sort()).toEqual(['c1', 'c2']);
        const compacted = compactExpandedGroupOutputConnections(conns, nodeToGroup);
        expect(compacted.map((c) => c.id).sort()).toEqual(['c1', 'c2']);
    });

    it('组内蜘蛛网规模（>12 条同目标）也逐条保留，不做合并', () => {
        const nodes4 = [
            makeNode('a', 0, 0),
            makeNode('b', 0, 150),
            makeNode('c', 0, 300),
            makeNode('t', 300, 50),
        ];
        const g = makeGroup('g4', ['a', 'b', 'c', 't'], { x: -20, y: -20, width: 440, height: 420 });
        const conns: Connection[] = Array.from({ length: 15 }, (_, i) => ({
            id: `ci-${i}`,
            from: i % 3 === 0 ? 'a' : i % 3 === 1 ? 'b' : 'c',
            to: 't',
        }));
        const nodeToGroup = buildExpandedGroupNodeToGroupIdMap([g], nodes4);
        const filtered = filterConnectionsForGroupDisplay(conns, nodeToGroup);
        expect(filtered.length).toBe(15);
    });

    it('组对外的同目标多线仍合并为单线', () => {
        const nodes5 = [
            makeNode('a', 0, 0),
            makeNode('b', 0, 150),
            makeNode('ext', 600, 50),
        ];
        const g = makeGroup('g5', ['a', 'b'], { x: -20, y: -20, width: 440, height: 300 });
        const conns: Connection[] = [
            { id: 'e1', from: 'a', to: 'ext' },
            { id: 'e2', from: 'b', to: 'ext' },
        ];
        const nodeToGroup = buildExpandedGroupNodeToGroupIdMap([g], nodes5);
        const filtered = filterConnectionsForGroupDisplay(conns, nodeToGroup);
        expect(filtered.map((c) => c.id)).toEqual(['e1']);
    });
});

describe('叠卡解散后保留上下游连线', () => {
    it('组已不存在时摘掉 fromGroupId，不删除连线', () => {
        const connections: Connection[] = [
            { id: 'out', from: 'a', to: 'ext', fromGroupId: 'stack-1', fromGroupNodeIds: ['a', 'b'] },
            { id: 'in', from: 'up', to: 'a' },
        ];
        const next = syncExpandedGroupOutputConnectionSources(connections, [], []);
        expect(next).toHaveLength(2);
        expect(next.find((c) => c.id === 'out')).toMatchObject({
            from: 'a',
            to: 'ext',
            fromGroupId: undefined,
            fromGroupNodeIds: ['a', 'b'],
        });
        expect(next.find((c) => c.id === 'in')).toEqual(connections[1]);
    });

    it('折叠叠卡不把多条出边压成一条（展示层才合并）', () => {
        const conns: Connection[] = [
            { id: 'e1', from: 'a', to: 'ext' },
            { id: 'e2', from: 'b', to: 'ext' },
        ];
        const emptyExpanded = new Map<string, string>();
        const compacted = compactExpandedGroupOutputConnections(conns, emptyExpanded);
        expect(compacted).toBe(conns);
        expect(compacted.map((c) => c.id)).toEqual(['e1', 'e2']);
    });
});

import { describe, expect, it } from 'vitest';
import type { CanvasNode, Connection } from '../../types';
import {
    buildReferenceImageSourceMap,
    resolveReferenceImageSourceNodeId,
} from '../connectedReferenceStripUtils';
import { getCanvasNodePrimaryLocalAssetId } from '../globalOssMaterial';

function createNode(
    id: string,
    type: CanvasNode['type'],
    overrides: Partial<CanvasNode> = {},
): CanvasNode {
    return {
        id,
        type,
        nodeName: id,
        x: 0,
        y: 0,
        width: 220,
        height: 220,
        settings: {},
        ...overrides,
    } as CanvasNode;
}

describe('global OSS reference source resolution', () => {
    it('falls back to connection order when an OSS original URL no longer matches the thumbnail alias', () => {
        const nodes = [
            createNode('source-a', 'input-image', {
                content: 'https://bucket.example/thumbnails/a.webp',
            }),
            createNode('source-b', 'input-image', {
                content: 'https://bucket.example/thumbnails/b.webp',
            }),
            createNode('target', 'gen-image'),
        ];
        const connections: Connection[] = [
            { id: 'conn-a', from: 'source-a', to: 'target' },
            { id: 'conn-b', from: 'source-b', to: 'target' },
        ];
        const sourceMap = buildReferenceImageSourceMap(connections, nodes, 'target');

        expect(
            resolveReferenceImageSourceNodeId('https://bucket.example/images/b.png', {
                scopeNodeId: 'target',
                connections,
                nodes,
                imageSourceMap: sourceMap,
                connectionIndex: 1,
            }),
        ).toBe('source-b');
    });

    it('returns no local asset id when the source node cannot be resolved', () => {
        expect(getCanvasNodePrimaryLocalAssetId(null)).toBeUndefined();
        expect(getCanvasNodePrimaryLocalAssetId(undefined)).toBeUndefined();
    });
});

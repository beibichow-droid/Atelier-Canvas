import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../types';
import { realignGenNodesAfterProjectOpen, type ProjectAssetManifest, type ProjectAssetManifestEntry } from '../projectAssetManifest';

const node = (id: string, settings: Record<string, unknown> = {}): CanvasNode =>
    ({ id, type: 'gen-image', x: 0, y: 0, content: '', settings } as CanvasNode);
const entry = (nodeId: string, assetKey: string, role: ProjectAssetManifestEntry['role'], index?: number): ProjectAssetManifestEntry =>
    ({ nodeId, assetKey, role, field: '', index });
const manifest = (entries: ProjectAssetManifestEntry[]): ProjectAssetManifest =>
    ({ version: 1, projectId: 'test', updatedAt: 1, entries, canonicalFullByNode: {} });

describe('project open manifest indexing', () => {
    it('keeps selection, first matching entry and canonical-original precedence across interleaved nodes', () => {
        const data = manifest([
            entry('a', 'a-original-0', 'full', 0), entry('b', 'b-original', 'full', 0),
            entry('a', 'a-original-1', 'full', 1), entry('a', 'a-duplicate', 'full', 1),
            entry('a', 'a-thumb-1', 'thumb', 1), entry('c', 'c-content', 'content'),
        ]);
        data.canonicalFullByNode.b = 'b-canonical';
        const text = { ...node('text'), type: 'text-node' } as CanvasNode;
        const result = realignGenNodesAfterProjectOpen([
            node('a', { selectedMjImageIndex: 1, generatedImages: [
                { fullUrl: 'data:image/png;base64,QQ==' },
                { fullUrl: 'data:image/png;base64,Qg==', thumbUrl: 'data:image/png;base64,Qw==' },
            ] }), node('b'), node('c'), node('missing'), text,
        ], data, 'test');
        expect(result[0].settings).toMatchObject({ _projectFullAssetKey: 'a-original-1',
            _projectAssetKeys: ['a-original-0', 'a-original-1'] });
        expect(result[0].content).toBe('data:image/png;base64,Qw==');
        expect(result[1].settings?._projectFullAssetKey).toBe('b-canonical');
        expect(result[2].settings?._projectFullAssetKey).toBe('c-content');
        expect(result[3].settings?._projectFullAssetKey).toBeUndefined();
        expect(result[4]).toBe(text);
    });

    it('reads the manifest once for a large project rather than once per generated node', () => {
        let visits = 0;
        const nodes = Array.from({ length: 300 }, (_, i) => node(`n${i}`));
        const entries = nodes.flatMap(n => ['full', 'thumb', 'content'].map(role => ({
            ...entry(n.id, `${n.id}-${role}`, role as ProjectAssetManifestEntry['role'], 0),
            get nodeId() { visits++; return n.id; },
        })));
        const result = realignGenNodesAfterProjectOpen(nodes, manifest(entries), 'test');
        expect(result).toHaveLength(300);
        expect(result[299].settings?._projectFullAssetKey).toBe('n299-full');
        expect(visits).toBe(entries.length);
        expect(realignGenNodesAfterProjectOpen(nodes, null, 'test')).toBe(nodes);
    });
});

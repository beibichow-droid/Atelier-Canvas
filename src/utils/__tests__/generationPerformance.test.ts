import { describe, expect, it } from 'vitest';
import { classifyFrameInterval } from '../frameBudgetScheduler';
import { summarizeGenerationResponse } from '../generationResponseSummary';
import { getNodesLayoutSignature } from '../nodesLayoutSignature';
import type { CanvasNode } from '../../types';
import { collectProjectMemoryEvidence, reuseProjectMemoryEvidence } from '../../app/collectProjectMemoryEvidence';

describe('generation performance boundaries', () => {
    it.each([60, 120, 144])('aligns pressure to a %i Hz display', hz => {
        const interval = 1000 / hz;
        expect(classifyFrameInterval(interval * 1.1, interval)).toBe('idle');
        expect(classifyFrameInterval(interval * 2, interval)).toBe('tight');
        expect(classifyFrameInterval(interval * 3, interval)).toBe('critical');
    });
    it('never serializes large response payloads for diagnostics', () => {
        const response = { status: 'done', data: [{ b64_json: 'a'.repeat(1_000_000) }],
            toJSON() { throw new Error('full response must not be serialized'); } };
        expect(JSON.parse(summarizeGenerationResponse(response))).toEqual({ status: 'done', dataCount: 1 });
    });
    it('keeps geometry and memory evidence stable across unrelated content changes', () => {
        const nodes = [{ id: 'a', type: 'input-image', x: 0, y: 0, width: 260, height: 200, content: 'old' }] as CanvasNode[];
        const next = [{ ...nodes[0], content: 'new' }];
        expect(getNodesLayoutSignature(next)).toBe(getNodesLayoutSignature(nodes));
        expect(getNodesLayoutSignature([{ ...nodes[0], x: 10 }])).not.toBe(getNodesLayoutSignature(nodes));
        const sources = { currentProjectId: 'p', nodes, history: [], productionRecipes: [] };
        const old = collectProjectMemoryEvidence(sources);
        expect(reuseProjectMemoryEvidence(old, collectProjectMemoryEvidence({ ...sources, nodes: next }))).toBe(old);
        const evidence = [{ id: 'e', type: 'canvas_node' as const, sourceId: 'a', label: 'image', thumbnailUrl: 'https://old' }];
        expect(reuseProjectMemoryEvidence(evidence, [{ ...evidence[0], thumbnailUrl: 'https://new' }])).not.toBe(evidence);
    });
});

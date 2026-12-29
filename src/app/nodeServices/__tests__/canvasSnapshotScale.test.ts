import { expect, it } from 'vitest';
import type { CanvasNode } from '../../../types';
import { computeNodesStructuralSignature } from '../../../utils/nodesStructuralVersion';
import { createCanvasDirtySnapshot, advanceCanvasDirtySnapshot } from '../canvasDirtySnapshot';
import { createCanvasNodeIndex } from '../canvasNodeIndex';

// Opt-in diagnostic, not a wall-time CI gate. Excludes React, DOM, IO and image decode.
it.skipIf(process.env.CANVAS_SNAPSHOT_BENCHMARK !== '1')('measures 1000/10000 node snapshot work', () => {
    for (const size of [1000, 10000]) {
        const nodes: CanvasNode[] = Array.from({ length: size }, (_, i) => ({
            id: String(i), type: 'novel-input', x: i * 350, y: 0, width: 300, height: 300,
            content: 'initial', settings: { progress: 0 },
        }));
        const connections = nodes.slice(1).map((n, i) => ({ id: `e${i}`, from: nodes[i].id, to: n.id }));
        const base = { nodes, connections, selectedNodeId: null, selectedNodeIds: new Set<string>() };
        // Warm signature cache as it is in an already-open document.
        computeNodesStructuralSignature(nodes);
        for (const scenario of ['unchanged', 'selection', 'progress', 'content'] as const) {
          for (const shared of [false, true]) {
            let queryIndex = createCanvasNodeIndex(nodes);
            let snapshot = createCanvasDirtySnapshot({ ...base, nodeIndex: shared ? queryIndex : undefined });
            const samples: number[] = [];
            let mapsBuilt = 0;
            for (let i = 0; i < 40; i++) {
                const nextNodes = scenario === 'progress' || scenario === 'content'
                    ? snapshot.inputs.nodes.map((n, j) => j === 0 ? { ...n,
                        ...(scenario === 'progress' ? { settings: { progress: i + 1 } } : { content: String(i) }),
                    } : n) : nodes;
                const start = performance.now();
                if (queryIndex.nodes !== nextNodes) {
                    computeNodesStructuralSignature(nextNodes);
                    queryIndex = createCanvasNodeIndex(nextNodes);
                    if (queryIndex.byId.size !== size) throw Error('Index lost nodes');
                    mapsBuilt++;
                }
                const inputs = { ...base, nodes: nextNodes, nodeIndex: shared ? queryIndex : undefined,
                    selectedNodeId: scenario === 'selection' ? String(i % size) : null };
                const previous = snapshot;
                snapshot = advanceCanvasDirtySnapshot(snapshot, inputs);
                if (snapshot.byId !== previous.byId && snapshot.byId !== queryIndex.byId) mapsBuilt++;
                const elapsed = performance.now() - start;
                if (i >= 10) samples.push(elapsed);
            }
            samples.sort((a, b) => a - b);
            process.stdout.write(JSON.stringify({ size, scenario, shared, medianMs: +samples[15].toFixed(3),
                p95Ms: +samples[28].toFixed(3), explicitNodeMapsAcross40Updates: mapsBuilt }) + '\n');
            expect(snapshot.byId.size).toBe(size);
            if (shared) expect(snapshot.byId).toBe(queryIndex.byId);
            expect(mapsBuilt).toBe(scenario === 'progress' || scenario === 'content' ? (shared ? 40 : 80) : 0);
          }
        }
    }
});

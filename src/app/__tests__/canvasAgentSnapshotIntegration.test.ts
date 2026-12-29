import { describe, expect, it, vi } from 'vitest';
import { createCanvasAgentSnapshotReader, type CanvasAgentSnapshotInput } from '../canvasAgent/canvasAgentSnapshotReader';
import { createCanvasAgentSnapshotPublisher } from '../canvasAgent/canvasAgentSnapshotPublisher';
import { buildSafeCanvasAgentStateSnapshot } from '../../utils/canvasAgentBridgeState';

describe('canvas agent snapshot scheduling integration', () => {
    it('reads the latest document only after interaction settles and shares its cached result with direct reads', () => {
        const input: CanvasAgentSnapshotInput = {
            projectId: 'a', projectName: 'Canvas', view: { x: 0, y: 0, zoom: 1 },
            nodes: [{ id: 'n', type: 'gen-image', x: 0, y: 0, width: 200, height: 200 }],
            connections: [], selectedNodeId: null, selectedNodeIds: new Set(), visibleApiConfigs: [],
        };
        const build = vi.fn(buildSafeCanvasAgentStateSnapshot);
        const reader = createCanvasAgentSnapshotReader(build);
        let hot = true;
        let pending: (() => void) | undefined;
        const runPending = () => { const callback = pending!; pending = undefined; callback(); };
        const posted: string[] = [];
        const publisher = createCanvasAgentSnapshotPublisher({
            isInteracting: () => hot,
            publish: () => { posted.push(JSON.stringify(reader.read(input))); },
            setTimer: (callback) => { pending = callback; return 1; },
            clearTimer: () => { pending = undefined; },
            onError: (error) => { throw error; },
        });
        publisher.flush();
        expect(build).not.toHaveBeenCalled();
        input.nodes = [{ ...input.nodes[0], x: 120.25, settings: { resolution: '4K' } }];
        input.selectedNodeIds = new Set(['n']);
        hot = false;
        runPending(); // 300ms interaction retry.
        expect(build).not.toHaveBeenCalled();
        runPending(); // 120ms no-idle fallback.
        expect(JSON.parse(posted[0]).nodes[0]).toMatchObject({ x: 120.25, resolution: '4K', isSelected: true });
        expect(reader.read(input).nodes[0].resolution).toBe('4K');
        publisher.flush();
        runPending();
        expect(posted).toHaveLength(2);
        expect(build).toHaveBeenCalledOnce();
        publisher.dispose();
        expect(pending).toBeUndefined();
    });
});

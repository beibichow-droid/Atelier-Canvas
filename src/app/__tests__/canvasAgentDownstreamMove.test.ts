import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../types';
import { moveCanvasAgentTargetDownstream } from '../canvasAgent/canvasAgentConnectionActions';
import type { CanvasAgentMutationRuntime } from '../canvasAgent/canvasAgentActionRuntime';

function runtimeFor(initial: CanvasNode[]) {
    let nodes = initial;
    return {
        get nodes() { return nodes; },
        runtime: {
            getNodes: () => nodes,
            commitNodes: (update: (previous: CanvasNode[]) => CanvasNode[]) => { nodes = update(nodes); return nodes; },
        } as unknown as CanvasAgentMutationRuntime,
    };
}
const node = (id: string, x: number, y: number, width = 250, height = 250) =>
    ({ id, type: 'gen-video', x, y, width, height }) as CanvasNode;

describe('moveCanvasAgentTargetDownstream', () => {
    it('moves an agent-created target that sits left of its source to the right', () => {
        const state = runtimeFor([node('video', 0, 300, 250, 444), node('story', 600, 0, 444, 250)]);
        expect(moveCanvasAgentTargetDownstream(state.runtime, 'video', ['story'], () => true)).toBe(true);
        expect(state.nodes.find((n) => n.id === 'video')!.x).toBeGreaterThanOrEqual(600 + 444);
    });

    it('leaves nodes the agent did not create alone', () => {
        const state = runtimeFor([node('video', 0, 300), node('story', 600, 0)]);
        expect(moveCanvasAgentTargetDownstream(state.runtime, 'video', ['story'], () => false)).toBe(false);
        expect(state.nodes.find((n) => n.id === 'video')!.x).toBe(0);
    });

    it('does not move a target already to the right', () => {
        const state = runtimeFor([node('story', 0, 0), node('video', 400, 0)]);
        expect(moveCanvasAgentTargetDownstream(state.runtime, 'video', ['story'], () => true)).toBe(false);
    });
});

import { vi } from 'vitest';
import type { CanvasNode } from '../../types';
import type { GenerationNodeWriteRuntime } from '../generation/generationNodeWriteTypes';
import { createGenerationNodeWriteController } from '../generation/generationNodeWriteController';

export const writeNode = (id: string, patch: Partial<CanvasNode> = {}): CanvasNode => ({
    id, type: 'gen-image', x: 10, y: 20, width: 240, height: 240, settings: { model: 'test', resolution: '4K' }, ...patch,
});
export function nodeWriteRuntime() {
    const state = { nodes: [writeNode('source'), writeNode('preview')], interacting: false, delayedReact: false };
    const frames = new Map<object, () => void>(), deferred: Array<() => void> = [], setters: Array<(nodes: CanvasNode[]) => CanvasNode[]> = [];
    const runtime: GenerationNodeWriteRuntime = {
        getNode: (id) => state.nodes.find((node) => node.id === id), getIndex: (id) => state.nodes.findIndex((node) => node.id === id),
        setNodes: vi.fn((action) => {
            const updater = typeof action === 'function' ? action : () => action;
            if (state.delayedReact) setters.push(updater); else state.nodes = updater(state.nodes);
        }),
        interacting: () => state.interacting, schedule: (key, callback) => { frames.set(key, callback); },
        defer: (callback) => { deferred.push(callback); }, transition: (callback) => callback(),
        cancelDeferred: vi.fn(), visual: vi.fn(), orphaned: vi.fn(() => false),
        progressActive: vi.fn(() => false), progress: vi.fn(),
    };
    const controller = createGenerationNodeWriteController(runtime); controller.observeNodes(state.nodes);
    return { state, runtime, controller, frames, deferred, setters,
        frame: () => { const batch = [...frames.values()]; frames.clear(); batch.forEach((callback) => callback()); },
        commit: () => { setters.splice(0).forEach((updater) => { state.nodes = updater(state.nodes); }); },
    };
}

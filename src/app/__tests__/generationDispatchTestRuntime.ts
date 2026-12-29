import { vi } from 'vitest';
import type { CanvasNode } from '../../types';
import type { ProductionJob } from '../../utils/productionJobQueue';
import type { CanvasGenerationBindings } from '../generation/canvasGenerationBindings';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';

export function generationDispatchRuntime() {
    const document = createGenerationDocumentSession(); document.commit('project-a', false);
    const nodesRef = { current: [{ id: 'node', type: 'gen-image', x: 0, y: 0, width: 200, height: 200,
        prompt: 'reference', settings: { model: 'gemini-3.1-flash-image-preview', resolution: '4K', _autoCreatedPreviewId: 'old-preview' } }] as CanvasNode[] };
    const b: CanvasGenerationBindings = { document, nodesRef, dispatchRef: { current: new Set() },
        preferencesRef: { current: { auto: true, mediaType: 'image' } },
        setNodes: vi.fn((update) => { nodesRef.current = typeof update === 'function' ? update(nodesRef.current) : update; }),
        generate: vi.fn(async () => {}), noteStarted: vi.fn(), visual: vi.fn(), report: vi.fn() };
    const job: ProductionJob = { id: 'job', runId: 'run', projectId: 'project-a', nodeId: 'node',
        action: 'run_generation', status: 'running', currentStep: 'running', priority: 'medium', dependsOn: [], createdAt: 1 };
    return { b, job };
}
export function generationGate() {
    let resolve!: () => void, reject!: (error: unknown) => void;
    const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
}

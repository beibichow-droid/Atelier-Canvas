import { vi } from 'vitest';
import { beginProductionRun, type ProductionRun } from '../../utils/productionRun';
import type { ProductionOutputContext, ProductionOutputRuntime } from '../productionOutputs/productionOutputTypes';
import { recipeTestRuntime } from './recipeExecutionTestRuntime';

export function outputTestRuntime() {
    const base = beginProductionRun({ goal: '输出回归', state: recipeTestRuntime().runtime.getState(), now: 1000 });
    const run: ProductionRun = { ...base, status: 'waiting_generation',
        tasks: [{ id: 'task', title: '图片', category: 'recipe', quantity: 1, status: 'running', nodeIds: ['out'], note: 'recipe-output:new' }],
        artifacts: [{ nodeId: 'out', taskId: 'task', kind: 'output', status: 'generating' }],
        delivery: { config: { autoSave: true, directory: 'D:/outputs', fileNameTemplate: '{{index}}', collisionPolicy: 'increment' },
            status: 'pending', files: [] },
    };
    const context: ProductionOutputContext = { session: {}, ready: true, projectId: 'project-a',
        nodes: [{ id: 'out', type: 'gen-image', x: 0, y: 0, width: 200, height: 200, content: 'https://example.test/output.png' }],
        connections: [], history: [] };
    const state = { run: run as ProductionRun | null, context, hidden: false, checkpoints: new Map<string | null, ProductionRun>() };
    const runtime: ProductionOutputRuntime = {
        context: () => state.context, activeRun: () => state.hidden ? null : state.run, retainedRun: () => state.run,
        jobs: vi.fn(() => [{ id: 'job', runId: run.id, projectId: 'project-a', taskId: 'task', nodeId: 'out',
            action: 'run_generation' as const, status: 'completed' as const, currentStep: 'completed',
            priority: 'medium' as const, dependsOn: [], createdAt: 1100, finishedAt: 1200 }]),
        publish: vi.fn((next) => { state.run = next; }),
        checkpoint: vi.fn((next) => { state.checkpoints.set(next.projectId ?? null, next); }),
        readCheckpoint: (projectId) => state.checkpoints.get(projectId) ?? null,
        save: vi.fn(async () => ({ files: [], skipped: [] })),
        success: vi.fn(), error: vi.fn(), openCenter: vi.fn(), report: vi.fn(),
        schedule: (callback, ms) => setTimeout(callback, ms) as unknown as number,
        cancel: (timer) => clearTimeout(timer),
    };
    return { state, runtime, run };
}
export const deliveredFile = (index = 0) => ({
    nodeId: 'out', sourceKey: 'out:' + index, fileName: index + '.png', path: 'D:/outputs/' + index + '.png', savedAt: 2000,
});
export function deferred<T>() {
    let resolve!: (value: T) => void, reject!: (error: unknown) => void;
    const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
}

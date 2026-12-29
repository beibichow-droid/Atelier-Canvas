import type { CanvasNode, Connection, HistoryItem } from '../../types';
import type { ProductionRun } from '../../utils/productionRun';
import type { ProductionJob } from '../../utils/productionJobQueue';
import type { saveProductionRunOutputs } from '../../utils/productionRecipeOutput';

export interface ProductionOutputContext {
    session: object;
    projectId: string | null;
    ready: boolean;
    nodes: CanvasNode[];
    connections: Connection[];
    history: HistoryItem[];
}
export interface ProductionOutputRuntime {
    context(): ProductionOutputContext;
    activeRun(): ProductionRun | null;
    retainedRun(): ProductionRun | null;
    jobs(runId: string): ProductionJob[];
    publish(run: ProductionRun): void;
    checkpoint(run: ProductionRun): void;
    readCheckpoint(projectId: string | null): ProductionRun | null;
    save: typeof saveProductionRunOutputs;
    success(message: string): void;
    error(message: string, duration?: number): void;
    openCenter(runId: string): void;
    schedule(callback: () => void, ms: number): number;
    cancel(timer: number): void;
    report(error: unknown): void;
}
export function sameOutputRun(a: ProductionRun | null, b: ProductionRun): a is ProductionRun {
    return !!a && a.id === b.id && (a.projectId ?? null) === (b.projectId ?? null);
}
export function ownsOutputDocument(context: ProductionOutputContext, run: ProductionRun) {
    return context.ready && context.projectId === (run.projectId ?? null);
}

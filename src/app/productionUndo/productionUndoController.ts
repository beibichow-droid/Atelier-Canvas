import type { CanvasNode, Connection } from '../../types';
import type { prepareProductionRunUndo } from '../../utils/productionRunUndo';
import type { GenerationDocumentSession } from '../generation/generationDocumentSession';

export interface ProductionUndoRuntime {
    document: GenerationDocumentSession;
    nodes(): CanvasNode[];
    connections(): Connection[];
    revision(): number;
    prepare: typeof prepareProductionRunUndo;
    commit(nodes: CanvasNode[], connections: Connection[]): void;
    invalidate(): void;
    flush(): void;
    schedule(callback: () => void): number;
    cancel(timer: number): void;
    success(message: string): void;
    error(message: string, duration?: number): void;
    applied(runId: string, changedCount: number): void;
}
export function createProductionUndoController(read: () => ProductionUndoRuntime) {
    const timers = new Map<number, ProductionUndoRuntime>();
    let active = true, epoch = 0;
    return {
        activate() { active = true; },
        execute(detail?: { runId?: string; expectedRevision?: number }) {
            const runId = String(detail?.runId || '').trim(); if (!active || !runId) return;
            const r = read(), lease = r.document.lease();
            if (!lease.isCurrent()) { r.error('画布项目尚未就绪，暂不能撤销生产变化'); return; }
            const plan = r.prepare({ runId, currentNodes: r.nodes(), currentConnections: r.connections(),
                currentRevision: r.revision(), expectedRevision: detail?.expectedRevision });
            if (!plan.ok) { r.error(plan.message, plan.reason === 'canvas_changed' ? 8000 : 4000); return; }
            r.commit(plan.nodes, plan.connections); r.invalidate();
            const origin = epoch;
            const timer = r.schedule(() => { timers.delete(timer); if (active && origin === epoch && lease.isCurrent()) r.flush(); });
            timers.set(timer, r);
            const count = plan.restoredNodeIds.length + plan.removedNodeIds.length + plan.restoredConnectionIds.length + plan.removedConnectionIds.length;
            r.success(`已撤销本次生产变化（${count} 项）`); r.applied(runId, count);
        },
        dispose() { active = false; epoch++; for (const [timer, r] of timers) r.cancel(timer); timers.clear(); },
    };
}

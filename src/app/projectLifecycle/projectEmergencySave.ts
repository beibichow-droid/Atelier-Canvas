import type { UseProjectManagerAutosaveParams } from '../../hooks/useProjectManagerAutosave';
import type { GenerationDocumentSession } from '../generation/generationDocumentSession';

export interface ProjectEmergencySaveRuntime {
    document: GenerationDocumentSession;
    projectId: string | null;
    projectName: string | null;
    fallbackName: string;
    flushAutosave(): Promise<boolean>;
    save: UseProjectManagerAutosaveParams['saveProject'];
    /** Legacy owners only; receipt-aware persistence confirms the saved source itself. */
    markClean?(): void;
    now(): Date;
    report(reason: string | undefined, error: unknown): void;
}
export function createProjectEmergencySave(read: () => ProjectEmergencySaveRuntime) {
    return {
        flushAutosave() {
            const runtime = read();
            const lease = runtime.document.lease();
            return lease.isCurrent() && lease.projectId === runtime.projectId ? runtime.flushAutosave() : Promise.resolve(false);
        },
        async save(reason?: string): Promise<string | null> {
            const runtime = read(), lease = runtime.document.lease();
            if (!lease.isCurrent() || lease.projectId !== runtime.projectId) return null;
            try {
                if (runtime.projectId && runtime.projectName) {
                    if (await runtime.flushAutosave()) return `project:${runtime.projectId}`;
                    // A failed flush must not fall through into a save in a newly opened project.
                    if (!lease.isCurrent()) return null;
                }
                const name = (runtime.projectName || runtime.fallbackName || '').trim() ||
                    `紧急保存_${runtime.now().toISOString().slice(0, 19).replace(/[:T]/g, '-')}`;
                const id = await runtime.save(name, runtime.projectId || undefined, { saveMode: 'workflow+assets', silent: true });
                if (!id) return null;
                if (lease.isCurrent()) runtime.markClean?.();
                return `project:${id}`;
            } catch (error) {
                runtime.report(reason, error);
                return null;
            }
        },
    };
}

export interface ProjectSaveHost {
    __qdmFlushProjectAutosave?: () => Promise<boolean>;
    __qdmEmergencySave?: (reason?: string) => Promise<string | null>;
}
export function registerProjectEmergencySave(host: ProjectSaveHost, api: ReturnType<typeof createProjectEmergencySave>) {
    host.__qdmFlushProjectAutosave = api.flushAutosave;
    host.__qdmEmergencySave = api.save;
    return () => {
        if (host.__qdmFlushProjectAutosave === api.flushAutosave) delete host.__qdmFlushProjectAutosave;
        if (host.__qdmEmergencySave === api.save) delete host.__qdmEmergencySave;
    };
}

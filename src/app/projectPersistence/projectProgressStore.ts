export type ProjectProgress = { percent: number; message: string };
export type ProjectProgressSource = {
    getSnapshot: () => ProjectProgress;
    subscribe: (listener: () => void) => () => void;
};

/** Per-workspace UI state. Never part of a document snapshot or a global singleton. */
export function createProjectProgressStore() {
    let snapshot: ProjectProgress = { percent: 0, message: '' };
    const listeners = new Set<() => void>();
    return {
        getSnapshot: () => snapshot,
        subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
        report: (percent: number, message?: string) => {
            const nextMessage = message || '';
            if (snapshot.percent === percent && snapshot.message === nextMessage) return;
            snapshot = { percent, message: nextMessage };
            listeners.forEach(listener => listener());
        },
    };
}

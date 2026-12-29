import type { ProgressState } from '../../types';
import type { ImportProgress } from './projectImportPreparation';

export function createProjectIOProgress(
    publish: (state: ProgressState) => void = () => {},
    schedule: (callback: () => void, delay: number) => ReturnType<typeof setTimeout> = setTimeout,
    cancel: (id: ReturnType<typeof setTimeout>) => void = clearTimeout,
) {
    let snapshot: ProgressState = { visible: false, progress: 0, status: '', type: 'import' };
    const listeners = new Set<() => void>();
    const update = (state: ProgressState) => {
        const changed = snapshot.visible !== state.visible || snapshot.progress !== state.progress ||
            snapshot.status !== state.status || snapshot.type !== state.type;
        if (changed) snapshot = state;
        publish(state);
        if (changed) listeners.forEach(listener => listener());
    };
    let revision = 0, timer: ReturnType<typeof setTimeout> | undefined;
    const dispose = () => { revision++; if (timer !== undefined) cancel(timer); timer = undefined; };
    const report: ImportProgress = (progress, status, type = 'export') => {
        dispose();
        const own = revision;
        const state: ProgressState = { visible: progress !== 0, progress: Math.max(0, progress), status, type };
        update(state);
        if (progress < 0 || progress >= 100) {
            timer = schedule(() => {
                if (revision !== own) return;
                timer = undefined; update({ ...state, visible: false });
            }, progress < 0 ? 3000 : 500);
        }
    };
    return { report, dispose, getSnapshot: () => snapshot,
        subscribe: (listener: () => void) => {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        },
    };
}

export type ProjectIOProgressSource = Pick<ReturnType<typeof createProjectIOProgress>, 'getSnapshot' | 'subscribe'>;

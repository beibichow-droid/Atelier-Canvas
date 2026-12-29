import { useCallback, useLayoutEffect, useRef } from 'react';
import type { GenerationDocumentSession } from '../generation/generationDocumentSession';

type Entry = { release: () => void; timer?: ReturnType<typeof setTimeout> };
type HoldOptions = {
    document: GenerationDocumentSession;
    acquireVideoFreeze: () => () => void;
};
type Options = HoldOptions & {
    executeGroup: (id: string) => Promise<void>;
};
/** 每次执行持有自己的冻结；会话失效后迟到结果不能安排新定时器。 */
export function useCanvasHeldExecution({ document, acquireVideoFreeze }: HoldOptions) {
    const entries = useRef(new Set<Entry>());
    useLayoutEffect(() => {
        const clear = () => {
            for (const entry of entries.current) {
                if (entry.timer !== undefined) clearTimeout(entry.timer);
                entry.release();
            }
            entries.current.clear();
        };
        const unsubscribe = document.subscribe(clear);
        return () => { unsubscribe(); clear(); };
    }, [document]);
    return useCallback(async <T,>(task: () => Promise<T>): Promise<T> => {
        const entry: Entry = { release: acquireVideoFreeze() };
        entries.current.add(entry);
        try { return await task(); }
        finally {
            if (entries.current.has(entry)) {
                entry.timer = setTimeout(() => {
                    entries.current.delete(entry);
                    entry.release();
                }, 500);
            }
        }
    }, [acquireVideoFreeze]);
}
export function useCanvasGroupExecution({ document, executeGroup, acquireVideoFreeze }: Options) {
    const hold = useCanvasHeldExecution({ document, acquireVideoFreeze });
    return useCallback(async (id: string) => {
        await hold(() => executeGroup(id));
    }, [executeGroup, hold]);
}

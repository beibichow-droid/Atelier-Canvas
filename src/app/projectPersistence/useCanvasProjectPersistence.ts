import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { useProjectManager, type UseProjectManagerParams } from '../../hooks/useProjectManager';
import type { HistoryItem, ViewState } from '../../types';
import { abandonActivelyGeneratingHistoryForCanvasNodes } from '../../utils/projectOpenGenerationReconcile';
import { useProjectProgressChannel } from './useProjectProgressChannel';

type Params = Omit<UseProjectManagerParams, 'setView' | 'onProgress' | 'onStripped' | 'getHistoryHint' | 'onDetachGeneratingHistory'> & {
    viewRef: MutableRefObject<ViewState>;
    commitView: (view: ViewState) => void;
    historyRef: MutableRefObject<HistoryItem[]>;
    setHistory: Dispatch<SetStateAction<HistoryItem[]>>;
    success: (message: string) => void;
};

/** Canvas integration only: preserve viewport commit and history-detachment contracts. */
export function useCanvasProjectPersistence({ viewRef, commitView, historyRef, setHistory, success, ...document }: Params) {
    const { store: projectProgressStore, onProgress, onStripped } = useProjectProgressChannel(success);
    const setView = useCallback<Dispatch<SetStateAction<ViewState>>>(next => {
        commitView(typeof next === 'function' ? next(viewRef.current) : next);
    }, [commitView, viewRef]);
    const getHistoryHint = useCallback(() => historyRef.current, [historyRef]);
    const onDetachGeneratingHistory = useCallback((ids: string[]) => {
        if (ids.length) setHistory(previous => abandonActivelyGeneratingHistoryForCanvasNodes(previous, ids));
    }, [setHistory]);
    const manager = useProjectManager({ ...document, setView, onProgress, onStripped, getHistoryHint, onDetachGeneratingHistory });
    return { ...manager, projectProgressStore };
}

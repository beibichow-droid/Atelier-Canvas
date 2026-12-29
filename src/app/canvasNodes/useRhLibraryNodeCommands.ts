import { useCallback, useMemo } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { RhAppLibraryItem } from '../../types';
import { upsertRhAppFromNode, upsertRhWorkflowFromNode, type RhAppNodeSaveData, type RhWorkflowNodeSaveData } from './rhLibraryNodeUpdates';

/** 节点仅提交命令；库持久化与面板仍归现有所有者管理。 */
export function useRhLibraryNodeCommands(
    setRhAppLibrary: Dispatch<SetStateAction<RhAppLibraryItem[]>>,
    toastSuccess: (message: string) => void,
) {
    const onSaveToRhLibrary = useCallback((data: RhAppNodeSaveData) => {
        const now = Date.now();
        setRhAppLibrary(previous => upsertRhAppFromNode(previous, data, now));
        toastSuccess('已保存到 RH 应用库');
    }, [setRhAppLibrary, toastSuccess]);
    const onSaveWorkflowToLibrary = useCallback((data: RhWorkflowNodeSaveData) => {
        const now = Date.now();
        setRhAppLibrary(previous => upsertRhWorkflowFromNode(previous, data, now));
        toastSuccess('工作流已保存到 RH AI 应用库');
    }, [setRhAppLibrary, toastSuccess]);
    return useMemo(() => ({ onSaveToRhLibrary, onSaveWorkflowToLibrary }), [
        onSaveToRhLibrary, onSaveWorkflowToLibrary,
    ]);
}

import { useCallback, useRef } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode, Connection, NodeGroup } from '../../types';
import type { useProjectSaveSession } from '../projectLifecycle/useProjectSaveSession';
import { isInvalidStringLengthError } from './projectSnapshotPolicy';
import { prepareProjectInsert } from './prepareProjectInsert';
import { commitProjectInsert, prepareProjectInsertPlacement } from './commitProjectInsert';
import { generateId } from '../../utils/helpers';

type Params = {
    nodes: CanvasNode[];
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    setConnections: Dispatch<SetStateAction<Connection[]>>;
    setGroups: Dispatch<SetStateAction<NodeGroup[]>>;
    setIsLoading: Dispatch<SetStateAction<boolean>>;
    onProgress?: (percent: number, message: string) => void;
    saveSession: ReturnType<typeof useProjectSaveSession>;
};

/** 当前文档追加。打开/清空会 replace 保存会话；插入只 capture。不用 document.lease：setIsLoading 会把同一文档标成 loading。 */
export function useProjectInsert({
    nodes, setNodes, setConnections, setGroups, setIsLoading, onProgress, saveSession,
}: Params) {
    const nodesRef = useRef(nodes);
    nodesRef.current = nodes;
    const revisionRef = useRef(0);
    return useCallback(async (id: string) => {
        const submission = saveSession.capture();
        if (!submission) return;
        const own = ++revisionRef.current;
        const isCurrent = () => own === revisionRef.current && submission.isCurrent();
        const progress = (percent: number, message: string) => {
            if (isCurrent()) onProgress?.(percent, message);
        };
        setIsLoading(true);
        progress(0, '正在加载...');
        try {
            const loaded = await prepareProjectInsert({ id, isCurrent, progress });
            if (!loaded || !isCurrent()) return;
            if (loaded.nodes.length === 0) {
                progress(100, '该项目无节点');
                return;
            }
            const placed = prepareProjectInsertPlacement(loaded, generateId, nodesRef.current);
            commitProjectInsert(placed, { setNodes, setConnections, setGroups }, isCurrent);
            if (isCurrent()) progress(100, '');
        } catch (error) {
            if (!isCurrent()) return;
            if (isInvalidStringLengthError(error)) {
                throw new Error('项目数据过大，无法加载。请尝试用较少的画布素材重新保存后再插入。');
            }
            throw error;
        } finally {
            if (isCurrent()) {
                setIsLoading(false);
                onProgress?.(0, '');
            }
        }
    }, [setNodes, setConnections, setGroups, setIsLoading, onProgress, saveSession]);
}

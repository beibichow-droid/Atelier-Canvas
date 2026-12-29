import { useCallback, useRef, useState } from 'react';
import type { CanvasNode } from '../../../types';
import { createFusionBoard, readFusionBoard, type FusionBoard } from '../../../utils/imageFusionBoard';

const HISTORY_LIMIT = 50;
type Snapshot = Pick<FusionBoard, 'members' | 'annotations'>;
const snapshotOf = (board: FusionBoard): Snapshot => ({ members: board.members, annotations: board.annotations });

/**
 * 成员与注释共用一条撤销栈。画板尺寸跟着节点外框走（画布原生手柄），
 * 提示词、模式、模型这类偏好也不进栈。
 */
export function useFusionBoardState(node: CanvasNode, updateNode: (id: string, updates: Partial<CanvasNode>) => void) {
    const board = readFusionBoard(node) || createFusionBoard();
    const current = useRef(board); current.current = board;
    const settingsRef = useRef(node.settings); settingsRef.current = node.settings;
    const past = useRef<Snapshot[]>([]), future = useRef<Snapshot[]>([]);
    const [, setVersion] = useState(0);

    const write = useCallback((next: FusionBoard) => {
        current.current = next;
        const settings = { ...settingsRef.current, imageFusionBoard: next };
        settingsRef.current = settings;
        updateNode(node.id, { settings });
    }, [node.id, updateNode]);

    const commit = useCallback((patch: Partial<Snapshot>, record = true) => {
        const original = current.current;
        if (record) { past.current = [...past.current.slice(-(HISTORY_LIMIT - 1)), snapshotOf(original)]; future.current = []; }
        setVersion(value => value + 1);
        write({ ...original, ...patch });
    }, [write]);

    const setPreference = useCallback((patch: Partial<Pick<FusionBoard, 'mode' | 'prompt' | 'modelId' | 'platformGroup'>>) => {
        write({ ...current.current, ...patch });
    }, [write]);

    /** 画板尺寸/外框同步：直接写，不进撤销栈 */
    const replace = useCallback((next: FusionBoard) => write(next), [write]);

    const step = useCallback((redo: boolean) => {
        const source = redo ? future : past, destination = redo ? past : future;
        const snapshot = source.current.pop(); if (!snapshot) return;
        destination.current.push(snapshotOf(current.current));
        commit(snapshot, false);
    }, [commit]);

    return {
        board, current, commit, setPreference, replace,
        undo: () => step(false), redo: () => step(true),
        canUndo: past.current.length > 0, canRedo: future.current.length > 0,
    };
}

export type FusionBoardState = ReturnType<typeof useFusionBoardState>;

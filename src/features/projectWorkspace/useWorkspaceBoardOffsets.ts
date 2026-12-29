import { useCallback, useEffect, useRef, useState } from 'react';
import { loadWorkspaceBoard, saveWorkspaceBoard, type WorkspaceBoardState } from './workspaceHarnessPersistence';

type Offsets = WorkspaceBoardState['offsets'];

/** 画板上各资产组框的拖动偏移：按工作台项目分别保存，拖完 400ms 后写盘。 */
export function useWorkspaceBoardOffsets(projectKey: string) {
    const [offsets, setOffsets] = useState<Offsets>({});
    const timer = useRef<ReturnType<typeof setTimeout>>();
    useEffect(() => {
        setOffsets({});
        if (!projectKey) return;
        let cancelled = false;
        void loadWorkspaceBoard(projectKey).then(board => { if (!cancelled && board?.offsets) setOffsets(board.offsets); }).catch(() => {});
        return () => { cancelled = true; };
    }, [projectKey]);
    const persist = useCallback((next: Offsets) => {
        clearTimeout(timer.current);
        timer.current = setTimeout(() => { void saveWorkspaceBoard(projectKey, { offsets: next, updatedAt: Date.now() }).catch(() => {}); }, 400);
    }, [projectKey]);
    const move = useCallback((key: string, dx: number, dy: number) => {
        setOffsets(current => {
            const next = { ...current, [key]: { dx: Math.round(dx), dy: Math.round(dy) } };
            persist(next);
            return next;
        });
    }, [persist]);
    /** 自动整理：清掉所有手动偏移，回到默认书架排布。 */
    const reset = useCallback(() => { setOffsets({}); persist({}); }, [persist]);
    useEffect(() => () => clearTimeout(timer.current), []);
    return { offsets, move, reset };
}

import { useCallback, useEffect, useState } from 'react';
import { subscribeLocalSkillFileWrite } from '../../utils/localSkillFileEvents';
import { listWorkspaceDiskFiles, sameWorkspaceRoot } from './workspaceDiskFiles';
import type { WorkspaceFile } from './workspaceFiles';

/** 连续写盘（一次生成会写素材、提示词、记录三个文件）合并成一次重读。 */
const WRITE_DEBOUNCE_MS = 400;
const EMPTY_FILES: WorkspaceFile[] = [];

/**
 * 工作区目录文件列表。revision 变化（Agent 写过文件、一轮结束）、手动刷新、
 * 或有文件写进这个工作区（后台生图完成后保存原图）时重读。
 * 重读期间保留旧列表，避免列表闪空。
 */
export function useWorkspaceDiskFiles(rootPath: string | null, revision: number) {
    const [result, setResult] = useState<{ root: string; files: WorkspaceFile[]; loading: boolean; error: string }>();
    const [manual, setManual] = useState(0);
    useEffect(() => {
        if (!rootPath) { setResult(undefined); return; }
        let cancelled = false;
        setResult(previous => ({ root: rootPath, files: previous?.root === rootPath ? previous.files : EMPTY_FILES, loading: true, error: '' }));
        listWorkspaceDiskFiles(rootPath)
            .then(files => { if (!cancelled) setResult({ root: rootPath, files, loading: false, error: '' }); })
            .catch(reason => {
                if (!cancelled) setResult(previous => previous && { ...previous, loading: false, error: reason instanceof Error ? reason.message : String(reason) });
            });
        return () => { cancelled = true; };
    }, [rootPath, revision, manual]);
    useEffect(() => {
        if (!rootPath) return;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const unsubscribe = subscribeLocalSkillFileWrite(event => {
            if (!sameWorkspaceRoot(event.rootPath, rootPath)) return;
            clearTimeout(timer);
            timer = setTimeout(() => setManual(value => value + 1), WRITE_DEBOUNCE_MS);
        });
        return () => { clearTimeout(timer); unsubscribe(); };
    }, [rootPath]);
    const refresh = useCallback(() => setManual(value => value + 1), []);
    const current = result?.root === rootPath ? result : undefined;
    return { files: current?.files ?? EMPTY_FILES, loading: current?.loading ?? !!rootPath, error: current?.error ?? '', refresh };
}

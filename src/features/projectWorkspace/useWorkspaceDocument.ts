import { useCallback, useEffect, useRef, useState } from 'react';

export type DocumentStatus = 'ready' | 'saving' | 'conflict' | 'error';
export type DocumentSaveResult = 'saved' | 'unchanged' | 'too_long' | 'conflict' | 'missing' | 'failed';

/** 文档来源：画布节点或工作区文件。live 为 null 表示还没读到。 */
export type WorkspaceDocumentSource = {
    id: string;
    live: string | null;
    max: number;
    write: (content: string) => Promise<void> | void;
};

type Edit = { id: string; baseline: string; draft: string; status: DocumentStatus; error: string };

/**
 * 单个文档的编辑生命周期。以「进入编辑时的正文」作基线：
 * 外部（Agent、画布本身）改了正文而本地有草稿时进入冲突，绝不覆盖草稿；保存中不接受输入。
 */
export function useWorkspaceDocument(source: WorkspaceDocumentSource | null) {
    const live = source?.live ?? null;
    const [edit, setEdit] = useState<Edit | null>(null);
    const editRef = useRef(edit);
    editRef.current = edit;
    const editing = !!edit && edit.id === source?.id;
    const dirty = editing && edit.draft !== edit.baseline;

    useEffect(() => {
        if (edit && edit.id !== source?.id) setEdit(null);
    }, [source?.id, edit]);

    useEffect(() => {
        const current = editRef.current;
        if (!current || current.id !== source?.id || live == null || live === current.baseline || current.status === 'saving') return;
        if (current.draft === current.baseline) setEdit({ ...current, baseline: live, draft: live, status: 'ready', error: '' });
        else if (current.status !== 'conflict') setEdit({ ...current, status: 'conflict', error: '' });
    }, [live, source?.id]);

    const beginEdit = useCallback(() => {
        if (!source || live == null) return false;
        setEdit(current => (current?.id === source.id ? current : { id: source.id, baseline: live, draft: live, status: 'ready', error: '' }));
        return true;
    }, [source, live]);

    const updateDraft = useCallback((draft: string) => {
        setEdit(current => (!current || current.status === 'saving' ? current
            : { ...current, draft, error: '', status: current.status === 'error' ? 'ready' : current.status }));
    }, []);

    const discard = useCallback(() => setEdit(null), []);

    const reloadLatest = useCallback(() => {
        if (live == null || !source) return;
        setEdit({ id: source.id, baseline: live, draft: live, status: 'ready', error: '' });
    }, [live, source]);

    const save = useCallback(async (): Promise<DocumentSaveResult> => {
        const current = editRef.current;
        if (!current || !source || current.id !== source.id || live == null) return 'missing';
        if (current.status === 'conflict' || live !== current.baseline) {
            setEdit({ ...current, status: 'conflict', error: '' });
            return 'conflict';
        }
        if (current.draft === current.baseline) { setEdit(null); return 'unchanged'; }
        if (Array.from(current.draft).length > source.max) {
            setEdit({ ...current, status: 'error', error: `内容超过 ${source.max.toLocaleString()} 字上限。当前修改已保留，请精简后再保存。` });
            return 'too_long';
        }
        setEdit({ ...current, status: 'saving' });
        try {
            await source.write(current.draft);
        } catch (error) {
            // 写入失败时保留草稿，用户可以直接重试。
            setEdit({ ...current, status: 'error', error: `保存失败：${error instanceof Error ? error.message : String(error)}。当前修改已保留，请重试。` });
            return 'failed';
        }
        if (editRef.current?.id === current.id) setEdit(null);
        return 'saved';
    }, [source, live]);

    return {
        content: editing ? edit.draft : live ?? '',
        loading: !!source && live == null,
        editing,
        dirty,
        status: editing ? edit.status : 'ready' as DocumentStatus,
        error: editing ? edit.error : '',
        beginEdit, updateDraft, discard, reloadLatest, save,
    };
}

export type WorkspaceDocumentState = ReturnType<typeof useWorkspaceDocument>;

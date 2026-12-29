import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { ProjectMeta } from '../../utils/projectStore';
import { CACHE_DIRECTORY_READY_EVENT } from '../../utils/nodeCustomization';
import { moveStudioCanvas, nextStudioDefaultName, readStudioProjectsFile, reorderStudioCanvasOrder, STUDIO_PROJECTS_CHANGED_EVENT, writeStudioProjects, type StudioProjectsFile } from './studioProjectTreeStore';
import { startStudioTreeDrag } from './studioTreeDrag';

/** The library and sidebar share the same folder membership and manual order. */
export function useStudioLibraryOrganize(canvases: ProjectMeta[]) {
    const [file, setFile] = useState<StudioProjectsFile>({ projects: [], pinnedCanvasIds: [] });
    const [folder, setFolder] = useState<string | null>(null);
    const [error, setError] = useState('');
    const [ready, setReady] = useState(false);
    const [busy, setBusy] = useState(false);
    const pending = useRef(false);
    const revision = useRef(0);
    const cleanup = useRef<(() => void) | null>(null);
    useEffect(() => {
        let disposed = false;
        const load = async () => {
            if (pending.current) return;
            const request = ++revision.current;
            try {
                const next = await readStudioProjectsFile();
                if (!disposed && request === revision.current) {
                    setFile(next); setReady(true); setError('');
                    setFolder(current => current && !next.projects.some(project => project.id === current) ? null : current);
                }
            } catch (cause) {
                if (!disposed && request === revision.current) { setReady(false); setError(cause instanceof Error ? cause.message : '项目目录读取失败'); }
            }
        };
        void load();
        window.addEventListener(STUDIO_PROJECTS_CHANGED_EVENT, load);
        window.addEventListener(CACHE_DIRECTORY_READY_EVENT, load);
        window.addEventListener('focus', load);
        return () => {
            disposed = true;
            cleanup.current?.();
            window.removeEventListener(STUDIO_PROJECTS_CHANGED_EVENT, load);
            window.removeEventListener(CACHE_DIRECTORY_READY_EVENT, load);
            window.removeEventListener('focus', load);
        };
    }, []);
    const save = async (next: StudioProjectsFile) => {
        if (pending.current || !ready) return;
        pending.current = true;
        revision.current += 1;
        setBusy(true); setError(''); setFile(next);
        try { await writeStudioProjects(next.projects, next.pinnedCanvasIds, next.canvasOrder); }
        catch (cause) { setFile(file); setError(cause instanceof Error ? cause.message : '整理结果保存失败，已恢复原顺序'); }
        finally { pending.current = false; setBusy(false); }
    };
    const press = (id: string, event: PointerEvent<HTMLElement>) => {
        if (!ready || pending.current || event.button !== 0 || (event.pointerType === 'touch' && !event.isPrimary)) return;
        if ((event.target as HTMLElement).closest('.studio-project-menu, .studio-project-more')) return;
        cleanup.current?.();
        cleanup.current = startStudioTreeDrag(event.currentTarget, event, drop => {
            if (drop.placement === 'inside') {
                void save({ ...file, projects: moveStudioCanvas(file.projects, id, drop.id) });
            } else {
                void save({ ...file, canvasOrder: reorderStudioCanvasOrder(canvases, file.canvasOrder || [], id, drop.id, drop.placement) });
            }
        });
    };
    const createFolder = (name: string) => {
        if (!name.trim()) return;
        void save({ ...file, projects: [...file.projects, {
            id: crypto.randomUUID(), name: nextStudioDefaultName(file.projects.map(project => project.name), name.trim()), canvasIds: [], collapsed: false,
        }] });
    };
    return { file, folder, setFolder, error, busy, ready, press, createFolder };
}

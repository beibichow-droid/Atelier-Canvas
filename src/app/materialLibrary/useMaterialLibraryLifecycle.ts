import { useEffect, type Dispatch, type SetStateAction } from 'react';
import type { CanvasNode } from '../../types';
import { MATERIAL_PATH_REMAPPED_EVENT, type MaterialPathRemappedDetail } from '../../utils/materialLibraryPathSync';
import { remapMaterialLibraryNodes } from './materialLibraryDocument';

type Params = {
    panelsOpen: boolean;
    runtimeActive: boolean;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    refreshRoles: () => Promise<unknown>;
    clearPreviews: () => void;
    clearRolePreviews: () => void;
    invalidateRolePreviews: (oldPath: string, newPath: string) => void;
};

/** UI preview lifetime and document reference events; never owns canvas node blobs. */
export function useMaterialLibraryLifecycle({
    panelsOpen, runtimeActive, setNodes, refreshRoles, clearPreviews,
    clearRolePreviews, invalidateRolePreviews,
}: Params) {
    useEffect(() => {
        const onRemapped = (event: Event) => {
            const detail = (event as CustomEvent<MaterialPathRemappedDetail>).detail;
            if (!detail || typeof detail.oldPath !== 'string' || typeof detail.newPath !== 'string') return;
            invalidateRolePreviews(detail.oldPath, detail.newPath);
            if (runtimeActive) void refreshRoles();
            setNodes(previous => remapMaterialLibraryNodes(previous, detail));
        };
        window.addEventListener(MATERIAL_PATH_REMAPPED_EVENT, onRemapped);
        return () => window.removeEventListener(MATERIAL_PATH_REMAPPED_EVENT, onRemapped);
    }, [runtimeActive, setNodes, refreshRoles, invalidateRolePreviews]);

    useEffect(() => {
        if (panelsOpen) return;
        clearPreviews();
        clearRolePreviews();
    }, [panelsOpen, clearPreviews, clearRolePreviews]);

    useEffect(() => {
        window.addEventListener('canvasSessionMemoryReclaimed', clearPreviews);
        return () => window.removeEventListener('canvasSessionMemoryReclaimed', clearPreviews);
    }, [clearPreviews]);
}

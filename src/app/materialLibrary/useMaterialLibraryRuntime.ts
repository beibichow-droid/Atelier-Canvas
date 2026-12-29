import { useMemo, type Dispatch, type SetStateAction } from 'react';
import type { CanvasNode } from '../../types';
import { useMaterialLibrary } from '../../hooks/useMaterialLibrary';
import { useAiRoleLibrary } from '../../hooks/useAiRoleLibrary';
import { clearAllMaterialPreviewCache, invalidateMaterialPreviewCache } from '../../utils/aiRoleMaterialPreviewCache';
import { hasMaterialLibraryReferences } from './materialLibraryDocument';
import { useMaterialLibraryLifecycle } from './useMaterialLibraryLifecycle';
import { useMaterialLibraryCanvasBridge, type UseMaterialLibraryCanvasBridgeParams } from '../useMaterialLibraryCanvasBridge';

type Params = {
    nodes: CanvasNode[];
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    materialLibraryOpen: boolean;
    aiRoleLibraryOpen: boolean;
    saveToMaterialLibraryOpen: boolean;
    canvas: Omit<UseMaterialLibraryCanvasBridgeParams, 'materialLibrary' | 'aiRoleLibrary'>;
};

/** App composition boundary. Visibility remains in App because it also controls canvas layout. */
export function useMaterialLibraryRuntime({
    nodes, setNodes, materialLibraryOpen, aiRoleLibraryOpen, saveToMaterialLibraryOpen, canvas,
}: Params) {
    const panelsOpen = materialLibraryOpen || aiRoleLibraryOpen || saveToMaterialLibraryOpen;
    const runtimeActive = useMemo(() => panelsOpen || hasMaterialLibraryReferences(nodes), [panelsOpen, nodes]);
    const materialLibrary = useMaterialLibrary({ enabled: runtimeActive });
    const aiRoleLibrary = useAiRoleLibrary({
        rootPath: materialLibrary.rootPath,
        tree: materialLibrary.tree,
        allFolders: materialLibrary.allFolders,
        importImageFiles: materialLibrary.importImageFiles,
        getPreviewUrl: materialLibrary.getPreviewUrl,
        writeBlobToFolder: materialLibrary.writeBlobToFolder,
        renameAsset: materialLibrary.renameAsset,
    }, { enabled: runtimeActive });
    useMaterialLibraryLifecycle({
        panelsOpen, runtimeActive, setNodes,
        refreshRoles: aiRoleLibrary.refresh,
        clearPreviews: materialLibrary.clearAllPreviews,
        clearRolePreviews: clearAllMaterialPreviewCache,
        invalidateRolePreviews: invalidateMaterialPreviewCache,
    });
    const actions = useMaterialLibraryCanvasBridge({ materialLibrary, aiRoleLibrary, ...canvas });
    return { materialLibrary, aiRoleLibrary, actions };
}

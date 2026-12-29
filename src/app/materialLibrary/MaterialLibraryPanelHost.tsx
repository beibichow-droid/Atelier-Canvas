import { useEffect, type Dispatch, type SetStateAction } from 'react';
import type { useMaterialLibrary } from '../../hooks/useMaterialLibrary';
import type { MaterialLibraryAsset } from '../../config/materialLibrary';
import { LazyMaterialLibrarySidebar, MountWhen } from '../lazyDeferredUi';
import { bindMaterialLibraryNavigation } from './materialLibraryNavigation';
import { useMaterialDirectoryPanelState } from '../../hooks/materialLibrary/useMaterialDirectory';

/** View adapter only. Keeps lazy mounting and existing sidebar command contracts. */
type Props = {
    open: boolean;
    isDark: boolean;
    library: ReturnType<typeof useMaterialLibrary>;
    setOpen: Dispatch<SetStateAction<boolean>>;
    setRolesOpen: Dispatch<SetStateAction<boolean>>;
    refresh: () => Promise<void>;
    insert: (asset: MaterialLibraryAsset) => Promise<void>;
    insertMany?: (assets: MaterialLibraryAsset[]) => Promise<void>;
    onOpenEagleLibrary?: () => void;
};
export function MaterialLibraryPanelHost(props: Props) {
    useEffect(() => bindMaterialLibraryNavigation({
        openMaterial: () => props.setOpen(true),
        closeRoles: () => props.setRolesOpen(false),
    }), [props.setOpen, props.setRolesOpen]);
    return <MountWhen show={props.open}><MaterialLibraryPanelContent {...props} /></MountWhen>;
}

function MaterialLibraryPanelContent({ open, isDark, library, setOpen, setRolesOpen, refresh, insert, insertMany, onOpenEagleLibrary }: Props) {
    const { selectedFolderPath, loading, error } = useMaterialDirectoryPanelState(library.directoryState);
    return (
        <LazyMaterialLibrarySidebar
            open={open} isDark={isDark}
            rootPath={library.rootPath} tree={library.tree}
            loading={loading} error={error}
            selectedFolderPath={selectedFolderPath} allFolders={library.allFolders}
            onClose={() => setOpen(false)} onSelectFolder={library.setSelectedFolderPath}
            onChooseRoot={library.chooseRoot} onRefresh={refresh}
            onCreateFolder={library.createFolder} onRenameFolder={library.renameFolder}
            onMoveFolder={library.moveFolder} onDuplicateFolder={library.duplicateFolder}
            onDeleteFolder={library.deleteFolder} onRenameAsset={library.renameAsset}
            onMoveAsset={library.moveAsset} onDuplicateAsset={library.duplicateAsset}
            onDeleteAsset={library.deleteAsset} getPreviewUrl={library.getPreviewUrl}
            getPreviewFallbackUrl={library.getPreviewFallbackUrl} onInvalidateAssetPreview={library.clearPreviewFor}
            onImportFiles={library.importFiles} onInsertAsset={insert} onInsertAssets={insertMany}
            onOpenAiRoleLibrary={() => setRolesOpen(true)}
            onOpenEagleLibrary={onOpenEagleLibrary}
        />
    );
}

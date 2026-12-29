import type { ComponentProps } from 'react';
import type { useMaterialLibrary } from '../../hooks/useMaterialLibrary';
import { useMaterialDirectoryPanelState } from '../../hooks/materialLibrary/useMaterialDirectory';
import { LazySaveToMaterialLibraryModal, MountWhen } from '../lazyDeferredUi';

type Props = {
    open: boolean;
    isDark: boolean;
    library: ReturnType<typeof useMaterialLibrary>;
    onClose: () => void;
    onConfirm: ComponentProps<typeof LazySaveToMaterialLibraryModal>['onConfirm'];
};

export function SaveToMaterialLibraryHost(props: Props) {
    return <MountWhen show={props.open}><SaveToMaterialLibraryContent {...props} /></MountWhen>;
}

function SaveToMaterialLibraryContent({ open, isDark, library, onClose, onConfirm }: Props) {
    const { selectedFolderPath } = useMaterialDirectoryPanelState(library.directoryState);
    return <LazySaveToMaterialLibraryModal isOpen={open} isDark={isDark}
        rootPath={library.rootPath} tree={library.tree} selectedFolderPath={selectedFolderPath}
        onClose={onClose} onSelectFolder={library.setSelectedFolderPath}
        onChooseRoot={library.chooseRoot} onCreateFolder={library.createFolder}
        onRenameFolder={library.renameFolder} onDeleteFolder={library.deleteFolder}
        onConfirm={onConfirm} getPreviewUrl={library.getPreviewUrl}
    />;
}

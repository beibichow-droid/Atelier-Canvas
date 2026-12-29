import type { MaterialLibraryFolder } from '../../config/materialLibrary';

/** Failed/stale scans are not empty libraries. Check ownership at the consumption boundary too. */
export async function refreshMaterialLibraries(ports: {
    clearRolePreviews: () => void;
    clearPreviews: () => void;
    scan: () => Promise<MaterialLibraryFolder[] | undefined>;
    isCurrent: (folders: MaterialLibraryFolder[]) => boolean;
    syncRoles: (folders: MaterialLibraryFolder[]) => Promise<unknown>;
}): Promise<void> {
    ports.clearRolePreviews();
    ports.clearPreviews();
    const folders = await ports.scan();
    if (!folders || !ports.isCurrent(folders)) return;
    await ports.syncRoles(folders);
}

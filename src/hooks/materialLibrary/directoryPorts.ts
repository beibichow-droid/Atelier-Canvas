import { loadMaterialLibraryTree } from '../../config/materialLibrary';
import type { MaterialDirectoryPorts } from './directoryController';

export const loadMaterialDirectory: MaterialDirectoryPorts['load'] = async root => {
    try {
        const { migrateMaterialBackupOssIndexEncoding } = await import('../../utils/materialLibraryBackupOssIndex');
        migrateMaterialBackupOssIndexEncoding();
    } catch { /* optional legacy index migration */ }
    return loadMaterialLibraryTree(root);
};

export const syncScannedMaterialBackupIndex: NonNullable<MaterialDirectoryPorts['afterScan']> = async (folders, isCurrent) => {
    const { loadMaterialOssBackupSettings } = await import('../../utils/materialOssBackup');
    if (!isCurrent() || !loadMaterialOssBackupSettings().enabled) return;
    const { getMaterialBackupOssIndexEntry, saveMaterialBackupOssIndexBatch } = await import('../../utils/materialLibraryBackupOssIndex');
    if (!isCurrent()) return;
    const batch: Record<string, string> = {};
    for (const folder of folders) {
        for (const asset of folder.assets) {
            if (asset.kind !== 'image' && asset.kind !== 'video') continue;
            const existing = getMaterialBackupOssIndexEntry(asset.path);
            if (existing?.remoteUrl) batch[asset.path] = existing.remoteUrl;
        }
    }
    if (isCurrent() && Object.keys(batch).length > 0) saveMaterialBackupOssIndexBatch(batch);
};

import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { readLocalFileAsBlob, type PoseReferenceItem } from '../config/poseReferenceLibrary';
import { getBorrowedLocalObjectUrl } from '../utils/localObjectUrlRegistry';
import { getEagleItemFilePath } from './eagleService';

async function originalPath(item: PoseReferenceItem): Promise<string> {
    const path = item.filePath || await getEagleItemFilePath(item.id.replace(/^eagle:/, ''));
    if (!path) throw new Error('无法读取 Eagle 原文件');
    return path;
}

export async function getEagleContentUrl(item: PoseReferenceItem): Promise<string> {
    const path = await originalPath(item);
    if (!item.kind || item.kind === 'image') {
        // 图片沿用已可用的 readFile 通道，避免 WebView 的 asset 协议拒绝原图路径。
        const url = await getBorrowedLocalObjectUrl(`eagle-original:${path}:${item.modificationTime || 0}`, async () => {
            try {
                return await readLocalFileAsBlob(path, false);
            } catch (error) {
                const latest = await getEagleItemFilePath(item.id.replace(/^eagle:/, ''));
                if (!latest || latest === path) throw error;
                return readLocalFileAsBlob(latest, false);
            }
        });
        if (!url) throw new Error('无法读取 Eagle 原图');
        return url;
    }
    await invoke('allow_asset_protocol_directory', { path: path.replace(/[/\\][^/\\]+$/, '') });
    return convertFileSrc(path);
}

export async function revealEagleFile(item: PoseReferenceItem): Promise<void> {
    const path = await originalPath(item);
    await invoke('open_folder_in_explorer', { path: path.replace(/[/\\][^/\\]+$/, '') });
}

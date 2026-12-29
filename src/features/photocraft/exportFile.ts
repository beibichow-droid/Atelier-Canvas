import { isTauriApp } from '../../utils/environment';
import { sanitizeDownloadFileName } from '../../utils/downloadFileName';

/** Use the native Save As dialog so every PS export can choose its own destination. */
export async function savePhotoCraftExport(bytes: Uint8Array, filename: string, mime: string): Promise<string | null> {
    const name = sanitizeDownloadFileName(filename);
    if (isTauriApp()) {
        const { save } = await import('@tauri-apps/plugin-dialog');
        const { writeFile } = await import('@tauri-apps/plugin-fs');
        const extension = name.split('.').pop() || '';
        const path = await save({ title: '导出 PS 文件', defaultPath: name,
            filters: extension ? [{ name: extension.toUpperCase(), extensions: [extension] }] : undefined });
        if (!path) return null;
        await writeFile(path, bytes);
        return `已导出到「${path}」`;
    }
    const blob = new Blob([new Uint8Array(bytes)], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url; link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    return '已交给浏览器下载';
}

import { downloadFolderHint } from '../download/downloadNotifications';
import { sanitizeDownloadFileName } from '../../utils/downloadFileName';
import { resolveStudioDownloadSource, studioDownloadFileName } from '../../utils/localSkillChatLinks';
import { localSkillPathExists } from '../../utils/localSkillWorkspace';
import { toastCanvasNotice } from '../../utils/toastStore';

function toWindowsPath(path: string): string {
    return /^[a-zA-Z]:\//.test(path) ? path.replace(/\//g, '\\') : path;
}

async function resolveDownloadDirectory(): Promise<string> {
    const { join, documentDir } = await import('@tauri-apps/api/path');
    const { mkdir, exists } = await import('@tauri-apps/plugin-fs');
    const saved = typeof window !== 'undefined'
        ? localStorage.getItem('qiaodoumayi_download_directory')?.trim() || ''
        : '';
    const absolute = !!saved && (saved.startsWith('/') || /^[A-Za-z]:[/\\]/.test(saved) || saved.startsWith('\\\\'));
    let folder = absolute ? saved : await join(await documentDir(), saved || 'Qiaodoumayi_Media');
    try {
        if (!(await exists(folder))) await mkdir(folder, { recursive: true });
    } catch {
        folder = await join(await documentDir(), 'Qiaodoumayi_Media');
        if (!(await exists(folder))) await mkdir(folder, { recursive: true });
    }
    return folder;
}

export function flashStudioDownloadLink(target: EventTarget | null): void {
    const link = (target as Element | null)?.closest?.('[data-studio-download]');
    if (!link) return;
    link.classList.add('is-pressed');
    window.setTimeout(() => link.classList.remove('is-pressed'), 900);
}

export function readStudioDownloadClick(target: EventTarget | null): { fileName: string; href: string } | null {
    const element = target as Element | null;
    const button = element?.closest?.('[data-studio-download]');
    if (button) {
        const fileName = button.getAttribute('data-studio-download') || '';
        if (fileName) return { fileName, href: button.getAttribute('data-studio-download-href') || '' };
    }
    const anchor = element?.closest?.('a');
    const fileName = studioDownloadFileName(anchor?.textContent || '');
    if (!anchor || !fileName) return null;
    return { fileName, href: anchor.getAttribute('href') || '' };
}

/** 把对话里点名的工作区文件复制到用户设置的下载目录。 */
export async function saveStudioChatDownload(options: {
    workspaceRoot: string;
    fileName: string;
    href: string;
    contextPaths?: string[];
}): Promise<void> {
    const source = resolveStudioDownloadSource(options.workspaceRoot, options.href, options.fileName, options.contextPaths || []);
    const notice = (message: string, type?: 'error') => toastCanvasNotice(message, { type, duration: 6000, noticeKey: 'download' });
    if (!source || !(await localSkillPathExists(source))) {
        notice('找不到要下载的文件', 'error');
        return;
    }
    try {
        const { copyFile } = await import('@tauri-apps/plugin-fs');
        const { join } = await import('@tauri-apps/api/path');
        const folder = await resolveDownloadDirectory();
        const dest = await join(folder, sanitizeDownloadFileName(options.fileName));
        await copyFile(toWindowsPath(source), toWindowsPath(dest));
        const saved = typeof window !== 'undefined' ? localStorage.getItem('qiaodoumayi_download_directory') : null;
        notice(`下载完成！成功下载 1 个文件\n${downloadFolderHint(saved, navigator.userAgent)}`);
    } catch (error) {
        notice(error instanceof Error ? error.message : '下载失败', 'error');
    }
}

import { useEffect, useState } from 'react';
import { joinWorkspacePath } from './workspaceDiskFiles';
import type { WorkspaceFile } from './workspaceFiles';

export type WorkspaceFileInfo = { size?: number; createdAt?: number };

const cache = new Map<string, WorkspaceFileInfo>();

/** 文件大小和创建时间（悬停卡片用）。读不到时返回空对象，卡片只显示有的项。 */
export async function statWorkspaceFile(rootPath: string, relPath: string): Promise<WorkspaceFileInfo> {
    const key = `${rootPath}|${relPath}`;
    const hit = cache.get(key);
    if (hit) return hit;
    try {
        const { stat } = await import('@tauri-apps/plugin-fs');
        const info = await stat(joinWorkspacePath(rootPath, relPath));
        const created = info.birthtime ?? info.mtime;
        const value = { size: info.size, createdAt: created ? new Date(created).getTime() : undefined };
        cache.set(key, value);
        return value;
    } catch {
        return {};
    }
}

export function useWorkspaceFileInfo(file: WorkspaceFile | undefined, rootPath: string | null): WorkspaceFileInfo {
    const [info, setInfo] = useState<WorkspaceFileInfo>({});
    useEffect(() => {
        setInfo({});
        if (!file?.relPath || !rootPath) return;
        let cancelled = false;
        void statWorkspaceFile(rootPath, file.relPath).then(value => { if (!cancelled) setInfo(value); });
        return () => { cancelled = true; };
    }, [file?.relPath, rootPath]);
    return info;
}

export function formatBytes(bytes: number | undefined): string {
    if (!bytes) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function formatDateTime(time: number | undefined): string {
    if (!time) return '';
    const date = new Date(time);
    const pad = (value: number) => String(value).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function fileExtension(name: string): string {
    return (/\.([a-z0-9]{1,8})$/i.exec(name)?.[1] || '').toUpperCase();
}

import { useEffect, useState } from 'react';
import { readLocalSkillAudioFile, readLocalSkillImageFile, readLocalSkillVideoFile } from '../../utils/localSkillWorkspace';
import type { WorkspaceFile } from './workspaceFiles';

/**
 * 读工作区素材。缩略图走 Harness 已有的缓存预览（按尺寸缩放、可复用）；原图、视频、音频读成 Blob，
 * 返回的 objectUrl 由调用方释放。
 */
/** 画布和 OSS 记录都直接用公网地址，不先读本地文件。 */
export function workspaceRemoteMediaUrl(file: WorkspaceFile, variant: 'thumb' | 'full'): string {
    const full = /^https?:/i.test(file.mediaUrl) ? file.mediaUrl : '';
    const thumb = /^https?:/i.test(file.thumbUrl) ? file.thumbUrl : '';
    return variant === 'thumb' ? thumb || full : full || thumb;
}

export async function loadWorkspaceMedia(file: WorkspaceFile, rootPath: string, variant: 'thumb' | 'full'): Promise<{ url: string; objectUrl: string }> {
    const remote = workspaceRemoteMediaUrl(file, variant);
    if (remote) return { url: remote, objectUrl: '' };
    if (!file.relPath) return { url: '', objectUrl: '' };
    if (file.kind === 'image') {
        if (variant === 'thumb') {
            const { resolveLocalSkillImageDisplaySrc } = await import('../../utils/localSkillImageDisplay');
            return { url: await resolveLocalSkillImageDisplaySrc(rootPath, file.relPath, { maxDim: 480 }) || '', objectUrl: '' };
        }
        const objectUrl = URL.createObjectURL(await readLocalSkillImageFile(rootPath, file.relPath));
        return { url: objectUrl, objectUrl };
    }
    if (variant === 'thumb') return { url: '', objectUrl: '' };
    const reader = file.kind === 'video' ? readLocalSkillVideoFile : file.kind === 'audio' ? readLocalSkillAudioFile : null;
    if (!reader) return { url: '', objectUrl: '' };
    const objectUrl = URL.createObjectURL(await reader(rootPath, file.relPath));
    return { url: objectUrl, objectUrl };
}

/**
 * 工作区文件的显示地址。
 * 图片缩略图走 Harness 已有的缓存预览（按尺寸缩放、可复用）；原图、视频、音频读成 Blob，卸载时释放。
 * 画布节点自带地址，直接返回。
 */
export function useWorkspaceMediaUrl(file: WorkspaceFile | undefined, rootPath: string | null, variant: 'thumb' | 'full', revision = 0): { url: string; error: string } {
    const [result, setResult] = useState({ id: '', url: '', error: '' });
    const disk = file?.source === 'disk' && file.relPath && rootPath ? file : undefined;
    const fileKey = disk ? `${rootPath}|${disk.relPath}|${variant}` : '';
    // 缩略图走带缓存的预览地址，不随 revision 重读；原图在文件被改写后才需要重读。
    const key = variant === 'full' ? `${fileKey}|${revision}` : fileKey;
    useEffect(() => {
        if (!disk || !rootPath) { setResult({ id: '', url: '', error: '' }); return; }
        let cancelled = false;
        let objectUrl = '';
        // 同一个文件重读时保留旧地址，换文件才清空，切换和刷新都不会闪成灰块。
        setResult(current => (current.id === fileKey ? current : { id: fileKey, url: '', error: '' }));
        const load = async () => {
            const loaded = await loadWorkspaceMedia(disk, rootPath, variant);
            objectUrl = loaded.objectUrl;
            return loaded.url;
        };
        load().then(url => {
            // 卸载后才读完的 Blob 地址也要释放，否则会泄漏。
            if (cancelled) { if (objectUrl) URL.revokeObjectURL(objectUrl); return; }
            setResult({ id: fileKey, url, error: '' });
        })
            .catch(error => { if (!cancelled) setResult({ id: fileKey, url: '', error: error instanceof Error ? error.message : String(error) }); });
        return () => { cancelled = true; if (objectUrl) URL.revokeObjectURL(objectUrl); };
        // key 已包含全部依赖
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);
    if (!file) return { url: '', error: '' };
    const remote = workspaceRemoteMediaUrl(file, variant);
    if (file.source === 'canvas' || remote) return { url: file.source === 'canvas' ? (variant === 'thumb' ? file.thumbUrl : file.mediaUrl) : remote, error: '' };
    return result.id === fileKey ? { url: result.url, error: result.error } : { url: '', error: '' };
}

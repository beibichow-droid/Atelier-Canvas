import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { LightboxHost } from '../../app/LightboxHost';
import { removeToast, toastError, toastLoading, toastSuccess } from '../../utils/toastStore';
import { loadWorkspaceMedia } from './useWorkspaceMediaUrl';
import type { WorkspaceFile } from './workspaceFiles';

/**
 * 双击素材进灯箱：复用画布的 Lightbox（缩放、拖动、下载）。
 * 工作区文件先读成原图 Blob，关闭时释放；画布节点直接用节点地址。
 */
export function WorkspaceLightbox({ file, rootPath, anchor, onClose }: {
    file: WorkspaceFile; rootPath: string | null; anchor: HTMLElement | null; onClose: () => void;
}) {
    const [url, setUrl] = useState(file.source === 'canvas' ? file.mediaUrl : '');
    useEffect(() => {
        if (file.source !== 'disk' || !rootPath) return;
        let cancelled = false, objectUrl = '';
        void loadWorkspaceMedia(file, rootPath, 'full').then(loaded => {
            objectUrl = loaded.objectUrl;
            if (cancelled) { if (objectUrl) URL.revokeObjectURL(objectUrl); return; }
            setUrl(loaded.url);
        }).catch(error => { if (!cancelled) { toastError(error instanceof Error ? error.message : String(error)); onClose(); } });
        return () => { cancelled = true; if (objectUrl) URL.revokeObjectURL(objectUrl); };
    }, [file, rootPath, onClose]);
    if (!url || file.kind === 'document') return null;
    const media = anchor?.querySelector('img');
    const rect = (media || anchor)?.getBoundingClientRect();
    const thumb = media instanceof HTMLImageElement ? media.currentSrc || media.src : '';
    return createPortal(
        <LightboxHost
            item={{ id: `workspace-${file.id}`, type: file.kind === 'audio' ? 'audio' : file.kind, url, originalUrl: url, thumbnailUrl: thumb || file.thumbUrl, title: file.name, status: 'completed' }}
            openingMotion={thumb && rect && rect.width > 0 ? { nodeId: `workspace-${file.id}`, src: thumb, rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height } } : null}
            quickOpen showPromptCopy={false} onClose={onClose}
            toastLoading={toastLoading} toastSuccess={toastSuccess} toastError={toastError} removeToast={removeToast} />,
        document.body,
    );
}

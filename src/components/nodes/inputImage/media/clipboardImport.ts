import type { CanvasNode } from '../../../../types';
import type { MediaTask } from './createFileImportCommand';

export type ClipboardMedia = { file: File } | { path: string };
export function clipboardLocalMediaPath(text: string): string | null {
    let path = text.trim().replace(/^"(.*)"$/, '$1');
    if (/^file:\/\//i.test(path)) {
        try { const url = new URL(path); path = decodeURIComponent(url.pathname);
            path = url.hostname ? `\\\\${url.hostname}${path.replace(/\//g, '\\')}` : path.replace(/^\/(?=[A-Za-z]:)/, '');
        } catch { return null; }
    }
    return /^(?:[A-Za-z]:[/\\]|\\\\)/.test(path) && /\.(mp3|wav|ogg|m4a|aac|flac|opus|mp4|webm|mov|avi|mkv|flv|m4v|jpg|jpeg|png|gif|webp|bmp|svg|avif)$/i.test(path) ? path : null;
}
export function takeClipboardMedia(event: ClipboardEvent): ClipboardMedia | null {
    if (event.defaultPrevented || !event.clipboardData) return null;
    if (event.target instanceof HTMLElement && (event.target.isContentEditable ||
        event.target.closest('input, textarea, select, [role="textbox"]'))) return null;
    for (const item of Array.from(event.clipboardData.items)) {
        const file = item.kind === 'file' ? item.getAsFile() : null;
        if (file) return { file };
    }
    const path = clipboardLocalMediaPath(event.clipboardData.getData('text/plain'));
    return path ? { path } : null;
}
export function createClipboardImport(p: {
    begin: () => MediaTask; node: () => CanvasNode; read: (path: string) => Promise<Blob>;
    file: (file: File, origin: 'paste', options: { task: MediaTask; original: CanvasNode; keepName?: boolean }) => Promise<void>;
    warn: (message: string, error: unknown) => void;
}) {
    return async (payload: ClipboardMedia) => {
        const task = p.begin(), original = p.node();
        if (!task.valid()) return;
        try {
            let file: File;
            if ('file' in payload) file = payload.file;
            else {
                const blob = await p.read(payload.path);
                if (!task.valid()) return;
                file = new File([blob], payload.path.split(/[/\\]/).pop() || 'image.png', { type: blob.type });
            }
            await p.file(file, 'paste', { task, original, keepName: 'path' in payload });
        } catch (error) { if (task.valid()) p.warn('粘贴素材失败', error); }
    };
}

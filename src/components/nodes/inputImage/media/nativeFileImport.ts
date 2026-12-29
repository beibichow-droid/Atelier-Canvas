import type { MediaTask } from './createFileImportCommand';
import type { CanvasNode } from '../../../../types';

export type NativeFileIO = {
    choose: () => Promise<string | null>;
    remember: (path: string) => void;
    read: (path: string) => Promise<Blob>;
};
const lastDirectoryKey = 'input_image_last_dir';
export const defaultNativeFileIO: NativeFileIO = {
    choose: async () => {
        const { open } = await import('@tauri-apps/plugin-dialog');
        let defaultPath: string | undefined;
        try { defaultPath = localStorage.getItem(lastDirectoryKey) || undefined; } catch { /* storage may be unavailable */ }
        const { AUDIO_UPLOAD_EXTS, IMAGE_UPLOAD_EXTS, VIDEO_UPLOAD_EXTS } = await import('../../../../utils/uploadFileMetadata');
        const path = await open({ multiple: false, directory: false, title: '选择媒体', defaultPath,
            filters: [
                { name: '媒体', extensions: [...IMAGE_UPLOAD_EXTS, ...VIDEO_UPLOAD_EXTS, ...AUDIO_UPLOAD_EXTS] },
                { name: '图片', extensions: [...IMAGE_UPLOAD_EXTS] },
                { name: '视频', extensions: [...VIDEO_UPLOAD_EXTS] },
                { name: '音频', extensions: [...AUDIO_UPLOAD_EXTS] },
            ] });
        return typeof path === 'string' ? path : null;
    },
    remember: path => {
        const dir = path.replace(/[/\\][^/\\]+$/, '');
        try { if (dir && dir !== path) localStorage.setItem(lastDirectoryKey, dir); } catch { /* optional preference */ }
    },
    read: async path => { const { readFileAsBlob } = await import('../../../../utils/tauriBinaryIpc'); return readFileAsBlob(path); },
};
export function createNativeFileImport(p: {
    begin: () => MediaTask; checkpoint: () => MediaTask; node: () => CanvasNode; io: () => NativeFileIO;
    importFile: (file: File, origin: 'native', options: { task: MediaTask; path: string; original: CanvasNode }) => Promise<void>;
    warn: (message: string, error: unknown) => void;
}) {
    let dialog = {};
    return async () => {
        const checkpoint = p.checkpoint(), original = p.node(), io = p.io(), token = {};
        dialog = token;
        let valid = () => dialog === token && checkpoint.valid();
        if (!valid()) return;
        try {
            const path = await io.choose();
            if (!path || !valid()) return;
            const task = p.begin(); valid = task.valid;
            io.remember(path);
            const blob = await io.read(path);
            if (!task.valid()) return;
            const file = new File([blob], path.split(/[/\\]/).pop() || 'image.jpg', { type: blob.type || 'image/jpeg' });
            await p.importFile(file, 'native', { task, path, original });
        } catch (error) { if (valid()) p.warn('选择本地图片失败', error); }
    };
}

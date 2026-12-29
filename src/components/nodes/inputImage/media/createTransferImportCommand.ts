import type { CanvasNode, HistoryItem } from '../../../../types';
import type { MediaTask, MediaUpdate } from './createFileImportCommand';
import type { TransferImportIO, MaterialDropResolver } from './transferImportIO';
import { historyMediaSize, transferMediaLayout } from './transferMediaLayout';

type Ports = {
    node: () => CanvasNode; begin: () => MediaTask;
    io: () => TransferImportIO; material: () => MaterialDropResolver | undefined;
    commit: (update: MediaUpdate) => MediaTask;
    patch: (task: MediaTask, update: (node: CanvasNode) => Partial<CanvasNode>) => void;
    file: (file: File, origin: 'drop', options: { task: MediaTask; original: CanvasNode }) => Promise<void>;
    warn: (message: string, error: unknown) => void;
};
/** JSON is data, not instructions. The event adapter snapshots JSON/FileList synchronously. */
export function createTransferImportCommand(p: Ports) {
    return async (json: string, file?: File) => {
        const task = p.begin(), original = p.node(), io = p.io(), material = p.material();
        if (!task.valid()) return;
        try {
            const data = json ? JSON.parse(json) : null;
            if (data?.type === 'material-library-asset' && typeof data.assetPath === 'string' && data.assetPath && material) {
                const resolved = await material(data.assetPath, typeof data.parentPath === 'string' ? data.parentPath : '');
                if (!task.valid() || !resolved) return;
                const title = String(data.assetName || '').replace(/\.[^/.]+$/, '');
                p.commit(node => ({ content: resolved.content, nodeName: title || node.nodeName,
                    settings: { ...resolved.settingsExtras, ...transferMediaLayout(node, original).settings, imageSize: undefined } }));
                return;
            }
            if (data?.type === 'history-item' && data.item && typeof data.item === 'object' && !Array.isArray(data.item)) {
                const item = data.item as HistoryItem;
                const resolved = await io.history(item);
                if (!task.valid() || !resolved) return;
                const size = resolved.mediaType === 'audio' ? undefined : historyMediaSize(resolved.settings, item);
                const accepted = p.commit(node => {
                    const layout = transferMediaLayout(node, original, size);
                    return { ...layout, content: resolved.content, nodeName: resolved.nodeName || node.nodeName || '图片',
                        ...(resolved.videoPosterUrl ? { videoPosterUrl: resolved.videoPosterUrl } : {}),
                        settings: { ...resolved.settings, imageSize: resolved.settings.imageSize, ...layout.settings } };
                });
                if (size || !accepted.valid()) return; // Known intrinsic size never fetches the original merely for layout.
                const blob = String(resolved.settings._blobUrl || '').trim();
                const source = blob.startsWith('blob:') ? blob : resolved.content;
                const probe = resolved.mediaType === 'image' && /^(data:image|blob:|https?:)/.test(source)
                    ? () => io.imageSize(source)
                    : resolved.mediaType === 'video' && blob.startsWith('blob:') ? () => io.videoSize(blob) : null;
                if (probe) {
                    try { const measured = await probe();
                        p.patch(accepted, node => transferMediaLayout(node, original, measured));
                    } catch (error) { if (accepted.valid()) p.warn('历史素材尺寸读取失败', error); }
                }
                return;
            }
        } catch (error) { if (task.valid()) p.warn('拖入素材解析失败', error); }
        if (file && task.valid()) await p.file(file, 'drop', { task, original });
    };
}

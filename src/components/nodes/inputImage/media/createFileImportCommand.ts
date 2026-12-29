import type { CanvasNode } from '../../../../types';
import { calcInputImageNodeDisplaySize } from '../../../../utils/imageOptimizer';
import { notifyInvalidCanvasUpload } from '../../../../utils/uploadFileMetadata';
import type { FileImportIO } from './fileImportIO';

export type MediaTask = { valid: () => boolean };
export type MediaUpdate = Partial<CanvasNode> | ((node: CanvasNode) => Partial<CanvasNode>);
type Ports = {
    node: () => CanvasNode;
    begin: () => MediaTask;
    io: () => FileImportIO;
    upload: (file: File, extra: { nodeName: string; mediaType: 'image' | 'video' | 'audio' }, task: MediaTask) => Promise<boolean>;
    commit: (update: MediaUpdate) => void;
    persist: (file: File, fileName: string, fitOrigin: { width: number; height: number }) => void;
    warn: (message: string, error: unknown) => void;
};
const resetColor = { colorAdjust: undefined, colorAdjustOriginal: undefined, colorAdjustHideCompare: undefined,
    colorAdjustDraft: undefined, colorAdjustLocalAssetId: undefined, lutColor: undefined,
    lutColorOriginal: undefined, lutColorDraft: undefined, lutColorLocalAssetId: undefined };
const resetNativeColor = { colorAdjust: undefined, colorAdjustOriginal: undefined, colorAdjustHideCompare: undefined,
    colorAdjustDraft: undefined, colorAdjustLocalAssetId: undefined };

/** One operation owns preprocessing and upload. Old work cannot start a new media command. */
export function createFileImportCommand(p: Ports) {
    return async (file: File, origin: 'drop' | 'picker' | 'native' | 'paste' = 'picker', options?: {
        task?: MediaTask; path?: string; original?: Pick<CanvasNode, 'width' | 'height'>; keepName?: boolean;
    }) => {
        if (notifyInvalidCanvasUpload(file)) return;
        const task = options?.task ?? p.begin(), original = options?.original ?? p.node(), io = p.io();
        if (!task.valid()) return;
        try {
            const description = await io.describe(file);
            const info = { ...description, nodeName: options?.keepName ? p.node().nodeName || description.nodeName : description.nodeName };
            const { detectAnimatedImageBlob } = await import('../../../../utils/animatedImageDisplay');
            const animated = info.mediaType === 'image'
                ? await detectAnimatedImageBlob(file, file.name)
                : false;
            if (!task.valid()) return;
            if (await p.upload(file, info, task) || !task.valid()) return;
            const content = await io.read(file, origin === 'drop' && info.mediaType === 'image');
            if (!task.valid()) return;
            let size: { width: number; height: number } | undefined;
            if (origin !== 'paste' && info.mediaType === 'image' && content.startsWith('data:image')) {
                try { size = await io.dimensions(content); }
                catch (error) { if (task.valid()) p.warn('导入图片尺寸读取失败', error); }
            }
            if (!task.valid()) return;
            // Fit in the same document transaction as content, never from a late onload callback.
            p.commit(node => {
                const mayFit = node.width === original.width && node.height === original.height;
                const fit = size && mayFit ? calcInputImageNodeDisplaySize(size.width, size.height) : undefined;
                return { content, nodeName: options?.keepName ? node.nodeName : info.nodeName,
                    ...(origin === 'native' ? { _localFilePath: options?.path } : {}),
                    ...(fit ? { width: fit.width, height: fit.height } : {}),
                    ...(origin === 'picker' && info.mediaType === 'video' ? { videoFileName: file.name } : {}),
                    settings: { mediaType: info.mediaType,
                        ...(mayFit ? { hasCustomSize: undefined } : {}),
                        imageSize: size ? `${size.width}×${size.height}` : undefined,
                        ...(animated ? { animatedImage: true } : {}),
                        ...(origin === 'drop' && info.mediaType === 'image' ? { disableThumbnailCreationOnImport: true } : {}),
                        ...(origin === 'paste' ? { disableThumbnailCreationOnImport: true } : {}),
                        ...(origin === 'picker' ? resetColor : {}),
                        ...(origin === 'native' ? resetNativeColor : {}),
                    },
                };
            });
            if (info.mediaType === 'image') p.persist(file, file.name,
                size ? calcInputImageNodeDisplaySize(size.width, size.height) : original);
        } catch (error) { if (task.valid()) p.warn('导入文件失败', error); }
    };
}

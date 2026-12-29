import { readImageDimensions } from '../../../../utils/readImageDimensions';
import { createLogger } from '../../../../utils/logger';
import { extractNodeNameFromFileName, detectUploadFileMediaType } from '../../../../utils/uploadFileMetadata';
const logger = createLogger('InputImageImport');

export type FileImportIO = {
    describe: (file: File) => Promise<{ nodeName: string; mediaType: 'image' | 'video' | 'audio' }>;
    read: (file: File, optimizeImage: boolean) => Promise<string>;
    dimensions: (source: string) => Promise<{ width: number; height: number }>;
};
export function readFileDataUrl(file: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        const clear = () => { reader.onload = null; reader.onerror = null; reader.onabort = null; };
        reader.onload = () => { const result = reader.result; clear();
            if (typeof result === 'string') resolve(result); else reject(new Error('文件读取结果为空')); };
        reader.onerror = () => { const error = reader.error; clear(); reject(error ?? new Error('文件读取失败')); };
        reader.onabort = () => { clear(); reject(new Error('文件读取已取消')); };
        reader.readAsDataURL(file);
    });
}
export const defaultFileImportIO: FileImportIO = {
    describe: async file => {
        return { nodeName: extractNodeNameFromFileName(file.name), mediaType: detectUploadFileMediaType(file) };
    },
    read: async (file, optimizeImage) => {
        const { detectAnimatedImageBlob } = await import('../../../../utils/animatedImageDisplay');
        const animated = await detectAnimatedImageBlob(file, file.name);
        if (optimizeImage && !animated) {
            try {
                const { getMemoryStatus } = await import('../../../../utils/memoryBypass');
                const status = await getMemoryStatus();
                if (file.size > 2 * 1024 * 1024 || status.shouldUseRust) {
                    const { processLargeData } = await import('../../../../utils/largeDataProcessor');
                    const base64 = await processLargeData('process_image', file, {
                        maxDimension: file.size > 10 * 1024 * 1024 ? 1920 : 2560,
                        maxSize: 2 * 1024 * 1024, quality: 0.85,
                    });
                    return `data:image/jpeg;base64,${base64}`;
                }
            } catch (error) { logger.warn('[InputImage] Rust 处理失败，使用原文件', error); }
        }
        return readFileDataUrl(file);
    },
    dimensions: readImageDimensions,
};

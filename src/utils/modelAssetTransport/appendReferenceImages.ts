/**
 * Phase3-B：把参考图经 prepareAssetForModel + multipart 写入 FormData。
 * 失败由调用方 catch 后回退旧 processImageForAPI。
 */

import { prepareAssetForModel } from './prepareAssetForModel';
import { appendPreparedAssetToFormData, toMultipartFile } from './transports/multipartTransport';
import type { PrepareAssetForModelOptions } from './types';

export type ReferenceImageResolveHints = Pick<
    PrepareAssetForModelOptions,
    'assetId' | 'assetIdHints' | 'sourceNode' | 'nodes'
>;

export async function appendReferenceImagesViaPrepare(
    formData: FormData,
    refImages: string[],
    opts: {
        modelId: string;
        fieldName?: string;
        fileNamePrefix?: string;
        resolveHints: (url: string) => ReferenceImageResolveHints;
        /** 可选：对已 materialize 的 Blob 再加工（如 GPT Image 转正方形） */
        transformBlob?: (blob: Blob, index: number) => Promise<Blob>;
    },
): Promise<void> {
    const fieldName = opts.fieldName || 'image';
    const prefix = opts.fileNamePrefix || 'ref';

    for (let i = 0; i < refImages.length; i++) {
        const url = refImages[i];
        const hints = opts.resolveHints(url);
        const prepared = await prepareAssetForModel({
            assetRef: url,
            modelId: opts.modelId,
            purpose: 'image-reference',
            requestedTransportMode: 'direct-file',
            assetId: hints.assetId,
            assetIdHints: hints.assetIdHints,
            sourceNode: hints.sourceNode,
            nodes: hints.nodes,
        });

        if (opts.transformBlob) {
            const part = await toMultipartFile({
                prepared,
                fieldName,
                fileName: `${prefix}_${i}.png`,
            });
            const transformed = await opts.transformBlob(part.file, i);
            const mime = transformed.type || part.mimeType || 'image/png';
            const file =
                typeof File !== 'undefined'
                    ? new File([transformed], `${prefix}_${i}.png`, { type: mime })
                    : transformed;
            formData.append(fieldName, file, `${prefix}_${i}.png`);
        } else {
            await appendPreparedAssetToFormData(formData, {
                prepared,
                fieldName,
                fileName: `${prefix}_${i}.png`,
            });
        }
    }
}

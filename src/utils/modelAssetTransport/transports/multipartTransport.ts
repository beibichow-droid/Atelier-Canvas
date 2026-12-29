/**
 * multipart / File 传输适配器。
 * 从 PreparedModelAsset 得到可 append 到 FormData 的 Blob/File；仅在此时读盘。
 */

import { materializePreparedAssetBlob } from '../prepareAssetForModel';
import type { PreparedModelAsset } from '../types';

export interface MultipartTransportInput {
    prepared: PreparedModelAsset;
    fieldName?: string;
    fileName?: string;
    allowReadVideoBlob?: boolean;
    /** 见 materializePreparedAssetBlob：false 时远程原图不压缩 */
    compressRemote?: boolean;
}

export interface MultipartTransportResult {
    file: File;
    mimeType: string;
    size: number;
    fromLocalFile: boolean;
}

function ensureFile(blob: Blob, fileName: string, mimeType: string): File {
    if (typeof File !== 'undefined' && blob instanceof File) {
        return blob;
    }
    return new File([blob], fileName, { type: mimeType || blob.type || 'application/octet-stream' });
}

export async function toMultipartFile(input: MultipartTransportInput): Promise<MultipartTransportResult> {
    const prepared = input.prepared;
    const fromLocalFile = prepared.type === 'local-file';
    const blob = await materializePreparedAssetBlob(prepared, {
        allowReadVideoBlob: input.allowReadVideoBlob,
        compressRemote: input.compressRemote,
    });
    if (!blob || blob.size <= 0) {
        const hint =
            prepared.type === 'local-file'
                ? prepared.absolutePath
                : prepared.type === 'url'
                  ? prepared.url.slice(0, 96)
                  : prepared.type;
        throw new Error(`multipart 素材为空（0 bytes）：${hint}`);
    }
    const mimeType =
        (prepared.type === 'local-file' && prepared.mimeType) ||
        (prepared.type === 'blob' && prepared.mimeType) ||
        blob.type ||
        'application/octet-stream';
    const fileName =
        input.fileName ||
        (prepared.type === 'blob' ? prepared.fileName : undefined) ||
        (prepared.type === 'local-file'
            ? prepared.absolutePath.split(/[/\\]/).pop() || `upload_${Date.now()}`
            : `upload_${Date.now()}`);
    const file = ensureFile(blob, fileName, mimeType);
    return {
        file,
        mimeType: file.type || mimeType,
        size: file.size,
        fromLocalFile,
    };
}

export async function appendPreparedAssetToFormData(
    formData: FormData,
    input: MultipartTransportInput,
): Promise<MultipartTransportResult> {
    const result = await toMultipartFile(input);
    const field = input.fieldName || 'image';
    formData.append(field, result.file, result.file.name);
    return result;
}

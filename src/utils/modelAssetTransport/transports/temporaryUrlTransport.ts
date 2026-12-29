/**
 * 临时公网 URL 传输：本地/blob → 上传 → TemporaryOssUploadResult。
 * 结果不得写入节点主展示 / 普通 remoteUrl。
 */

import { materializePreparedAssetBlob } from '../prepareAssetForModel';
import { createTemporaryOssUploadResult } from '../temporaryOssAsset';
import type { PreparedModelAsset, TemporaryOssUploadResult } from '../types';

export interface TemporaryUrlTransportInput {
    prepared: PreparedModelAsset;
    /** 已是公网 https 时是否直接返回（仍包成 Temporary 结构供 API，禁止当节点展示） */
    passThroughPublicHttps?: boolean;
    openApiRoot?: string;
    bearerToken?: string;
    uploadCandidates?: string[];
    forceOpenApiFileUpload?: boolean;
    /** 走用户图床上传临时公网 URL */
    useMediaHosting?: boolean;
    fileName?: string;
    allowReadVideoBlob?: boolean;
    ttlMs?: number;
}

function blobToUploadFile(blob: Blob, fileName: string): File {
    const mime = blob.type || 'image/jpeg';
    let ext = 'jpg';
    if (mime.includes('png')) ext = 'png';
    else if (mime.includes('webp')) ext = 'webp';
    else if (mime.includes('gif')) ext = 'gif';
    else if (mime.includes('mp4')) ext = 'mp4';
    else if (mime.includes('webm')) ext = 'webm';
    const name = fileName.includes('.') ? fileName : `${fileName}.${ext}`;
    return new File([blob], name, { type: mime });
}

export async function toTemporaryPublicUrl(
    input: TemporaryUrlTransportInput,
): Promise<TemporaryOssUploadResult> {
    const prepared = input.prepared;

    if (prepared.type === 'url' && /^https?:\/\//i.test(prepared.url)) {
        if (prepared.temporary) {
            return createTemporaryOssUploadResult(prepared.url, {
                objectKey: prepared.objectKey,
                expiresAt: prepared.expiresAt,
                cleanupToken: prepared.cleanupToken,
                ttlMs: input.ttlMs,
            });
        }
        if (input.passThroughPublicHttps !== false && !input.forceOpenApiFileUpload) {
            // 稳定公网：供当次 API；temporary:true 确保展示层拒绝
            return createTemporaryOssUploadResult(prepared.url, {
                ttlMs: input.ttlMs ?? 7 * 24 * 60 * 60 * 1000,
                cleanupToken: undefined,
            });
        }
    }

    if (prepared.type === 'file-id') {
        throw new Error('file-id 类型请使用 fileIdTransport，不能直接换临时 URL');
    }

    const blob = await materializePreparedAssetBlob(prepared, {
        allowReadVideoBlob: input.allowReadVideoBlob,
    });
    const name =
        input.fileName ||
        (prepared.type === 'blob' ? prepared.fileName : undefined) ||
        `temp-upload-${Date.now()}`;
    const file = blobToUploadFile(blob, name);

    if (input.useMediaHosting !== false) {
        const { uploadFileToMediaHostingOss } = await import('../../mediaHostingOss');
        const url = await uploadFileToMediaHostingOss(file);
        return createTemporaryOssUploadResult(url, { ttlMs: input.ttlMs, cleanupToken: url });
    }

    throw new Error('临时 URL 上传需要开启 useMediaHosting');
}

/** 仅返回 URL 字符串（迁移点兼容旧 ensure*HttpUrl） */
export async function toTemporaryPublicUrlString(input: TemporaryUrlTransportInput): Promise<string> {
    const meta = await toTemporaryPublicUrl(input);
    return meta.url;
}

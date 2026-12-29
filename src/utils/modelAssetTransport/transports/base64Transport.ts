/**
 * Base64 传输适配器：仅小图；超限抛 InlineBase64TooLargeError；禁止视频。
 */

import { materializePreparedAssetBlob } from '../prepareAssetForModel';
import {
    assertInlineBase64Allowed,
    assertInlineBase64DataUrlAllowed,
    MAX_INLINE_BASE64_SIZE,
} from '../base64Limits';
import { withAsyncSemaphore } from '../../asyncSemaphore';
import type { PreparedModelAsset } from '../types';

export interface Base64TransportInput {
    prepared: PreparedModelAsset;
    /** true：返回纯 base64（无 data: 前缀），如可灵 */
    pureBase64?: boolean;
    allowReadVideoBlob?: boolean;
    /** 覆盖默认 MAX_INLINE_BASE64_SIZE（如 sdols 官方约 28MB） */
    maxByteSize?: number;
}

export interface Base64TransportResult {
    dataUrl: string;
    pureBase64: string;
    mimeType: string;
    byteSize: number;
}

async function blobToDataUrl(blob: Blob): Promise<string> {
    // 【性能】readAsDataURL 会在主线程创建整份 base64 字符串（4K 参考图可达 20-40MB）。
    // 多个 API 任务并发发送、每个任务多张参考图时，未加闸会叠加多份巨型字符串
    // → 主线程饱和（FPS 砍半）+ 堆尖峰。叶子级信号量串行化（与 OSS 上传路径一致）。
    return withAsyncSemaphore(() =>
        new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(reader.error || new Error('FileReader failed'));
            reader.readAsDataURL(blob);
        })
    );
}

export async function toBase64Payload(input: Base64TransportInput): Promise<Base64TransportResult> {
    const prepared = input.prepared;
    const limit = input.maxByteSize ?? MAX_INLINE_BASE64_SIZE;

    if (prepared.type === 'base64') {
        assertInlineBase64DataUrlAllowed(prepared.dataUrl, limit);
        const comma = prepared.dataUrl.indexOf(',');
        const pure = comma >= 0 ? prepared.dataUrl.slice(comma + 1) : prepared.dataUrl.replace(/^data:[^,]*,/, '');
        return {
            dataUrl: prepared.dataUrl,
            pureBase64: pure,
            mimeType: prepared.mimeType,
            byteSize: Math.floor((pure.length * 3) / 4),
        };
    }

    if (prepared.type === 'local-file' && prepared.size > limit) {
        assertInlineBase64Allowed(prepared.size, prepared.mimeType, limit);
    }

    const blob = await materializePreparedAssetBlob(prepared, {
        allowReadVideoBlob: input.allowReadVideoBlob,
    });
    assertInlineBase64Allowed(blob.size, blob.type || 'application/octet-stream', limit);
    const dataUrl = await blobToDataUrl(blob);
    assertInlineBase64DataUrlAllowed(dataUrl, limit);
    const comma = dataUrl.indexOf(',');
    const pure = comma >= 0 ? dataUrl.slice(comma + 1) : '';
    return {
        dataUrl,
        pureBase64: pure,
        mimeType: blob.type || 'application/octet-stream',
        byteSize: blob.size,
    };
}

export async function toBase64String(input: Base64TransportInput): Promise<string> {
    const r = await toBase64Payload(input);
    return input.pureBase64 ? r.pureBase64 : r.dataUrl;
}

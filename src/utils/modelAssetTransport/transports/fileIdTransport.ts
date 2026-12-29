/**
 * file-id 传输适配器骨架。
 * 本阶段仅定义接口；具体网关 /v1/files → file_id 的模型尚未迁移。
 */

import type { PreparedModelAsset } from '../types';

export interface FileIdTransportInput {
    prepared: PreparedModelAsset;
    /** 上传端点根，例如 OpenAI-compatible /v1/files */
    uploadUrl?: string;
    apiKey?: string;
    purpose?: string;
}

export interface FileIdTransportResult {
    fileId: string;
    temporary: boolean;
    expiresAt?: number;
}

/**
 * Phase3-A：未接真实上传。若 prepared 已是 file-id 则透传；否则抛错提示未迁移。
 */
export async function toFileId(input: FileIdTransportInput): Promise<FileIdTransportResult> {
    if (input.prepared.type === 'file-id') {
        return { fileId: input.prepared.fileId, temporary: true };
    }
    throw new Error(
        'fileIdTransport 尚未接入具体模型上传；请继续走 multipartTransport 或 temporaryUrlTransport，或在后续 Phase 迁移。',
    );
}

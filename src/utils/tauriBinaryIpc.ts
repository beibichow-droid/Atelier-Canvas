/**
 * Tauri 二进制 IPC 辅助
 *
 * 旧链路（read_file_as_base64 / fetch_remote_image_base64 / write_base64_to_file）
 * 的大文件成本：磁盘读 N → base64 编码 1.33N 字符串 → IPC JSON 拷贝 →
 * JS 大字符串 → fetch(dataUrl) 二次解码 → Blob，内存峰值约 4 倍。
 *
 * 新链路：Rust 端 tauri::ipc::Response 直接返回原始字节，前端拿到 ArrayBuffer，
 * 一次 new Blob 即得结果；上行方向 invoke 直接传 Uint8Array。
 *
 * 所有函数失败时自动回退旧 base64 命令（旧版本 Rust 端 / 边缘环境兜底），
 * 行为与原实现完全一致。
 */
import { invoke } from '@tauri-apps/api/core';

/** 与 Rust 端 infer_mime_from_path 保持一致 */
export function inferMimeFromPath(filePath: string): string {
    const lower = filePath.toLowerCase();
    if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
    if (lower.endsWith('.png')) return 'image/png';
    if (lower.endsWith('.gif')) return 'image/gif';
    if (lower.endsWith('.webp')) return 'image/webp';
    if (lower.endsWith('.mp4')) return 'video/mp4';
    if (lower.endsWith('.webm')) return 'video/webm';
    if (lower.endsWith('.mov')) return 'video/quicktime';
    if (lower.endsWith('.mp3')) return 'audio/mpeg';
    if (lower.endsWith('.wav')) return 'audio/wav';
    if (lower.endsWith('.m4a')) return 'audio/mp4';
    return 'application/octet-stream';
}

function coerceBytes(raw: unknown): Uint8Array | null {
    if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
    if (raw instanceof Uint8Array) return raw;
    if (Array.isArray(raw)) return Uint8Array.from(raw as number[]);
    return null;
}

/** TS lib 差异兼容：Uint8Array<ArrayBufferLike> 在部分 lib 版本下不被视作 BlobPart */
export function bytesToBlob(bytes: Uint8Array, type?: string): Blob {
    return new Blob([bytes as unknown as BlobPart], type ? { type } : undefined);
}

async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
    const res = await fetch(dataUrl);
    return res.blob();
}

/**
 * 读取本地文件为 Blob（二进制直达，失败回退 read_file_as_base64）
 */
export async function readFileAsBlob(filePath: string): Promise<Blob> {
    try {
        const raw = await invoke<unknown>('read_file_bytes', { filePath });
        const bytes = coerceBytes(raw);
        if (bytes) return bytesToBlob(bytes, inferMimeFromPath(filePath));
    } catch {
        // 回退旧命令
    }
    const dataUrl = await invoke<string>('read_file_as_base64', { filePath });
    if (!dataUrl) throw new Error(`读取文件失败: ${filePath}`);
    return dataUrlToBlob(dataUrl);
}

/**
 * 读取本地文件为 data URL（兼容需要 data URL 的旧调用点；
 * 注意：该函数仍会产生 base64 字符串，只在确实需要 data URL 时使用）
 */
export async function readFileAsDataUrl(filePath: string): Promise<string> {
    return invoke<string>('read_file_as_base64', { filePath });
}

/**
 * 下载远程图片为 Blob（二进制直达，失败回退 fetch_remote_image_base64）
 */
export async function fetchRemoteImageAsBlob(url: string): Promise<Blob> {
    try {
        const raw = await invoke<unknown>('fetch_remote_image_bytes', { url });
        const bytes = coerceBytes(raw);
        if (bytes) return bytesToBlob(bytes);
    } catch {
        // 回退旧命令
    }
    const dataUrl = await invoke<string>('fetch_remote_image_base64', { url });
    if (!dataUrl || !dataUrl.startsWith('data:')) throw new Error(`下载失败: ${url}`);
    return dataUrlToBlob(dataUrl);
}

/**
 * 将 Blob 写入本地文件（二进制直达，失败回退 write_base64_to_file）
 * 路径经 encodeURIComponent 放入请求头（支持中文路径）
 */
export async function writeBlobToFile(path: string, blob: Blob): Promise<void> {
    let lastErr: unknown = null;
    try {
        const buf = await blob.arrayBuffer();
        // Tauri 2: 第 2 参传 ArrayBuffer 才会被识别为 InvokeBody::Raw；
        // 传 Uint8Array 在部分 webview 路径下会被当成 JSON 对象序列化，导致 Rust 端
        // request.body() != Raw，报「期望二进制请求体」。
        await invoke('write_bytes_to_file', buf, {
            headers: { 'x-file-path': encodeURIComponent(path) },
        });
        return;
    } catch (e) {
        lastErr = e;
        // 回退旧命令
    }
    try {
        const dataUrl = await new Promise<string>((resolve, reject) => {
            const r = new FileReader();
            r.onloadend = () => resolve(r.result as string);
            r.onerror = () => reject(new Error('blob to data url failed'));
            r.readAsDataURL(blob);
        });
        // Rust 端签名是 `fn write_base64_to_file(params: WriteBase64Params)`，
        // Tauri 2 对单参命令要求 JS 端按形参名包一层（这里就是 `params`），
        // 之前直接传 `{ path, base64Data }` 会报 `missing required key 'params'`。
        await invoke('write_base64_to_file', {
            params: { path, base64Data: dataUrl },
        });
    } catch (fallbackErr) {
        // 把主路径的失败原因合并抛出，便于排查
        const msg = lastErr ? `binary IPC failed (${String(lastErr)}); base64 fallback also failed: ${String(fallbackErr)}` : String(fallbackErr);
        throw new Error(msg);
    }
}

/** 原子替换写入：先写 .tmp 再 rename，失败时保留旧正式文件 */
export async function writeBlobToFileAtomic(path: string, blob: Blob, options?: { requireAtomic?: boolean }): Promise<void> {
    try {
        const buf = await blob.arrayBuffer();
        await invoke('write_bytes_file_atomic', buf, {
            headers: { 'x-file-path': encodeURIComponent(path) },
        });
        return;
    } catch (error) {
        if (options?.requireAtomic) throw error;
        // 旧版 Rust 或未注册命令时回退普通写盘
    }
    await writeBlobToFile(path, blob);
}

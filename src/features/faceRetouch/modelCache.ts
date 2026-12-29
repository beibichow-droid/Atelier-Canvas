import { exists, mkdir, readFile, writeFile } from '@tauri-apps/plugin-fs';
import { localCacheManager } from '../../hooks/useCacheDirectory';

/** 用户缓存目录下的子文件夹。人脸 / 姿态模型默认从这里读。 */
const FOLDER = 'face-retouch';

function joinPath(base: string, ...parts: string[]): string {
    const normalized = base.replace(/\\/g, '/').replace(/\/+$/, '');
    return [normalized, ...parts].join('/').replace(/\/+/g, '/');
}

async function readCached(fileName: string): Promise<Uint8Array | null> {
    await localCacheManager.ensureRestored();
    const root = localCacheManager.getDirectoryPathTauri();
    if (root) {
        const path = joinPath(root, FOLDER, fileName);
        if (!(await exists(path))) return null;
        const bytes = new Uint8Array(await readFile(path));
        return bytes.byteLength > 1024 ? bytes : null;
    }
    const handle = localCacheManager.getDirectoryHandle();
    if (!handle) return null;
    try {
        const dir = await handle.getDirectoryHandle(FOLDER);
        const file = await (await dir.getFileHandle(fileName)).getFile();
        const bytes = new Uint8Array(await file.arrayBuffer());
        return bytes.byteLength > 1024 ? bytes : null;
    } catch {
        return null;
    }
}

async function writeCached(fileName: string, bytes: Uint8Array): Promise<void> {
    const root = localCacheManager.getDirectoryPathTauri();
    if (root) {
        const dir = joinPath(root, FOLDER);
        if (!(await exists(dir))) await mkdir(dir, { recursive: true });
        await writeFile(joinPath(dir, fileName), bytes);
        return;
    }
    const handle = localCacheManager.getDirectoryHandle();
    if (!handle) return;
    const dir = await handle.getDirectoryHandle(FOLDER, { create: true });
    const file = await dir.getFileHandle(fileName, { create: true });
    const writable = await file.createWritable();
    const payload = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    await writable.write(new Blob([payload as ArrayBuffer]));
    await writable.close();
}

/** 先读缓存目录里的模型；没有再下载并写入。未设置缓存目录时只下载到内存。 */
export async function loadModelBytes(fileName: string, url: string): Promise<Uint8Array> {
    const cached = await readCached(fileName).catch(() => null);
    if (cached) return cached;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`模型下载失败 (${response.status})`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    await writeCached(fileName, bytes).catch(() => undefined);
    return bytes;
}

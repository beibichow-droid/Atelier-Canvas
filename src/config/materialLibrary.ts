import { teachingDraftKey } from '../utils/teachingMode';
import { open } from '@tauri-apps/plugin-dialog';
import { join } from '@tauri-apps/api/path';
import { readDir, readFile, writeFile, mkdir, remove, rename, stat, copyFile } from '@tauri-apps/plugin-fs';

export type MaterialLibraryKind = 'image' | 'video' | 'audio' | 'file';

export interface MaterialLibraryAsset {
    id: string;
    name: string;
    path: string;
    kind: MaterialLibraryKind;
    size?: number;
    createdAt?: number;
    modifiedAt?: number;
}

export interface MaterialLibraryFolder {
    id: string;
    name: string;
    path: string;
    children: MaterialLibraryFolder[];
    assets: MaterialLibraryAsset[];
}

const ROOT_KEY = 'material_library_root_path';

const MATERIAL_LIBRARY_DEFAULT_FOLDER_TRANSLATIONS = [
    ['Favorites', '收藏'],
    ['Character', '角色'],
    ['Scene', '场景'],
    ['Item', '物品'],
    ['Style', '风格'],
    ['Sound Effect', '音效'],
    ['Others', '其他'],
] as const;

export const MATERIAL_LIBRARY_DEFAULT_FOLDERS = MATERIAL_LIBRARY_DEFAULT_FOLDER_TRANSLATIONS.map(([, cn]) => cn);

export function isMaterialLibraryDefaultFolder(name: string): boolean {
    return (MATERIAL_LIBRARY_DEFAULT_FOLDERS as readonly string[]).includes(name);
}

const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg']);
const VIDEO_EXT = new Set(['mp4', 'mov', 'webm', 'mkv', 'avi', 'm4v']);
const AUDIO_EXT = new Set(['mp3', 'wav', 'ogg', 'flac', 'm4a', 'aac', 'opus']);

function extFromName(name: string): string {
    return (name.split('.').pop() || '').toLowerCase();
}

export function materialKindFromName(name: string): MaterialLibraryKind {
    const ext = extFromName(name);
    if (IMAGE_EXT.has(ext)) return 'image';
    if (VIDEO_EXT.has(ext)) return 'video';
    if (AUDIO_EXT.has(ext)) return 'audio';
    return 'file';
}

export function materialMimeFromName(name: string): string {
    const ext = extFromName(name);
    if (ext === 'png') return 'image/png';
    if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
    if (ext === 'webp') return 'image/webp';
    if (ext === 'gif') return 'image/gif';
    if (ext === 'bmp') return 'image/bmp';
    if (ext === 'svg') return 'image/svg+xml';
    if (ext === 'mp4') return 'video/mp4';
    if (ext === 'mov') return 'video/quicktime';
    if (ext === 'webm') return 'video/webm';
    if (ext === 'mkv') return 'video/x-matroska';
    if (ext === 'avi') return 'video/x-msvideo';
    if (ext === 'm4v') return 'video/x-m4v';
    if (ext === 'mp3') return 'audio/mpeg';
    if (ext === 'wav') return 'audio/wav';
    if (ext === 'ogg') return 'audio/ogg';
    if (ext === 'flac') return 'audio/flac';
    if (ext === 'm4a') return 'audio/mp4';
    if (ext === 'aac') return 'audio/aac';
    if (ext === 'opus') return 'audio/opus';
    return 'application/octet-stream';
}

/** 导入对话框分组：图片 / 音频 / 视频 + 所有文件（与 `materialKindFromName` 分类配合） */
export const MATERIAL_LIBRARY_IMPORT_FILTERS = [
    { name: '图片', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'] },
    { name: '音频', extensions: ['mp3', 'wav', 'ogg', 'flac', 'm4a', 'aac', 'opus'] },
    { name: '视频', extensions: ['mp4', 'mov', 'webm', 'mkv', 'avi', 'm4v'] },
    { name: '所有文件', extensions: ['*'] },
] as const;

function baseNameNoExt(name: string): string {
    return name.replace(/\.[^/.]+$/, '');
}

function sanitizeFileName(name: string): string {
    const cleaned = String(name || '')
        .replace(/[\\/:*?"<>|]/g, ' ')
        .replace(/[\x00-\x1F\x7F]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    return cleaned || '未命名';
}

/** 素材库列表/悬停预览/绑定弹窗：最多 maxChars 个字符单位，超出以 ... 结尾 */
export function formatMaterialLibraryDisplayName(name: string, maxChars = 8): string {
    const raw = String(name || '').trim();
    if (!raw) return '';
    const chars = Array.from(raw);
    if (chars.length <= maxChars) return raw;
    return `${chars.slice(0, maxChars).join('')}...`;
}

export function getMaterialLibraryRootPath(): string | null {
    try {
        return localStorage.getItem(teachingDraftKey(ROOT_KEY));
    } catch {
        return null;
    }
}

export function setMaterialLibraryRootPath(path: string | null): void {
    try {
        if (path) localStorage.setItem(teachingDraftKey(ROOT_KEY), path);
        else localStorage.removeItem(teachingDraftKey(ROOT_KEY));
    } catch {
        // ignore
    }
}

export async function chooseMaterialLibraryRoot(): Promise<string | null> {
    const selected = await open({
        directory: true,
        multiple: false,
        title: '选择素材库根文件夹',
    });
    if (!selected) return null;
    return Array.isArray(selected) ? selected[0] : selected;
}

async function ensureDefaultFolders(rootPath: string): Promise<void> {
    for (const folder of MATERIAL_LIBRARY_DEFAULT_FOLDERS) {
        const p = await join(rootPath, folder);
        await mkdir(p, { recursive: true });
    }
}

async function migrateLegacyEnglishFolders(rootPath: string): Promise<void> {
    for (const [legacyName, cnName] of MATERIAL_LIBRARY_DEFAULT_FOLDER_TRANSLATIONS) {
        const oldPath = await join(rootPath, legacyName);
        const cnPath = await join(rootPath, cnName);
        let oldExists = false;
        let cnExists = false;
        try {
            await stat(oldPath);
            oldExists = true;
        } catch {}
        try {
            await stat(cnPath);
            cnExists = true;
        } catch {}
        if (!oldExists) continue;
        if (!cnExists) {
            await rename(oldPath, cnPath);
            continue;
        }
        try {
            const children = await readDir(oldPath);
            for (const child of children) {
                if (!child.name) continue;
                const from = await join(oldPath, child.name);
                const to = await join(cnPath, child.name);
                try {
                    await rename(from, to);
                } catch {
                    // Keep first file if duplicate.
                }
            }
            await remove(oldPath, { recursive: true });
        } catch {
            // ignore migration failures
        }
    }
}

async function readFolder(folderPath: string, name: string): Promise<MaterialLibraryFolder> {
    const entries = await readDir(folderPath);
    const children: MaterialLibraryFolder[] = [];
    const assets: MaterialLibraryAsset[] = [];

    for (const entry of entries) {
        if (!entry.name) continue;
        const childPath = await join(folderPath, entry.name);
        if (entry.isDirectory) {
            children.push(await readFolder(childPath, entry.name));
        } else if (entry.isFile) {
            let size: number | undefined;
            let createdAt: number | undefined;
            let modifiedAt: number | undefined;
            try {
                const s = await stat(childPath);
                size = typeof s.size === 'number' ? s.size : undefined;
                createdAt = typeof s.birthtime === 'number' ? s.birthtime : undefined;
                modifiedAt = typeof s.mtime === 'number' ? s.mtime : undefined;
            } catch {}
            assets.push({
                id: childPath,
                name: entry.name,
                path: childPath,
                kind: materialKindFromName(entry.name),
                size,
                createdAt,
                modifiedAt,
            });
        }
    }

    children.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
    assets.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));

    return {
        id: folderPath,
        name,
        path: folderPath,
        children,
        assets,
    };
}

export async function loadMaterialLibraryTree(rootPath: string): Promise<MaterialLibraryFolder> {
    await mkdir(rootPath, { recursive: true });
    await migrateLegacyEnglishFolders(rootPath);
    await ensureDefaultFolders(rootPath);
    return readFolder(rootPath, '素材库');
}

export async function readMaterialAssetAsBlobUrl(asset: MaterialLibraryAsset): Promise<string> {
    const bytes = await readFile(asset.path);
    const blob = new Blob([bytes], { type: materialMimeFromName(asset.name) });
    return URL.createObjectURL(blob);
}

async function uniqueNameInFolder(folderPath: string, desiredName: string): Promise<string> {
    const base = baseNameNoExt(desiredName);
    const ext = desiredName.match(/(\.[^./\\]+)$/)?.[1] || '';
    const trimmedBase = sanitizeFileName(base);
    const target = `${trimmedBase}${ext}`;
    const directPath = await join(folderPath, target);
    try {
        await stat(directPath);
    } catch {
        return target;
    }
    let i = 2;
    while (i < 10000) {
        const next = `${trimmedBase} (${i})${ext}`;
        try {
            await stat(await join(folderPath, next));
            i += 1;
        } catch {
            return next;
        }
    }
    return `${trimmedBase}-${Date.now()}${ext}`;
}

export async function writeBlobToFolder(folderPath: string, fileName: string, blob: Blob): Promise<string> {
    await mkdir(folderPath, { recursive: true });
    const safeName = await uniqueNameInFolder(folderPath, sanitizeFileName(fileName));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const fullPath = await join(folderPath, safeName);
    await writeFile(fullPath, bytes);
    return fullPath;
}

export async function createMaterialFolder(parentPath: string, name: string): Promise<string> {
    const safe = sanitizeFileName(name);
    const unique = await uniqueNameInFolder(parentPath, safe);
    const full = await join(parentPath, unique);
    await mkdir(full, { recursive: true });
    return full;
}

export async function renameMaterialFolder(folderPath: string, nextName: string): Promise<string> {
    const parent = folderPath.includes('\\')
        ? folderPath.slice(0, folderPath.lastIndexOf('\\'))
        : folderPath.slice(0, folderPath.lastIndexOf('/'));
    const unique = await uniqueNameInFolder(parent, sanitizeFileName(nextName));
    const nextPath = await join(parent, unique);
    await rename(folderPath, nextPath);
    return nextPath;
}

export async function deleteMaterialFolder(folderPath: string): Promise<void> {
    await remove(folderPath, { recursive: true });
}

export async function renameMaterialAsset(assetPath: string, parentPath: string, nextName: string): Promise<string> {
    const unique = await uniqueNameInFolder(parentPath, sanitizeFileName(nextName));
    const nextPath = await join(parentPath, unique);
    await rename(assetPath, nextPath);
    return nextPath;
}

export async function deleteMaterialAsset(assetPath: string): Promise<void> {
    await remove(assetPath);
}

export async function moveMaterialAsset(assetPath: string, targetParentPath: string, assetName: string): Promise<string> {
    const nextName = await uniqueNameInFolder(targetParentPath, sanitizeFileName(assetName));
    const target = await join(targetParentPath, nextName);
    await rename(assetPath, target);
    return target;
}

export async function duplicateMaterialAsset(assetPath: string, parentPath: string, assetName: string): Promise<string> {
    const bytes = await readFile(assetPath);
    const unique = await uniqueNameInFolder(parentPath, `${baseNameNoExt(assetName)} 副本${assetName.match(/(\.[^./\\]+)$/)?.[1] || ''}`);
    const target = await join(parentPath, unique);
    await writeFile(target, bytes);
    return target;
}

export async function moveMaterialFolder(folderPath: string, targetParentPath: string, folderName: string): Promise<string> {
    const nextName = await uniqueNameInFolder(targetParentPath, sanitizeFileName(folderName));
    const target = await join(targetParentPath, nextName);
    await rename(folderPath, target);
    return target;
}

/** 多选文件并复制到目标素材夹；返回新文件在素材库内的绝对路径列表 */
export async function importFilesToMaterialFolder(targetFolderPath: string): Promise<string[]> {
    const selected = await open({
        multiple: true,
        title: '导入到素材库',
        filters: MATERIAL_LIBRARY_IMPORT_FILTERS.map((f) => ({
            name: f.name,
            extensions: [...f.extensions],
        })),
    });
    if (selected == null) return [];
    const paths = Array.isArray(selected) ? selected : [selected];
    const destPaths: string[] = [];
    for (const fromPath of paths) {
        const base = String(fromPath).replace(/^.*[/\\]/, '') || 'file';
        const unique = await uniqueNameInFolder(targetFolderPath, base);
        const dest = await join(targetFolderPath, unique);
        await copyFile(fromPath, dest);
        destPaths.push(dest);
    }
    return destPaths;
}

export async function duplicateMaterialFolder(folderPath: string, parentPath: string, folderName: string): Promise<string> {
    const nextName = await uniqueNameInFolder(parentPath, `${sanitizeFileName(folderName)} 副本`);
    const targetRoot = await join(parentPath, nextName);
    await mkdir(targetRoot, { recursive: true });

    const copyDir = async (src: string, dest: string): Promise<void> => {
        const entries = await readDir(src);
        for (const entry of entries) {
            if (!entry.name) continue;
            const srcPath = await join(src, entry.name);
            const destPath = await join(dest, entry.name);
            if (entry.isDirectory) {
                await mkdir(destPath, { recursive: true });
                await copyDir(srcPath, destPath);
            } else if (entry.isFile) {
                const bytes = await readFile(srcPath);
                await writeFile(destPath, bytes);
            }
        }
    };

    await copyDir(folderPath, targetRoot);
    return targetRoot;
}

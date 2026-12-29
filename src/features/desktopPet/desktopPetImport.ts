import { readFileAsBlob } from '../../utils/tauriBinaryIpc';
import { isTauriEnvironment } from '../../utils/tauriProxy';
import {
    CodexPetFormatError,
    isPetManifestFileName,
    isSpritesheetFileName,
    parsePetManifest,
    resolveAtlas,
    type CodexPetManifest,
} from './desktopPetFormat';
import { saveDesktopPetSheet } from './desktopPetAssets';
import { setDesktopPetSettings, upsertImportedPet } from './desktopPetStore';

export type ImportedDesktopPet = {
    id: string;
    displayName: string;
    spriteVersionNumber: 1 | 2;
};

function fileNameOf(path: string): string {
    return path.split(/[/\\]/).pop() || path;
}

function joinDir(dir: string, name: string): string {
    return `${dir.replace(/[/\\]+$/, '')}\\${name}`;
}

async function readTextFromBlob(blob: Blob): Promise<string> {
    return blob.text();
}

function uniquePetId(base: string): string {
    return `${base}-${Date.now().toString(36)}`;
}

async function atlasFromBlob(blob: Blob, declared?: 1 | 2): Promise<{ width: number; height: number; version: 1 | 2 }> {
    const url = URL.createObjectURL(blob);
    try {
        const image = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = () => reject(new CodexPetFormatError('无法读取精灵图'));
            el.src = url;
        });
        const atlas = resolveAtlas(image.naturalWidth, image.naturalHeight, declared);
        return { width: atlas.width, height: atlas.height, version: atlas.version };
    } finally {
        URL.revokeObjectURL(url);
    }
}

async function commitImportedPet(manifest: CodexPetManifest, sheet: Blob): Promise<ImportedDesktopPet> {
    const atlas = await atlasFromBlob(sheet, manifest.spriteVersionNumber);
    const id = uniquePetId(manifest.id);
    await saveDesktopPetSheet(id, sheet);
    upsertImportedPet({
        ...manifest,
        id,
        spriteVersionNumber: atlas.version,
        source: 'imported',
    });
    setDesktopPetSettings({ enabled: true, activePetId: id });
    return { id, displayName: manifest.displayName, spriteVersionNumber: atlas.version };
}

export async function importDesktopPetFromFiles(files: File[]): Promise<ImportedDesktopPet> {
    const manifestFile = files.find((file) => isPetManifestFileName(file.name));
    const sheetFile = files.find((file) => isSpritesheetFileName(file.name))
        || files.find((file) => /\.(webp|png)$/i.test(file.name));
    if (!sheetFile) throw new CodexPetFormatError('请选择 pet.json 与 spritesheet.webp/png');
    const fallbackName = sheetFile.name.replace(/\.[^.]+$/, '');
    const manifest = manifestFile
        ? parsePetManifest(JSON.parse(await readTextFromBlob(manifestFile)), fallbackName)
        : parsePetManifest({ displayName: fallbackName, spriteVersionNumber: 2, spritesheetPath: sheetFile.name }, fallbackName);
    return commitImportedPet(manifest, sheetFile);
}

export async function importDesktopPetFromDirectory(): Promise<ImportedDesktopPet> {
    if (!isTauriEnvironment()) {
        throw new CodexPetFormatError('浏览器请直接选择 pet.json 和精灵图');
    }
    const { open } = await import('@tauri-apps/plugin-dialog');
    const dir = await open({ directory: true, multiple: false, title: '选择 Codex 桌宠文件夹' });
    if (typeof dir !== 'string' || !dir) throw new CodexPetFormatError('未选择文件夹');
    let manifest: CodexPetManifest | null = null;
    try {
        const jsonBlob = await readFileAsBlob(joinDir(dir, 'pet.json'));
        manifest = parsePetManifest(JSON.parse(await readTextFromBlob(jsonBlob)), fileNameOf(dir));
    } catch {
        manifest = parsePetManifest({ displayName: fileNameOf(dir), spriteVersionNumber: 2, spritesheetPath: 'spritesheet.webp' }, fileNameOf(dir));
    }
    const sheetName = isSpritesheetFileName(manifest.spritesheetPath) ? manifest.spritesheetPath : 'spritesheet.webp';
    const candidates = [sheetName, 'spritesheet.webp', 'spritesheet.png'];
    let sheet: Blob | null = null;
    let lastError = '';
    for (const name of [...new Set(candidates)]) {
        try {
            sheet = await readFileAsBlob(joinDir(dir, name));
            break;
        } catch (error) {
            lastError = error instanceof Error ? error.message : String(error);
        }
    }
    if (!sheet) throw new CodexPetFormatError(`文件夹里没有 spritesheet.webp/png${lastError ? `：${lastError}` : ''}`);
    return commitImportedPet(manifest, sheet);
}

export async function pickDesktopPetFilesInBrowser(): Promise<File[]> {
    return new Promise((resolve, reject) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.json,.webp,.png,application/json,image/webp,image/png';
        input.multiple = true;
        input.onchange = () => resolve(Array.from(input.files || []));
        input.oncancel = () => reject(new CodexPetFormatError('已取消导入'));
        input.click();
    });
}

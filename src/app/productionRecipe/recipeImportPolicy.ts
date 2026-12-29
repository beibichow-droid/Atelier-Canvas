import { createNode } from '../../utils/nodeFactory';
import type { RecipeExternalInput, RecipeImportRuntime } from './recipeImportTypes';

export function productionExternalInputName(input: RecipeExternalInput, index: number): string {
    if (input.name?.trim()) return input.name.trim().slice(0, 240);
    const raw = input.filePath || input.url || '';
    try {
        const pathname = input.url ? new URL(input.url).pathname : raw;
        const name = decodeURIComponent(pathname.split(/[\\\\/]/).filter(Boolean).pop() || '');
        if (name) return name.slice(0, 240);
    } catch {
        const name = raw.split(/[\\\\/]/).filter(Boolean).pop();
        if (name) return name.slice(0, 240);
    }
    return `外部素材-${index + 1}`;
}
export function productionExternalInputMime(input: Pick<RecipeExternalInput, 'kind'>, name: string, fallback = ''): string {
    if (fallback && fallback !== 'application/octet-stream') return fallback;
    const extension = name.toLocaleLowerCase().split('.').pop() || '';
    if (input.kind === 'video') return extension === 'webm' ? 'video/webm' : extension === 'ogg' ? 'video/ogg' : 'video/mp4';
    if (input.kind === 'audio') return extension === 'wav' ? 'audio/wav' : extension === 'ogg' || extension === 'opus'
        ? 'audio/ogg' : extension === 'm4a' ? 'audio/mp4' : 'audio/mpeg';
    if (input.kind === 'text') return 'text/plain';
    return ({ png: 'image/png', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml',
        avif: 'image/avif', bmp: 'image/bmp' } as Record<string, string>)[extension] || 'image/jpeg';
}
export function recipeInputPosition(origin: { x: number; y: number }, index: number) {
    return { x: origin.x - 180 + (index % 3) * 280, y: origin.y - 160 + Math.floor(index / 3) * 300 };
}
export function attachRecipeFilePath(file: File, path?: string): File {
    if (path) {
        try { Object.defineProperty(file, 'path', { value: path }); } catch { /* Blob fallback. */ }
    }
    return file;
}
export function importRecipeText(runtime: RecipeImportRuntime, name: string, content: string,
    position: { x: number; y: number }, metadata: Record<string, unknown>): string {
    runtime.assertCurrent();
    const id = runtime.generateId();
    runtime.commitNodes((previous) => {
        const node = createNode(id, 'text-node', position.x, position.y, name.replace(/\.[^/.]+$/, '') || name, {
            text: content, textNodeComposerOpen: false, textNodeUserFormatted: true, ...metadata,
        }, previous);
        return [...previous, { ...node, width: 320, height: 400, content, prompt: content }];
    });
    return id;
}

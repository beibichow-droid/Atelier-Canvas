import type { GenerationContent } from './contentLibraryTypes';
import { setStudioView } from './studioShellStore';

export const LIBRARY_GENERATION_OPEN = 'studio-library-generation-open';
type Importer = (content: GenerationContent, name: string) => Promise<void>;
let importer: Importer | undefined;
let waiting: (() => void) | undefined;
export function registerLibraryGenerationImporter(value: Importer): () => void {
    importer = value; waiting?.();
    return () => { if (importer === value) importer = undefined; };
}
export async function openLibraryGeneration(content: GenerationContent, name: string): Promise<void> {
    setStudioView('generation');
    if (!importer) await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => { waiting = undefined; reject(new Error('言绘页面尚未就绪，请打开言绘后重试')); }, 30000);
        waiting = () => { window.clearTimeout(timer); waiting = undefined; resolve(); };
    });
    if (!importer) throw new Error('言绘页面已关闭，请重新打开');
    await importer(content, name);
}

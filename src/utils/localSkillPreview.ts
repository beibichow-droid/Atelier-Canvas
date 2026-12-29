import { prepareLocalSkillHtml } from './localSkillHtmlPreview';
import {
    isLocalSkillAudioFile,
    localSkillCanvasKind,
} from './localSkillAssetKinds';
import { isSafeLocalSkillChatDisplayUrl, resolveLocalSkillImageDisplaySrc } from './localSkillImageDisplay';
import { toLocalSkillPreviewMarkdown } from './localSkillChatLinks';
import {
    isAbsoluteLocalPath,
    isLocalSkillCodeFile,
    listLocalSkillDir,
    probeLocalSkillPathKind,
    readLocalSkillText,
    readLocalSkillVideoFile,
    readLocalSkillAudioFile,
    readLocalSkillDocumentFile,
    type LocalSkillDirEntry,
} from './localSkillWorkspace';
import { appendLocalDisplayRetryToken } from '../components/UI/OssDisplayImage';

export type LocalSkillLoadedPreview =
    | { kind: 'document'; relPath: string; blob: Blob }
    | { kind: 'text'; relPath: string; raw: string; html: string; previewHtml?: string; warnings?: string[]; notice?: 'recovered' }
    | { kind: 'image'; relPath: string; src: string }
    | { kind: 'video'; relPath: string; src: string }
    | { kind: 'audio'; relPath: string; src: string; bytes: number }
    | { kind: 'dir'; relPath: string; entries: LocalSkillDirEntry[] }
    | { kind: 'other'; relPath: string; message: string }
    | { kind: 'error'; relPath: string; message: string };

export async function loadLocalSkillPreview(options: {
    rootPath: string;
    relPath: string;
    renderMarkdown: (content: string) => string;
    imageRetry?: number;
    sessionRelPaths?: string[];
    coding?: boolean;
    /** Disk file is gone; show the text saved with this turn's write. */
    fallbackText?: string;
}): Promise<LocalSkillLoadedPreview> {
    const { rootPath, relPath, renderMarkdown, imageRetry = 0, sessionRelPaths } = options;
    const access = isAbsoluteLocalPath(relPath) ? 'full' : 'workspace';
    const kind = await probeLocalSkillPathKind(rootPath, relPath, access);
    if (kind === 'dir') {
        const entries = await listLocalSkillDir(rootPath, relPath, access, { coding: options.coding });
        return { kind: 'dir', relPath, entries };
    }
    const canvasKind = localSkillCanvasKind(relPath);
    if (/\.(pdf|docx?|docm|dotx|dotm)$/i.test(relPath)) return { kind: 'document', relPath, blob: await readLocalSkillDocumentFile(rootPath, relPath, access) };
    if (canvasKind === 'image') {
        const src = await resolveLocalSkillImageDisplaySrc(rootPath, relPath, {
            maxDim: 2048,
            preferOriginal: true,
            extraAbsPaths: isAbsoluteLocalPath(relPath)
                ? [relPath]
                : (sessionRelPaths || []).filter((path) => isAbsoluteLocalPath(path)),
        });
        if (!src || !isSafeLocalSkillChatDisplayUrl(src)) throw new Error('无法预览图片');
        return { kind: 'image', relPath, src: appendLocalDisplayRetryToken(src, imageRetry) || src };
    }
    if (canvasKind === 'video') {
        const file = await readLocalSkillVideoFile(rootPath, relPath, { access });
        return { kind: 'video', relPath, src: URL.createObjectURL(file) };
    }
    if (isLocalSkillAudioFile(relPath)) {
        const file = await readLocalSkillAudioFile(rootPath, relPath, access);
        return { kind: 'audio', relPath, src: URL.createObjectURL(file), bytes: file.size };
    }
    if (canvasKind === 'text' || (options.coding && isLocalSkillCodeFile(relPath))) {
        try {
            const read = await readLocalSkillText(rootPath, relPath, { full: true, access, coding: options.coding, fresh: true });
            return previewLocalSkillText(rootPath, read.relPath, read.content, renderMarkdown, options.coding);
        } catch (error) {
            if (!isMissingLocalSkillFileError(error)) throw error;
            if (options.fallbackText) {
                return previewLocalSkillText(rootPath, relPath, options.fallbackText, renderMarkdown, options.coding, 'recovered');
            }
            throw new Error(`工作区里找不到 ${relPath}`);
        }
    }
    return {
        kind: 'other',
        relPath,
        message: '这类文件无法在这里预览。图片、视频、音频可发到画布，文本和 md 可直接预览；其他文件请在资源管理器打开。',
    };
}

export function isMissingLocalSkillFileError(error: unknown): boolean {
    const message = error instanceof Error ? error.message : String(error || '');
    return /os error 2|ENOENT|找不到指定的文件/i.test(message);
}

async function previewLocalSkillText(
    rootPath: string,
    relPath: string,
    content: string,
    renderMarkdown: (content: string) => string,
    coding?: boolean,
    notice?: 'recovered',
): Promise<LocalSkillLoadedPreview> {
    if (coding && /\.(html|htm)$/i.test(relPath)) {
        const preview = await prepareLocalSkillHtml(rootPath, relPath, content);
        return { kind: 'text', relPath, raw: content, html: '', previewHtml: preview.html, warnings: preview.warnings, notice };
    }
    if (coding && !/\.(md|markdown)$/i.test(relPath)) {
        const escaped = content.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        return { kind: 'text', relPath, raw: content, html: `<pre><code>${escaped}</code></pre>`, notice };
    }
    return { kind: 'text', relPath, raw: content, html: renderMarkdown(toLocalSkillPreviewMarkdown(content, relPath)), notice };
}

export function releaseLocalSkillPreview(loaded: LocalSkillLoadedPreview | null): void {
    if ((loaded?.kind === 'video' || loaded?.kind === 'audio') && loaded.src.startsWith('blob:')) URL.revokeObjectURL(loaded.src);
}

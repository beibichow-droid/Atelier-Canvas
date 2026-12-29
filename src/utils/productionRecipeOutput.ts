import type { CanvasNode } from '../types';
import type {
    ProductionRun,
    ProductionRunDeliveryConfig,
    ProductionRunDeliveryFile,
} from './productionRun';
import type { ProductionRecipeOutputConfig } from './productionRecipe';
import { sanitizeDownloadFileName } from './downloadFileName';
import { writeBlobToFileAtomic } from './tauriBinaryIpc';

export type ProductionOutputSaveResult = {
    files: ProductionRunDeliveryFile[];
    skipped: Array<{ nodeId: string; fileName: string }>;
};

type OutputSource = {
    nodeId: string;
    sourceKey: string;
    outputLabel: string;
    url?: string;
    assetId?: string;
    blob?: Blob;
    mediaType: 'image' | 'video' | 'audio' | 'text';
};

const MIME_EXTENSIONS: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/avif': 'avif',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'audio/mpeg': 'mp3',
    'audio/wav': 'wav',
    'audio/ogg': 'ogg',
    'audio/mp4': 'm4a',
    'text/plain': 'txt',
};

function normalizePathForCompare(value: string): string {
    return String(value || '').trim().replace(/\\/g, '/').replace(/\/+$/, '').toLocaleLowerCase();
}

export async function resolveEffectiveProductionOutputConfig(
    config: ProductionRecipeOutputConfig | ProductionRunDeliveryConfig,
    watchedFolder?: string,
): Promise<ProductionRunDeliveryConfig> {
    const watched = String(watchedFolder || '').trim();
    let directory = String(config.directory || '').trim();
    if (config.autoSave && watched && (!directory || normalizePathForCompare(directory) === normalizePathForCompare(watched))) {
        const { join } = await import('@tauri-apps/api/path');
        directory = await join(watched, '成品');
    }
    return {
        autoSave: config.autoSave,
        directory,
        fileNameTemplate: String(config.fileNameTemplate || '').trim() || '{{recipeName}}_{{date}}_{{index}}',
        collisionPolicy: config.collisionPolicy,
    };
}

export async function pickProductionOutputDirectory(): Promise<string | null> {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const selected = await open({ directory: true, multiple: false, title: '选择成品输出目录' });
    return typeof selected === 'string' && selected.trim() ? selected.trim() : null;
}

function pad(value: number): string {
    return String(value).padStart(2, '0');
}

export function renderProductionOutputBaseName(input: {
    template: string;
    recipeName: string;
    outputLabel: string;
    runId: string;
    index: number;
    now?: Date;
}): string {
    const now = input.now ?? new Date();
    const values: Record<string, string> = {
        recipeName: input.recipeName,
        outputLabel: input.outputLabel,
        runId: input.runId,
        index: String(Math.max(1, input.index)).padStart(2, '0'),
        date: `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`,
        time: `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`,
    };
    const rendered = String(input.template || '{{recipeName}}_{{date}}_{{index}}')
        .replace(/\{\{\s*(recipeName|outputLabel|runId|index|date|time)\s*\}\}/g, (_match, key: string) => values[key] || '')
        .replace(/\{\{[^{}]+\}\}/g, '')
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
        .trim();
    return sanitizeDownloadFileName(rendered || `${input.recipeName}_${values.index}`, 120).replace(/\.[a-z0-9]{2,5}$/i, '');
}

function extensionFromUrl(url: string): string | null {
    const raw = String(url || '').trim();
    if (!raw || raw.startsWith('blob:') || raw.startsWith('data:') || raw.startsWith('local-asset:')) return null;
    try {
        const pathname = new URL(raw).pathname;
        const match = pathname.match(/\.([a-z0-9]{2,5})$/i);
        return match?.[1]?.toLowerCase() || null;
    } catch {
        const match = raw.split(/[?#]/)[0].match(/\.([a-z0-9]{2,5})$/i);
        return match?.[1]?.toLowerCase() || null;
    }
}

function extensionFor(source: OutputSource, blob: Blob): string {
    const fromMime = MIME_EXTENSIONS[String(blob.type || '').toLowerCase()];
    if (fromMime) return fromMime;
    const fromUrl = extensionFromUrl(source.url || '');
    if (fromUrl) return fromUrl;
    return source.mediaType === 'video' ? 'mp4'
        : source.mediaType === 'audio' ? 'mp3'
            : source.mediaType === 'text' ? 'txt'
                : 'png';
}

function nodeAssetId(node: CanvasNode): string | undefined {
    const settings = (node.settings || {}) as Record<string, unknown>;
    const value = settings._localCacheAssetId || settings._assetId || settings._contentAssetId
        || (node as CanvasNode & { _contentAssetId?: string })._contentAssetId;
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function parseLocalAssetId(url: string): string | null {
    const raw = String(url || '').trim();
    if (!raw.startsWith('local-asset://')) return null;
    const id = raw.slice('local-asset://'.length).trim();
    if (!id) return null;
    try {
        return decodeURIComponent(id) || null;
    } catch {
        return id;
    }
}

async function nodeOutputSources(node: CanvasNode): Promise<OutputSource[]> {
    const label = String(node.nodeName || node.type || '成品').trim();
    if (node.type === 'text-node') {
        return [{
            nodeId: node.id,
            sourceKey: `${node.id}:0`,
            outputLabel: label,
            mediaType: 'text',
            blob: new Blob([String(node.content || node.prompt || '')], { type: 'text/plain' }),
        }];
    }
    if (node.type === 'gen-image' || node.type === 'gen-video') {
        const { getGenImageVideoAllDownloadUrls } = await import('./genNodeOutputUrl');
        const mediaType = node.type === 'gen-video' ? 'video' as const : 'image' as const;
        return getGenImageVideoAllDownloadUrls(node).map((item, index) => ({
            nodeId: node.id,
            sourceKey: `${node.id}:${index}`,
            outputLabel: label,
            mediaType,
            url: item.url,
            assetId: item.assetId || nodeAssetId(node),
        }));
    }
    const settings = (node.settings || {}) as Record<string, unknown>;
    const audioUrl = typeof settings.audioUrl === 'string' ? settings.audioUrl.trim() : '';
    const content = typeof node.content === 'string' ? node.content.trim() : '';
    const url = audioUrl || content;
    if (!url) return [];
    const mediaType = audioUrl || /audio|speech|music/i.test(node.type) ? 'audio' as const
        : /video/i.test(node.type) ? 'video' as const
            : 'image' as const;
    return [{ nodeId: node.id, sourceKey: `${node.id}:0`, outputLabel: label, mediaType, url, assetId: nodeAssetId(node) }];
}

async function sourceToBlob(source: OutputSource): Promise<Blob> {
    if (source.blob) return source.blob;
    const url = String(source.url || '').trim();
    const assetId = source.assetId || parseLocalAssetId(url) || '';
    if (assetId) {
        try {
            const { readLocalOriginalAssetBlob } = await import('./historyLocalAssetResolve');
            const local = await readLocalOriginalAssetBlob(assetId, /^https?:\/\//i.test(url) ? url : undefined, {
                allowPreviewFallback: source.mediaType !== 'image',
            });
            if (local?.size) return local;
        } catch {
            /* Fall through to URL materialization. */
        }
    }
    let resolved = url;
    if (resolved.startsWith('content_ref:')) {
        const { contentStore } = await import('./contentStore');
        resolved = await contentStore.get(contentStore.extractId(resolved)) || '';
    }
    if (!resolved || resolved.startsWith('local-asset://')) throw new Error('本地产物原文件不可用');
    if (/^https?:\/\//i.test(resolved)) {
        const { downloadWithFallback } = await import('./tauriDownloader');
        const blob = await downloadWithFallback(resolved, source.mediaType === 'image' ? 90_000 : 300_000);
        if (blob.size) return blob;
        throw new Error('下载到的产物为空');
    }
    const response = await fetch(resolved, { cache: 'no-store' });
    if (!response.ok) throw new Error(`读取产物失败 HTTP ${response.status}`);
    const blob = await response.blob();
    if (!blob.size) throw new Error('读取到的产物为空');
    return blob;
}

async function reserveOutputPath(input: {
    directory: string;
    baseName: string;
    extension: string;
    policy: ProductionRunDeliveryConfig['collisionPolicy'];
    reserved: Set<string>;
}): Promise<{ path: string; fileName: string } | null> {
    const { join } = await import('@tauri-apps/api/path');
    const { exists } = await import('@tauri-apps/plugin-fs');
    const make = async (suffix = '') => {
        const fileName = `${input.baseName}${suffix}.${input.extension}`;
        return { fileName, path: await join(input.directory, fileName) };
    };
    const first = await make();
    const occupied = async (path: string) => input.reserved.has(normalizePathForCompare(path)) || await exists(path);
    if (input.policy === 'overwrite') return first;
    if (!(await occupied(first.path))) return first;
    if (input.policy === 'skip') return null;
    for (let index = 2; index <= 9_999; index += 1) {
        const candidate = await make(`_${index}`);
        if (!(await occupied(candidate.path))) return candidate;
    }
    throw new Error(`无法为 ${first.fileName} 分配可用文件名`);
}

export async function saveProductionRunOutputs(input: {
    run: ProductionRun;
    nodes: CanvasNode[];
    now?: Date;
    onFileSaved?: (file: ProductionRunDeliveryFile) => void | Promise<void>;
    /** Checked before new disk writes; already completed atomic writes still receive a receipt. */
    assertCanWrite?: () => void;
}): Promise<ProductionOutputSaveResult> {
    const delivery = input.run.delivery;
    if (!delivery?.config.autoSave) return { files: [], skipped: [] };
    const directory = String(delivery.config.directory || '').trim();
    if (!directory) throw new Error('尚未设置成品输出目录');
    input.assertCanWrite?.();
    const { exists, mkdir } = await import('@tauri-apps/plugin-fs');
    if (!(await exists(directory))) {
        input.assertCanWrite?.();
        await mkdir(directory, { recursive: true });
    }

    const nodeById = new Map(input.nodes.map((node) => [node.id, node]));
    const sources: OutputSource[] = [];
    for (const artifact of input.run.artifacts) {
        if (artifact.kind !== 'output' || artifact.status !== 'ready') continue;
        const node = nodeById.get(artifact.nodeId);
        if (node) sources.push(...await nodeOutputSources(node));
    }
    if (sources.length === 0) throw new Error('没有可保存的已就绪产物');

    const files: ProductionRunDeliveryFile[] = [...delivery.files];
    const deliveredSourceKeys = new Set(delivery.files.map((file) => file.sourceKey).filter(Boolean));
    const skipped: ProductionOutputSaveResult['skipped'] = [];
    const reserved = new Set<string>();
    for (const [index, source] of sources.entries()) {
        input.assertCanWrite?.();
        if (deliveredSourceKeys.has(source.sourceKey)) continue;
        const blob = await sourceToBlob(source);
        const baseName = renderProductionOutputBaseName({
            template: delivery.config.fileNameTemplate,
            recipeName: input.run.name.replace(/\s+v\d+$/, ''),
            outputLabel: source.outputLabel,
            runId: input.run.id,
            index: index + 1,
            now: input.now,
        });
        const target = await reserveOutputPath({
            directory,
            baseName,
            extension: extensionFor(source, blob),
            policy: delivery.config.collisionPolicy,
            reserved,
        });
        if (!target) {
            skipped.push({ nodeId: source.nodeId, fileName: `${baseName}.${extensionFor(source, blob)}` });
            continue;
        }
        input.assertCanWrite?.();
        await writeBlobToFileAtomic(target.path, blob);
        reserved.add(normalizePathForCompare(target.path));
        const file: ProductionRunDeliveryFile = {
            nodeId: source.nodeId,
            sourceKey: source.sourceKey,
            fileName: target.fileName,
            path: target.path,
            savedAt: Date.now(),
        };
        files.push(file);
        deliveredSourceKeys.add(source.sourceKey);
        await input.onFileSaved?.(file);
    }
    return { files, skipped };
}

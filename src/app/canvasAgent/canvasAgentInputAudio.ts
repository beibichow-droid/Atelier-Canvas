import type { CodexImageBridgeResult } from '../../utils/codexImageBridge';
import type { CanvasAgentPayload } from './canvasAgentActionRuntime';

const AUDIO_EXT = /\.(mp3|wav|ogg|m4a|aac|flac|opus)(\?|#|$)/i;
const AUDIO_MIME: Record<string, string> = {
    mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4',
    aac: 'audio/aac', flac: 'audio/flac', opus: 'audio/opus',
};

function readSettings(payload: CanvasAgentPayload): Record<string, unknown> {
    const settings = payload.settings;
    return settings && typeof settings === 'object' && !Array.isArray(settings)
        ? settings as Record<string, unknown>
        : {};
}

export function readCanvasAgentAudioSource(payload: CanvasAgentPayload): string {
    const settings = readSettings(payload);
    for (const value of [payload.content, payload.audioUrl, payload.url, payload.filePath, payload.path, settings.audioUrl]) {
        const text = typeof value === 'string' ? value.trim() : '';
        if (text) return text;
    }
    return '';
}

/** Audio input-image nodes need their bytes stored at creation time; background documents never render a node to do it later. */
export function isCanvasAgentInputAudioPayload(type: string, payload: CanvasAgentPayload): boolean {
    if (type !== 'input-image') return false;
    if (String(readSettings(payload).mediaType || payload.mediaType || '').toLowerCase() === 'audio') return true;
    const source = readCanvasAgentAudioSource(payload);
    return source.startsWith('data:audio') || AUDIO_EXT.test(source.replace(/^file:\/\//i, ''));
}

export interface CanvasAgentInputAudioIO {
    isOss: () => boolean;
    isOssUrl: (url: string) => boolean;
    loadBlob: (source: string) => Promise<Blob | null>;
    upload: (file: File) => Promise<{ remoteUrl: string; displayUrl: string; mediaType: 'image' | 'video' | 'audio' }>;
    ossPatch: (result: { remoteUrl: string; displayUrl: string; mediaType: 'audio' }, extra: Record<string, unknown>) => {
        content?: string; settings?: Record<string, unknown>;
    };
    saveLocal: (assetId: string, blob: Blob, source: string) => Promise<boolean>;
    createObjectUrl: (blob: Blob) => string;
    createAssetId: () => string;
}

function extensionOf(source: string, mime: string): string {
    const match = source.replace(/^file:\/\//i, '').match(AUDIO_EXT);
    if (match) return match[1]!.toLowerCase();
    return Object.entries(AUDIO_MIME).find(([, value]) => value === mime)?.[0] || 'mp3';
}

function resolveAudioTitle(payload: CanvasAgentPayload, source: string): string {
    const settings = readSettings(payload);
    const explicit = String(settings.musicTitle || payload.nodeName || '').trim();
    if (explicit) return explicit;
    if (/^(data|blob):/i.test(source)) return 'audio';
    const tail = source.replace(/^file:\/\//i, '').split(/[\\/]/).pop()?.split(/[?#]/)[0] || '';
    return tail.replace(/\.[^.]+$/, '') || 'audio';
}

async function loadDefaultBlob(source: string): Promise<Blob | null> {
    if (/^(data|blob):/i.test(source)) {
        const response = await fetch(source);
        return response.ok ? response.blob() : null;
    }
    const { fetchRemoteImageAsBlob, readFileAsBlob } = await import('../../utils/tauriBinaryIpc');
    if (/^https?:\/\//i.test(source)) return fetchRemoteImageAsBlob(source);
    return readFileAsBlob(source.replace(/^file:\/\//i, ''));
}

const defaultIO: CanvasAgentInputAudioIO = {
    isOss: () => false,
    isOssUrl: () => false,
    loadBlob: loadDefaultBlob,
    upload: async () => { throw new Error('oss_unavailable'); },
    ossPatch: () => ({}),
    saveLocal: async () => false,
    createObjectUrl: (blob) => URL.createObjectURL(blob),
    createAssetId: () => `codex_audio_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
};

async function loadIO(): Promise<CanvasAgentInputAudioIO> {
    const oss = await import('../../utils/globalOssMaterial');
    const { assetStore } = await import('../../utils/assetStore');
    return {
        ...defaultIO,
        isOss: oss.isGlobalOssUploadEnabled,
        isOssUrl: oss.isOssPublicHttpUrl,
        upload: oss.uploadGlobalMaterialAudio,
        ossPatch: oss.buildUrlOnlyNodePatch as CanvasAgentInputAudioIO['ossPatch'],
        saveLocal: (assetId, blob, source) => assetStore.saveBlobAsset(assetId, blob, source, 'local'),
    };
}

/** Stores MCP audio the same way a dropped file is stored: OSS Music/ in global OSS mode, otherwise the local asset cache. */
export async function resolveCanvasAgentInputAudio(
    payload: CanvasAgentPayload,
    io?: CanvasAgentInputAudioIO,
): Promise<CodexImageBridgeResult | null> {
    const source = readCanvasAgentAudioSource(payload);
    if (!source) return null;
    const ports = io ?? await loadIO();
    const title = resolveAudioTitle(payload, source);
    const base = { ...readSettings(payload), mediaType: 'audio', musicTitle: title };

    if (ports.isOss() && ports.isOssUrl(source)) {
        const patch = ports.ossPatch({ remoteUrl: source, displayUrl: source, mediaType: 'audio' }, { audioUrl: source });
        return { content: patch.content || source, settings: { ...base, ...patch.settings }, nodeName: title };
    }

    const loaded = await ports.loadBlob(source);
    if (!loaded?.size) return null;
    const mimeHint = loaded.type.startsWith('audio/') ? loaded.type : '';
    const ext = extensionOf(source, mimeHint);
    const blob = mimeHint ? loaded : loaded.slice(0, loaded.size, AUDIO_MIME[ext] || 'audio/mpeg');
    const fileName = `${title}.${ext}`;

    if (ports.isOss()) {
        const uploaded = await ports.upload(new File([blob], fileName, { type: blob.type }));
        const patch = ports.ossPatch({ ...uploaded, mediaType: 'audio' }, { audioUrl: uploaded.remoteUrl });
        return { content: patch.content || uploaded.remoteUrl, settings: { ...base, ...patch.settings }, nodeName: title };
    }

    const assetId = ports.createAssetId();
    if (!await ports.saveLocal(assetId, blob, `file://canvas-import/${encodeURIComponent(fileName)}`)) return null;
    const url = ports.createObjectUrl(blob);
    return {
        content: url,
        settings: { ...base, _blobUrl: url, _assetId: assetId, _localCacheAssetId: assetId, _contentAssetId: assetId },
        nodeName: title,
        _contentAssetId: assetId,
    };
}

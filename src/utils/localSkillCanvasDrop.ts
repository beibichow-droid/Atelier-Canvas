import { isGlobalOssUploadEnabled } from './mediaHostingOss';
import { OSS_UPLOADING_SETTING_KEY } from './ossNodeSettingsKeys';
import { listWorkspaceCanvasMedia } from '../features/projectWorkspace/workspaceResourceSync';
import { publicImagePayload } from '../features/projectWorkspace/workspaceCanvasScene';
import {
    buildInputImageCanvasDropFromOss,
    resolveUrlForInputImageCanvas,
    type InputImageCanvasDropResult,
} from './inputImageCanvasDrop';
import { uploadGlobalMaterialImage } from './globalOssMaterial';
import {
    isLocalSkillAudioFile,
    isLocalSkillImageFile,
    isLocalSkillVideoFile,
    localSkillCanvasSource,
} from './localSkillAssetKinds';
import {
    isAbsoluteLocalPath,
    readLocalSkillAudioFile,
    readLocalSkillImageFile,
    readLocalSkillVideoFile,
} from './localSkillWorkspace';

export const LOCAL_SKILL_IMAGE_DRAG_TYPE = 'local-skill-image';

export type LocalSkillImageDragPayload = {
    type: typeof LOCAL_SKILL_IMAGE_DRAG_TYPE;
    rootPath: string;
    relPath: string;
};

export function parseLocalSkillImageDrag(raw: string): LocalSkillImageDragPayload | null {
    try {
        const data = JSON.parse(raw) as { type?: string; rootPath?: string; relPath?: string };
        const rootPath = String(data?.rootPath || '').trim();
        const relPath = String(data?.relPath || '').trim();
        if (data?.type !== LOCAL_SKILL_IMAGE_DRAG_TYPE || !rootPath || !relPath) return null;
        return { type: LOCAL_SKILL_IMAGE_DRAG_TYPE, rootPath, relPath };
    } catch {
        return null;
    }
}

function canvasPayloadMediaRef(payload: Record<string, unknown>): string {
    return String(
        payload.path ||
            payload.filePath ||
            payload.content ||
            payload.url ||
            payload.imageUrl ||
            payload.assetId ||
            payload._assetId ||
            payload._contentAssetId ||
            '',
    ).trim();
}

function canvasPayloadAlreadyHasMedia(payload: Record<string, unknown>, kind: 'image' | 'video'): boolean {
    if (kind === 'image') {
        const index = Number(payload.imageIndex);
        if (Number.isInteger(index) && index > 0) return true;
    }
    const raw = canvasPayloadMediaRef(payload);
    if (!raw) return false;
    if (/^(https?:|data:|blob:)/i.test(raw)) return true;
    return kind === 'video' ? isLocalSkillVideoFile(raw) : isLocalSkillImageFile(raw);
}

function withLocalSkillSource(
    drop: InputImageCanvasDropResult,
    rootPath: string,
    relPath: string,
): InputImageCanvasDropResult {
    return {
        ...drop,
        settings: {
            ...drop.settings,
            _localSkillSource: localSkillCanvasSource(relPath),
            _localSkillRoot: rootPath,
            _localSkillPath: relPath,
        },
    };
}

/**
 * 把工作区里的图片或视频文件读成画布节点能用的内容。
 * 相对路径在画布侧会被当成附件编号，读不到像素，所以先在这里换成内容。
 */
export async function materializeWorkspaceCanvasPayload(
    rootPath: string,
    action: string,
    payload: Record<string, unknown>,
): Promise<Record<string, unknown>> {
    if (action !== 'create_node' && action !== 'update_node') return payload;
    const type = String(payload.type || payload.nodeType || '').trim();
    if (type && type !== 'input-image' && type !== 'video-input' && type !== 'preview') return payload;
    const hosted = [payload.path, payload.filePath, payload.url, payload.content, payload.imageUrl]
        .map(item => String(item || '').trim())
        .find(item => /^https?:/i.test(item));
    if (hosted) {
        const hostedClean = hosted.replace(/[?#].*$/, '');
        const knownHost = await listWorkspaceCanvasMedia(rootPath).then(
            items => items.find(item => item.url.replace(/[?#].*$/, '') === hostedClean || item.thumb.replace(/[?#].*$/, '') === hostedClean),
            () => undefined,
        );
        return publicImagePayload(payload, knownHost?.url || hosted, String(payload.nodeName || knownHost?.name || ''), knownHost?.thumb);
    }
    const path = String(payload.path || payload.filePath || '').trim();
    if (!path) return payload;
    const known = await listWorkspaceCanvasMedia(rootPath).then(
        items => items.find(item => item.url && item.path.replace(/\\/g, '/') === path.replace(/\\/g, '/')),
        () => undefined,
    );
    if (known) return publicImagePayload(payload, known.url, String(payload.nodeName || known.name), known.thumb);
    if (!isLocalSkillImageFile(path) && !isLocalSkillVideoFile(path)) {
        throw new Error(`请传入具体的图片或视频文件，不要传文件夹：${path}`);
    }
    const drop = await resolveLocalSkillImageForCanvas(rootPath, path);
    if (!drop?.content) throw new Error(`读取失败，不能放上画布：${path}`);
    const settings = {
        ...(payload.settings && typeof payload.settings === 'object' && !Array.isArray(payload.settings) ? payload.settings as Record<string, unknown> : {}),
        ...drop.settings,
        [OSS_UPLOADING_SETTING_KEY]: false,
    };
    const assetId = (settings as Record<string, unknown>)._contentAssetId || (settings as Record<string, unknown>)._assetId;
    const next: Record<string, unknown> = {
        ...payload,
        type: drop.mediaType === 'video' ? 'video-input' : (type || 'input-image'),
        content: drop.content,
        nodeName: payload.nodeName || drop.nodeName,
        settings,
        ...(typeof assetId === 'string' && assetId ? { _contentAssetId: assetId } : {}),
    };
    delete next.path;
    delete next.filePath;
    delete next.imageIndex;
    delete next.attachmentIndex;
    delete next.chatImageIndex;
    return next;
}

/** create_node 若只给了文件夹或空 payload，则补上刚看过的本机图/视频。 */
export function injectLocalSkillCanvasInputImagePath(
    payload: Record<string, unknown>,
    lastViewedImageAbs?: string,
    lastViewedVideoAbs?: string,
): Record<string, unknown> {
    const type = String(payload.type || payload.nodeType || '').trim();
    if (type === 'video-input') {
        if (canvasPayloadAlreadyHasMedia(payload, 'video')) return payload;
        const viewed = String(lastViewedVideoAbs || '').trim();
        if (!viewed || !isLocalSkillVideoFile(viewed)) return payload;
        return { ...payload, path: viewed };
    }
    if (type !== 'input-image' && type !== 'preview') return payload;
    if (canvasPayloadAlreadyHasMedia(payload, 'image')) return payload;
    const viewed = String(lastViewedImageAbs || '').trim();
    if (!viewed || !isLocalSkillImageFile(viewed)) return payload;
    return { ...payload, path: viewed };
}

async function resolveLocalSkillVideoForCanvas(
    rootPath: string,
    relPath: string,
): Promise<InputImageCanvasDropResult | null> {
    const file = await readLocalSkillVideoFile(rootPath, relPath, {
        access: isAbsoluteLocalPath(relPath) ? 'full' : 'workspace',
    });
    const nodeName = file.name.replace(/\.[^.]+$/, '') || file.name;
    const { assetStore } = await import('./assetStore');
    const assetId = `localSkillVid_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const ok = await assetStore.saveBlobAsset(assetId, file, `local-skill://${relPath}`, 'local');
    if (!ok) return null;
    const cachedUrl = await assetStore.getAssetUrl(assetId);
    if (!cachedUrl) return null;
    return {
        content: cachedUrl,
        mediaType: 'video',
        nodeName,
        settings: {
            mediaType: 'video',
            _assetId: assetId,
            ...(cachedUrl.startsWith('blob:') ? { _blobUrl: cachedUrl } : {}),
        },
    };
}

/** 音频落本地 asset，画布上显示为可播放的音频条（input-image + mediaType audio）。 */
async function resolveLocalSkillAudioForCanvas(
    rootPath: string,
    relPath: string,
): Promise<InputImageCanvasDropResult | null> {
    const file = await readLocalSkillAudioFile(rootPath, relPath, isAbsoluteLocalPath(relPath) ? 'full' : 'workspace');
    const nodeName = file.name.replace(/\.[^.]+$/, '') || file.name;
    const { assetStore } = await import('./assetStore');
    const assetId = `localSkillAud_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const ok = await assetStore.saveBlobAsset(assetId, file, `local-skill://${relPath}`, 'local');
    if (!ok) return null;
    const cachedUrl = await assetStore.getAssetUrl(assetId);
    if (!cachedUrl) return null;
    const format = file.name.split('.').pop()?.toUpperCase();
    return {
        content: cachedUrl,
        mediaType: 'audio',
        nodeName,
        settings: {
            mediaType: 'audio',
            musicTitle: nodeName,
            _assetId: assetId,
            ...(format && format.length <= 5 ? { audioFormat: format } : {}),
            ...(cachedUrl.startsWith('blob:') ? { _blobUrl: cachedUrl } : {}),
        },
    };
}

/** Skill 工作区图/视频/音频 → 画布。图可走 OSS；视频、音频落本地 asset。 */
export async function resolveLocalSkillImageForCanvas(
    rootPath: string,
    relPath: string,
): Promise<InputImageCanvasDropResult | null> {
    if (isLocalSkillAudioFile(relPath)) {
        const drop = await resolveLocalSkillAudioForCanvas(rootPath, relPath);
        return drop ? withLocalSkillSource(drop, rootPath, relPath) : null;
    }
    if (isLocalSkillVideoFile(relPath)) {
        const drop = await resolveLocalSkillVideoForCanvas(rootPath, relPath);
        return drop ? withLocalSkillSource(drop, rootPath, relPath) : null;
    }

    const file = await readLocalSkillImageFile(rootPath, relPath, {
        access: isAbsoluteLocalPath(relPath) ? 'full' : 'workspace',
    });
    const nodeName = file.name.replace(/\.[^.]+$/, '') || file.name;

    if (isGlobalOssUploadEnabled()) {
        const uploaded = await uploadGlobalMaterialImage(file);
        if (!uploaded?.displayUrl && !uploaded?.remoteUrl) return null;
        const display = uploaded.displayUrl || uploaded.remoteUrl;
        const remote = uploaded.remoteUrl || uploaded.displayUrl;
        const sizeSettings =
            typeof uploaded.imageWidth === 'number' &&
            typeof uploaded.imageHeight === 'number' &&
            uploaded.imageWidth > 0 &&
            uploaded.imageHeight > 0
                ? {
                      imageSize: `${uploaded.imageWidth}×${uploaded.imageHeight}`,
                      hasCustomSize: undefined,
                  }
                : {};
        const drop = buildInputImageCanvasDropFromOss(display, remote, {
            nodeName,
            settings: sizeSettings,
        });
        return drop ? withLocalSkillSource(drop, rootPath, relPath) : null;
    }

    const { assetStore } = await import('./assetStore');
    const assetId = `localSkill_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const ok = await assetStore.saveBlobAsset(assetId, file, `local-skill://${relPath}`, 'local');
    if (!ok) return null;
    const cachedUrl = await assetStore.getAssetUrl(assetId);
    if (!cachedUrl) return null;
    const drop = await resolveUrlForInputImageCanvas(cachedUrl, { assetId, nodeName });
    return drop ? withLocalSkillSource(drop, rootPath, relPath) : null;
}

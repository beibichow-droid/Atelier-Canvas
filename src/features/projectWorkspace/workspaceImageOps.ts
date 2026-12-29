import { emitLocalSkillFileWrite } from '../../utils/localSkillFileEvents';
import { readLocalSkillImageFile, transformLocalSkillImage, writeLocalSkillBlob } from '../../utils/localSkillWorkspace';
import { joinWorkspacePath } from './workspaceDiskFiles';

/** 工具结果放在原图旁边，带后缀，不覆盖原图。同名已存在时加序号。 */
export function editedRelPath(relPath: string, suffix: string, ext?: string): string {
    const dot = relPath.lastIndexOf('.');
    const base = dot > relPath.lastIndexOf('/') ? relPath.slice(0, dot) : relPath;
    const extension = ext ?? (dot > relPath.lastIndexOf('/') ? relPath.slice(dot + 1) : 'png');
    return `${base}-${suffix}.${extension}`;
}

export async function writeNewWorkspaceFile(rootPath: string, relPath: string, blob: Blob): Promise<string> {
    for (let index = 0; index < 50; index++) {
        const candidate = index ? relPath.replace(/(\.[^.]+)$/, `-${index + 1}$1`) : relPath;
        try {
            const written = await writeLocalSkillBlob(rootPath, candidate, blob);
            emitLocalSkillFileWrite({ rootPath, relPath: written.toRel, absPath: written.toAbs });
            return written.toRel;
        } catch (error) {
            if (!(error instanceof Error) || !error.message.startsWith('目标已存在')) throw error;
        }
    }
    throw new Error('同名文件过多，请整理后重试');
}

/** 本地抠图（与画布节点同一套引擎和边缘设置），结果存为透明 PNG。 */
export async function cutoutWorkspaceImage(rootPath: string, relPath: string, onProgress?: (text: string) => void, signal?: AbortSignal): Promise<string> {
    const [{ removeImageBackground }, { CUTOUT_STORAGE_KEY, loadSettings }] = await Promise.all([
        import('../imageCutout/convertCutout'), import('../imageCutout/cutoutCore'),
    ]);
    const source = await readLocalSkillImageFile(rootPath, relPath);
    // 沿用画布抠图面板里保存的预设与边缘参数。
    const settings = loadSettings(localStorage.getItem(CUTOUT_STORAGE_KEY));
    const { blob } = await removeImageBackground(source, { settings, signal, onProgress: progress => onProgress?.(progress.text) });
    return writeNewWorkspaceFile(rootPath, editedRelPath(relPath, 'cutout', 'png'), blob);
}

/** 按比例居中裁切，另存一张（Harness 的 transform_image 同一实现）。 */
export async function cropWorkspaceImage(rootPath: string, relPath: string, aspect: string): Promise<string> {
    const target = editedRelPath(relPath, `crop-${aspect.replace(':', 'x')}`);
    for (let index = 0; index < 50; index++) {
        const candidate = index ? target.replace(/(\.[^.]+)$/, `-${index + 1}$1`) : target;
        const { localSkillPathExists } = await import('../../utils/localSkillWorkspace');
        if (await localSkillPathExists(joinWorkspacePath(rootPath, candidate))) continue;
        const result = await transformLocalSkillImage(rootPath, relPath, { aspect, mode: 'crop', outputPath: candidate });
        emitLocalSkillFileWrite({ rootPath, relPath: result.relPath, absPath: result.absPath });
        return result.relPath;
    }
    throw new Error('同名文件过多，请整理后重试');
}

const imported = new Map<string, string>();

function blobExtension(type: string): string {
    if (/png/i.test(type)) return 'png';
    if (/jpe?g/i.test(type)) return 'jpg';
    if (/webp/i.test(type)) return 'webp';
    return 'png';
}

/**
 * 画布图片节点先复制进工作区（inputs/canvas/），本地工具、涂鸦和对话改图都基于这份副本，画布节点本身不改。
 * 同一节点同一张图只复制一次。原图优先读本地缓存，其次 OSS / 远程地址（与框选入对话同一解析）。
 */
export async function importCanvasNodeImage(rootPath: string, node: import('../../types').CanvasNode, name: string): Promise<string> {
    const [{ resolveCanvasNodeChatMediaSource }, { fetchMediaUrlAsBlobForChat }, { readLocalOriginalAssetBlob }, { localSkillPathExists }] = await Promise.all([
        import('../../utils/chatCanvasBoxSelectAttach'), import('../../utils/chatLocalMedia'),
        import('../../utils/historyLocalAssetResolve'), import('../../utils/localSkillWorkspace'),
    ]);
    const source = await resolveCanvasNodeChatMediaSource(node);
    if (!source?.isImage) throw new Error('这个节点没有可用的图片');
    const key = `${rootPath}|${node.id}|${source.assetId || source.ossRemoteUrl || source.sourceUrl}`;
    const cached = imported.get(key);
    if (cached && await localSkillPathExists(joinWorkspacePath(rootPath, cached))) return cached;
    const blob = (source.assetId ? await readLocalOriginalAssetBlob(source.assetId, source.ossRemoteUrl, { allowPreviewFallback: false }).catch(() => null) : null)
        || await fetchMediaUrlAsBlobForChat(source.ossRemoteUrl || source.sourceUrl);
    if (!blob?.size) throw new Error('原图读取失败，请检查素材存储位置');
    const safe = (name || node.id).replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[\/:*?"<>|\s]+/g, '_').slice(0, 48) || node.id;
    const relPath = await writeNewWorkspaceFile(rootPath, `inputs/canvas/${safe}.${blobExtension(blob.type)}`, blob);
    imported.set(key, relPath);
    return relPath;
}

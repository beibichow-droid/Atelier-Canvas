import type { ChatPanelAttachmentFile } from '../../components/panels/chatAttachmentFiles';
import type { CanvasNode } from '../../types';
import { resolveCanvasNodeChatMediaSource } from '../../utils/chatCanvasBoxSelectAttach';
import { hasOssServerThumbProcess, isOssListCoverObjectUrl } from '../../utils/globalOssMaterial';
import { isLocalSkillAudioFile, LOCAL_SKILL_AUDIO_EXTS, LOCAL_SKILL_AUDIO_MAX_BYTES, mimeForLocalSkillMedia } from '../../utils/localSkillAssetKinds';
import { localSkillPathExists, readLocalSkillImageFile, resolveInsideLocalSkillRoot, writeLocalSkillBlob } from '../../utils/localSkillWorkspace';
import { harnessAttachmentRelPath } from '../../utils/harnessAttachmentPath';
import { inferMimeFromPath } from '../../utils/tauriBinaryIpc';
import type { StudioHomeChatAttachment } from '../../app/studioShell/studioHomeChatMessages';
import { readDocumentContent, type WorkspaceFile } from './workspaceFiles';
import type { ComposerReference } from './workspaceComposerMemory';

export type WorkspaceChatReference = ComposerReference & { media?: WorkspaceFile };

/**
 * 把画布节点变成对话附件：文档带正文（Agent 直接读到），图片视频沿用框选入对话的解析，保留本地缓存和 OSS 原图。
 */
export async function canvasNodeAttachment(node: CanvasNode, name: string): Promise<ChatPanelAttachmentFile | null> {
    const content = readDocumentContent(node);
    if (content != null) {
        const fileName = /\.(md|txt)$/i.test(name) ? name : `${name}.md`;
        return Object.assign(new File([content], fileName, { type: 'text/markdown' }), { displayName: fileName, content, isText: true, _canvasNodeId: node.id });
    }
    const source = await resolveCanvasNodeChatMediaSource(node);
    if (!source) return null;
    const { buildChatComposerMediaFromUrl } = await import('../../utils/chatLocalMedia');
    const media = await buildChatComposerMediaFromUrl({
        sourceUrl: source.sourceUrl, assetId: source.assetId, seededPreview: source.seededPreview,
        name: source.name, isImage: source.isImage, isVideo: source.isVideo, isAudio: source.isAudio,
        mimeType: source.mimeType, ossRemoteUrl: source.ossRemoteUrl,
    });
    if (!media) return null;
    // File 的 name / type 是只读属性，只能在构造时传入。
    return Object.assign(new File([], media.name, { type: media.type }), {
        displayName: media.displayName, preview: media.preview, _assetId: media._assetId, _ossRemoteUrl: media._ossRemoteUrl,
        isImage: media.isImage, isVideo: media.isVideo, isAudio: media.isAudio, _canvasNodeId: node.id,
    });
}

/** Workspace 引用保留原图，缩略图仅供对话显示。 */
export async function workspaceImageAttachment(rootPath: string, file: WorkspaceFile, index: number): Promise<ChatPanelAttachmentFile> {
    const remote = file.mediaUrl;
    const name = file.relPath?.split(/[/\\]/).at(-1) || file.name;
    if (/^https?:\/\//i.test(remote) && !isOssListCoverObjectUrl(remote) && !hasOssServerThumbProcess(remote)) {
        const mime = inferMimeFromPath(remote.split(/[?#]/, 1)[0]);
        return Object.assign(new File([], name, { type: mime }), {
            displayName: file.name, isImage: true, url: remote, preview: file.thumbUrl || remote,
        });
    }
    if (!file.relPath) throw new Error(`图片「${file.name}」没有可读取的原图`);
    const { saveChatMediaBlobLocally, resolveChatAttachmentPreviewAfterSave } = await import('../../utils/chatLocalMedia');
    const original = await readLocalSkillImageFile(rootPath, file.relPath);
    const assetId = await saveChatMediaBlobLocally(original, original, index);
    if (!assetId) throw new Error(`图片「${file.name}」无法附加，请重试`);
    return Object.assign(new File([], original.name, { type: original.type }), {
        displayName: file.name, isImage: true, _assetId: assetId,
        preview: file.thumbUrl || await resolveChatAttachmentPreviewAfterSave(assetId),
    });
}

export async function workspaceAudioAttachment(
    rootPath: string, source: WorkspaceFile | ChatPanelAttachmentFile, messageId: string, index: number,
): Promise<StudioHomeChatAttachment> {
    const name = ('displayName' in source && source.displayName) || source.name;
    if ('kind' in source && source.relPath && isLocalSkillAudioFile(source.relPath)
        && await localSkillPathExists(resolveInsideLocalSkillRoot(rootPath, source.relPath))) {
        return { name, type: mimeForLocalSkillMedia(source.relPath), workspaceAudioPath: source.relPath };
    }

    const url = 'kind' in source ? source.mediaUrl : source._ossRemoteUrl || source.url;
    let audio: Blob | null = source instanceof Blob && source.size ? source : null;
    if (!audio && '_assetId' in source && source._assetId) {
        const { assetStore } = await import('../../utils/assetStore');
        audio = await assetStore.getAssetBlob(source._assetId);
    }
    if (!audio?.size && url) {
        const { fetchMediaUrlAsBlobForChat } = await import('../../utils/chatLocalMedia');
        audio = await fetchMediaUrlAsBlobForChat(url);
    }
    if (!audio?.size || audio.size > LOCAL_SKILL_AUDIO_MAX_BYTES) throw new Error(`音频「${name}」无法读取或超过 80MB`);

    const originalName = isLocalSkillAudioFile(source.name) ? source.name : url?.split(/[?#]/, 1)[0].split('/').at(-1) || '';
    const extension = LOCAL_SKILL_AUDIO_EXTS.find(ext => mimeForLocalSkillMedia(`file.${ext}`) === audio?.type);
    const fileName = isLocalSkillAudioFile(originalName) ? originalName : extension && `${name}.${extension}`;
    if (!fileName) throw new Error(`音频「${name}」的格式不受支持`);
    const type = mimeForLocalSkillMedia(fileName);
    const path = harnessAttachmentRelPath({ _assetId: `${messageId}-${index}`, name: fileName, type }, index);
    const { toRel } = await writeLocalSkillBlob(rootPath, path, audio);
    return { name, type, size: audio.size, workspaceAudioPath: toRel };
}

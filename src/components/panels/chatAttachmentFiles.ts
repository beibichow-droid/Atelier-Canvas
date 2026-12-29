import type { Dispatch, SetStateAction } from 'react';
import { extractLocalSkillDocumentText, isLocalSkillDocumentFile, LOCAL_SKILL_DOCUMENT_EXTS } from '../../utils/localSkillDocumentRead';
import { LOCAL_SKILL_TEXT_EXTS, LOCAL_SKILL_CODE_EXTS } from '../../utils/localSkillFileTypes';
import { isLocalSkillAudioFile, LOCAL_SKILL_AUDIO_MAX_BYTES } from '../../utils/localSkillAssetKinds';
import { compressImageFileForChat, saveChatMediaBlobLocally, resolveChatAttachmentPreviewAfterSave, revokeChatComposerEphemeralPreview } from '../../utils/chatLocalMedia';
import { resizeBlobForDisplay, generateId } from '../../utils/helpers';
import { yieldBeforeGenCompletionUi } from '../../utils/yieldToMain';
import { isOssBareOriginalImageUrl, isOssPublicHttpUrl } from '../../utils/globalOssMaterial';
import { isGlobalOssUploadEnabled } from '../../utils/mediaHostingOss';
import { saveChatDocumentSource } from '../../utils/chatDocumentPreview';
import { tUi } from '../../i18n/uiLanguage';


// Chat 附件体积控制常量
export const CHAT_MAX_ATTACHMENTS = 14;
const CHAT_VIDEO_MAX_SIZE = 50 * 1024 * 1024; // 50MB
const CHAT_TEXT_MAX_SIZE = 2 * 1024 * 1024; // 文本附件上限 2MB，避免整文件读入 JS 堆
const CHAT_DOCUMENT_MAX_SIZE = 20 * 1024 * 1024;
export const CHAT_FILE_ACCEPT = [
    'image/*,.jpg,.jpeg,.png,.gif,.webp,.bmp,video/*,.mp4,.webm,.mov,.avi,.mkv,.flv,.ogg',
    ...[...LOCAL_SKILL_TEXT_EXTS, ...LOCAL_SKILL_CODE_EXTS, ...LOCAL_SKILL_DOCUMENT_EXTS].map(ext => `.${ext}`),
    'text/*,application/json,application/xml,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.wordprocessingml.document',
].join(',');
const CHAT_OFFICE_MIME = new Set([
    'application/pdf',
    'application/vnd.ms-excel',
    'application/vnd.ms-excel.sheet.macroenabled.12',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.ms-powerpoint',
    'application/wps-office.xlsx',
    'application/wps-office.xls',
    'application/wps-office.docx',
    'application/vnd.oasis.opendocument.text',
    'application/vnd.oasis.opendocument.spreadsheet',
    'application/vnd.oasis.opendocument.presentation',
]);

/** 与「上传文本文件」按钮一致的扩展名，用于粘贴进来的文件分流 */
const CHAT_TEXT_FILE_EXT = new Set([...LOCAL_SKILL_TEXT_EXTS, ...LOCAL_SKILL_CODE_EXTS]);

function isChatTextLikeFile(file: File): boolean {
    const t = file.type || '';
    if (t.startsWith('text/')) return true;
    if (t === 'application/json' || t === 'application/xml') return true;
    const ext = file.name?.split('.').pop()?.toLowerCase() || '';
    return CHAT_TEXT_FILE_EXT.has(ext) || /^(Makefile|Dockerfile|LICENSE|SKILL)$/i.test(file.name || '');
}

function chatOfficeExtFromFile(file: File): string {
    const fromName = file.name?.split('.').pop()?.toLowerCase() || '';
    if (fromName && LOCAL_SKILL_DOCUMENT_EXTS.has(fromName)) return fromName;
    const mime = (file.type || '').toLowerCase();
    if (mime === 'application/vnd.oasis.opendocument.text') return 'odt';
    if (mime === 'application/vnd.oasis.opendocument.spreadsheet') return 'ods';
    if (mime === 'application/vnd.oasis.opendocument.presentation') return 'odp';
    if (mime.includes('spreadsheet') || mime.includes('excel') || mime.endsWith('xlsx')) return 'xlsx';
    if (mime.includes('wordprocessing') || mime.includes('msword')) return 'docx';
    if (mime.includes('presentation') || mime.includes('powerpoint')) return 'pptx';
    if (mime.includes('pdf')) return 'pdf';
    return fromName || 'xlsx';
}

function isChatOfficeDocumentFile(file: File): boolean {
    const name = file.name || '';
    if (name && isLocalSkillDocumentFile(name)) return true;
    const mime = (file.type || '').toLowerCase();
    if (CHAT_OFFICE_MIME.has(mime)) return true;
    return mime.includes('spreadsheetml') || mime.includes('ms-excel');
}

function mimeToChatFileExt(mime: string): string {
    const part = mime.split('/')[1]?.toLowerCase() || '';
    if (!part) return '';
    if (part === 'jpeg') return 'jpg';
    if (part.includes('+')) return part.split('+')[0];
    return part;
}

/** 剪贴板/截图等常无 file.name，补全用于缩略图悬停与发送展示的文件名 */
function resolveChatAttachmentDisplayName(file: File, seq: number): string {
    const raw = (file.name || '').trim();
    if (raw && raw !== 'blob') return raw;

    const mime = file.type || '';
    if (mime.startsWith('image/')) {
        const ext = mimeToChatFileExt(mime) || 'png';
        return `image-${seq}.${ext}`;
    }
    if (mime.startsWith('video/')) {
        const ext = mimeToChatFileExt(mime) || 'mp4';
        return `video-${seq}.${ext}`;
    }
    if (isChatTextLikeFile(file)) {
        const ext = raw.split('.').pop()?.toLowerCase() || mimeToChatFileExt(mime) || 'txt';
        return raw || `document-${seq}.${ext}`;
    }
    return raw || `file-${seq}`;
}

const CHAT_PASTE_SKIP_COMPRESS_MAX = 300 * 1024;
const CHAT_PASTE_EPHEMERAL_DIRECT_MAX = 400 * 1024;

function isAlreadyChatSizedImageBlob(blob: Blob): boolean {
    return (
        blob.size > 0 &&
        blob.size <= CHAT_PASTE_SKIP_COMPRESS_MAX &&
        /^image\/(jpeg|jpg|webp|png)$/i.test(blob.type || '')
    );
}

/**
 * 将选中的图片压缩后立即写入本地缓存（返回 _assetId + 稳态 preview URL）。
 * 已是 Chat 体积的 JPEG/WebP/PNG 跳过 Canvas 再编码（粘贴/上传主耗时）。
 */
async function persistChatImageAttachment(
    file: File,
    index: number,
    onProgress?: (percent: number) => void,
): Promise<{
    assetId: string;
    preview: string;
    type: string;
    ossDisplayUrl?: string;
    ossRemoteUrl?: string;
} | null> {
    onProgress?.(8);
    let blob: Blob;
    let persistType = 'image/jpeg';
    if (isAlreadyChatSizedImageBlob(file)) {
        blob = file;
        persistType = file.type || 'image/jpeg';
    } else {
        blob = await compressImageFileForChat(file);
        persistType = 'image/jpeg';
    }
    onProgress?.(35);
    const assetId = await saveChatMediaBlobLocally(
        blob,
        { name: file.name, type: persistType, isVideo: false },
        index,
    );
    if (!assetId) return null;
    onProgress?.(65);
    let preview = await resolveChatAttachmentPreviewAfterSave(assetId);
    onProgress?.(80);
    let ossDisplayUrl: string | undefined;
    let ossRemoteUrl: string | undefined;
    // 全局 OSS 模式：附件同步上传 OSS。preview=thumbnails，_ossRemoteUrl=images 原图。
    if (isGlobalOssUploadEnabled()) {
        try {
            const { uploadBlobUrlToGlobalMaterialImage } = await import('../../utils/globalOssMaterial');
            const baseName =
                String(file.name || 'chat')
                    .replace(/[^\w\u4e00-\u9fff.-]+/g, '_')
                    .slice(0, 60) || 'chat';
            const tempUrl = URL.createObjectURL(blob);
            try {
                const uploaded = await uploadBlobUrlToGlobalMaterialImage(
                    tempUrl,
                    /\.(png|jpe?g|webp|gif)$/i.test(baseName) ? baseName : `${baseName}.png`,
                );
                if (uploaded?.displayUrl && isOssPublicHttpUrl(uploaded.displayUrl)) {
                    ossDisplayUrl = uploaded.displayUrl;
                    preview = uploaded.displayUrl;
                }
                if (uploaded?.remoteUrl && isOssBareOriginalImageUrl(uploaded.remoteUrl)) {
                    ossRemoteUrl = uploaded.remoteUrl;
                } else if (uploaded?.remoteUrl && isOssPublicHttpUrl(uploaded.remoteUrl) && !/\/thumbnails\//i.test(uploaded.remoteUrl)) {
                    ossRemoteUrl = uploaded.remoteUrl;
                }
                if (!preview && uploaded?.remoteUrl) preview = uploaded.remoteUrl;
            } finally {
                URL.revokeObjectURL(tempUrl);
            }
        } catch (err) {
            console.warn('[Chat] OSS 附件上传失败，回退本地 preview:', err);
        }
    }
    return { assetId, preview, type: persistType, ossDisplayUrl, ossRemoteUrl };
}

const CHAT_IMAGE_EXTS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp']);
const CHAT_VIDEO_EXTS = new Set(['mp4', 'webm', 'mov', 'avi', 'mkv', 'flv', 'ogg', 'm4v']);

function chatMediaKind(file: File): 'image' | 'video' | 'other' {
    const type = file.type || '';
    if (type.startsWith('image/')) return 'image';
    if (type.startsWith('video/')) return 'video';
    const ext = file.name?.split('.').pop()?.toLowerCase() || '';
    if (CHAT_IMAGE_EXTS.has(ext)) return 'image';
    if (CHAT_VIDEO_EXTS.has(ext)) return 'video';
    return 'other';
}

async function persistChatVideoAttachment(
    file: File,
    index: number,
    onProgress?: (percent: number) => void,
): Promise<{
    assetId: string;
    preview: string;
    ossDisplayUrl?: string;
    ossRemoteUrl?: string;
} | null> {
    onProgress?.(10);
    const assetId = await saveChatMediaBlobLocally(
        file,
        { name: file.name, type: file.type || 'video/mp4', isVideo: true },
        index,
    );
    if (!assetId) return null;
    onProgress?.(60);
    let preview = await resolveChatAttachmentPreviewAfterSave(assetId, {
        allowVideoPlayableFallback: true,
    });
    onProgress?.(80);
    let ossDisplayUrl: string | undefined;
    let ossRemoteUrl: string | undefined;
    // 与图片附件一致：全局 OSS 开启时，视频同步上传到 material/videos/。
    if (isGlobalOssUploadEnabled()) {
        try {
            const { uploadGlobalMaterialVideo } = await import('../../utils/globalOssMaterial');
            const uploaded = await uploadGlobalMaterialVideo(file);
            const remote = String(uploaded?.remoteUrl || '').trim();
            const poster = String(uploaded?.posterUrl || uploaded?.displayUrl || '').trim();
            if (remote && isOssPublicHttpUrl(remote)) ossRemoteUrl = remote;
            if (poster && isOssPublicHttpUrl(poster) && !/\/videos\//i.test(poster)) {
                ossDisplayUrl = poster;
                preview = poster;
            }
        } catch (err) {
            console.warn('[Chat] OSS 视频附件上传失败，回退本地 preview:', err);
        }
    }
    return { assetId, preview, ossDisplayUrl, ossRemoteUrl };
}

/**
 * Composer 乐观缩略图。
 * 小图直接 objectURL（免二次解码）；大图仍压到 ≤256，避免把剪贴板原图挂进 <img>。
 */
async function createChatComposerEphemeralPreviewUrl(file: File): Promise<string | null> {
    try {
        if (file.size > 0 && file.size <= CHAT_PASTE_EPHEMERAL_DIRECT_MAX) {
            return URL.createObjectURL(file);
        }
        const quick = await resizeBlobForDisplay(file, 256, 0.72);
        if (!quick?.size) return null;
        return URL.createObjectURL(quick);
    } catch {
        return null;
    }
}

export type ChatPanelAttachmentFile = File & {
    displayName?: string;
    content?: string;
    url?: string;
    _assetId?: string;
    /** 原始文档仅存本地，不参与图片上传和模型媒体解析。 */
    _documentAssetId?: string;
    isImage?: boolean;
    isVideo?: boolean;
    isAudio?: boolean;
    preview?: string;
    isText?: boolean;
    isExcel?: boolean;
    isPDF?: boolean;
    isDoc?: boolean;
    fileExt?: string;
    /** 拖入/粘贴瞬间的临时 blob 预览；落盘后替换并 revoke */
    _ephemeralPreview?: boolean;
    _pendingToken?: string;
    /** 大图转码中：灰色转圈占位（无 preview） */
    _pendingEncode?: boolean;
    /** 上传/处理进度 0-100；缺省时进度环按不定进度转动 */
    _uploadProgress?: number;
    _ossRemoteUrl?: string;
    _canvasNodeId?: string;
    _chipKind?: string;
};

export type SetChatFilesFn = Dispatch<SetStateAction<ChatPanelAttachmentFile[]>>;

function decodeTextAttachment(bytes: Uint8Array): string {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { return new TextDecoder('gb18030', { fatal: true }).decode(bytes); }
}

/** 与「+」上传按钮一致：将文件追加到 Chat 附件列表（图/视频 attach 即落盘） */
export async function appendChatAttachmentFiles(
    files: File[],
    currentCount: number,
    onSetChatFiles: SetChatFilesFn,
    options?: { warnUnsupported?: boolean; sourceLabel?: string; allowAudio?: boolean },
): Promise<void> {
    const sourceLabel = options?.sourceLabel ?? '上传';
    let remaining = Math.max(0, CHAT_MAX_ATTACHMENTS - currentCount);
    if (remaining <= 0) {
        alert(tUi("最多只能上传{0}个文件，当前已有{1}个", CHAT_MAX_ATTACHMENTS, currentCount));
        return;
    }

    let attachSeq = currentCount;

    for (const file of files) {
        if (remaining <= 0) {
            alert(tUi("最多只能上传{0}个文件，已忽略多余的{1}项", CHAT_MAX_ATTACHMENTS, sourceLabel));
            break;
        }

        if (options?.allowAudio && isLocalSkillAudioFile(file.name) && !file.type.startsWith('video/')) {
            if (!file.size || file.size > LOCAL_SKILL_AUDIO_MAX_BYTES) {
                alert(tUi('音频文件 {0} 为空或超过 80MB，请检查后重试。', file.name));
                continue;
            }
            const audio = Object.assign(file, { isAudio: true, displayName: file.name });
            onSetChatFiles(previous => previous.length < CHAT_MAX_ATTACHMENTS ? [...previous, audio] : previous);
            remaining--;
            attachSeq++;
            continue;
        }

        const kind = chatMediaKind(file);
        const isImage = kind === 'image';
        const isVideo = kind === 'video';

        if (isVideo && file.size > CHAT_VIDEO_MAX_SIZE) {
            alert(
                tUi("视频文件 {0} 体积为 {1}MB，已超过 50MB 限制，请先压缩或裁剪后再上传。", file.name, (file.size / 1024 / 1024).toFixed(1)),
            );
            continue;
        }

        let pendingTokenForCleanup: string | undefined;

        try {
            attachSeq += 1;
            const displayName = resolveChatAttachmentDisplayName(file, attachSeq);
            if (isImage) {
                const pendingToken = `pending_img_${generateId()}`;
                pendingTokenForCleanup = pendingToken;
                // 小图：直接 objectURL 乐观预览；大图：灰色转圈占位（避免二次解码尖峰）
                const ephemeralPreview =
                    file.size > 0 && file.size <= CHAT_PASTE_EPHEMERAL_DIRECT_MAX
                        ? await createChatComposerEphemeralPreviewUrl(file)
                        : null;
                onSetChatFiles((prev) => {
                    if (prev.length >= CHAT_MAX_ATTACHMENTS) {
                        if (ephemeralPreview) {
                            try {
                                URL.revokeObjectURL(ephemeralPreview);
                            } catch {
                                /* ignore */
                            }
                        }
                        return prev;
                    }
                    // 不把 File 本体散进 state，避免剪贴板大图长期占 JS 堆
                    return [
                        ...prev,
                        {
                            name: displayName,
                            displayName,
                            isImage: true,
                            isVideo: false,
                            preview: ephemeralPreview || undefined,
                            _ephemeralPreview: Boolean(ephemeralPreview),
                            _pendingToken: pendingToken,
                            _pendingEncode: !ephemeralPreview,
                            type: file.type || 'image/jpeg',
                        } as ChatPanelAttachmentFile,
                    ];
                });

                // 让出 1～2 帧，确保灰色转圈占位先上屏，再开始转码
                if (!ephemeralPreview) {
                    await yieldBeforeGenCompletionUi();
                }

                const persisted = await persistChatImageAttachment(file, attachSeq, (percent) => {
                    onSetChatFiles((prev) =>
                        prev.map((f) => (f._pendingToken === pendingToken ? ({ ...f, _uploadProgress: percent } as ChatPanelAttachmentFile) : f)),
                    );
                });
                if (!persisted) {
                    onSetChatFiles((prev) => {
                        const doomed = prev.find((f) => f._pendingToken === pendingToken);
                        revokeChatComposerEphemeralPreview(doomed);
                        return prev.filter((f) => f._pendingToken !== pendingToken);
                    });
                    alert(tUi("图片 {0} 本地缓存失败，请检查缓存目录后重试。", file.name));
                    continue;
                }
                onSetChatFiles((prev) => {
                    const idx = prev.findIndex((f) => f._pendingToken === pendingToken);
                    const steadyPreview = String(persisted.preview || '').trim();
                    const ossDisplay =
                        (persisted.ossDisplayUrl && isOssPublicHttpUrl(persisted.ossDisplayUrl)
                            ? persisted.ossDisplayUrl
                            : undefined) ||
                        (steadyPreview && isOssPublicHttpUrl(steadyPreview) ? steadyPreview : undefined);
                    const ossRemote =
                        persisted.ossRemoteUrl && isOssPublicHttpUrl(persisted.ossRemoteUrl)
                            ? persisted.ossRemoteUrl
                            : undefined;
                    const steady = {
                        name: displayName,
                        displayName,
                        _assetId: persisted.assetId,
                        isImage: true,
                        isVideo: false,
                        preview: ossDisplay || steadyPreview || undefined,
                        url: ossRemote || ossDisplay,
                        _ossRemoteUrl: ossRemote,
                        type: persisted.type || 'image/jpeg',
                    } as ChatPanelAttachmentFile;
                    if (idx >= 0) {
                        const old = prev[idx];
                        // 有稳态 preview 才 revoke 临时 blob；否则保留 blob 并继续标 ephemeral，避免泄漏
                        if (steadyPreview) {
                            revokeChatComposerEphemeralPreview(old);
                        }
                        const next = [...prev];
                        next[idx] = steadyPreview
                            ? steady
                            : {
                                  ...steady,
                                  preview: old.preview,
                                  _ephemeralPreview: Boolean(old._ephemeralPreview || old.preview?.startsWith('blob:')),
                              };
                        return next;
                    }
                    // 占位已被移除或未获容量许可，迟到结果不得重新加入附件列表。
                    return prev;
                });
                remaining--;
                continue;
            }
            if (isVideo) {
                const pendingToken = `pending_vid_${generateId()}`;
                pendingTokenForCleanup = pendingToken;
                // 视频：先用 File 的 objectURL 占位（metadata 帧），落盘后再换稳态 preview
                let ephemeralPreview: string | null = null;
                try {
                    ephemeralPreview = URL.createObjectURL(file);
                } catch {
                    ephemeralPreview = null;
                }
                onSetChatFiles((prev) => {
                    if (prev.length >= CHAT_MAX_ATTACHMENTS) {
                        if (ephemeralPreview) {
                            try {
                                URL.revokeObjectURL(ephemeralPreview);
                            } catch {
                                /* ignore */
                            }
                        }
                        return prev;
                    }
                    // 不把 File 本体散进 state（视频体积大，会长期占 JS 堆）
                    return [
                        ...prev,
                        {
                            name: displayName,
                            displayName,
                            isImage: false,
                            isVideo: true,
                            preview: ephemeralPreview || undefined,
                            _ephemeralPreview: Boolean(ephemeralPreview),
                            _pendingToken: pendingToken,
                            _pendingEncode: !ephemeralPreview,
                            type: file.type || 'video/mp4',
                        } as ChatPanelAttachmentFile,
                    ];
                });

                const persisted = await persistChatVideoAttachment(file, attachSeq, (percent) => {
                    onSetChatFiles((prev) =>
                        prev.map((f) => (f._pendingToken === pendingToken ? ({ ...f, _uploadProgress: percent } as ChatPanelAttachmentFile) : f)),
                    );
                });
                if (!persisted) {
                    onSetChatFiles((prev) => {
                        const doomed = prev.find((f) => f._pendingToken === pendingToken);
                        revokeChatComposerEphemeralPreview(doomed);
                        return prev.filter((f) => f._pendingToken !== pendingToken);
                    });
                    alert(tUi("视频 {0} 本地缓存失败，请检查缓存目录后重试。", file.name));
                    continue;
                }
                onSetChatFiles((prev) => {
                    const idx = prev.findIndex((f) => f._pendingToken === pendingToken);
                    const steadyPreview = String(persisted.preview || '').trim();
                    const ossRemote =
                        persisted.ossRemoteUrl && isOssPublicHttpUrl(persisted.ossRemoteUrl)
                            ? persisted.ossRemoteUrl
                            : undefined;
                    const poster =
                        persisted.ossDisplayUrl && isOssPublicHttpUrl(persisted.ossDisplayUrl)
                            ? persisted.ossDisplayUrl
                            : undefined;
                    const steady = {
                        name: displayName,
                        displayName,
                        _assetId: persisted.assetId,
                        isImage: false,
                        isVideo: true,
                        preview: poster || steadyPreview || undefined,
                        url: ossRemote,
                        _ossRemoteUrl: ossRemote,
                        type: file.type || 'video/mp4',
                    } as ChatPanelAttachmentFile;
                    if (idx >= 0) {
                        const old = prev[idx];
                        if (steadyPreview) {
                            revokeChatComposerEphemeralPreview(old);
                        }
                        const next = [...prev];
                        next[idx] = steadyPreview
                            ? steady
                            : {
                                  ...steady,
                                  preview: old.preview,
                                  _ephemeralPreview: Boolean(old._ephemeralPreview || old.preview?.startsWith('blob:')),
                              };
                        return next;
                    }
                    // 占位已被移除或未获容量许可，迟到结果不得重新加入附件列表。
                    return prev;
                });
                remaining--;
                continue;
            }
            if (isChatOfficeDocumentFile(file)) {
                if (file.size > CHAT_DOCUMENT_MAX_SIZE) {
                    alert(
                        tUi("文档 {0} 体积为 {1}MB，已超过 {2}MB 限制，请换成更小的文件。", file.name, (file.size / 1024 / 1024).toFixed(1), CHAT_DOCUMENT_MAX_SIZE / 1024 / 1024),
                    );
                    continue;
                }
                const ext = chatOfficeExtFromFile(file);
                const docName =
                    (file.name || '').trim() && file.name !== 'blob'
                        ? file.name
                        : `document-${attachSeq}.${ext}`;
                const bytes = new Uint8Array(await file.arrayBuffer());
                const content = await extractLocalSkillDocumentText(docName, bytes);
                if (!String(content || '').trim()) {
                    alert(tUi("无法从「{0}」抽出可用文字，请检查文档内容或转换为受支持的格式。", docName));
                    continue;
                }
                const documentId = `chat_document_${generateId()}`;
                await saveChatDocumentSource(documentId, file);
                onSetChatFiles((prev) => {
                    if (prev.length >= CHAT_MAX_ATTACHMENTS) return prev;
                    return [
                        ...prev,
                        {
                            ...file,
                            name: docName,
                            size: file.size,
                            _documentAssetId: documentId,
                            displayName: docName,
                            content,
                            isImage: false,
                            isVideo: false,
                            isText: true,
                            isExcel: ['xlsx', 'xlsm', 'xls', 'xlsb', 'xltx', 'xltm', 'et', 'ett', 'ods'].includes(ext),
                            isPDF: ext === 'pdf',
                            isDoc: ['docx', 'docm', 'dotx', 'dotm', 'doc', 'odt', 'wps', 'wpt', 'wpx'].includes(ext),
                            fileExt: ext,
                            type: file.type || `application/${ext}`,
                        } as ChatPanelAttachmentFile,
                    ];
                });
                remaining--;
                continue;
            }
            if (isChatTextLikeFile(file)) {
                if (file.size > CHAT_TEXT_MAX_SIZE) {
                    alert(
                        tUi("文本文件 {0} 体积为 {1}MB，已超过 {2}MB 限制，请截取后重试。", file.name, (file.size / 1024 / 1024).toFixed(1), CHAT_TEXT_MAX_SIZE / 1024 / 1024),
                    );
                    continue;
                }
                const content = decodeTextAttachment(new Uint8Array(await file.arrayBuffer()));
                const ext = file.name?.split('.').pop()?.toLowerCase() || '';
                onSetChatFiles((prev) => {
                    if (prev.length >= CHAT_MAX_ATTACHMENTS) return prev;
                    return [...prev, {
                        name: file.name || displayName,
                        type: file.type || 'text/plain',
                        size: file.size,
                        displayName,
                        content,
                        isImage: false,
                        isVideo: false,
                        isText: true,
                        fileExt: ext,
                    } as ChatPanelAttachmentFile];
                });
                remaining--;
                continue;
            }
            if (options?.warnUnsupported) {
                alert(
                    tUi("无法从{0}添加「{1}」，请用下方「图片」或「文档」按钮选择支持的文件。", sourceLabel, file.name || file.type || '未知类型'),
                );
            }
        } catch (err) {
            console.error('[ChatPanel] 文件处理失败:', err);
            // 清理失败项的乐观占位 + 临时 blob，避免残留灰色转圈与 objectURL 泄漏
            if (pendingTokenForCleanup) {
                onSetChatFiles((prev) => {
                    const doomed = prev.find((f) => f._pendingToken === pendingTokenForCleanup);
                    revokeChatComposerEphemeralPreview(doomed);
                    return prev.filter((f) => f._pendingToken !== pendingTokenForCleanup);
                });
            }
            alert(tUi("文件 {0} 处理失败：{1}", file.name, err instanceof Error ? err.message : '请重试'));
        }
    }
}

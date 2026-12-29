import type { ChatPanelAttachmentFile } from '../../components/panels/chatAttachmentFiles';
import {
    CHAT_API_IMAGE_COMPRESS_DEFAULTS,
    resolveOriginalImageBlobForGenApi,
    resolveAgentImageUrlForApi,
    resolveChatReferenceVideoUrlForApi,
    urlToVideoBlob,
} from '../../utils/agentAliyunOssMedia';
import { pickTrustedChatPublicUrl, resolveChatFileMediaSource } from '../../utils/chatLocalMedia';
import { isGlobalOssUploadEnabled } from '../../utils/mediaHostingOss';
import { hasOssServerThumbProcess, isOssListCoverObjectUrl, isOssPublicHttpUrl } from '../../utils/globalOssMaterial';
import {
    loadMimoOfficialVideoSendMode,
    mimoOfficialVideoShouldInline,
    toMimoOfficialMediaPart,
} from '../../utils/mimoOfficial';
import type { ChatFile } from '../../types';
import type { ChatModelCapabilities } from '../../config/api.types';
import { assertHarnessMediaInput } from '../../utils/harnessModelCapabilities';
import { generateGeminiWebText } from '../workspaceBrowser/geminiWebChat';
import type { GeminiWebMode } from '../../config/geminiWebModels';
import { normalizeReasoningEffortForModel, type ReasoningEffort } from '../../utils/reasoningEffort';
import { buildStudioHomeApiMessages, type StudioHomeChatMessage } from './studioHomeChatMessages';

type ComposerMediaFile = Pick<ChatPanelAttachmentFile, 'name' | 'type' | 'displayName' | 'content' | 'url' | 'preview' | '_assetId' | '_ossRemoteUrl' | 'isImage' | 'isVideo' | 'isAudio'> & { size?: number };

export type StudioComposerMediaPart =
    | { type: 'image_url'; image_url: { url: string } }
    | { type: 'video_url'; video_url: { url: string }; fps?: number; media_resolution?: string };

function asVideoPart(part: Record<string, unknown>): StudioComposerMediaPart {
    const video = part.video_url as { url?: string } | undefined;
    return {
        type: 'video_url',
        video_url: { url: String(video?.url || '') },
        ...(typeof part.fps === 'number' ? { fps: part.fps } : {}),
        ...(typeof part.media_resolution === 'string' ? { media_resolution: part.media_resolution } : {}),
    };
}

function studioChatUsesOss(): boolean {
    try {
        if (localStorage.getItem('qiaodoumayi_chat_use_aliyun_oss') === 'true') return true;
    } catch {
        /* ignore */
    }
    return isGlobalOssUploadEnabled();
}

function studioChatImageAsBase64(): boolean {
    try {
        return localStorage.getItem('qiaodoumayi_chat_oss_image_base64') === 'true';
    } catch {
        return false;
    }
}

function isImageFile(file: ComposerMediaFile): boolean {
    return Boolean(file.isImage || String(file.type || '').startsWith('image/'));
}

function isVideoFile(file: ComposerMediaFile): boolean {
    return Boolean(file.isVideo || String(file.type || '').startsWith('video/'));
}

export function studioComposerAttachmentText(files: ComposerMediaFile[]): string {
    return files.filter(file => !isImageFile(file) && !isVideoFile(file) && !file.isAudio)
        .map(file => `【附件 ${file.displayName || file.name || '附件'}】${file.content?.trim() ? `\n${file.content}` : ''}`)
        .join('\n\n');
}

function asChatFile(file: ComposerMediaFile): ChatFile {
    return {
        name: file.displayName || file.name || '附件',
        type: file.type || (isVideoFile(file) ? 'video/mp4' : 'image/jpeg'),
        content: file.content,
        url: file.url,
        preview: file.preview,
        _assetId: file._assetId,
        _ossRemoteUrl: file._ossRemoteUrl,
        isImage: isImageFile(file),
        isVideo: isVideoFile(file),
    };
}

function originalMediaUrl(url?: string): string {
    const value = String(url || '').trim();
    return isOssPublicHttpUrl(value) && (isOssListCoverObjectUrl(value) || hasOssServerThumbProcess(value)) ? '' : value;
}

async function mediaSourceFor(file: ComposerMediaFile): Promise<string> {
    const chatFile = asChatFile(file);
    chatFile._ossRemoteUrl = originalMediaUrl(file._ossRemoteUrl) || undefined;
    chatFile.url = chatFile._ossRemoteUrl || originalMediaUrl(file.url) || undefined;
    chatFile.preview = undefined;
    const trusted = pickTrustedChatPublicUrl(chatFile);
    if (trusted) return trusted;
    const fromAsset = originalMediaUrl(await resolveChatFileMediaSource(chatFile));
    if (fromAsset) return fromAsset;
    // An identified original must not silently fall back to its display preview.
    if (file._assetId || file._ossRemoteUrl || file.url || file.content) return '';
    const preview = originalMediaUrl(file.preview);
    if (preview.startsWith('data:') || /^https?:\/\//i.test(preview) || preview.startsWith('blob:')) return preview;
    return '';
}

/** Gemini 网页每轮新建会话，只带入对话正文和本轮明确附加的素材。 */
export function sendHomeGeminiWeb(options: {
    mode: GeminiWebMode; effort: ReasoningEffort; messages: StudioHomeChatMessage[]; historyCount: number;
    text: string; files: ComposerMediaFile[]; signal: AbortSignal; onText: (text: string) => void; onStatus: (text: string) => void;
}) {
    const { mode, messages, files, signal, onText, onStatus } = options;
    const prompt = buildStudioHomeApiMessages({
        history: messages, historyLimit: options.historyCount,
        text: options.text || '请查看附件', extraText: studioComposerAttachmentText(files),
    }).map(message => `【${message.role}】${message.content}`).join('\n\n');
    return generateGeminiWebText({
        mode, prompt, signal, onText, onStatus, effort: normalizeReasoningEffortForModel(`gemini-web:${mode}`, options.effort),
        references: () => Promise.all(files.filter(file => isImageFile(file) || isVideoFile(file) || file.isAudio).map(async file => {
            if (file instanceof Blob && file.size) return file;
            const source = await mediaSourceFor(file);
            if (!source) throw new Error(`附件 ${file.name} 无法读取，请重新添加`);
            return isImageFile(file) ? resolveOriginalImageBlobForGenApi(source, file._assetId) : urlToVideoBlob(source, file._assetId);
        })),
    });
}

function withPublicUrl<T extends ComposerMediaFile>(file: T, publicUrl: string): T {
    const remote = /^https?:\/\//i.test(publicUrl) ? publicUrl : file._ossRemoteUrl;
    const preview = String(file.preview || '').trim();
    const keepPreview = preview && !preview.startsWith('blob:') ? preview : remote || preview;
    return Object.assign({}, file, {
        name: file.name,
        type: file.type,
        ...(file.size !== undefined ? { size: file.size } : {}),
        url: remote || file.url,
        _ossRemoteUrl: remote || file._ossRemoteUrl,
        preview: keepPreview || undefined,
    });
}

/** 主页 / 对话发送：图片与视频都走画布 Chat 的解析。视频按 OSS（或画布同一套图床开关）变成公网 URL。 */
export async function resolveStudioComposerMedia<T extends ComposerMediaFile>(
    files: T[],
    opts: { apiKey: string; baseUrl: string; mimoVideo?: boolean; codex?: boolean; antigravity?: boolean; capabilities?: ChatModelCapabilities },
): Promise<{ parts: StudioComposerMediaPart[]; files: T[] }> {
    for (const file of files) assertHarnessMediaInput(opts.capabilities, { images: isImageFile(file), videos: isVideoFile(file) });
    const useOss = !opts.codex && !opts.antigravity && studioChatUsesOss();
    const parts: StudioComposerMediaPart[] = [];
    const next = [...files];
    for (let index = 0; index < files.length; index += 1) {
        const file = files[index];
        if (opts.antigravity && file.isAudio) throw new Error('Antigravity 暂不支持音频输入。');
        if (opts.codex && (isVideoFile(file) || file.isAudio)) {
            throw new Error('Codex 模型暂不支持视频或音频附件，请使用文字或图片');
        }
        if (!isImageFile(file) && !isVideoFile(file)) continue;
        const source = await mediaSourceFor(file);
        if (!source) {
            throw new Error(`${isVideoFile(file) ? '视频' : '图片'} ${file.displayName || file.name || ''} 无法读取，请重新添加`);
        }
        if (opts.antigravity && isVideoFile(file)) {
            parts.push({ type: 'video_url', video_url: { url: source } });
            continue;
        }
        if ((opts.codex || opts.antigravity) && isImageFile(file)) {
            const { localSkillImageInput } = await import('../../utils/localSkillImageInput');
            const imageUrl = await localSkillImageInput({ ...file, name: file.name, type: file.type, _ossRemoteUrl: undefined, url: source, preview: undefined });
            if (!imageUrl) throw new Error(`图片 ${file.name} 无法读取，请重新添加`);
            parts.push({ type: 'image_url', image_url: { url: imageUrl } });
            next[index] = withPublicUrl(file, imageUrl);
            continue;
        }
        if (isVideoFile(file)) {
            const videoUrl = await resolveChatReferenceVideoUrlForApi(source, {
                useOss,
                apiKey: opts.apiKey,
                baseUrl: opts.baseUrl,
                assetId: file._assetId,
                forceInline: Boolean(opts.mimoVideo) && mimoOfficialVideoShouldInline(loadMimoOfficialVideoSendMode()),
            });
            const part = opts.mimoVideo
                ? asVideoPart(toMimoOfficialMediaPart('video', videoUrl))
                : { type: 'image_url' as const, image_url: { url: videoUrl } };
            parts.push(part);
            next[index] = withPublicUrl(file, videoUrl);
            continue;
        }
        const imageUrl = await resolveAgentImageUrlForApi(source, {
            useOss,
            ...CHAT_API_IMAGE_COMPRESS_DEFAULTS,
            purpose: 'chat',
            apiKey: opts.apiKey,
            baseUrl: opts.baseUrl,
            assetId: file._assetId,
            imageAsBase64: studioChatImageAsBase64(),
        });
        parts.push({ type: 'image_url', image_url: { url: imageUrl } });
        next[index] = withPublicUrl(file, imageUrl);
    }
    return { parts, files: next };
}

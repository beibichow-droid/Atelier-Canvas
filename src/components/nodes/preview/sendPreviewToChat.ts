import type { Dispatch, SetStateAction } from 'react';

type Input = {
    primaryPreviewUrl: string;
    assetId?: string;
    isAudio: boolean;
    isVideo: boolean;
    generateId: () => string;
};
type Ports = {
    valid: () => boolean;
    setChatFiles: Dispatch<SetStateAction<File[]>>;
    setIsChatOpen: Dispatch<SetStateAction<boolean>>;
};

/** 使用独立占位 ID 回填附件；归属检查在异步返回及状态 updater 内执行。 */
export async function sendPreviewToChat(
    { primaryPreviewUrl, assetId, isAudio, isVideo, generateId }: Input,
    { valid, setChatFiles, setIsChatOpen }: Ports,
) {
    if (!valid()) return;
        if (isAudio) {
            const newFile = {
                name: 'Preview.mp3',
                type: 'audio/mpeg',
                content: primaryPreviewUrl,
                isImage: false,
                isVideo: false,
                isAudio: true,
                fromPreview: true,
            };
            setChatFiles((prev) => valid() ? [...prev, newFile as unknown as File] : prev);
            setIsChatOpen(previous => valid() ? true : previous);

            return;
        }

        const isVid = Boolean(isVideo);
        const displayName = isVid ? `Preview-${Date.now()}.mp4` : `Preview-${Date.now()}.png`;
        const mimeType = isVid ? 'video/mp4' : 'image/png';
        const pendingToken = `preview_node_${generateId()}`;

        try {
            const { buildChatComposerMediaFromUrl, acceptChatListDisplayUrl } = await import(
                '../../../utils/chatLocalMedia'
            );
            if (!valid()) return;
            const seededPreview = acceptChatListDisplayUrl(primaryPreviewUrl) || undefined;

            setIsChatOpen(previous => valid() ? true : previous);
            if (seededPreview) {
                setChatFiles((prev) => valid() ? [
                    ...prev,
                    {
                        name: displayName,
                        displayName,
                        type: mimeType,
                        preview: seededPreview,
                        isImage: !isVid,
                        isVideo: isVid,
                        fromPreview: true,
                        _pendingToken: pendingToken,
                    } as unknown as File,
                ] : prev);
            }

            const attachment = await buildChatComposerMediaFromUrl({
                sourceUrl: primaryPreviewUrl,
                assetId,
                seededPreview,
                name: displayName,
                isImage: !isVid,
                isVideo: isVid,
                mimeType,
                index: Date.now() % 100000,
            });
            if (!valid()) {
                setChatFiles(previous => previous.filter(file => (file as { _pendingToken?: string })._pendingToken !== pendingToken));
                return;
            }
            if (!attachment) {
                console.warn('[PreviewNode] 发送到对话失败：媒体落盘失败');
                setChatFiles((prev) =>
                    prev.filter(
                        (f) => (f as { _pendingToken?: string })._pendingToken !== pendingToken,
                    ),
                );
                return;
            }
            setChatFiles((prev) => {
                if (!valid()) return prev;
                const idx = prev.findIndex(
                    (f) => (f as { _pendingToken?: string })._pendingToken === pendingToken,
                );
                const nextFile = { ...attachment, fromPreview: true } as unknown as File;
                if (idx >= 0) {
                    const next = [...prev];
                    next[idx] = nextFile;
                    return next;
                }
                // 曾提供占位但已被移除时，迟到结果不得重新追加；无占位素材保留首次发布路径。
                return seededPreview ? prev : [...prev, nextFile];
            });
        } catch (error) {
            console.warn('[PreviewNode] 发送到对话失败:', error);
            setChatFiles((prev) =>
                prev.filter((f) => (f as { _pendingToken?: string })._pendingToken !== pendingToken),
            );
        }
}

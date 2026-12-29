import { useState } from 'react';
import { createPortal } from 'react-dom';
import { FileText, LoaderCircle } from 'lucide-react';
import { CHAT_MAX_ATTACHMENTS, type ChatPanelAttachmentFile, type SetChatFilesFn } from '../../components/panels/chatAttachmentFiles';
import type { AtMentionImageAssetItem } from '../../components/nodes/genImageVideo/types/genImageVideoNodeTypes';
import { buildChatComposerMediaFromUrl } from '../../utils/chatLocalMedia';
import { getMaterialLibraryRootPath, loadMaterialLibraryTree, materialMimeFromName } from '../../config/materialLibrary';
import { collectMaterialAtMentionEntries } from '../../utils/materialAtMention';
import { parseAssetDropPayload } from '../assetDrop/assetDropPayload';
import { resolveMaterialLibraryAssetForCanvas } from '../../utils/materialLibraryCanvasResolve';
import { makeLocalAssetLightboxUrl } from '../../utils/compactGenVersions';
import { toastError, toastLoading, toastSuccess, removeToast } from '../../utils/toastStore';
import { StudioReferenceDeck } from './StudioReferenceDeck';
import { StudioGenerationMedia, studioMediaPreview } from './StudioGenerationMedia';
import { LightboxHost } from '../LightboxHost';
import type { BotAttachment } from './studioBots';
import './studioGeneration.css';

export async function appendBotMaterialDrop(raw: string, setFiles: SetChatFilesFn) {
    const payload = parseAssetDropPayload(raw), root = getMaterialLibraryRootPath();
    if (payload?.type !== 'material-library-asset' || !root) return;
    const entries = collectMaterialAtMentionEntries(await loadMaterialLibraryTree(root), { kinds: ['image', 'video'] });
    const entry = entries.find(item => item.materialAsset.path === payload.assetPath);
    if (!entry) throw new Error('素材已不可用，请从素材库重新选择');
    await appendBotMaterial({ ...entry, thumbnailUrl: '' }, setFiles);
}

export async function appendBotMaterial(item: AtMentionImageAssetItem, setFiles: SetChatFilesFn) {
    const token = `bot-material-${crypto.randomUUID()}`, name = item.materialAsset?.name || item.name;
    const isVideo = item.materialAsset?.kind === 'video' || item.canvasMediaKind === 'video';
    let accepted = false;
    setFiles(previous => {
        if (previous.length >= CHAT_MAX_ATTACHMENTS) return previous;
        accepted = true;
        return [...previous, { name, isImage: !isVideo, isVideo, preview: item.thumbnailUrl, _pendingToken: token } as ChatPanelAttachmentFile];
    });
    if (!accepted) throw new Error(`最多添加 ${CHAT_MAX_ATTACHMENTS} 个附件`);
    try {
        const resolved = item.materialAsset ? await resolveMaterialLibraryAssetForCanvas(item.materialAsset) : null;
        const assetId = resolved?.settingsExtras?._assetId || resolved?.settingsExtras?._contentAssetId || item.canvasAssetId;
        const attachment = await buildChatComposerMediaFromUrl({ name, isImage: !isVideo, isVideo, mimeType: materialMimeFromName(name), preferOriginal: true,
            sourceUrl: resolved?.content || item.canvasImageUrl, assetId: typeof assetId === 'string' ? assetId : undefined, seededPreview: item.thumbnailUrl });
        if (!attachment) throw new Error(`无法读取素材「${name}」`);
        setFiles(previous => previous.map(file => file._pendingToken === token ? attachment as ChatPanelAttachmentFile : file));
    } catch (error) {
        setFiles(previous => previous.filter(file => file._pendingToken !== token));
        throw error;
    }
}

export function StudioBotAttachments({ files, onRemove, onOpenFile }: {
    files: BotAttachment[]; onRemove: (index: number) => void; onOpenFile?: (file: BotAttachment) => void;
}) {
    const [preview, setPreview] = useState<ReturnType<typeof studioMediaPreview> | null>(null);
    return <>
        <StudioReferenceDeck expanded items={files.map((file, index) => {
            const original = file._assetId ? makeLocalAssetLightboxUrl(file._assetId) : file._ossRemoteUrl || file.url || file.preview || '';
            const entry = { id: `${index}-${file._assetId || file._pendingToken || file.name}`, createdAt: 0, mediaType: file.isVideo ? 'video' as const : 'image' as const,
                content: original, originalUrl: original, thumbnailUrl: file.preview || '', assetId: file._assetId, ossRemoteUrl: file._ossRemoteUrl, generatedImages: [] };
            return { id: entry.id, title: file.name, label: `@${index + 1}`, selectLabel: `预览附件 ${file.name}`, removeLabel: `移除 ${file.name}`,
                preview: file._pendingToken ? <span className="studio-bot-reference-pending"><LoaderCircle size={17} className="studio-bot-spin" /></span> : file.isImage || file.isVideo ? <StudioGenerationMedia entry={entry} /> : <FileText size={28} />,
                onRemove: () => onRemove(index), onSelect: () => {
                    if (file._pendingToken) return;
                    if (!file.isImage && !file.isVideo) { onOpenFile?.(file); return; }
                    const button = document.querySelectorAll<HTMLButtonElement>('.studio-bot-composer .sg-reference-thumb')[index];
                    if (button) setPreview(studioMediaPreview(entry, button, { title: file.name }));
                } };
        })} />
        {preview && createPortal(<LightboxHost item={preview.item} openingMotion={preview.motion} quickOpen fastBackdrop showPromptCopy={false} onClose={() => setPreview(null)} toastLoading={toastLoading} toastSuccess={toastSuccess} toastError={toastError} removeToast={removeToast} />, document.body)}
    </>;
}

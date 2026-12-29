import { assetStore } from '../../utils/assetStore';
import { fetchMediaUrlAsBlobForChat, pickTrustedChatPublicUrl } from '../../utils/chatLocalMedia';
import { saveHarnessReferenceImage } from '../../utils/harnessWorkspaceArtifacts';
import { hasOssServerThumbProcess, isOssListCoverObjectUrl } from '../../utils/globalOssMaterial';
import type { StudioHomeChatAttachment } from './studioHomeChatMessages';

export type BotReferenceFile = { index: number; name: string; path?: string; error?: string };

/** Give image tools and local scripts the same original, without replacing the uploaded attachment. */
export async function prepareBotReferenceFiles(root: string, files: StudioHomeChatAttachment[], signal: AbortSignal): Promise<BotReferenceFile[]> {
    const images = files.filter(file => file.isImage), results: BotReferenceFile[] = [];
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(3, images.length) }, async () => {
        while (next < images.length) {
            const index = next++, file = images[index];
            signal.throwIfAborted();
            try {
                const source = pickTrustedChatPublicUrl({ url: file.url, _assetId: file._assetId, _ossRemoteUrl: file._ossRemoteUrl }) || file._ossRemoteUrl || file.url || (/^data:image\//i.test(file.content || '') ? file.content! : '');
                const local = file._assetId ? await assetStore.getAssetBlob(file._assetId).catch(() => null) : null;
                if (!local && (!source || isOssListCoverObjectUrl(source) || hasOssServerThumbProcess(source))) throw new Error('没有可读取的原图，缩略图不能代替原图');
                const blob = local || await fetchMediaUrlAsBlobForChat(source);
                signal.throwIfAborted();
                const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${file.name}:${file._assetId || source}`));
                const id = Array.from(new Uint8Array(digest)).map(byte => byte.toString(16).padStart(2, '0')).join('').slice(0, 24);
                const path = await saveHarnessReferenceImage(root, id, blob);
                signal.throwIfAborted();
                results[index] = { index: index + 1, name: file.name, path };
            } catch (error) {
                signal.throwIfAborted();
                results[index] = { index: index + 1, name: file.name, error: error instanceof Error ? error.message : String(error) };
            }
        }
    }));
    return results;
}

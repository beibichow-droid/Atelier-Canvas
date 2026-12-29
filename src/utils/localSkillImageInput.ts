import type { ChatPanelAttachmentFile } from '../components/panels/chatAttachmentFiles';
import { assetStore } from './assetStore';
import { hasOssServerThumbProcess, isOssListCoverObjectUrl, isOssPublicHttpUrl } from './globalOssMaterial';

export async function localSkillImageInput(file: Pick<ChatPanelAttachmentFile, 'name' | 'type' | 'content' | 'url' | 'preview' | '_assetId' | '_ossRemoteUrl' | 'isImage'>): Promise<string | null> {
    if (!file.isImage && !file.type?.startsWith('image/')) return null;
    const candidates = [file._ossRemoteUrl, file.url, file.content,
        !file._assetId && !file._ossRemoteUrl && !file.url && !file.content ? file.preview : undefined];
    const preview = candidates.map(url => String(url || '').trim()).find(url => url && !(isOssPublicHttpUrl(url) && (isOssListCoverObjectUrl(url) || hasOssServerThumbProcess(url)))) || '';
    if (/^data:image\//i.test(preview)) return preview;
    const blob = file._assetId ? await assetStore.getAssetBlob(file._assetId).catch(() => null) : file instanceof Blob && file.size ? file : null;
    if (blob) return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error(`无法读取图片：${file.name}`));
        reader.readAsDataURL(blob);
    });
    if (/^https?:\/\//i.test(preview) && !/^https?:\/\/(asset|tauri)\.localhost/i.test(preview)) return preview;
    throw new Error(`图片附件不可读取，请重新添加：${file.name}`);
}

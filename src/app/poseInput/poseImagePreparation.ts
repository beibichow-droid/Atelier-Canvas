import type { buildUrlOnlyNodePatch, uploadBlobUrlToGlobalMaterialImage } from '../../utils/globalOssMaterial';
import type { assetStore } from '../../utils/assetStore';

export type PreparedPoseImage = { url: string; settingsExtras: Record<string, unknown>; contentAssetId?: string };
export type PoseImageIO = {
    store: () => Promise<Pick<typeof assetStore, 'saveAsset' | 'saveBlobAsset' | 'getAssetUrl'>>;
    blob: (url: string) => Promise<Blob>;
    id: () => string; now: () => number;
    ossEnabled: () => boolean; publicOss: (url: string) => boolean; normalizeOss: (url: string) => string;
    upload: typeof uploadBlobUrlToGlobalMaterialImage; ossPatch: typeof buildUrlOnlyNodePatch;
    warn: (message: string, error: unknown) => void;
};
/** Media preparation has no authority to insert nodes or change the current project. */
export function createPoseImagePreparation(io: PoseImageIO) {
    const local = async (imageUrl: string): Promise<PreparedPoseImage> => {
        const fallback: PreparedPoseImage = { url: imageUrl, settingsExtras: { mediaType: 'image' } };
        if (!/^(https?:|data:|blob:)/.test(imageUrl)) return fallback;
        try {
            const store = await io.store(), id = io.id();
            const saved = /^https?:/.test(imageUrl) ? await store.saveAsset(id, imageUrl)
                : await store.saveBlobAsset(id, await io.blob(imageUrl), imageUrl, 'local');
            // A failed save must not advertise a nonexistent durable asset.
            if (!saved) { io.warn('姿势素材缓存未保存，保留来源', new Error('asset save returned false')); return fallback; }
            let cached: string | null = null;
            try { cached = await store.getAssetUrl(id); } catch (error) { io.warn('读取姿势素材缓存预览失败', error); }
            const url = cached || imageUrl;
            return { url, contentAssetId: id, settingsExtras: { mediaType: 'image',
                _assetId: id, _localCacheAssetId: id, _contentAssetId: id, _blobUrl: url } };
        } catch (error) { io.warn('姿势素材缓存准备失败', error); return fallback; }
    };
    const resolve = async (imageUrl: string, fileStem?: string): Promise<PreparedPoseImage> => {
        const stem = (fileStem || 'pose').replace(/[^\w\u4e00-\u9fa5-]+/g, '_').slice(0, 48) || 'pose';
        if (io.ossEnabled()) {
            if (io.publicOss(imageUrl)) {
                const remote = io.normalizeOss(imageUrl) || imageUrl;
                const patch = io.ossPatch({ remoteUrl: remote, displayUrl: remote, mediaType: 'image' });
                return { url: String(patch.content || remote), settingsExtras: { mediaType: 'image', ...patch.settings } };
            }
            const uploaded = await io.upload(imageUrl, `${stem}_${io.now()}.png`);
            if (uploaded) {
                const patch = io.ossPatch(uploaded);
                return { url: String(patch.content || uploaded.displayUrl), settingsExtras: { mediaType: 'image', ...patch.settings } };
            }
        }
        return local(imageUrl);
    };
    return { local, resolve };
}

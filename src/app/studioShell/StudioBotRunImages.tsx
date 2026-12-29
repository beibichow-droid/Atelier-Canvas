import { useEffect, useState } from 'react';
import { FileImage } from 'lucide-react';
import { readLocalSkillImageFile, readLocalSkillVideoFile } from '../../utils/localSkillWorkspace';
import { getVideoMetadata } from '../../utils/image';
import { extractFrameFromVideo } from '../../utils/videoFrameExtract';
import { assetStore } from '../../utils/assetStore';
import { makeLocalAssetLightboxUrl } from '../../utils/compactGenVersions';
import { StudioHarnessImageGallery, type HarnessGalleryImage } from './StudioHarnessImageGallery';
import { BOT_VIDEO_FILE, type BotResource } from './studioBotPresentation';

export function StudioBotRunImages({ generated, files, revision, onOpen }: { generated: HarnessGalleryImage[]; files: BotResource[]; revision?: number; onOpen?: (resource: BotResource) => void }) {
    const [loaded, setLoaded] = useState<{ key: string; images: HarnessGalleryImage[]; failed: BotResource[] }>({ key: '', images: [], failed: [] });
    const key = JSON.stringify([revision, files.map(file => [file.rootPath, file.path])]);
    useEffect(() => {
        let active = true, next = 0;
        const images: HarnessGalleryImage[] = [], failed: BotResource[] = [], urls: string[] = [];
        void Promise.all(Array.from({ length: Math.min(3, files.length) }, async () => {
            while (next < files.length && active) {
                const index = next++, resource = files[index];
                try {
                    const video = BOT_VIDEO_FILE.test(resource.path!);
                    const file = await (video ? readLocalSkillVideoFile : readLocalSkillImageFile)(resource.rootPath!, resource.path!);
                    if (!active) return;
                    let aspectRatio = 1, poster = '';
                    if (video) {
                        const preview = URL.createObjectURL(file);
                        try {
                            const meta = await getVideoMetadata(preview);
                            aspectRatio = meta.w / meta.h;
                            poster = await extractFrameFromVideo(preview, Math.min(.1, meta.duration / 2), { preserveOriginal: false, maxSide: 512 });
                        } finally { URL.revokeObjectURL(preview); }
                    }
                    const contentHash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()))).map(byte => byte.toString(16).padStart(2, '0')).join('');
                    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${resource.rootPath}:${resource.path}:${contentHash}`));
                    const id = `bot-file-${Array.from(new Uint8Array(digest)).map(byte => byte.toString(16).padStart(2, '0')).join('').slice(0, 24)}`;
                    const saved = await assetStore.saveBlobAsset(id, file, poster, 'local');
                    if (!active) return;
                    const url = saved ? makeLocalAssetLightboxUrl(id) : URL.createObjectURL(file);
                    if (!saved) urls.push(url);
                    images[index] = { entry: { id, createdAt: 0, mediaType: video ? 'video' : 'image', content: url, originalUrl: url, thumbnailUrl: poster || (saved ? '' : url), videoPosterUrl: poster || undefined, assetId: saved ? id : undefined, generatedImages: [] }, aspectRatio, title: file.name };
                } catch { if (active) failed.push(resource); }
            }
        })).then(() => { if (active) setLoaded({ key, images: images.filter(Boolean), failed }); });
        return () => { active = false; urls.forEach(url => URL.revokeObjectURL(url)); };
    }, [key]);
    const current = loaded.key === key ? loaded : { images: [], failed: [] };
    const images = [...generated, ...current.images];
    return <>
        {files.length > 0 && loaded.key !== key && <p className="studio-bot-detail" role="status">正在准备 {files.length} 项交付素材…</p>}
        {images.length > 0 && <StudioHarnessImageGallery images={images} loaded layout="grid" compact={images.length > 1} thumbSize={images.length > 1 ? 80 : 200} />}
        {current.failed.map(resource => <button key={resource.path} type="button" className="studio-bot-resource" onClick={() => onOpen?.(resource)}><FileImage size={15} /><span>{resource.path?.split(/[\\/]/).pop()} · 查看文件</span></button>)}
    </>;
}

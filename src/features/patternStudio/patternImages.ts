import { assetStore } from '../../utils/assetStore';
import { contentStore } from '../../utils/contentStore';

export const imageDataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
    const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(new Error('图片读取失败。')); reader.readAsDataURL(blob);
});

export async function savePatternImage(blob: Blob) {
    const id = `local_pattern_${crypto.randomUUID()}`;
    if (!await assetStore.saveBlobAsset(id, blob, 'file://pattern-reference', 'local')) throw new Error('参考图片未能写入本地缓存。');
    return `asset:${id}`;
}

export async function readPatternImage(reference: string) {
    if (!reference.startsWith('asset:')) {
        const source = await contentStore.get(reference);
        if (!source) throw new Error('草稿中的参考图片不可用，请重新上传。');
        const blob = await (await fetch(source)).blob();
        return { source, reference: await savePatternImage(blob) };
    }
    const blob = await assetStore.getAssetBlob(reference.slice(6));
    if (!blob) throw new Error('草稿中的参考图片不可用，请重新上传。');
    return { source: await imageDataUrl(blob), reference };
}

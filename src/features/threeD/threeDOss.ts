import { isGlobalOssUploadEnabled } from '../../utils/mediaHostingOss';
import { isOssPublicHttpUrl } from '../../utils/globalOssMaterial';
import { fetchWithTauriProxy } from '../../utils/tauriProxy';
import { glbUrl, type ThreedMeta } from './threeDModel';

export interface ThreeDOssPersistResult {
    meta: ThreedMeta;
    displayUrl: string;
    remoteThumbUrl?: string;
    modelUrl?: string;
}

async function fetchAsFile(url: string, fileName: string, mime: string): Promise<File> {
    const resp = await fetchWithTauriProxy(url, { method: 'GET' });
    if (!resp.ok) throw new Error(`读取 3D 资源失败（HTTP ${resp.status}）`);
    const buffer = await resp.arrayBuffer();
    return new File([buffer], fileName, { type: mime });
}

export async function persistThreeDAssetsToOss(
    meta: ThreedMeta,
    fileBase: string,
): Promise<ThreeDOssPersistResult | null> {
    if (!isGlobalOssUploadEnabled()) return null;
    const safeBase = fileBase.replace(/[^\w.\-]+/g, '_').slice(0, 64) || '3d';
    const thumb = String(meta.src_thumbnail_url || meta.rendered_image_url || '').trim();
    let displayUrl = '';
    let remoteThumbUrl = '';
    if (thumb && /^https?:\/\//i.test(thumb)) {
        if (isOssPublicHttpUrl(thumb)) {
            displayUrl = thumb;
            remoteThumbUrl = thumb;
        } else {
            const { uploadRemoteImageResultToGlobalOss } = await import('../../utils/globalOssMaterial');
            const pair = await uploadRemoteImageResultToGlobalOss(thumb, `${safeBase}-thumb`);
            displayUrl = String(pair.displayUrl || pair.remoteUrl || '').trim();
            remoteThumbUrl = String(pair.remoteUrl || pair.displayUrl || '').trim();
        }
    }

    let modelUrl = '';
    const mesh = glbUrl(meta);
    if (mesh && /^https?:\/\//i.test(mesh) && !isOssPublicHttpUrl(mesh)) {
        try {
            const { uploadFileToGlobalMaterialAliyunOss } = await import('../../utils/mediaHostingOss');
            const file = await fetchAsFile(mesh, `${safeBase}.glb`, 'model/gltf-binary');
            modelUrl = String(await uploadFileToGlobalMaterialAliyunOss(file) || '').trim();
        } catch (error) {
            console.warn('[3D][OSS] 模型上传失败，继续使用原地址显示', error);
        }
    } else if (mesh && isOssPublicHttpUrl(mesh)) {
        modelUrl = mesh;
    }

    if (!displayUrl && !modelUrl) return null;
    return {
        displayUrl: displayUrl || String(meta.src_thumbnail_url || meta.rendered_image_url || ''),
        remoteThumbUrl: remoteThumbUrl || displayUrl,
        modelUrl: modelUrl || undefined,
        meta: {
            ...meta,
            source_url: modelUrl || meta.source_url,
            rendered_image_url: displayUrl || meta.rendered_image_url,
            src_thumbnail_url: displayUrl || meta.src_thumbnail_url,
        },
    };
}

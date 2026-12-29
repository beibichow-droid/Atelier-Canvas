import JSZip from 'jszip';
import { sanitizeDownloadFileName } from '../../utils/downloadFileName';
import { isTauriAssetProtocolUrl } from '../../utils/canvasStorageMode';
import { downloadWithFallback } from '../../utils/tauriDownloader';
import { glbUrl, type ThreedMeta } from './threeDModel';

export type ThreeDDownloadProgress = {
    percent: number;
    label: string;
};

function fileNameFromUrl(url: string, fallback: string): string {
    const clean = url.split('?')[0].split('#')[0];
    const last = clean.split('/').pop() || '';
    if (last && last.includes('.')) return sanitizeDownloadFileName(last);
    return sanitizeDownloadFileName(fallback);
}

async function fetchBinary(
    url: string,
    onChunk?: (loaded: number, total: number) => void,
): Promise<ArrayBuffer> {
    if (/^https?:\/\//i.test(url) && !isTauriAssetProtocolUrl(url)) {
        // The API proxy decodes its response as text, which corrupts binary model data.
        const blob = await downloadWithFallback(url, 120000, { cacheResult: false });
        onChunk?.(blob.size, blob.size);
        return blob.arrayBuffer();
    }
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`下载 3D 文件失败（HTTP ${resp.status}）`);
    const total = Number(resp.headers.get('content-length') || 0);
    if (!resp.body || !onChunk) return resp.arrayBuffer();
    const reader = resp.body.getReader();
    const chunks: Uint8Array[] = [];
    let loaded = 0;
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
            chunks.push(value);
            loaded += value.byteLength;
            onChunk(loaded, total);
        }
    }
    const out = new Uint8Array(loaded);
    let offset = 0;
    for (const chunk of chunks) {
        out.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return out.buffer;
}

export function collectThreeDDownloadFiles(meta?: ThreedMeta | null): Array<{ url: string; fileName: string }> {
    if (!meta) return [];
    const files: Array<{ url: string; fileName: string }> = [];
    const seen = new Set<string>();
    const push = (url?: string | null, fileName?: string) => {
        const next = String(url || '').trim();
        if (!next || seen.has(next)) return;
        seen.add(next);
        files.push({
            url: next,
            fileName: fileNameFromUrl(next, fileName || `model-${files.length + 1}`),
        });
    };
    const mesh = glbUrl(meta) || meta.source_url;
    if (mesh) {
        const ext = meta.source_format === 'obj' && !glbUrl(meta) ? 'obj' : 'glb';
        push(mesh, `model.${ext}`);
    }
    for (const item of meta.lod_assets || []) {
        if (item.format === 'spz') continue;
        push(item.url, item.level || `${item.format || 'part'}`);
    }
    return files;
}

export async function buildThreeDDownloadBlob(
    meta?: ThreedMeta | null,
    title = '3D',
    options?: { onProgress?: (progress: ThreeDDownloadProgress) => void },
): Promise<{ blob: Blob; fileName: string }> {
    if (meta?.source_asset_id) {
        const { assetStore } = await import('../../utils/assetStore');
        const blob = await assetStore.getAssetBlob(meta.source_asset_id);
        if (!blob) throw new Error('本地模型原始数据不可用，请检查缓存目录。');
        options?.onProgress?.({ percent: 100, label: '3D 模型已就绪' });
        return { blob, fileName: `${sanitizeDownloadFileName(title || '3D模型', 40)}.glb` };
    }
    const files = collectThreeDDownloadFiles(meta);
    if (!files.length) throw new Error('没有可下载的 3D 模型文件');
    const base = sanitizeDownloadFileName(title || '3D模型', 40);
    const report = (percent: number, label: string) => {
        options?.onProgress?.({ percent: Math.max(0, Math.min(100, Math.round(percent))), label });
    };
    report(4, '正在准备 3D 文件…');
    if (files.length === 1 && /\.glb$/i.test(files[0].fileName)) {
        const buffer = await fetchBinary(files[0].url, (loaded, total) => {
            const ratio = total > 0 ? loaded / total : 0.5;
            report(8 + ratio * 86, `正在下载 3D 模型 ${Math.round(8 + ratio * 86)}%`);
        });
        report(100, '3D 模型已就绪');
        return {
            blob: new Blob([buffer], { type: 'model/gltf-binary' }),
            fileName: `${base}.glb`,
        };
    }
    const zip = new JSZip();
    for (let index = 0; index < files.length; index += 1) {
        const file = files[index];
        const start = 8 + (index / files.length) * 80;
        const end = 8 + ((index + 1) / files.length) * 80;
        report(start, `正在下载 ${index + 1}/${files.length}：${file.fileName}`);
        const buffer = await fetchBinary(file.url, (loaded, total) => {
            const ratio = total > 0 ? loaded / total : 0.6;
            report(start + (end - start) * ratio, `正在下载 ${index + 1}/${files.length}：${file.fileName}`);
        });
        zip.file(file.fileName, buffer);
        report(end, `已下载 ${index + 1}/${files.length}`);
    }
    report(92, '正在打包 3D 模型…');
    const blob = await zip.generateAsync({ type: 'blob' });
    report(100, '3D 模型已就绪');
    return { blob, fileName: `${base}.zip` };
}

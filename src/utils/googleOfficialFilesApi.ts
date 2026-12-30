import { GOOGLE_OFFICIAL_BASE_URL, normalizeGoogleOfficialBaseUrl } from '../config/googleOfficialModels';
import { contentStore } from './contentStore';
import { fetchStreamingWithTauriProxy, fetchWithTauriProxy } from './tauriProxy';

/** 14 MB 以内走 JSON 内联 Base64（低于 Google 20 MB 请求体上限，免一次 Files API 上传往返） */
export const GOOGLE_INLINE_MEDIA_MAX_BYTES = 14 * 1024 * 1024;

export type PreparedGoogleOfficialVideoInput =
    | { kind: 'youtube'; uri: string; mimeType: string }
    | { kind: 'file_uri'; uri: string; name?: string; mimeType: string }
    | { kind: 'inline'; base64: string; mimeType: string };

export function isYouTubeVideoUrl(raw: string | null | undefined): boolean {
    const u = String(raw || '').trim();
    if (!/^https?:\/\//i.test(u)) return false;
    try {
        const host = new URL(u).hostname.toLowerCase();
        return (
            host === 'youtube.com' ||
            host === 'www.youtube.com' ||
            host === 'm.youtube.com' ||
            host === 'youtu.be'
        );
    } catch {
        return false;
    }
}

export function isGoogleFilesApiUri(raw: string | null | undefined): boolean {
    const u = String(raw || '').trim();
    return (
        /^files\/[a-z0-9_-]+$/i.test(u) ||
        /^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/files\/[a-z0-9_-]+/i.test(u)
    );
}

export function normalizeGoogleFilesResourceName(uriOrName: string): string | null {
    const u = String(uriOrName || '').trim();
    if (!u) return null;
    if (/^files\/[a-z0-9_-]+$/i.test(u)) return u;
    const match = u.match(/\/v1beta\/(files\/[a-z0-9_-]+)/i);
    return match ? match[1] : null;
}

function isTauriLocalAssetHttpUrl(url: string): boolean {
    try {
        const parsed = new URL(url);
        const host = parsed.hostname.toLowerCase();
        return (
            parsed.protocol === 'asset:' ||
            host === 'asset.localhost' ||
            host.endsWith('.asset.localhost')
        );
    } catch {
        return false;
    }
}

function inferVideoMimeType(rawUrl: string, blobType?: string): string {
    const bt = String(blobType || '').trim().toLowerCase();
    if (bt.startsWith('video/')) return bt;
    const lower = rawUrl.toLowerCase().split('?')[0].split('#')[0];
    if (lower.endsWith('.webm')) return 'video/webm';
    if (lower.endsWith('.mov')) return 'video/quicktime';
    if (lower.endsWith('.mpeg') || lower.endsWith('.mpg')) return 'video/mpeg';
    if (lower.endsWith('.avi')) return 'video/avi';
    return 'video/mp4';
}

function inferImageMimeType(rawUrl: string, blobType?: string): string {
    const bt = String(blobType || '').trim().toLowerCase();
    if (bt.startsWith('image/')) return bt;
    const lower = rawUrl.toLowerCase().split('?')[0].split('#')[0];
    if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
    if (lower.endsWith('.webp')) return 'image/webp';
    if (lower.endsWith('.gif')) return 'image/gif';
    return 'image/png';
}

export async function blobToPureBase64(blob: Blob): Promise<string> {
    const { blobToDataURL } = await import('../hooks/useGeneration/helpers');
    const dataUrl = await blobToDataURL(blob);
    const comma = dataUrl.indexOf(',');
    return comma >= 0 ? dataUrl.slice(comma + 1).trim() : dataUrl.trim();
}

/**
 * 解析画布节点连接的图片或视频原始 Blob（兼容 content_ref / blob / asset.localhost / local-asset / data / http(s)）。
 */
export async function resolveCanvasMediaBlobForGoogleOfficial(
    rawUrl: string,
    kind: 'video' | 'image',
    signal?: AbortSignal,
): Promise<{ blob: Blob; mimeType: string }> {
    let url = String(rawUrl || '').trim();
    if (!url) throw new Error(kind === 'video' ? '未找到输入视频' : '未找到输入图片');

    if (contentStore.isContentRef(url)) {
        await contentStore.init();
        const resolved = await contentStore.get(contentStore.extractId(url));
        if (!resolved) throw new Error(kind === 'video' ? '无法读取输入视频引用' : '无法读取输入图片引用');
        url = resolved;
    }

    if (url.startsWith('blob:') || url.startsWith('data:') || isTauriLocalAssetHttpUrl(url)) {
        const res = await fetch(url, { signal });
        if (!res.ok) throw new Error(`读取本地媒体失败 (${res.status})`);
        const blob = await res.blob();
        const mimeType =
            kind === 'video'
                ? inferVideoMimeType(url, blob.type)
                : inferImageMimeType(url, blob.type);
        return { blob, mimeType };
    }

    if (kind === 'video' && /^https?:\/\//i.test(url)) {
        const resp = await fetchStreamingWithTauriProxy(url, { method: 'GET', signal });
        if (!resp.ok) throw new Error(`拉取参考视频失败: HTTP ${resp.status}`);
        const blob = await resp.blob();
        if (!blob.size) throw new Error('拉取到的参考视频为空');
        return { blob, mimeType: inferVideoMimeType(url, blob.type) };
    }

    const { getBlobFromUrl } = await import('../hooks/useGeneration/helpers');
    const blob = await getBlobFromUrl(url, { compressForApi: kind === 'image' });
    if (!blob.size) throw new Error(kind === 'video' ? '读取到的视频为空' : '读取到的图片为空');
    const mimeType =
        kind === 'video'
            ? inferVideoMimeType(url, blob.type)
            : inferImageMimeType(url, blob.type);
    return { blob, mimeType };
}

/**
 * 通过 Google Gemini Files API（Resumable Upload）上传大体积媒体并等待状态变为 ACTIVE。
 */
export async function uploadBlobToGoogleFilesApi(params: {
    baseUrl?: string;
    apiKey: string;
    blob: Blob;
    mimeType: string;
    displayName?: string;
    signal?: AbortSignal;
}): Promise<{ uri: string; name: string; mimeType: string }> {
    const root = normalizeGoogleOfficialBaseUrl(params.baseUrl || GOOGLE_OFFICIAL_BASE_URL);
    const startUrl = `${root}/upload/v1beta/files`;
    const mimeType = params.mimeType || params.blob.type || 'application/octet-stream';
    const displayName = params.displayName || `media_${Date.now()}`;

    const startResp = await fetchWithTauriProxy(startUrl, {
        method: 'POST',
        signal: params.signal,
        headers: {
            'x-goog-api-key': params.apiKey,
            'X-Goog-Upload-Protocol': 'resumable',
            'X-Goog-Upload-Command': 'start',
            'X-Goog-Upload-Header-Content-Length': String(params.blob.size),
            'X-Goog-Upload-Header-Content-Type': mimeType,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ file: { display_name: displayName } }),
    });

    if (!startResp.ok) {
        const errText = await startResp.text().catch(() => '');
        throw new Error(`Google Files API 创建上传会话失败 (${startResp.status}): ${errText}`);
    }

    const uploadUrl =
        startResp.headers.get('x-goog-upload-url') ||
        startResp.headers.get('X-Goog-Upload-URL');
    if (!uploadUrl) {
        throw new Error('Google Files API 未返回 x-goog-upload-url 响应头');
    }

    // Resumable uploadUrl 自带 upload_id 签名，优先走原生二进制流上传避免 Base64 膨胀
    const uploadResp = await fetch(uploadUrl, {
        method: 'POST',
        signal: params.signal,
        headers: {
            'X-Goog-Upload-Offset': '0',
            'X-Goog-Upload-Command': 'upload, finalize',
        },
        body: params.blob,
    });

    if (!uploadResp.ok) {
        const errText = await uploadResp.text().catch(() => '');
        throw new Error(`Google Files API 上传媒体失败 (${uploadResp.status}): ${errText}`);
    }

    const uploadJson = (await uploadResp.json()) as {
        file?: { name?: string; uri?: string; state?: string; mimeType?: string };
        name?: string;
        uri?: string;
        state?: string;
        mimeType?: string;
    };
    const fileInfo = uploadJson.file ?? uploadJson;
    const name = String(fileInfo.name || '').trim();
    const initialUri = String(fileInfo.uri || '').trim();
    if (!name && !initialUri) {
        throw new Error('Google Files API 上传完成但未返回文件 URI');
    }

    const active = name
        ? await waitForGoogleOfficialFileActive({
              baseUrl: root,
              apiKey: params.apiKey,
              fileName: name,
              initialState: fileInfo.state,
              initialUri,
              signal: params.signal,
          })
        : { uri: initialUri, name };

    return {
        uri: active.uri || `${root}/v1beta/${name}`,
        name: active.name || name,
        mimeType: fileInfo.mimeType || mimeType,
    };
}

export async function waitForGoogleOfficialFileActive(params: {
    baseUrl?: string;
    apiKey: string;
    fileName: string;
    initialState?: string;
    initialUri?: string;
    maxAttempts?: number;
    signal?: AbortSignal;
}): Promise<{ uri: string; name: string; state: string }> {
    const root = normalizeGoogleOfficialBaseUrl(params.baseUrl || GOOGLE_OFFICIAL_BASE_URL);
    const normalizedName = normalizeGoogleFilesResourceName(params.fileName) || params.fileName.replace(/^\/+/, '');
    let state = String(params.initialState || '').toUpperCase();
    let uri = String(params.initialUri || '').trim();
    if (state === 'ACTIVE' && uri) {
        return { uri, name: normalizedName, state };
    }

    const maxAttempts = params.maxAttempts ?? 45;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
        params.signal?.throwIfAborted();
        if (attempt > 0 || state === 'PROCESSING') {
            await new Promise((resolve) => setTimeout(resolve, Math.min(1500 + attempt * 500, 4000)));
            params.signal?.throwIfAborted();
        }
        const metaUrl = `${root}/v1beta/${normalizedName}`;
        const resp = await fetchWithTauriProxy(metaUrl, {
            method: 'GET',
            signal: params.signal,
            headers: { 'x-goog-api-key': params.apiKey },
        });
        if (!resp.ok) {
            const errText = await resp.text().catch(() => '');
            throw new Error(`查询 Google 文件状态失败 (${resp.status}): ${errText}`);
        }
        const meta = (await resp.json()) as {
            file?: { name?: string; uri?: string; state?: string; error?: { message?: string } };
            name?: string;
            uri?: string;
            state?: string;
            error?: { message?: string };
        };
        const info = meta.file ?? meta;
        state = String(info.state || 'ACTIVE').toUpperCase();
        if (info.uri) uri = String(info.uri).trim();
        if (state === 'FAILED') {
            throw new Error(info.error?.message || `Google Files API 处理文件失败 (${normalizedName})`);
        }
        if (state === 'ACTIVE' || !info.state) {
            return {
                uri: uri || `${root}/v1beta/${normalizedName}`,
                name: info.name || normalizedName,
                state: 'ACTIVE',
            };
        }
    }
    throw new Error(`等待 Google Files API 处理视频超时 (${normalizedName})`);
}

/**
 * 准备输入给 Google 官方模型的视频参数：
 * - YouTube 链接直接走 file_uri
 * - 已是 Google Files API URI 直接复用
 * - <= 14 MB 走内联 Base64（最快且跨 Web/Tauri 零依赖）
 * - > 14 MB 自动走 Google Files API Resumable Upload 并等待 ACTIVE
 */
export async function prepareGoogleOfficialVideoInput(params: {
    rawUrl: string;
    baseUrl?: string;
    apiKey: string;
    forceInlineBase64?: boolean;
    preferFilesApi?: boolean;
    maxInlineBytes?: number;
    signal?: AbortSignal;
}): Promise<PreparedGoogleOfficialVideoInput> {
    const raw = String(params.rawUrl || '').trim();
    if (!raw) throw new Error('未提供输入视频');

    if (!params.forceInlineBase64 && isYouTubeVideoUrl(raw)) {
        return { kind: 'youtube', uri: raw, mimeType: 'video/mp4' };
    }

    if (!params.forceInlineBase64 && isGoogleFilesApiUri(raw)) {
        const root = normalizeGoogleOfficialBaseUrl(params.baseUrl || GOOGLE_OFFICIAL_BASE_URL);
        const name = normalizeGoogleFilesResourceName(raw);
        const uri = raw.startsWith('http') ? raw : `${root}/v1beta/${raw}`;
        return { kind: 'file_uri', uri, name: name || undefined, mimeType: 'video/mp4' };
    }

    const { blob, mimeType } = await resolveCanvasMediaBlobForGoogleOfficial(raw, 'video', params.signal);
    const limit = params.maxInlineBytes ?? GOOGLE_INLINE_MEDIA_MAX_BYTES;
    if (params.forceInlineBase64 || (!params.preferFilesApi && blob.size <= limit)) {
        const base64 = await blobToPureBase64(blob);
        if (!base64) throw new Error('视频转换为 Base64 失败');
        return { kind: 'inline', base64, mimeType };
    }

    const uploaded = await uploadBlobToGoogleFilesApi({
        baseUrl: params.baseUrl,
        apiKey: params.apiKey,
        blob,
        mimeType,
        displayName: `canvas_video_${Date.now()}.mp4`,
        signal: params.signal,
    });
    return {
        kind: 'file_uri',
        uri: uploaded.uri,
        name: uploaded.name,
        mimeType: uploaded.mimeType,
    };
}

export function resolveGoogleOfficialFileDownloadUrl(uriOrFileName: string, baseUrl?: string): string {
    const root = normalizeGoogleOfficialBaseUrl(baseUrl || GOOGLE_OFFICIAL_BASE_URL);
    const raw = String(uriOrFileName || '').trim();
    if (!raw) throw new Error('视频下载地址为空');
    if (/^https?:\/\//i.test(raw)) {
        if (
            raw.includes('generativelanguage.googleapis.com/v1beta/files/') &&
            !raw.includes(':download')
        ) {
            const parsed = new URL(raw);
            parsed.pathname = `${parsed.pathname.replace(/\/+$/, '')}:download`;
            if (!parsed.searchParams.has('alt')) parsed.searchParams.set('alt', 'media');
            return parsed.toString();
        }
        return raw;
    }
    const resourceName = normalizeGoogleFilesResourceName(raw) || raw.replace(/^\/+/, '');
    return `${root}/v1beta/${resourceName}:download?alt=media`;
}

/**
 * 下载 Google 官方生成结果视频（Veo 3.1 / Omni 1.2 Flash）：
 * - 若指向 `files/{id}` 且仍在 PROCESSING，先轮询等待 ACTIVE
 * - 通过流式二进制代理拉取原始字节，避免 Tauri `proxy_fetch_raw` UTF-8 文本解码破坏 MP4 二进制
 */
export async function downloadGoogleOfficialFileBlob(params: {
    baseUrl?: string;
    apiKey: string;
    uriOrFileName: string;
    checkFileActive?: boolean;
    signal?: AbortSignal;
}): Promise<{ blob: Blob; downloadUrl: string }> {
    const root = normalizeGoogleOfficialBaseUrl(params.baseUrl || GOOGLE_OFFICIAL_BASE_URL);
    const resourceName = normalizeGoogleFilesResourceName(params.uriOrFileName);
    if (params.checkFileActive && resourceName) {
        await waitForGoogleOfficialFileActive({
            baseUrl: root,
            apiKey: params.apiKey,
            fileName: resourceName,
            signal: params.signal,
        });
    }
    const downloadUrl = resolveGoogleOfficialFileDownloadUrl(params.uriOrFileName, root);
    const resp = await fetchStreamingWithTauriProxy(downloadUrl, {
        method: 'GET',
        signal: params.signal,
        headers: { 'x-goog-api-key': params.apiKey },
    });
    if (!resp.ok) {
        const errText = await resp.text().catch(() => '');
        throw new Error(`下载 Google 官方视频失败: HTTP ${resp.status}: ${errText}`);
    }
    const rawBlob = await resp.blob();
    if (!rawBlob.size) {
        throw new Error('下载到的 Google 官方视频文件为空');
    }
    const blob = rawBlob.type && rawBlob.type.startsWith('video/')
        ? rawBlob
        : new Blob([rawBlob], { type: 'video/mp4' });
    return { blob, downloadUrl };
}

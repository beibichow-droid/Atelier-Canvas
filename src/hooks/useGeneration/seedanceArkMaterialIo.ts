import { isSeedanceSdolsUnifiedModel } from '../../config/api.constants';
import type { GenApiImageResolveOptions } from '../../utils/agentAliyunOssMedia';
import {
    getSeedanceSdolsInlineImageProfile,
    normalizeVolcArkImageDataUrl,
} from './seedanceArkContent';
import {
    extractUploadedFilePublicUrl,
    listSeedanceArkUploadCandidates,
    resolveSeedanceArkUploadBearer,
} from './seedanceArkUpload';

export type SeedanceKlingUploadConfig = { base: string; key: string };

export type SdolsAssetUriPlan =
    | { kind: 'empty' }
    | { kind: 'pass'; url: string }
    | { kind: 'error'; message: string }
    | { kind: 'resolve-fallback'; fallbackUrl: string };

export type SeedanceVideoMaterialPlan = 'http' | 'upload-local' | 'passthrough';

/** 文档要求素材 ID 使用小写协议 asset:// */
export function normalizeSeedanceAssetUri(url: string): string {
    return String(url || '').replace(/^Asset:\/\//, 'asset://');
}

export function isSeedanceAssetUri(url: string): boolean {
    const u = String(url || '');
    return u.startsWith('Asset://') || u.startsWith('asset://');
}

/**
 * sdols 参考图若仍是火山 asset://，中转机无法代传。
 * 有可解析 fallback 时先 resolve，否则直接失败。
 */
export function planSdolsAssetUriInline(
    imageUrl: string,
    fallbackResolvableUrl?: string,
): SdolsAssetUriPlan {
    const u = String(imageUrl || '').trim();
    if (!u) return { kind: 'empty' };
    if (!isSeedanceAssetUri(u)) return { kind: 'pass', url: u };
    const fb = String(fallbackResolvableUrl || '').trim();
    if (!fb || /^asset:\/\//i.test(fb)) {
        return {
            kind: 'error',
            message:
                'Seedance 2.0 API / Fast（sdols）中转机无法使用火山 asset:// 素材 ID。请使用画布图片/带 http(s) 或本地可解析 url 的素材（角色库素材需保留预览图链 m.url）。',
        };
    }
    return { kind: 'resolve-fallback', fallbackUrl: normalizeSeedanceAssetUri(fb) };
}

export function assertResolvedSdolsImageNotAssetUri(resolved: string): void {
    if (/^asset:\/\//i.test(String(resolved || '').trim())) {
        throw new Error(
            'sdols 图生：素材原始 url 仍解析为 asset://，无法上传到中转机。请重新从本地上传图片或换用公网图链。',
        );
    }
}

/** 参考视频：http 先换直链；data/blob/content_ref 必须转公网；其余留给后续通用解析 */
export function planSeedanceVideoMaterialResolve(url: string): SeedanceVideoMaterialPlan {
    if (url.startsWith('http://') || url.startsWith('https://')) return 'http';
    if (url.startsWith('data:video/') || url.startsWith('blob:') || url.startsWith('content_ref:')) {
        return 'upload-local';
    }
    return 'passthrough';
}

/** 自定义图床域名火山拉不到时，须落到网关 /v1/files */
export function shouldRehostSeedanceVideoToGateway(
    resolved: string,
    isVolcAccessible: boolean,
): boolean {
    return Boolean(resolved) && /^https?:\/\//i.test(resolved) && !isVolcAccessible;
}

export function planSeedanceAudioOssResolve(
    url: string,
    useOssForApi: boolean,
    alreadyOssPublic: boolean,
): 'oss-rehost' | 'keep' {
    if (!useOssForApi) return 'keep';
    if (url.startsWith('http://') || url.startsWith('https://')) {
        return alreadyOssPublic ? 'keep' : 'oss-rehost';
    }
    if (url.startsWith('blob:') || url.startsWith('data:') || url.startsWith('content_ref:')) {
        return 'oss-rehost';
    }
    return 'keep';
}

export function shouldPassthroughSeedanceMaterialUrl(url: string): boolean {
    return url.startsWith('data:') || url.startsWith('http://') || url.startsWith('https://');
}

export function seedanceRefVideoFileMeta(mime: string): { ext: string; fileName: string } {
    const ext = mime.includes('mov') ? 'mov' : mime.includes('webm') ? 'webm' : 'mp4';
    return { ext, fileName: `seedance-ref-video.${ext}` };
}

export function readSeedanceKlingUploadConfig(params: {
    configsJson: string | null;
    globalKey: string;
    baseUrl: string;
    apiKey: string;
}): SeedanceKlingUploadConfig {
    try {
        const list = params.configsJson ? JSON.parse(params.configsJson) : [];
        const klingCfg = Array.isArray(list)
            ? list.find((c: { id?: string; modelName?: string; url?: string; key?: string }) =>
                c?.id === 'kling-o1' || String(c?.modelName || '').includes('kling-video-o1'))
            : null;
        const klingBase = String(klingCfg?.url || '').trim().replace(/\/+$/, '');
        const klingKey = String(klingCfg?.key || '').trim();
        const globalKey = String(params.globalKey || '').trim();
        return {
            base: klingBase || params.baseUrl,
            key: klingKey || globalKey || params.apiKey,
        };
    } catch {
        return { base: params.baseUrl, key: params.apiKey };
    }
}

export type SeedanceArkMaterialIoDeps = {
    currentModel: string;
    useOssForApi: boolean;
    baseUrl: string;
    apiKey: string;
    fetchWithTauriProxy: (url: string, init?: RequestInit) => Promise<Response>;
    getBlobFromUrl: (url: string, options?: { compressForApi?: boolean }) => Promise<Blob>;
    blobToDataURL: (blob: Blob) => Promise<string>;
    resizeBlobForApi: (blob: Blob, maxDim?: number, quality?: number) => Promise<Blob>;
    resizeDisplayUrlForApi: (src: string, maxDim?: number, quality?: number) => Promise<Blob>;
    buildGenApiResolveForRefUrl: (imageUrl: string) => GenApiImageResolveOptions;
    isVolcAccessiblePublicUrl: (url: string) => boolean;
    resolveReferenceVideoHttpUrl: (url: string) => Promise<string>;
    promptPublicVideoUrlAfterUploadFailed: (err: unknown) => Promise<string>;
    isOssPublicHttpUrl: (url: string | undefined | null) => boolean;
    normalizeOssPublicHttpUrl: (url: string | undefined) => string;
    readStorageItem?: (key: string) => string | null;
};

/**
 * 方舟 / sdols 素材传输。不写节点、不走 generate()。
 * alert / updateNode / 连线取图仍由 buildRequest 装配。
 */
export function createSeedanceArkMaterialIo(deps: SeedanceArkMaterialIoDeps) {
    const readStorage = deps.readStorageItem ?? ((key: string) => {
        try {
            return localStorage.getItem(key);
        } catch {
            return null;
        }
    });

    const getKlingUploadConfig = (): SeedanceKlingUploadConfig =>
        readSeedanceKlingUploadConfig({
            configsJson: readStorage('qiaodoumayi_api_configs'),
            globalKey: readStorage('qiaodoumayi_global_key') || '',
            baseUrl: deps.baseUrl,
            apiKey: deps.apiKey,
        });

    const postSeedanceMediaFileForArk = async (file: File, failureLabel: string): Promise<string> => {
        const { base: klingUploadBase, key: klingUploadKey } = getKlingUploadConfig();
        const taskAuthKey = String(deps.apiKey || '').trim();
        const preferComflyFirst = isSeedanceSdolsUnifiedModel(deps.currentModel);
        const apiRoot = String(deps.baseUrl || '').replace(/\/+$/, '');
        const customSdolsUpload = String(readStorage('qiaodoumayi_sdols_upload_url') || '').trim();
        const candidates = listSeedanceArkUploadCandidates({
            preferComflyFirst,
            apiRoot,
            klingUploadBase,
            customSdolsUpload,
        });
        const bearerForUploadUrl = (uploadUrl: string) => resolveSeedanceArkUploadBearer({
            uploadUrl,
            baseUrl: deps.baseUrl,
            taskAuthKey,
            klingUploadKey,
        });

        const fieldNames = ['file', 'image'] as const;
        let lastError = '';
        for (const uploadUrl of candidates) {
            for (const fieldName of fieldNames) {
                try {
                    const formData = new FormData();
                    // 对齐 MotionControl / KlingImageUploadPanel：仅传 Blob/File，由浏览器带 multipart boundary
                    formData.append(fieldName, file);
                    const resp = await deps.fetchWithTauriProxy(uploadUrl, {
                        method: 'POST',
                        headers: { Authorization: `Bearer ${bearerForUploadUrl(uploadUrl)}` },
                        body: formData,
                    });
                    const text = await resp.text();
                    if (!resp.ok) {
                        lastError = `${uploadUrl} (${fieldName}) -> HTTP ${resp.status}: ${text.slice(0, 200)}`;
                        continue;
                    }
                    let json: unknown = {};
                    try {
                        json = text ? JSON.parse(text) : {};
                    } catch {
                        json = {};
                    }
                    const found = extractUploadedFilePublicUrl(json, text, uploadUrl, apiRoot);
                    if (found) {
                        console.log('[Seedance 2.0] uploaded media url:', failureLabel, String(found).slice(0, 120));
                        return found;
                    }
                    lastError = `${uploadUrl} (${fieldName}) -> 响应缺少可用 URL，body 前 240 字: ${text.slice(0, 240)}`;
                } catch (e) {
                    lastError = `${uploadUrl} (${fieldName}) -> ${(e as Error)?.message || 'upload failed'}`;
                }
            }
        }
        throw new Error(`${failureLabel}：${lastError || 'no upload endpoint available'}`);
    };

    const uploadSeedanceVideoToPublicUrl = async (
        sourceUrl: string,
        cacheAssetId?: string,
    ): Promise<string> => {
        if (deps.useOssForApi) {
            const { resolveAgentVideoUrlForOss } = await import('../../utils/agentAliyunOssMedia');
            return resolveAgentVideoUrlForOss(sourceUrl, cacheAssetId);
        }
        // Phase3-B：prepare(video-reference) + multipart，禁止无谓整文件二次路径
        try {
            const { prepareAssetForModel, toMultipartFile } = await import(
                '../../utils/modelAssetTransport'
            );
            const prepared = await prepareAssetForModel({
                assetRef: sourceUrl,
                modelId: deps.currentModel,
                purpose: 'video-reference',
                requestedTransportMode: 'direct-file',
                assetId: cacheAssetId,
                allowReadVideoBlob: true,
            });
            const part = await toMultipartFile({
                prepared,
                allowReadVideoBlob: true,
                fileName: 'seedance-ref-video.mp4',
            });
            return await postSeedanceMediaFileForArk(part.file, '参考视频自动上传失败');
        } catch (phase3Err) {
            console.warn(
                '[Seedance 2.0] Phase3-B 参考视频 multipart 失败，回退 getBlobFromUrl:',
                phase3Err,
            );
        }
        const blob = sourceUrl.startsWith('data:video/')
            ? await (await fetch(sourceUrl)).blob()
            : await deps.getBlobFromUrl(sourceUrl);
        const mime = blob.type || 'video/mp4';
        const { fileName } = seedanceRefVideoFileMeta(mime);
        const file = new File([blob], fileName, { type: mime });
        try {
            return await postSeedanceMediaFileForArk(file, '参考视频自动上传失败');
        } catch (uploadErr) {
            return await deps.promptPublicVideoUrlAfterUploadFailed(uploadErr);
        }
    };

    const resolveSeedanceMaterialUrl = async (
        url: string,
        _type: 'image' | 'video' | 'audio',
        cacheAssetId?: string,
    ): Promise<string> => {
        if (!url) return url;
        // Seedance 素材审核返回的 Asset://... 需要原样传递给网关
        if (isSeedanceAssetUri(url)) {
            return normalizeSeedanceAssetUri(url);
        }
        // 参考视频：data/blob/content_ref 自动转公网 URL（此接口不支持 data:video）；http(s) 含 Streamable 观看页时换 CDN 直链
        // 自定义图床域名（如 qiaodoumayijiang.online）火山拉不到 → 最终须落到网关 /v1/files 或 aliyuncs 等可拉链
        if (_type === 'video') {
            let resolved = '';
            const videoPlan = planSeedanceVideoMaterialResolve(url);
            if (videoPlan === 'http') {
                const streamableOrDirect = await deps.resolveReferenceVideoHttpUrl(url);
                if (deps.isVolcAccessiblePublicUrl(streamableOrDirect)) {
                    resolved = streamableOrDirect;
                } else {
                    resolved = await uploadSeedanceVideoToPublicUrl(
                        streamableOrDirect,
                        cacheAssetId,
                    );
                }
            } else if (videoPlan === 'upload-local') {
                resolved = await uploadSeedanceVideoToPublicUrl(url, cacheAssetId);
            }
            if (shouldRehostSeedanceVideoToGateway(resolved, deps.isVolcAccessiblePublicUrl(resolved))) {
                console.warn(
                    '[Seedance] 参考视频域名火山不可达，转存当前网关 /v1/files:',
                    resolved.slice(0, 160),
                );
                const blob = await deps.getBlobFromUrl(resolved);
                const mime = blob.type || 'video/mp4';
                const { fileName } = seedanceRefVideoFileMeta(mime);
                const file = new File([blob], fileName, { type: mime });
                try {
                    resolved = await postSeedanceMediaFileForArk(file, '参考视频转存网关失败');
                } catch (uploadErr) {
                    resolved = await deps.promptPublicVideoUrlAfterUploadFailed(uploadErr);
                }
            }
            if (resolved) return resolved;
        }
        if (
            _type === 'audio' &&
            planSeedanceAudioOssResolve(
                url,
                deps.useOssForApi,
                deps.isOssPublicHttpUrl(deps.normalizeOssPublicHttpUrl(url) || url),
            ) === 'oss-rehost'
        ) {
            const { resolveAgentAudioUrlForOss } = await import('../../utils/agentAliyunOssMedia');
            return resolveAgentAudioUrlForOss(url, cacheAssetId);
        }
        if (shouldPassthroughSeedanceMaterialUrl(url)) return url;
        // 本地对象 URL / content_ref: 需要转成可被后端读取的 base64 data URL
        try {
            const blob = await deps.getBlobFromUrl(url);
            return await deps.blobToDataURL(blob);
        } catch (e) {
            console.warn('[Seedance 2.0] material url resolve failed, fallback to original url:', url, e);
            return url;
        }
    };

    /**
     * sdols（Seedance 2.0 API / Fast）：参考图按火山 CreateContentsGenerationsTasks 文档，默认将 `image_url.url` 设为
     * `data:image/<小写>;base64,...`（不经 /v1/files）。视频仍走 multipart 上传拿公网链。
     * 单图建议小于官方 30MB；过大请压缩以免整包超 64MB。
     * Phase3-C（本地缓存）：prepare → 磁盘/显示 URL 直接压到 ≤1536 JPEG → Base64（禁止整文件 readFile→Base64）。
     * OSS 全局上传模式：仍可 prepare→Base64，但同样先 resize，避免偶发大图撑堆；不改变公网 URL 提交流程。
     */
    const ensureSdolsArkImageUrlIfNeeded = async (
        imageUrl: string,
        fallbackResolvableUrl?: string,
    ): Promise<string> => {
        if (!isSeedanceSdolsUnifiedModel(deps.currentModel)) return imageUrl;

        const {
            maxBytes: SDOLS_MAX_INLINE_IMAGE_BYTES,
            maxDim: SDOLS_RESIZE_MAX_DIM,
            jpegQuality: SDOLS_JPEG_QUALITY,
        } = getSeedanceSdolsInlineImageProfile(deps.useOssForApi);

        const imageBlobToSdolsDataUrl = async (blob: Blob, errDetail: string): Promise<string> => {
            const sized = blob.type.startsWith('image/')
                ? await deps.resizeBlobForApi(blob, SDOLS_RESIZE_MAX_DIM, SDOLS_JPEG_QUALITY)
                : blob;
            if (sized.size > SDOLS_MAX_INLINE_IMAGE_BYTES) {
                throw new Error(
                    `${errDetail}：单图超过约 28MB，超过官方建议的 Base64 体积，请先压缩图片。`,
                );
            }
            const raw = await deps.blobToDataURL(sized);
            return normalizeVolcArkImageDataUrl(raw);
        };

        const uriPlan = planSdolsAssetUriInline(imageUrl, fallbackResolvableUrl);
        if (uriPlan.kind === 'empty') return '';
        if (uriPlan.kind === 'error') throw new Error(uriPlan.message);
        let u = uriPlan.kind === 'resolve-fallback' ? '' : uriPlan.url;
        if (uriPlan.kind === 'resolve-fallback') {
            const resolved = await resolveSeedanceMaterialUrl(uriPlan.fallbackUrl, 'image');
            assertResolvedSdolsImageNotAssetUri(resolved);
            u = String(resolved || '').trim();
        }

        try {
            const resolveOpts = deps.buildGenApiResolveForRefUrl(u);
            // 必须在 prepare 之前走 Rust：blob: 仍存活时 prepare 会先 fetch 整张原图，
            // 即使后面压成 67KB，也已把原图 Blob/解码位图顶进 JS 堆。
            if (!deps.useOssForApi && resolveOpts.assetId) {
                const { encodeLocalImageAssetAsApiDataUrl } = await import(
                    '../../utils/historyLocalAssetResolve'
                );
                const rustDataUrl = await encodeLocalImageAssetAsApiDataUrl(
                    resolveOpts.assetId,
                    SDOLS_RESIZE_MAX_DIM,
                );
                if (rustDataUrl?.startsWith('data:image/')) {
                    const normalized = normalizeVolcArkImageDataUrl(rustDataUrl);
                    const approxKb = Math.round((normalized.length * 3) / 4 / 1024);
                    console.log(
                        `[Seedance 2.0 API] Phase3-C 参考图已 Rust→Base64 (~${approxKb}KB, maxDim=${SDOLS_RESIZE_MAX_DIM})`,
                    );
                    return normalized;
                }
                console.warn(
                    '[Seedance 2.0 API] Rust 发参小图未生成，继续安全回退:',
                    resolveOpts.assetId,
                );
            } else if (!deps.useOssForApi) {
                console.warn(
                    '[Seedance 2.0 API] 本地参考图未解析到 assetId，继续安全回退:',
                    u.slice(0, 72),
                );
            }

            const { prepareAssetForModel } = await import(
                '../../utils/modelAssetTransport'
            );
            const prepared = await prepareAssetForModel({
                assetRef: u,
                modelId: deps.currentModel,
                purpose: 'image-reference',
                requestedTransportMode: 'base64',
                assetId: resolveOpts.assetId,
                assetIdHints: resolveOpts.assetIdHints,
                sourceNode: resolveOpts.sourceNode,
                nodes: resolveOpts.nodes,
            });

            // 本地磁盘：优先 Rust 缩放小 JPEG→Base64（禁止浏览器解码原图位图，可单独顶数百 MB）
            const localAssetIdForApi =
                prepared.type === 'local-file'
                    ? String(prepared.assetId || resolveOpts.assetId || '').trim()
                    : '';
            if (prepared.type === 'local-file' && localAssetIdForApi && !deps.useOssForApi) {
                try {
                    const { encodeLocalImageAssetAsApiDataUrl } = await import(
                        '../../utils/historyLocalAssetResolve'
                    );
                    const rustDataUrl = await encodeLocalImageAssetAsApiDataUrl(
                        localAssetIdForApi,
                        SDOLS_RESIZE_MAX_DIM,
                    );
                    if (rustDataUrl?.startsWith('data:image/')) {
                        const normalized = normalizeVolcArkImageDataUrl(rustDataUrl);
                        const approxKb = Math.round((normalized.length * 3) / 4 / 1024);
                        console.log(
                            `[Seedance 2.0 API] Phase3-C 参考图已 Rust→Base64 (~${approxKb}KB, maxDim=${SDOLS_RESIZE_MAX_DIM})`,
                        );
                        return normalized;
                    }
                } catch (rustEncErr) {
                    console.warn(
                        '[Seedance 2.0 API] Phase3-C Rust 编码失败，回退 JS 压图:',
                        rustEncErr,
                    );
                }
            }

            let sized: Blob | null = null;
            // 回退：仅对已是小图的 URL / blob 做 JS 压图；local-file 仍尽量先走小 preview
            if (prepared.type === 'local-file' && prepared.assetId) {
                try {
                    const { ensureLocalPreviewDisplayUrl } = await import(
                        '../../utils/historyLocalAssetResolve'
                    );
                    const previewSrc = await ensureLocalPreviewDisplayUrl(prepared.assetId, {
                        maxDim: Math.min(1024, SDOLS_RESIZE_MAX_DIM),
                        allowVideoOriginal: false,
                    });
                    if (previewSrc) {
                        sized = await deps.resizeDisplayUrlForApi(
                            previewSrc,
                            SDOLS_RESIZE_MAX_DIM,
                            SDOLS_JPEG_QUALITY,
                        );
                    }
                } catch {
                    /* fall through */
                }
            }
            // 本地缓存禁止 materialize/readFile 原图；仅非本地或无 assetId 时才回退
            if (
                !sized &&
                prepared.type === 'local-file' &&
                prepared.absolutePath &&
                deps.useOssForApi
            ) {
                try {
                    const { convertFileSrc } = await import('@tauri-apps/api/core');
                    const displaySrc = convertFileSrc(prepared.absolutePath);
                    sized = await deps.resizeDisplayUrlForApi(
                        displaySrc,
                        SDOLS_RESIZE_MAX_DIM,
                        SDOLS_JPEG_QUALITY,
                    );
                } catch (localResizeErr) {
                    console.warn(
                        '[Seedance 2.0 API] Phase3-C 本地文件直压失败，回退 materialize+resize:',
                        localResizeErr,
                    );
                }
            }
            if (!sized) {
                if (prepared.type === 'local-file' && !deps.useOssForApi) {
                    throw new Error('本地缓存参考图无法经 Rust 压成 API JPEG');
                }
                const { materializePreparedAssetBlob } = await import(
                    '../../utils/modelAssetTransport'
                );
                const rawBlob = await materializePreparedAssetBlob(prepared);
                sized = await deps.resizeBlobForApi(rawBlob, SDOLS_RESIZE_MAX_DIM, SDOLS_JPEG_QUALITY);
            }
            if (sized.size > SDOLS_MAX_INLINE_IMAGE_BYTES) {
                throw new Error('参考图压缩后仍超过约 28MB Base64 限制');
            }
            const dataUrl = normalizeVolcArkImageDataUrl(await deps.blobToDataURL(sized));
            console.log(
                `[Seedance 2.0 API] Phase3-C 参考图已 prepare→resize→Base64 (${Math.round(sized.size / 1024)}KB, maxDim=${SDOLS_RESIZE_MAX_DIM})`,
            );
            return dataUrl;
        } catch (phase3Err) {
            console.warn('[Seedance 2.0 API] Phase3-C prepare base64 失败，回退:', phase3Err);
        }

        // http(s)：先拉取再转 Base64，避免中转代拉外网图失败
        if (u.startsWith('http://') || u.startsWith('https://')) {
            try {
                const blob = await deps.getBlobFromUrl(u, { compressForApi: true });
                console.log('[Seedance 2.0 API] 参考图为 http(s)，已拉取并编码为 Base64 写入 content');
                return await imageBlobToSdolsDataUrl(
                    blob,
                    '参考图处理失败（Seedance 2.0 API：外网图已拉取但体积过大或编码失败）',
                );
            } catch (e) {
                console.warn('[Seedance 2.0 API] http(s) 参考图无法拉取，回退为原 URL:', e);
                return u;
            }
        }
        const blob = u.startsWith('data:')
            ? await deps.resizeBlobForApi(
                await (await fetch(u)).blob(),
                SDOLS_RESIZE_MAX_DIM,
                SDOLS_JPEG_QUALITY,
            )
            : await deps.getBlobFromUrl(u, { compressForApi: true });
        return imageBlobToSdolsDataUrl(blob, '参考图编码失败（sdols 默认 Base64，请检查图片是否过大或格式异常）');
    };

    return {
        resolveSeedanceMaterialUrl,
        ensureSdolsArkImageUrlIfNeeded,
    };
}

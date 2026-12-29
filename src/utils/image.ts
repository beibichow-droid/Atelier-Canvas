// 图片处理工具函数

import { getMemoryStatus } from './memoryBypass';
import { processLargeData } from './largeDataProcessor';
import { parkProbeMediaElement } from './probeMediaElement';

/** 超过此大小的图片优先走 Rust 后端处理，减轻 JS 堆压力（5MB） */
const RUST_IMAGE_SIZE_THRESHOLD = 5 * 1024 * 1024;

/** 异步编码 Canvas，避免 API 发参阶段用同步 toDataURL 长时间占住渲染主线程。 */
export function canvasToDataUrlAsync(
    canvas: HTMLCanvasElement,
    mimeType = 'image/jpeg',
    quality?: number,
): Promise<string> {
    return new Promise((resolve, reject) => {
        try {
            canvas.toBlob((blob) => {
                if (!blob) {
                    reject(new Error('Canvas 编码失败'));
                    return;
                }
                const reader = new FileReader();
                reader.onload = () => resolve(String(reader.result || ''));
                reader.onerror = () => reject(reader.error || new Error('Canvas 编码读取失败'));
                reader.readAsDataURL(blob);
            }, mimeType, quality);
        } catch (error) {
            reject(error);
        }
    });
}

/**
 * 从图片来源得到纯 base64（无 data URL 前缀）
 */
async function getBase64FromImageSource(imageSource: string): Promise<string> {
    if (imageSource.startsWith('data:')) {
        const base64 = imageSource.split(',')[1] || '';
        return base64;
    }
    return getBase64FromUrl(imageSource);
}

/**
 * 获取图片尺寸
 */
export function getImageDimensions(src: string): Promise<{ w: number; h: number }> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
        img.onerror = () => reject(new Error("Failed to load image"));
        img.src = src;
    });
}

/**
 * 将 WebP 格式的 data URL 转换为 JPG 格式
 * 图片输入节点自动将 webp 转为 jpg，提高兼容性
 */
export async function convertWebpDataUrlToJpg(dataUrl: string): Promise<string> {
    if (!dataUrl || typeof dataUrl !== 'string') return dataUrl;
    if (!dataUrl.startsWith('data:image/webp') && !dataUrl.toLowerCase().includes('image/webp')) {
        return dataUrl;
    }
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
            const canvas = document.createElement('canvas');
            canvas.width = img.naturalWidth;
            canvas.height = img.naturalHeight;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
                reject(new Error('Cannot get canvas context'));
                return;
            }
            ctx.drawImage(img, 0, 0);
            void canvasToDataUrlAsync(canvas, 'image/jpeg', 0.9).then(resolve, reject);
        };
        img.onerror = () => reject(new Error('Failed to load webp image'));
        img.src = dataUrl;
    });
}

/**
 * 将任意 data URL 统一转换为 JPEG 格式（用于发送到图片生成 API）
 * - 如果已经是 image/jpeg 则直接返回
 * - 否则用 Canvas 重绘后导出为 JPEG，质量 0.9
 */
export async function ensureJpegDataUrl(dataUrl: string): Promise<string> {
    if (!dataUrl || typeof dataUrl !== 'string') return dataUrl;
    if (dataUrl.startsWith('data:image/jpeg')) return dataUrl;
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
            const canvas = document.createElement('canvas');
            canvas.width = img.naturalWidth;
            canvas.height = img.naturalHeight;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
                reject(new Error('Cannot get canvas context'));
                return;
            }
            ctx.drawImage(img, 0, 0);
            void canvasToDataUrlAsync(canvas, 'image/jpeg', 0.9).then(resolve, reject);
        };
        img.onerror = () => reject(new Error('Failed to load image'));
        img.src = dataUrl;
    });
}

/**
 * 画布/模版 JSON 反序列化后，节点 content 等字段偶发为非 string（跨端或旧数据）；
 * 统一为可安全用于 startsWith / img.src 的 URL 字符串。
 */
export function coerceCanvasMediaUrl(v: unknown): string | undefined {
    if (v == null) return undefined;
    if (typeof v === 'string') return v;
    if (typeof v === 'object') {
        const o = v as Record<string, unknown>;
        if (o.__stencilAsset === true) return undefined;
        for (const k of ['url', 'src', 'dataUrl', 'href', 'value', 'path'] as const) {
            const x = o[k];
            if (typeof x === 'string' && x.length > 0) return x;
        }
    }
    return undefined;
}

/**
 * 检查 URL 是否为视频
 * 导入/反序列化后 url 偶发非 string，须先规范化，避免 `startsWith is not a function` 整页崩溃。
 */
export function isVideoUrl(url: string | undefined | null | unknown): boolean {
    const u = typeof url === 'string' ? url : coerceCanvasMediaUrl(url);
    if (!u) return false;
    if (u.startsWith('data:video')) return true;
    if (u.includes('force_video_display=true')) return true;
    const ext = u.split('.').pop()?.split('?')[0]?.toLowerCase() || '';
    return ['mp4', 'webm', 'ogg', 'mov'].includes(ext);
}

const videoMetadataCache = new Map<string, { duration: number; w: number; h: number }>();
const videoMetadataInflight = new Map<string, Promise<{ duration: number; w: number; h: number }>>();

/**
 * 获取视频元数据。同一地址只挂一次探测用 video，成功结果留下，避免轻壳反复建解码器。
 */
export function getVideoMetadata(src: string): Promise<{ duration: number; w: number; h: number }> {
    const url = String(src || '').trim();
    const cached = videoMetadataCache.get(url);
    if (cached) return Promise.resolve(cached);
    const pending = videoMetadataInflight.get(url);
    if (pending) return pending;
    const task = new Promise<{ duration: number; w: number; h: number }>((resolve, reject) => {
        const video = document.createElement('video');
        video.preload = 'metadata';
        parkProbeMediaElement(video);
        const timeoutId = setTimeout(() => {
            release();
            reject(new Error('视频元数据读取超时'));
        }, 12_000);
        const release = () => {
            clearTimeout(timeoutId);
            video.onloadedmetadata = null;
            video.onerror = null;
            try {
                video.removeAttribute('src');
                video.load();
                video.remove();
            } catch {
                /* ignore */
            }
        };
        video.onloadedmetadata = () => {
            const meta = {
                duration: Number(video.duration) || 0,
                w: video.videoWidth || 0,
                h: video.videoHeight || 0,
            };
            if (meta.w > 0 && meta.h > 0) videoMetadataCache.set(url, meta);
            release();
            resolve(meta);
        };
        video.onerror = () => {
            release();
            reject(new Error('视频加载失败'));
        };
        video.src = url;
    }).finally(() => {
        videoMetadataInflight.delete(url);
    });
    videoMetadataInflight.set(url, task);
    return task;
}

/** 秘塔 H3 成片域名。WebView 直连 files.metaso.cn 会 ERR_CONNECTION_CLOSED。 */
export function isMetasoHostedMediaUrl(url: string | undefined | null): boolean {
    const u = String(url || '').trim();
    if (!u) return false;
    try {
        const host = new URL(u).hostname.toLowerCase();
        return host === 'metaso.cn' || host.endsWith('.metaso.cn');
    } catch {
        return /(^|\.)metaso\.cn\b/i.test(u);
    }
}

/**
 * 截取视频首帧为 JPEG data URL（生成历史封面 / OSS 预览图）
 *
 * 注意：禁止对 asset.localhost / convertFileSrc 做整文件 fetch→Blob。
 * 那会把 mp4 完整读进 JS 堆（1.7MB 文件即可连带媒体缓冲把堆顶到 GB 级）。
 * asset 协议无 CORS 时 canvas 会 taint，应由调用方改走「跳过 / Rust / 已有缩略图」路径。
 *
 * 已知无 CORS 的厂商 CDN（阿里云 OSS、火山 TOS 等）禁止用 <video crossOrigin> 抽帧：
 * 会刷 CORS 红字、触发 206 Partial Content 进媒体缓冲，堆内存上涨且必然失败。
 */
export function isBrowserCorsHostileVideoUrl(url: string | undefined | null): boolean {
    const u = String(url || '').trim();
    if (!u || !/^https?:\/\//i.test(u)) return false;
    if (/^https?:\/\/asset\.(localhost|tauri\.localhost)\b/i.test(u) || u.startsWith('asset:')) {
        return true;
    }
    if (isMetasoHostedMediaUrl(u)) return true;
    try {
        const host = new URL(u).hostname.toLowerCase();
        return (
            host.includes('aliyuncs.com') ||
            host.includes('piflow.xyz') ||
            host.includes('volces.com') ||
            host.includes('tos-cn-') ||
            host.includes('myqcloud.com') ||
            host.includes('qiniucdn.com') ||
            host.includes('clouddn.com') ||
            host.includes('byteimg.com') ||
            host.includes('bytedance.com') ||
            host.includes('aiproxy.vip') ||
            host.includes('closeai.fans') ||
            host.includes('comfly.org') ||
            host.includes('comfly.chat') ||
            host.includes('t8star.org') ||
            host.includes('t8star.cn') ||
            host === 'vidgen.x.ai' ||
            host.endsWith('.vidgen.x.ai')
        );
    } catch {
        return /aliyuncs\.com|volces\.com|tos-cn-|myqcloud\.com|aiproxy\.vip|closeai\.fans|vidgen\.x\.ai/i.test(u);
    }
}

/** 默认抽约 1s 处一帧（短于 1s 则取末尾附近），避免黑场首帧 */
export const DEFAULT_VIDEO_POSTER_SEEK_SECONDS = 1;

export type VideoPosterFrameResult = {
    dataUrl: string;
    /** 源视频像素宽高（非封面缩放后尺寸），供节点包边 */
    width: number;
    height: number;
};

export function captureVideoPosterFrame(
    src: string,
    seekSeconds = DEFAULT_VIDEO_POSTER_SEEK_SECONDS,
): Promise<VideoPosterFrameResult> {
    return new Promise((resolve, reject) => {
        const trimmed = String(src || '').trim();
        if (!trimmed) {
            reject(new Error('视频封面抽帧失败：空地址'));
            return;
        }
        const isAssetProtocol =
            /^https?:\/\/asset\.(localhost|tauri\.localhost)\b/i.test(trimmed) ||
            trimmed.startsWith('asset:');
        // 远程无 CORS：直接拒绝，勿创建 <video> 触发 206 缓冲
        if (
            /^https?:\/\//i.test(trimmed) &&
            !isAssetProtocol &&
            !trimmed.startsWith('blob:') &&
            isBrowserCorsHostileVideoUrl(trimmed)
        ) {
            reject(
                new Error(
                    'CORS_HOSTILE_VIDEO_POSTER: 远程视频无 CORS，禁止浏览器抽帧（请改用本地落盘后读盘抽帧）',
                ),
            );
            return;
        }

        const video = document.createElement('video');
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) {
            reject(new Error('无法创建 Canvas 上下文'));
            return;
        }
        parkProbeMediaElement(video);
        // metadata 足够 seek；auto 会把整段缓冲进媒体管道，放大 JS/进程内存
        video.preload = 'metadata';
        // 远程 http(s) 需要 CORS；asset.localhost 加 crossOrigin 仍无法 toDataURL（无 CORS 头），
        // 且会干扰播放——此处仅尝试绘制，失败由调用方处理，绝不整文件进堆。
        if ((trimmed.startsWith('http://') || trimmed.startsWith('https://')) && !isAssetProtocol) {
            video.crossOrigin = 'anonymous';
        }
        const cleanup = () => {
            video.onerror = null;
            video.onloadedmetadata = null;
            video.onseeked = null;
            video.removeAttribute('src');
            video.load();
            try {
                video.remove();
            } catch {
                /* ignore */
            }
            canvas.width = 1;
            canvas.height = 1;
        };
        video.onerror = () => {
            cleanup();
            reject(new Error('视频封面抽帧失败'));
        };
        video.onloadedmetadata = () => {
            const duration = Number(video.duration) || 0;
            const t = duration > 0 ? Math.min(seekSeconds, Math.max(0, duration - 0.05)) : seekSeconds;
            video.onseeked = async () => {
                try {
                    if (isAssetProtocol) {
                        // 明确拒绝：避免无意义的 taint 尝试后仍误导调用方去读整文件
                        cleanup();
                        reject(
                            new Error(
                                'ASSET_PROTOCOL_POSTER_UNSUPPORTED: asset.localhost 无法安全导出封面且禁止整文件进堆',
                            ),
                        );
                        return;
                    }
                    const sourceW = video.videoWidth || 640;
                    const sourceH = video.videoHeight || 360;
                    const scale = Math.min(1, 512 / Math.max(sourceW, sourceH));
                    const w = Math.max(1, Math.round(sourceW * scale));
                    const h = Math.max(1, Math.round(sourceH * scale));
                    canvas.width = w;
                    canvas.height = h;
                    ctx.drawImage(video, 0, 0, w, h);
                    resolve({
                        dataUrl: await canvasToDataUrlAsync(canvas, 'image/jpeg', 0.82),
                        width: sourceW,
                        height: sourceH,
                    });
                } catch (e) {
                    reject(e instanceof Error ? e : new Error('视频封面绘制失败'));
                } finally {
                    cleanup();
                }
            };
            video.currentTime = t;
        };
        video.src = trimmed;
    });
}

export function captureVideoPosterDataUrl(
    src: string,
    seekSeconds = DEFAULT_VIDEO_POSTER_SEEK_SECONDS,
): Promise<string> {
    return captureVideoPosterFrame(src, seekSeconds).then((r) => r.dataUrl);
}

/**
 * 本地磁盘视频抽封面：经 Tauri 读盘 → 短寿命 blob: → 抽约 1s 帧 → 立刻 revoke。
 * 仅一次性生成 preview 用；落盘后勿再调用。
 */
export const MAX_LOCAL_VIDEO_POSTER_BYTES = 48 * 1024 * 1024;

export async function captureVideoPosterFromLocalAssetFile(
    absolutePath: string,
    maxBytes = MAX_LOCAL_VIDEO_POSTER_BYTES,
    seekSeconds = DEFAULT_VIDEO_POSTER_SEEK_SECONDS,
): Promise<VideoPosterFrameResult | null> {
    const abs = String(absolutePath || '').trim();
    if (!abs) return null;
    try {
        const { readFileAsBlob } = await import('./tauriBinaryIpc');
        const blob = await readFileAsBlob(abs);
        if (!blob?.size || blob.size > maxBytes) {
            if (blob && blob.size > maxBytes) {
                console.warn(
                    '[captureVideoPosterFromLocalAssetFile] 视频过大跳过读盘抽帧:',
                    abs,
                    blob.size,
                );
            }
            return null;
        }
        const typed =
            blob.type?.startsWith('video/')
                ? blob
                : new Blob([blob], { type: 'video/mp4' });
        const objectUrl = URL.createObjectURL(typed);
        try {
            return await captureVideoPosterFrame(objectUrl, seekSeconds);
        } finally {
            URL.revokeObjectURL(objectUrl);
        }
    } catch (e) {
        console.warn('[captureVideoPosterFromLocalAssetFile] failed:', e);
        return null;
    }
}

/**
 * 从视频中提取关键帧
 */
export function extractKeyFrames(
    src: string, 
    options: { fps?: number } = {}
): Promise<Array<{ time: number; url: string }>> {
    const { fps = 2 } = options;
    
    return new Promise((resolve, reject) => {
        const video = document.createElement('video');
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) {
            reject(new Error('无法创建 Canvas 上下文'));
            return;
        }
        
        video.muted = true;
        video.playsInline = true;
        video.crossOrigin = 'anonymous';
        video.src = src;
        const frames: Array<{ time: number; url: string }> = [];

        const handleError = () => reject(new Error('视频抽帧失败'));
        video.onerror = handleError;

        video.onloadedmetadata = () => {
            const duration = Number(video.duration) || 0;
            if (!duration || !isFinite(duration)) {
                reject(new Error('无法读取视频时长'));
                return;
            }
            canvas.width = video.videoWidth || 1280;
            canvas.height = video.videoHeight || 720;
            const interval = 1 / Math.max(0.1, fps);
            let current = 0;

            const captureFrame = async () => {
                try {
                    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                    frames.push({
                        time: Number(current.toFixed(2)),
                        url: await canvasToDataUrlAsync(canvas, 'image/jpeg', 0.82),
                    });
                    current += interval;
                    if (current <= duration) {
                        video.currentTime = Math.min(current, duration);
                    } else {
                        resolve(frames);
                    }
                } catch (error) {
                    reject(error instanceof Error ? error : new Error('视频抽帧编码失败'));
                }
            };

            video.onseeked = captureFrame;
            video.currentTime = 0;
        };
    });
}

/**
 * 从 URL 获取 Blob
 */
export async function getBlobFromUrl(url: string): Promise<Blob> {
    const response = await fetch(url);
    return response.blob();
}

/**
 * 从 URL 获取 Base64（不含 data: 前缀，供 API 发参使用）
 */
export async function getBase64FromUrl(url: string): Promise<string> {
    const blob = await getBlobFromUrl(url);
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
            const result = reader.result as string;
            // 移除 data:xxx;base64, 前缀
            const base64 = result.split(',')[1] || result;
            resolve(base64);
        };
        reader.onerror = reject;
        reader.readAsDataURL(blob);
    });
}

/** 扩图/裁切弹窗：复制 blob/data 为独立 object URL，避免被画布回收或被当作相对路径 */
export async function cloneImageUrlToOwnedBlobUrl(url: string): Promise<string> {
    const trimmed = String(url || '').trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('blob:') || trimmed.startsWith('data:')) {
        const blob = await getBlobFromUrl(trimmed);
        if (!blob.size) throw new Error('图片内容为空');
        return URL.createObjectURL(blob);
    }
    return trimmed;
}

/**
 * 生成缩略图
 */
export async function generateThumbnail(
    imageUrl: string, 
    quality: 'normal' | 'ultra' = 'normal'
): Promise<string | null> {
    const config = quality === 'ultra' 
        ? { maxSize: 80, jpegQuality: 0.3 }
        : { maxSize: 150, jpegQuality: 0.6 };
    
    return new Promise((resolve) => {
        try {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => {
                const canvas = document.createElement('canvas');
                let w = img.naturalWidth;
                let h = img.naturalHeight;
                
                if (w > h) {
                    if (w > config.maxSize) { h = h * config.maxSize / w; w = config.maxSize; }
                } else {
                    if (h > config.maxSize) { w = w * config.maxSize / h; h = config.maxSize; }
                }
                
                canvas.width = w;
                canvas.height = h;
                const ctx = canvas.getContext('2d');
                if (!ctx) {
                    resolve(null);
                    return;
                }
                ctx.drawImage(img, 0, 0, w, h);
                void canvasToDataUrlAsync(canvas, 'image/jpeg', config.jpegQuality)
                    .then(resolve, () => resolve(null));
            };
            img.onerror = () => resolve(null);
            img.src = imageUrl;
        } catch {
            resolve(null);
        }
    });
}

/**
 * 计算分辨率
 */
export function calculateResolution(
    ratio: string, 
    baseResolution: string
): { str: string; w: number; h: number } {
    let baseW = 1024;
    let baseH = 1024;
    
    if (baseResolution === '1080P') { baseW = 1920; baseH = 1080; }
    else if (baseResolution === '720P') { baseW = 1280; baseH = 720; }
    else if (baseResolution === '2K') { baseW = 2048; baseH = 2048; }
    else if (baseResolution === '4K') { baseW = 3840; baseH = 2160; }

    if (ratio === 'Auto') {
        return { str: `${baseW}x${baseH}`, w: baseW, h: baseH };
    }

    const [rW, rH] = ratio.split(':').map(Number);
    if (!rW || !rH) return { str: '1024x1024', w: 1024, h: 1024 };

    let targetW: number;
    let targetH: number;

    if (Math.abs(rW - rH) < 0.1) {
        targetW = baseW; targetH = baseH;
    } else if (rW > rH) {
        targetW = (baseResolution === 'Auto' || baseResolution === '1K') ? 1280 : baseW;
        targetH = Math.round(targetW * (rH / rW));
    } else {
        targetH = (baseResolution === 'Auto' || baseResolution === '1K') ? 1280 : baseW;
        targetW = Math.round(targetH * (rW / rH));
    }

    targetW = Math.round(targetW / 16) * 16;
    targetH = Math.round(targetH / 16) * 16;

    return { str: `${targetW}x${targetH}`, w: targetW, h: targetH };
}

/**
 * 获取模型参数
 */
export function getModelParams(
    modelId: string, 
    ratio: string, 
    resolution: string
): { sizeStr: string; w: number; h: number } {
    const { str, w, h } = calculateResolution(ratio, resolution);
    
    if (modelId.includes('minimax')) {
        return { sizeStr: resolution === '4K' ? '1080p' : '720p', w, h };
    }
    if (modelId.includes('jimeng') || modelId.includes('veo')) {
        return { sizeStr: ratio, w, h };
    }
    if (modelId.includes('grok')) {
        return { sizeStr: ratio, w, h };
    }
    return { sizeStr: str, w, h };
}

/**
 * 压缩图片以符合即梦智能超清 API 限制
 * 限制：最大 4.7MB，最大分辨率 4096x4096
 * 
 * @param imageSource - 图片来源（data URL、blob URL 或 http URL）
 * @param maxSizeBytes - 最大文件大小（字节），默认 4.5MB（留一些余量）
 * @param maxDimension - 最大边长，默认 4096
 * @param onProgress - 压缩进度回调
 * @returns 压缩后的纯 base64 字符串（不含 data:xxx;base64, 前缀）
 */
export async function compressImageForSuperRes(
    imageSource: string,
    maxSizeBytes: number = 4.5 * 1024 * 1024, // 4.5MB，留余量
    maxDimension: number = 4096,
    onProgress?: (msg: string) => void
): Promise<string> {
    const log = (msg: string) => {
        console.log(`[压缩] ${msg}`);
        onProgress?.(msg);
    };

    // 【多节点素材优化】大图或高内存时走 processLargeData（Rust 或 Canvas 压缩）
    try {
        const base64 = await getBase64FromImageSource(imageSource);
        const estimatedBytes = Math.ceil(base64.length * 3 / 4);
        const status = await getMemoryStatus();
        const useRust = estimatedBytes >= RUST_IMAGE_SIZE_THRESHOLD || status.shouldUseRust;
        if (useRust) {
            log('使用 Rust 后端压缩');
            const result = await processLargeData(
                'process_image',
                base64,
                { maxDimension, maxSize: maxSizeBytes, quality: 0.9 },
                true // forceRust：5MB+ 时优先尝试 Rust，失败则降级到 Canvas 压缩
            );
            const resultBytes = Math.ceil(result.length * 3 / 4);
            if (resultBytes <= maxSizeBytes) {
                log('压缩完成');
                return result;
            }
            log(`processLargeData 返回 ${(resultBytes / 1024 / 1024).toFixed(2)}MB，超限，降级 Canvas 重压`);
        }
    } catch (e) {
        console.warn('[compressImageForSuperRes] 处理失败，降级为 Canvas:', e);
    }

    // 1. 加载图片到 Image 对象
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.crossOrigin = 'anonymous';
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('图片加载失败'));
        image.src = imageSource;
    });

    let { naturalWidth: w, naturalHeight: h } = img;
    log(`原始尺寸: ${w}x${h}`);

    // 2. 如果尺寸超过限制，按比例缩小
    if (w > maxDimension || h > maxDimension) {
        const scale = Math.min(maxDimension / w, maxDimension / h);
        w = Math.floor(w * scale);
        h = Math.floor(h * scale);
        log(`尺寸超限，缩放至: ${w}x${h}`);
    }

    // 3. 创建 Canvas 绘制图片
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法创建 Canvas 上下文');
    ctx.drawImage(img, 0, 0, w, h);

    // 4. 逐步降低质量直到满足大小要求
    let quality = 0.95;
    const minQuality = 0.3;
    let base64: string;

    while (quality >= minQuality) {
        const dataUrl = await canvasToDataUrlAsync(canvas, 'image/jpeg', quality);
        base64 = dataUrl.split(',')[1] || dataUrl;
        
        // Base64 转换为字节大小：base64 长度 * 3 / 4
        const estimatedBytes = Math.ceil(base64.length * 3 / 4);
        log(`质量 ${(quality * 100).toFixed(0)}%: 约 ${(estimatedBytes / 1024 / 1024).toFixed(2)}MB`);

        if (estimatedBytes <= maxSizeBytes) {
            log(`压缩完成，最终大小约 ${(estimatedBytes / 1024 / 1024).toFixed(2)}MB`);
            return base64;
        }

        quality -= 0.1;
    }

    // 5. 如果最低质量仍然超限，进一步缩小尺寸
    log('质量压缩不足，尝试缩小尺寸...');
    let scaleRatio = 0.8;
    
    while (scaleRatio >= 0.3) {
        const newW = Math.floor(w * scaleRatio);
        const newH = Math.floor(h * scaleRatio);
        
        canvas.width = newW;
        canvas.height = newH;
        ctx.drawImage(img, 0, 0, newW, newH);
        
        const dataUrl = await canvasToDataUrlAsync(canvas, 'image/jpeg', minQuality);
        base64 = dataUrl.split(',')[1] || dataUrl;
        
        const estimatedBytes = Math.ceil(base64.length * 3 / 4);
        log(`尺寸 ${newW}x${newH}, 质量 ${(minQuality * 100).toFixed(0)}%: 约 ${(estimatedBytes / 1024 / 1024).toFixed(2)}MB`);

        if (estimatedBytes <= maxSizeBytes) {
            log(`压缩完成，最终尺寸 ${newW}x${newH}，大小约 ${(estimatedBytes / 1024 / 1024).toFixed(2)}MB`);
            return base64;
        }

        scaleRatio -= 0.1;
    }

    // 如果仍然无法满足，返回最后的结果并警告
    log('警告：无法将图片压缩到目标大小，使用最小尺寸');
    const dataUrl = await canvasToDataUrlAsync(canvas, 'image/jpeg', minQuality);
    return dataUrl.split(',')[1] || dataUrl;
}

/** 在此范围内且尺寸合适时跳过压缩，直接发送原图（避免压到几百 KB） */
const SKIP_COMPRESS_MIN_BYTES = 100 * 1024;  // 100KB
const SKIP_COMPRESS_MAX_BYTES = 10 * 1024 * 1024;  // 10MB

/** B64 发送副本：对齐 DX OS 默认 1K / 2MB。原图不改。 */
export const BASE64_SEND_MAX_EDGE = 1024;
export const BASE64_SEND_MAX_BYTES = 2 * 1024 * 1024;
const BASE64_SEND_QUALITIES = [0.88, 0.78, 0.68, 0.58, 0.48, 0.38, 0.28];
const BASE64_SEND_FALLBACK_EDGES = [2048, 1792, 1536, 1280, 1024, 768, 512, 384];

/** 先用所选长边，其后只保留更小的档，避免压完再放大。 */
export function base64SendCandidateEdges(sourceLongEdge: number, maxEdge = BASE64_SEND_MAX_EDGE): number[] {
    const first = sourceLongEdge > 0 ? Math.min(sourceLongEdge, maxEdge) : maxEdge;
    const cap = sourceLongEdge > 0 ? Math.min(sourceLongEdge, first) : first;
    const edges = [first, ...BASE64_SEND_FALLBACK_EDGES].filter(
        (value, index, all) => value > 0 && value <= cap && all.indexOf(value) === index,
    );
    return edges.length ? edges : [maxEdge, 1024, 768, 512, 384];
}

function yieldToMainThread(): Promise<void> {
    return new Promise((resolve) => {
        setTimeout(resolve, 0);
    });
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
    return new Promise((resolve, reject) => {
        canvas.toBlob((blob) => {
            if (!blob) reject(new Error('Canvas 编码失败'));
            else resolve(blob);
        }, 'image/jpeg', quality);
    });
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            const url = String(reader.result || '');
            resolve(url);
        };
        reader.onerror = () => reject(reader.error || new Error('Canvas 编码读取失败'));
        reader.readAsDataURL(blob);
    });
}

type DrawableImage = {
    width: number;
    height: number;
    draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
    close: () => void;
};

/** 解码后可 close，避免 B64 试压时把整张位图留在 JS 堆里。 */
async function openDrawableImage(imageSource: string): Promise<DrawableImage> {
    if (typeof createImageBitmap === 'function') {
        try {
            const blob = await fetch(imageSource).then((response) => response.blob());
            const bitmap = await createImageBitmap(blob);
            return {
                width: bitmap.width,
                height: bitmap.height,
                draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
                close: () => bitmap.close(),
            };
        } catch {
            /* 退回 Image，仍在结束时丢掉 src */
        }
    }
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.crossOrigin = 'anonymous';
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('图片加载失败'));
        image.src = imageSource;
    });
    return {
        width: img.naturalWidth || 0,
        height: img.naturalHeight || 0,
        draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
        close: () => {
            img.src = '';
        },
    };
}

/**
 * B64 发送用压缩。先锁最长边，再降 JPEG 质量，仍超体积才降分辨率。
 * 试压只保留一个 Blob，合格后才转成一次 data URL。已同时满足长边和体积时返回 null。
 */
export async function compressImageForBase64Send(
    imageSource: string,
    sourceBytes: number,
    maxBytes = BASE64_SEND_MAX_BYTES,
    maxEdge = BASE64_SEND_MAX_EDGE,
): Promise<string | null> {
    const drawable = await openDrawableImage(imageSource);
    const canvas = document.createElement('canvas');
    try {
        const sourceW = drawable.width || 0;
        const sourceH = drawable.height || 0;
        const sourceLongEdge = Math.max(sourceW, sourceH);
        if (sourceBytes > 0 && sourceBytes <= maxBytes && sourceLongEdge > 0 && sourceLongEdge <= maxEdge) {
            return null;
        }
        if (!sourceW || !sourceH) throw new Error('无法读取图片尺寸');

        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('无法创建 Canvas 上下文');

        let bestBlob: Blob | null = null;
        for (const edge of base64SendCandidateEdges(sourceLongEdge, maxEdge)) {
            await yieldToMainThread();
            const scale = Math.min(edge / sourceW, edge / sourceH, 1);
            const tw = Math.max(1, Math.round(sourceW * scale));
            const th = Math.max(1, Math.round(sourceH * scale));
            canvas.width = tw;
            canvas.height = th;
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, tw, th);
            drawable.draw(ctx, tw, th);
            for (const quality of BASE64_SEND_QUALITIES) {
                const jpeg = await canvasToJpegBlob(canvas, quality);
                if (jpeg.size <= maxBytes) {
                    console.log(
                        `[compressImageForBase64Send] ${tw}x${th}, 质量${Math.round(quality * 100)}%, 约${(jpeg.size / 1024 / 1024).toFixed(2)}MB`,
                    );
                    return readBlobAsDataUrl(jpeg);
                }
                if (!bestBlob || jpeg.size < bestBlob.size) bestBlob = jpeg;
            }
        }
        if (bestBlob && bestBlob.size <= maxBytes) return readBlobAsDataUrl(bestBlob);
        throw new Error(`压缩后仍有 ${((bestBlob?.size || sourceBytes) / 1024 / 1024).toFixed(2)} MB`);
    } finally {
        drawable.close();
        canvas.width = 0;
        canvas.height = 0;
    }
}

/**
 * 【Agent节点专用】压缩图片用于 Chat Completions API 发送
 * 在不严重损失清晰度的前提下，将图片控制在目标大小附近（默认约 10MB 以内）
 * 
 * 优化策略：
 * 1. ≤10MB 且边长在 maxDimension 内：按原图发送，不 Canvas 重编码
 * 2. 将图片最长边限制在 maxDimension（默认 8192，与「原图发送」优先一致）
 * 3. JPEG 从高到低试质量，取不超过硬上限的最高画质（见 largeDataProcessor）
 * 4. 若需缩小尺寸，保证最短边不低于 minDimension（可灵等 API 要求 ≥300px）
 * 
 * @param imageSource - 图片来源（data URL、blob URL 或 http URL）
 * @param targetSizeBytes - 软目标（字节），默认 9MB（保留兼容，Rust 路径以 maxSizeBytes 为硬上限）
 * @param maxSizeBytes - 单张图片最大字节数（硬上限），默认 10MB
 * @param maxDimension - 最长边像素数，默认 8192
 * @param minDimension - 最短边最低像素数（如可灵要求 300），默认 0 表示不限制
 * @returns 压缩后的完整 data URL（含 data:image/jpeg;base64, 前缀）
 */
export async function compressImageForAPI(
    imageSource: string,
    targetSizeBytes: number = 9 * 1024 * 1024,
    maxSizeBytes: number = 10 * 1024 * 1024,
    maxDimension: number = 8192,
    minDimension: number = 0
): Promise<string> {
    // 如果已经是 data URL，检查是否可跳过压缩
    if (imageSource.startsWith('data:')) {
        const base64Part = imageSource.split(',')[1] || '';
        const estimatedBytes = Math.ceil(base64Part.length * 3 / 4);
        try {
            const dims = await getImageDimensions(imageSource);
            const dimsOk = dims.w <= maxDimension && dims.h <= maxDimension;
            const minDimsOk = minDimension <= 0 || (dims.w >= minDimension && dims.h >= minDimension);
            // <= maxSizeBytes 且尺寸允许：不做 Canvas 重编码，按原图直发（避免压成几百 KB）
            console.log(
                `[compressImageForAPI] skipCheck: estimatedBytes=${(estimatedBytes / 1024 / 1024).toFixed(
                    2
                )}MB, maxSizeBytes=${(maxSizeBytes / 1024 / 1024).toFixed(2)}MB, dims=${dims.w}x${dims.h}, ` +
                    `dimsOk=${dimsOk}, minDimsOk=${minDimsOk}`
            );
            if (estimatedBytes > 0 && estimatedBytes <= maxSizeBytes && minDimsOk) {
                console.log(
                    `[compressImageForAPI] 图片已满足直发条件（约${(estimatedBytes / 1024 / 1024).toFixed(
                        2
                    )}MB, ${dims.w}x${dims.h}）跳过压缩`
                );
                return imageSource;
            }
        } catch {
            // 获取尺寸失败，继续压缩流程
            // 兜底：如果只要字节数满足且没有最小尺寸约束，就先直发，避免不必要的重编码
            if (estimatedBytes > 0 && estimatedBytes <= maxSizeBytes && minDimension <= 0) {
                console.log(
                    `[compressImageForAPI] 获取尺寸失败但字节满足约${(estimatedBytes / 1024 / 1024).toFixed(
                        2
                    )}MB，按原图直发`
                );
                return imageSource;
            }
        }
    }

    // 【多节点素材优化】大图或高内存时走 Rust 后端，避免撑爆 JS 堆
    try {
        const base64 = await getBase64FromImageSource(imageSource);
        const estimatedBytes = Math.ceil(base64.length * 3 / 4);
        const status = await getMemoryStatus();
        const useRust = estimatedBytes >= RUST_IMAGE_SIZE_THRESHOLD || status.shouldUseRust;
        if (useRust) {
            const result = await processLargeData('process_image', base64, {
                maxDimension,
                maxSize: maxSizeBytes,
                quality: 0.98,
            });
            console.log(`[compressImageForAPI] Rust 后端处理完成`);
            return `data:image/jpeg;base64,${result}`;
        }
    } catch (e) {
        console.warn('[compressImageForAPI] Rust 处理失败，降级为 Canvas 压缩:', e);
    }

    // 1. 加载图片
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.crossOrigin = 'anonymous';
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('图片加载失败'));
        // 对于 blob URL，直接设置 src
        image.src = imageSource;
    });

    let { naturalWidth: w, naturalHeight: h } = img;
    console.log(`[compressImageForAPI] 原始尺寸: ${w}x${h}`);

    // 2. 如果尺寸超过限制，按比例缩小；同时保证最短边不低于 minDimension（如可灵要求 ≥300px）
    if (w > maxDimension || h > maxDimension) {
        const scale = Math.min(maxDimension / w, maxDimension / h);
        let newW = Math.floor(w * scale);
        let newH = Math.floor(h * scale);
        if (minDimension > 0) {
            const minSide = Math.min(newW, newH);
            if (minSide < minDimension) {
                const upScale = minDimension / minSide;
                newW = Math.min(Math.ceil(newW * upScale), w);
                newH = Math.min(Math.ceil(newH * upScale), h);
            }
        }
        w = newW;
        h = newH;
        console.log(`[compressImageForAPI] 缩放至: ${w}x${h}`);
    }

    // 3. 创建 Canvas 绘制
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法创建 Canvas 上下文');
    ctx.drawImage(img, 0, 0, w, h);

    // 4. 从高到低试 JPEG 质量：取「≤ maxSizeBytes」的最高画质（与 LargeDataProcessor 一致）
    const minQ = 0.35;
    for (let quality = 0.98; quality >= minQ; quality -= 0.02) {
        const dataUrl = await canvasToDataUrlAsync(canvas, 'image/jpeg', quality);
        const base64Part = dataUrl.split(',')[1] || '';
        const estimatedBytes = Math.ceil(base64Part.length * 3 / 4);
        if (estimatedBytes <= maxSizeBytes) {
            console.log(
                `[compressImageForAPI] 完成: 质量${(quality * 100).toFixed(0)}%, 约${(estimatedBytes / 1024 / 1024).toFixed(2)}MB, ${w}x${h}`
            );
            return dataUrl;
        }
    }

    // 5. 仍过大则缩小尺寸后再试
    const natW = img.naturalWidth;
    const natH = img.naturalHeight;
    let scaleRatio = 0.85;
    while (scaleRatio >= 0.3) {
        let tw = Math.max(1, Math.floor(natW * scaleRatio));
        let th = Math.max(1, Math.floor(natH * scaleRatio));
        if (tw > maxDimension || th > maxDimension) {
            const cap = Math.min(maxDimension / tw, maxDimension / th);
            tw = Math.max(1, Math.floor(tw * cap));
            th = Math.max(1, Math.floor(th * cap));
        }
        if (minDimension > 0 && (Math.min(tw, th) < minDimension)) {
            break;
        }
        canvas.width = tw;
        canvas.height = th;
        ctx.drawImage(img, 0, 0, tw, th);
        for (let quality = 0.98; quality >= minQ; quality -= 0.02) {
            const dataUrl = await canvasToDataUrlAsync(canvas, 'image/jpeg', quality);
            const base64Part = dataUrl.split(',')[1] || '';
            const estimatedBytes = Math.ceil(base64Part.length * 3 / 4);
            if (estimatedBytes <= maxSizeBytes) {
                console.log(
                    `[compressImageForAPI] 完成（缩放）: ${tw}x${th}, 质量${(quality * 100).toFixed(0)}%, 约${(estimatedBytes / 1024 / 1024).toFixed(2)}MB`
                );
                return dataUrl;
            }
        }
        scaleRatio -= 0.1;
    }

    canvas.width = Math.max(1, w);
    canvas.height = Math.max(1, h);
    ctx.drawImage(img, 0, 0, w, h);
    const finalDataUrl = await canvasToDataUrlAsync(canvas, 'image/jpeg', minQ);
    const finalBytes = Math.ceil((finalDataUrl.split(',')[1] || '').length * (3 / 4));
    console.log(`[compressImageForAPI] 兜底: ${w}x${h}, 约${(finalBytes / 1024 / 1024).toFixed(2)}MB`);
    return finalDataUrl;
}

/** 可灵 API 图片限制：解码后 ≤10MB，宽高不低于 300px。≤4.5MB 不缩放，按原尺寸发送
 *
 * 但你当前遇到的偶发 `Failed to fetch` 更像“代理层/请求体体积过大被重置”。
 * 因此在不明显损失画质的前提下，将上限收紧到 8MB，让请求体更稳。
 */
const KLING_IMAGE_MAX_BYTES = 8 * 1024 * 1024;
const KLING_IMAGE_TARGET_BYTES = 5 * 1024 * 1024; // 目标 5MB（尽量不糊，但留足裕量）
const KLING_IMAGE_COMPRESS_THRESHOLD_BYTES = 4.5 * 1024 * 1024; // 超过 4.5MB 才压缩
const KLING_IMAGE_MIN_DIMENSION = 300;
/** 可灵最大边长：优先保留原尺寸，仅做质量压缩，避免过度缩放导致糊 */
const KLING_IMAGE_MAX_DIMENSION = 1920;

/**
 * 可灵图生视频/首尾帧图片压缩：保证解码后 ≤8MB、宽高 ≥300px。
 * 策略：≤4.5MB 不压缩；>4.5MB 时保留原尺寸（最长边≤1920），仅做质量压缩，少压缩画质。
 */
export async function compressImageForKling(imageSource: string): Promise<string> {
    const dims = await getImageDimensions(imageSource);
    const { w, h } = dims;
    if (w < KLING_IMAGE_MIN_DIMENSION || h < KLING_IMAGE_MIN_DIMENSION) {
        console.warn(`[compressImageForKling] 图片尺寸 ${w}x${h} 低于可灵要求 300px，不压缩`);
        return imageSource;
    }
    const base64Part = imageSource.startsWith('data:') ? imageSource.split(',')[1] || '' : '';
    const estimatedBytes = base64Part ? Math.ceil(base64Part.length * 3 / 4) : 0;
    // ≤4.5MB 不压缩、不缩放，按原尺寸发送
    if (estimatedBytes > 0 && estimatedBytes <= KLING_IMAGE_COMPRESS_THRESHOLD_BYTES) {
        console.log(`[compressImageForKling] 图片未超过4.5MB (${(estimatedBytes / 1024).toFixed(0)}KB)，按原尺寸 ${w}x${h} 发送`);
        return imageSource;
    }
    // 使用 1920 作为最大边长，保留清晰度；仅质量压缩达到 10MB 内，不 aggressively 缩放到 450px
    const dataUrl = await compressImageForAPI(
        imageSource,
        KLING_IMAGE_TARGET_BYTES,
        KLING_IMAGE_MAX_BYTES,
        KLING_IMAGE_MAX_DIMENSION,  // 1920，避免 1536x1024 被缩到 450x300
        KLING_IMAGE_MIN_DIMENSION   // 可灵要求宽高 ≥300px
    );
    const outBase64 = dataUrl.split(',')[1] || '';
    const outDecoded = Math.ceil(outBase64.length * 3 / 4);
    if (outDecoded > KLING_IMAGE_MAX_BYTES) {
        console.warn(`[compressImageForKling] 压缩后仍约 ${(outDecoded / 1024 / 1024).toFixed(1)}MB，已尽量缩小`);
    }
    return dataUrl;
}

/** Vidu API 图片限制：POST body ≤20MB，图片 ≤50MB，比例 1:4~4:1，格式 png/jpeg/jpg/webp */
const VIDU_IMAGE_MAX_RAW_BYTES = 11 * 1024 * 1024;    // ~11MB 解码 ≈ 15MB base64
const VIDU_IMAGE_TARGET_BYTES = 8 * 1024 * 1024;      // 目标 ~8MB 解码
const VIDU_ASPECT_MIN = 0.25;  // 1:4
const VIDU_ASPECT_MAX = 4;     // 4:1

function inferImageMimeFromUrlHint(url: string): string {
    const u = url.toLowerCase();
    if (u.includes('.png')) return 'image/png';
    if (u.includes('.webp')) return 'image/webp';
    if (u.includes('.gif')) return 'image/gif';
    return 'image/jpeg';
}

/**
 * 将图片来源转为可在 Canvas 中安全绘制的 URL。
 * 全局 OSS 等无 CORS 头的 https 直链经 downloadWithFallback / dev image-proxy 拉取。
 */
async function resolveImageSourceForCanvasLoad(
    imageSource: string,
): Promise<{ src: string; revoke: boolean }> {
    if (!imageSource || imageSource.startsWith('data:') || imageSource.startsWith('blob:')) {
        return { src: imageSource, revoke: false };
    }
    if (imageSource.startsWith('http://') || imageSource.startsWith('https://')) {
        const { downloadWithFallback } = await import('./tauriDownloader');
        const blob = await downloadWithFallback(imageSource, 120000);
        const mime =
            blob.type && blob.type.startsWith('image/')
                ? blob.type
                : inferImageMimeFromUrlHint(imageSource);
        const typedBlob =
            blob.type === mime ? blob : new Blob([await blob.arrayBuffer()], { type: mime });
        return { src: URL.createObjectURL(typedBlob), revoke: true };
    }
    return { src: imageSource, revoke: false };
}

async function loadImageForCanvas(
    imageSource: string,
    errorMessage = '图片加载失败',
): Promise<HTMLImageElement> {
    const { src, revoke } = await resolveImageSourceForCanvasLoad(imageSource);
    try {
        return await new Promise<HTMLImageElement>((resolve, reject) => {
            const image = new Image();
            image.crossOrigin = 'anonymous';
            image.onload = () => resolve(image);
            image.onerror = () => reject(new Error(errorMessage));
            image.src = src;
        });
    } finally {
        if (revoke) URL.revokeObjectURL(src);
    }
}

/**
 * Vidu 图片压缩：符合 API 规范（POST body≤20MB、比例 1:4~4:1、格式 png/jpeg/jpg/webp）
 * @param imageSource - 完整 data URL 或可加载的 URL
 * @returns 压缩后的 data URL（data:image/jpeg;base64,xxx）
 */
export async function compressImageForVidu(imageSource: string): Promise<string> {
    const img = await loadImageForCanvas(imageSource, 'Vidu 图片加载失败');

    let w = img.naturalWidth;
    let h = img.naturalHeight;
    const ratio = w / h;

    // 比例裁剪：必须在 1:4 ~ 4:1 之间
    let sx = 0, sy = 0, sw = w, sh = h;
    if (ratio > VIDU_ASPECT_MAX) {
        sw = Math.round(h * VIDU_ASPECT_MAX);
        sx = Math.round((w - sw) / 2);
    } else if (ratio < VIDU_ASPECT_MIN) {
        sh = Math.round(w / VIDU_ASPECT_MIN);
        sy = Math.round((h - sh) / 2);
    }

    const canvas = document.createElement('canvas');
    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext('2d');
    if (!ctx) return imageSource;
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);

    let dataUrl = await canvasToDataUrlAsync(canvas, 'image/jpeg', 0.9);
    let base64Part = dataUrl.split(',')[1] || '';
    let estimatedBytes = Math.ceil(base64Part.length * 3 / 4);

    if (estimatedBytes <= VIDU_IMAGE_MAX_RAW_BYTES) {
        if (ratio > VIDU_ASPECT_MAX || ratio < VIDU_ASPECT_MIN) {
            console.log(`[Vidu] 比例裁剪完成: ${w}x${h} → ${sw}x${sh}`);
        }
        return dataUrl;
    }

    // 超出大小则使用 compressImageForAPI 压缩
    const resized = await compressImageForAPI(
        dataUrl,
        VIDU_IMAGE_TARGET_BYTES,
        VIDU_IMAGE_MAX_RAW_BYTES,
        Math.max(sw, sh)
    );
    console.log(`[Vidu] 压缩完成: ${(Math.ceil((resized.split(',')[1]?.length || 0) * 3 / 4) / 1024 / 1024).toFixed(2)} MB`);
    return resized;
}

/**
 * 估算 JSON payload 大小（字节数）
 * 用于在发送前检查请求体是否过大
 */
export function estimatePayloadSize(payload: unknown): number {
    try {
        const jsonStr = JSON.stringify(payload);
        // UTF-8 编码中，中文字符占3字节，英文占1字节，取平均估算
        return new Blob([jsonStr]).size;
    } catch {
        return 0;
    }
}

/**
 * 智能截断提示词，在不破坏语义的前提下缩减长度
 * 
 * @param text - 原始文本
 * @param maxLength - 最大字符数
 * @param preserveStart - 保留开头多少字符（核心指令通常在开头）
 * @param preserveEnd - 保留结尾多少字符
 * @returns 截断后的文本
 */
export function truncatePrompt(
    text: string,
    maxLength: number = 30000,
    preserveStart: number = 20000,
    preserveEnd: number = 5000
): { text: string; wasTruncated: boolean } {
    if (text.length <= maxLength) {
        return { text, wasTruncated: false };
    }

    const truncated = text.slice(0, preserveStart) +
        `\n\n...[内容过长，已省略中间 ${text.length - preserveStart - preserveEnd} 个字符]...\n\n` +
        text.slice(-preserveEnd);

    console.log(`[truncatePrompt] 文本从 ${text.length} 截断至 ${truncated.length} 字符`);
    return { text: truncated, wasTruncated: true };
}

/**
 * 带重试机制的 fetch 封装
 * 支持自动降级（减少图片质量/数量）
 * 
 * @param url - 请求 URL
 * @param options - fetch 配置
 * @param retryOptions - 重试选项
 * @returns Response
 */
export async function fetchWithRetry(
    url: string,
    options: RequestInit,
    retryOptions: {
        maxRetries?: number;
        retryDelayMs?: number;
        onRetry?: (attempt: number, error: Error) => void;
    } = {}
): Promise<Response> {
    const { maxRetries = 2, retryDelayMs = 2000, onRetry } = retryOptions;

    let lastError: Error | null = null;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
        try {
            const response = await fetch(url, options);
            return response;
        } catch (error) {
            lastError = error instanceof Error ? error : new Error(String(error));
            console.warn(`[fetchWithRetry] 第 ${attempt + 1} 次请求失败:`, lastError.message);

            if (attempt < maxRetries) {
                onRetry?.(attempt + 1, lastError);
                // 指数退避
                const delay = retryDelayMs * Math.pow(2, attempt);
                console.log(`[fetchWithRetry] ${delay}ms 后重试...`);
                await new Promise(resolve => setTimeout(resolve, delay));
            }
        }
    }

    throw lastError || new Error('请求失败');
}

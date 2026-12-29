/**
 * 画布上传节点：文件名、类型判定、本地校验与 accept。
 * 格式沿用本画布已支持的图片 / 视频 / 音频，不引入 3D。
 */
import { showAppToast } from './appToastBridge';

export type UploadMediaType = 'image' | 'video' | 'audio';

export const VIDEO_UPLOAD_EXTS = ['mp4', 'webm', 'ogg', 'mov', 'avi', 'mkv', 'flv', 'm4v'] as const;
export const AUDIO_UPLOAD_EXTS = ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'opus'] as const;
export const IMAGE_UPLOAD_EXTS = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg', 'avif'] as const;

export const UPLOAD_SIZE_LIMIT_BYTES = {
    image: 30 * 1024 * 1024,
    video: 500 * 1024 * 1024,
    audio: 50 * 1024 * 1024,
} as const;

export const UPLOAD_SIZE_LIMIT_LABELS = {
    image: '30MB',
    video: '500MB',
    audio: '50MB',
} as const;

export type CanvasUploadValidation =
    | { valid: true; mediaType: UploadMediaType }
    | { valid: false; mediaType: UploadMediaType | null; error: string };

/**
 * 从文件名提取节点名称（去除扩展名）
 */
export function extractNodeNameFromFileName(fileName: string): string {
    const nameWithoutExt = fileName.replace(/\.[^/.]+$/, '');
    return nameWithoutExt || '未命名文件';
}

export function detectUploadFileMediaTypeOrNull(file: File): UploadMediaType | null {
    const mime = (file.type || '').toLowerCase();
    if (mime.startsWith('video/')) return 'video';
    if (mime.startsWith('audio/')) return 'audio';
    if (mime.startsWith('image/')) return 'image';
    const ext = file.name.toLowerCase().split('.').pop() || '';
    if ((VIDEO_UPLOAD_EXTS as readonly string[]).includes(ext)) return 'video';
    if ((AUDIO_UPLOAD_EXTS as readonly string[]).includes(ext)) return 'audio';
    if ((IMAGE_UPLOAD_EXTS as readonly string[]).includes(ext)) return 'image';
    return null;
}

/**
 * 上传/拖入媒体类型判定：MIME 优先，空 MIME（Windows/WebView2 常见）时回退扩展名。
 * 无法识别时保持 image，避免旧调用方把未知文件当视频处理。
 */
export function detectUploadFileMediaType(file: File): UploadMediaType {
    return detectUploadFileMediaTypeOrNull(file) ?? 'image';
}

function formatUnsupportedUploadError(file: File, allowedTypes: readonly UploadMediaType[]): string {
    if (allowedTypes.length === 1 && allowedTypes[0] === 'audio') {
        return `不支持的文件格式。支持的音频格式：${AUDIO_UPLOAD_EXTS.map((ext) => `.${ext}`).join(', ')}`;
    }
    if (allowedTypes.length === 1 && allowedTypes[0] === 'image') {
        return `文件 ${file.name} 不是图片格式`;
    }
    return `不支持的文件类型：${file.name}`;
}

/** 类型 → 大小 → 空文件，全部本地完成，不发起网络请求。 */
export function validateCanvasUploadFile(
    file: File,
    allowedTypes: readonly UploadMediaType[] = ['image', 'video', 'audio'],
): CanvasUploadValidation {
    const mediaType = detectUploadFileMediaTypeOrNull(file);
    if (!mediaType || !allowedTypes.includes(mediaType)) {
        return { valid: false, mediaType, error: formatUnsupportedUploadError(file, allowedTypes) };
    }
    if (file.size > UPLOAD_SIZE_LIMIT_BYTES[mediaType]) {
        return {
            valid: false,
            mediaType,
            error: `文件 ${file.name} 大小超过 ${UPLOAD_SIZE_LIMIT_LABELS[mediaType]} 限制`,
        };
    }
    if (file.size === 0) {
        return { valid: false, mediaType, error: `文件 ${file.name} 内容为空` };
    }
    return { valid: true, mediaType };
}

export function canvasUploadAccept(types: readonly UploadMediaType[]): string {
    const unique = Array.from(new Set(types));
    const parts: string[] = [];
    if (unique.includes('image')) {
        parts.push('image/*', ...IMAGE_UPLOAD_EXTS.map((ext) => `.${ext}`));
    }
    if (unique.includes('video')) {
        parts.push('video/*', ...VIDEO_UPLOAD_EXTS.map((ext) => `.${ext}`));
    }
    if (unique.includes('audio')) {
        parts.push('audio/*', ...AUDIO_UPLOAD_EXTS.map((ext) => `.${ext}`));
    }
    return parts.join(',');
}

/** true = 已拦截并提示，调用方不要再读文件或开上传。 */
export function notifyInvalidCanvasUpload(
    file: File,
    allowedTypes?: readonly UploadMediaType[],
): boolean {
    const result = validateCanvasUploadFile(file, allowedTypes);
    if (result.valid) return false;
    showAppToast('warning', result.error);
    return true;
}

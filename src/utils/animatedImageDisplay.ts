/**
 * 上传节点 GIF / 动态 WebP：画布预览链会 canvas 抽首帧，必须改绑原文件才能动。
 */

export const ANIMATED_IMAGE_SETTING_KEY = 'animatedImage';

function hintText(value: unknown): string {
    return String(value || '').trim();
}

export function looksLikeGifHint(value: unknown): boolean {
    const t = hintText(value);
    if (!t) return false;
    return (
        /data:image\/gif/i.test(t) ||
        /(?:^|[/\\?&=])[^/\\?&=]+\.gif(?:$|[?#&])/i.test(t) ||
        /\.gif(?:$|[?#])/i.test(t) ||
        t.toLowerCase() === 'image/gif'
    );
}

export function looksLikeWebpHint(value: unknown): boolean {
    const t = hintText(value);
    if (!t) return false;
    return (
        /data:image\/webp/i.test(t) ||
        /(?:^|[/\\?&=])[^/\\?&=]+\.webp(?:$|[?#&])/i.test(t) ||
        /\.webp(?:$|[?#])/i.test(t) ||
        t.toLowerCase() === 'image/webp'
    );
}

/** VP8X 动画标志在 chunk 头之后第 1 个 payload 字节（bit 1）。 */
export function isAnimatedWebpBytes(bytes: Uint8Array): boolean {
    if (bytes.length < 21) return false;
    if (
        bytes[0] !== 0x52 ||
        bytes[1] !== 0x49 ||
        bytes[2] !== 0x46 ||
        bytes[3] !== 0x46 ||
        bytes[8] !== 0x57 ||
        bytes[9] !== 0x45 ||
        bytes[10] !== 0x42 ||
        bytes[11] !== 0x50
    ) {
        return false;
    }
    if (
        bytes[12] === 0x56 &&
        bytes[13] === 0x50 &&
        bytes[14] === 0x38 &&
        bytes[15] === 0x58
    ) {
        return (bytes[20] & 0x02) !== 0;
    }
    const text = new TextDecoder('latin1').decode(bytes.subarray(12, Math.min(bytes.length, 96)));
    return text.includes('ANIM');
}

export function looksLikeGifFile(file: { name?: string; type?: string }): boolean {
    return looksLikeGifHint(file.type) || looksLikeGifHint(file.name);
}

export function looksLikeWebpFile(file: { name?: string; type?: string }): boolean {
    return looksLikeWebpHint(file.type) || looksLikeWebpHint(file.name);
}

export async function detectAnimatedImageBlob(
    blob: Blob,
    fileName?: string,
): Promise<boolean> {
    if (looksLikeGifFile({ name: fileName, type: blob.type })) return true;
    if (!looksLikeWebpFile({ name: fileName, type: blob.type })) return false;
    try {
        const header = new Uint8Array(await blob.slice(0, 96).arrayBuffer());
        return isAnimatedWebpBytes(header);
    } catch {
        return false;
    }
}

export function shouldPreserveAnimatedImageDisplay(node: {
    content?: unknown;
    nodeName?: string;
    settings?: Record<string, unknown> | null;
}): boolean {
    const settings = (node.settings || {}) as Record<string, unknown>;
    if (settings[ANIMATED_IMAGE_SETTING_KEY] === true) return true;
    if (settings.source === 'video_to_gif') return true;
    // GPT Image 2.6 GIF / SVG 结果：缩略图会抽成静态首帧或栅格化，必须绑原文件
    const gpt26Format = String(settings.gptImage26OutputFormat || '').toLowerCase();
    if (gpt26Format === 'gif' || gpt26Format === 'svg') return true;

    const hints = [
        node.nodeName,
        node.content,
        settings._ossRemoteUrl,
        settings._materialLibraryPath,
        settings._localFilePath,
        settings._blobUrl,
        settings.videoToGifConfig && typeof settings.videoToGifConfig === 'object'
            ? (settings.videoToGifConfig as { format?: unknown }).format
            : '',
    ];
    if (hints.some((h) => looksLikeGifHint(h))) return true;
    if (settings.source === 'video_to_gif' && hints.some((h) => looksLikeWebpHint(h))) {
        return true;
    }
    return false;
}

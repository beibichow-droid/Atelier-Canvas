export type ImageFormat = 'png' | 'jpeg' | 'webp';
export type ImageProcessResult = { url: string; width: number; height: number; bytes: number; format: ImageFormat; quality: number };
export type ImageProcessRequest = {
    name: string;
    loadSource: () => Promise<string>;
    position: { x: number; y: number };
};
export type ImageProcessOptions = { width: number; height: number; format: ImageFormat; quality: number; targetKB?: number };

export function fitImageDimensions(width: number, height: number, maxEdge: number) {
    const scale = Math.min(1, maxEdge / Math.max(width, height));
    return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export function formatImageBytes(bytes: number) {
    return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(2)} MB` : `${(bytes / 1024).toFixed(1)} KB`;
}

// PNG 的浏览器编码器忽略 quality；降低 RGB 色阶来减小文件，保留 alpha。
export function reducePngColors(pixels: Uint8ClampedArray, quality: number) {
    if (quality >= 100) return;
    const levels = Math.max(2, Math.round(2 ** (1 + quality * 6 / 100)));
    const step = 255 / (levels - 1);
    for (let i = 0; i < pixels.length; i += 4) {
        for (let channel = 0; channel < 3; channel++) {
            pixels[i + channel] = Math.round(pixels[i + channel] / step) * step;
        }
    }
}

export async function encodeWithinTarget(encode: (quality: number) => Promise<Blob>, quality: number, targetBytes?: number) {
    const initial = await encode(quality);
    if (targetBytes === undefined || initial.size <= targetBytes) return { blob: initial, quality };
    let low = 1;
    let high = quality - 1;
    const smallest = await encode(1);
    if (smallest.size > targetBytes) {
        throw new Error(`当前尺寸无法压到目标大小（最低质量约 ${formatImageBytes(smallest.size)}），请减小尺寸或提高目标文件大小。`);
    }
    let best = { blob: smallest, quality: 1 };
    // ponytail: 编码体积近似单调，以二分查找最高可用质量；每次都验证实际字节数。
    while (low <= high) {
        const mid = Math.floor((low + high) / 2);
        const blob = await encode(mid);
        if (blob.size <= targetBytes) { best = { blob, quality: mid }; low = mid + 1; }
        else high = mid - 1;
    }
    return best;
}

export async function loadProcessImage(source: string) {
    const { getLoadableImageUrl } = await import('../../utils/helpers');
    const loaded = await getLoadableImageUrl(source);
    let url = '';
    try {
        const response = await fetch(loaded.url);
        if (!response.ok) throw new Error('读取原图失败，请重试');
        const blob = await response.blob();
        url = URL.createObjectURL(blob);
        const image = new Image();
        image.src = url;
        await image.decode();
        return { image, url, bytes: blob.size, dispose: () => URL.revokeObjectURL(url) };
    } catch (error) {
        if (url) URL.revokeObjectURL(url);
        throw error;
    } finally {
        if (loaded.revoke) URL.revokeObjectURL(loaded.url);
    }
}

export async function processImage(image: HTMLImageElement, options: ImageProcessOptions): Promise<ImageProcessResult> {
    const { width, height, format, quality, targetKB } = options;
    if (![width, height, quality].every(Number.isInteger) || width < 1 || height < 1
        || width > image.naturalWidth || height > image.naturalHeight || quality < 1 || quality > 100) {
        throw new Error('请输入有效尺寸和质量，缩图尺寸不能超过原图');
    }
    if (targetKB !== undefined && (!Number.isFinite(targetKB) || targetKB <= 0)) throw new Error('目标文件大小必须大于 0');
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: format === 'png' });
    if (!context) throw new Error('无法创建图片处理画布');
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    if (format === 'jpeg') { context.fillStyle = '#fff'; context.fillRect(0, 0, width, height); }
    context.drawImage(image, 0, 0, width, height);
    const original = format === 'png' ? context.getImageData(0, 0, width, height) : null;
    try {
        const result = await encodeWithinTarget(async value => {
            if (original) {
                const data = new ImageData(new Uint8ClampedArray(original.data), width, height);
                reducePngColors(data.data, value);
                context.putImageData(data, 0, 0);
            }
            return new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => {
                if (!blob || blob.type !== `image/${format}`) reject(new Error('当前环境不支持该输出格式，请选择 PNG 或 JPEG'));
                else resolve(blob);
            }, `image/${format}`, value / 100));
        }, quality, targetKB === undefined ? undefined : targetKB * 1024);
        const url = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(new Error('读取处理结果失败'));
            reader.readAsDataURL(result.blob);
        });
        return { url, width, height, bytes: result.blob.size, format, quality: result.quality };
    } finally {
        canvas.width = canvas.height = 0;
    }
}

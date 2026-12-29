/** Decode off-DOM before publishing; release only URLs owned by this probe. */
export function readImageDimensions(source: string | Blob): Promise<{ width: number; height: number }> {
    return new Promise((resolve, reject) => {
        const owned = typeof source !== 'string';
        const url = owned ? URL.createObjectURL(source) : source;
        const image = new Image();
        const finish = (error?: Error) => {
            clearTimeout(timer); image.onload = null; image.onerror = null;
            const size = { width: image.naturalWidth, height: image.naturalHeight };
            image.removeAttribute('src');
            if (owned) URL.revokeObjectURL(url);
            if (error || !size.width || !size.height) reject(error ?? new Error('无法读取图片尺寸'));
            else resolve(size);
        };
        const timer = setTimeout(() => finish(new Error('读取图片尺寸超时')), 30000);
        image.onload = () => finish();
        image.onerror = () => finish(new Error('无法读取图片尺寸'));
        image.src = url;
    });
}

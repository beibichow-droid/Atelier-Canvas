/**
 * 缩略图生成工具
 * 用于生成固定尺寸的图片缩略图，减少内存占用
 */

// 缩略图配置
export const THUMBNAIL_CONFIG = {
    // 缩略图最大宽度
    MAX_WIDTH: 300,
    // 缩略图最大高度
    MAX_HEIGHT: 300,
    // JPEG质量 (0-1)
    QUALITY: 0.7,
    // 缩略图格式
    FORMAT: 'image/jpeg' as const,
};

/**
 * 生成图片缩略图
 * @param imageUrl 原始图片URL (data URL 或 http URL)
 * @param maxWidth 最大宽度
 * @param maxHeight 最大高度
 * @param quality JPEG质量 (0-1)
 * @returns 缩略图 data URL
 */
export async function generateThumbnail(
    imageUrl: string,
    maxWidth: number = THUMBNAIL_CONFIG.MAX_WIDTH,
    maxHeight: number = THUMBNAIL_CONFIG.MAX_HEIGHT,
    quality: number = THUMBNAIL_CONFIG.QUALITY
): Promise<string> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        
        img.onload = () => {
            try {
                // 计算缩略图尺寸（保持宽高比）
                let width = img.width;
                let height = img.height;
                
                if (width > maxWidth || height > maxHeight) {
                    const ratio = Math.min(maxWidth / width, maxHeight / height);
                    width = Math.floor(width * ratio);
                    height = Math.floor(height * ratio);
                }
                
                // 创建canvas并绘制缩略图
                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                
                const ctx = canvas.getContext('2d');
                if (!ctx) {
                    reject(new Error('Failed to get canvas context'));
                    return;
                }
                
                // 使用高质量缩放算法
                ctx.imageSmoothingEnabled = true;
                ctx.imageSmoothingQuality = 'high';
                
                // 绘制图片
                ctx.drawImage(img, 0, 0, width, height);
                
                // 转换为data URL
                const thumbnailUrl = canvas.toBlob(
                    (blob) => {
                        if (blob) {
                            const reader = new FileReader();
                            reader.onloadend = () => {
                                resolve(reader.result as string);
                            };
                            reader.onerror = reject;
                            reader.readAsDataURL(blob);
                        } else {
                            reject(new Error('Failed to create blob'));
                        }
                    },
                    THUMBNAIL_CONFIG.FORMAT,
                    quality
                );
            } catch (error) {
                reject(error);
            }
        };
        
        img.onerror = () => {
            reject(new Error('Failed to load image'));
        };
        
        // 设置crossOrigin以支持跨域图片
        if (!imageUrl.startsWith('data:')) {
            img.crossOrigin = 'anonymous';
        }
        
        img.src = imageUrl;
    });
}

/**
 * 获取图片元数据
 * @param imageUrl 图片URL
 * @returns 图片元数据
 */
export async function getImageMetadata(imageUrl: string): Promise<{
    width: number;
    height: number;
    aspectRatio: string;
    size?: string;
}> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        
        img.onload = () => {
            const width = img.width;
            const height = img.height;
            const aspectRatio = `${width}:${height}`;
            
            // 尝试获取文件大小（仅对data URL有效）
            let size: string | undefined;
            if (imageUrl.startsWith('data:')) {
                const base64 = imageUrl.split(',')[1];
                if (base64) {
                    const bytes = atob(base64).length;
                    size = formatFileSize(bytes);
                }
            }
            
            resolve({ width, height, aspectRatio, size });
        };
        
        img.onerror = () => {
            reject(new Error('Failed to load image'));
        };
        
        if (!imageUrl.startsWith('data:')) {
            img.crossOrigin = 'anonymous';
        }
        
        img.src = imageUrl;
    });
}

/**
 * 格式化文件大小
 */
function formatFileSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

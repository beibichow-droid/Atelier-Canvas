/**
 * 简化版图片裁切函数
 * 使用 fetch + createImageBitmap 避免 Canvas 污染问题
 * 【缓存修复】优先用 Tauri 后端或直接 fetch 获取原图，避免 wsrv.nl 返回缩略图导致本地缓存全是小图
 */

export interface CroppedImage {
    url: string;
    width: number;
    height: number;
}

/**
 * 裁切 2x2 四宫格图片（专门为 MJ 设计）
 * 策略：优先原图下载 -> Blob -> Canvas 裁切（保证保存到缓存的是原图切片，非缩略图）
 */
export async function simpleSplit2x2(imageUrl: string): Promise<CroppedImage[]> {
    let blobUrl = '';
    try {
        // 2.【关键】优先获取原图：Tauri 下走后端下载，浏览器下先直连再 wsrv.nl 降级
        let blob: Blob;
        if (imageUrl.startsWith('http://') || imageUrl.startsWith('https://')) {
            const useTauri = typeof window !== 'undefined' && '__TAURI__' in window;
            try {
                if (useTauri) {
                    const { downloadWithFallback } = await import('./tauriDownloader');
                    blob = await downloadWithFallback(imageUrl, 60000);
                } else {
                    const response = await fetch(imageUrl, { mode: 'cors', credentials: 'omit' });
                    if (!response.ok) throw new Error(`HTTP ${response.status}`);
                    blob = await response.blob();
                }
            } catch {
                const wsrvUrl = `https://wsrv.nl/?url=${encodeURIComponent(imageUrl)}&output=png&fit=inside&w=99999&h=99999`;
                const response = await fetch(wsrvUrl);
                if (!response.ok) throw new Error(`下载失败: HTTP ${response.status}`);
                blob = await response.blob();
            }
        } else if (imageUrl.startsWith('data:')) {
            const response = await fetch(imageUrl);
            blob = await response.blob();
        } else {
            throw new Error('不支持的图片 URL 格式');
        }

        // 3. 创建本地 Blob URL（浏览器视为同源，不会污染 Canvas）
        blobUrl = URL.createObjectURL(blob);
        
        // 4. 用 Blob URL 创建图片对象
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const i = new Image();
            // 不需要设置 crossOrigin，因为是本地 blob: URL
            i.onload = () => {
                resolve(i);
            };
            i.onerror = (e) => {
                console.error('[simpleSplit2x2] ❌ 图片加载失败:', e);
                reject(new Error('图片加载失败'));
            };
            i.src = blobUrl;
        });
        
        // 5. 执行裁切
        const results = await splitImage(img, 2, 2);
        
        // 6. 清理内存
        URL.revokeObjectURL(blobUrl);
        
        return results;
    } catch (error) {
        // 清理 Blob URL
        if (blobUrl) {
            URL.revokeObjectURL(blobUrl);
        }
        
        console.error('[simpleSplit2x2] ❌ 裁切彻底失败:', error);
        console.error('[simpleSplit2x2] ❌ 错误详情:', error instanceof Error ? error.message : String(error));
        
        // 【关键修改】直接抛出错误，不返回降级方案
        // 让外部调用者决定如何处理（保持显示原图）
        throw error;
    }
}

/**
 * 裁切图片（使用标准 Canvas API）
 */
async function splitImage(img: HTMLImageElement, cols: number, rows: number): Promise<CroppedImage[]> {
    const singleWidth = Math.floor(img.width / cols);
    const singleHeight = Math.floor(img.height / rows);
    
    const results: CroppedImage[] = [];
    
    for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
            const cropX = col * singleWidth;
            const cropY = row * singleHeight;
            const cropW = Math.min(singleWidth, img.width - cropX);
            const cropH = Math.min(singleHeight, img.height - cropY);
            
            try {
                // 创建 Canvas
                const canvas = document.createElement('canvas');
                canvas.width = cropW;
                canvas.height = cropH;
                const ctx = canvas.getContext('2d');
                
                if (!ctx) {
                    throw new Error('无法创建 Canvas 上下文');
                }
                
                // 绘制裁切区域
                ctx.drawImage(img, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
                
                // 导出为 Blob URL
                const blob = await new Promise<Blob>((resolve, reject) => {
                    canvas.toBlob((b) => {
                        if (b) resolve(b);
                        else reject(new Error('toBlob 返回 null'));
                    }, 'image/png', 0.95);
                });
                
                const blobUrl = URL.createObjectURL(blob);
                
                results.push({ url: blobUrl, width: cropW, height: cropH });
            } catch (error) {
                console.error(`[splitImage] ❌ 裁切 [${row},${col}] 失败:`, error);
                throw error;
            }
        }
    }
    
    return results;
}

/**
 * 图片拼接工具函数
 * 将多张图片拼接成一张宫格图
 */

export interface StitchOptions {
  borderWidth?: number;      // 边框宽度（像素）
  maxSize?: number;          // 最大尺寸（像素）
  backgroundColor?: string; // 背景颜色
}

/**
 * 将多张图片拼接成宫格图
 * @param imageUrls 图片URL数组
 * @param layout 布局配置 { rows: 行数, cols: 列数 }
 * @param options 可选配置
 * @returns Base64格式的图片数据URL
 */
export async function stitchImages(
  imageUrls: string[],
  layout: { rows: number; cols: number },
  options: StitchOptions = {}
): Promise<string> {
  const {
    borderWidth = 0,
    maxSize = 2560,
    backgroundColor = '#000000'
  } = options;

  if (imageUrls.length === 0) {
    throw new Error('No images to stitch');
  }

  // 1. 加载所有图片
  const images = await Promise.all(
    imageUrls.map(url => {
      return new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = (err) => {
          console.error('[stitchImages] 图片加载失败:', url, err);
          reject(new Error(`Failed to load image: ${url}`));
        };
        img.src = url;
      });
    })
  );

  // 2. 获取第一张图片的尺寸作为基准（或使用默认尺寸）
  const baseWidth = images[0]?.naturalWidth || 1920;
  const baseHeight = images[0]?.naturalHeight || 1080;

  // 3. 计算总尺寸
  const totalCols = layout.cols;
  const totalRows = layout.rows;
  const totalWidth = baseWidth * totalCols + borderWidth * (totalCols - 1);
  const totalHeight = baseHeight * totalRows + borderWidth * (totalRows - 1);

  // 4. 计算缩放比例（如果需要）
  const scale = totalWidth > maxSize ? maxSize / totalWidth : 1;
  const scaledWidth = Math.floor(baseWidth * scale);
  const scaledHeight = Math.floor(baseHeight * scale);
  const scaledBorder = Math.floor(borderWidth * scale);
  const finalWidth = scaledWidth * totalCols + scaledBorder * (totalCols - 1);
  const finalHeight = scaledHeight * totalRows + scaledBorder * (totalRows - 1);

  // 5. 创建Canvas
  const canvas = document.createElement('canvas');
  canvas.width = finalWidth;
  canvas.height = finalHeight;
  const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
  if (!ctx) {
    throw new Error('Could not get canvas context');
  }

  // 6. 填充背景
  ctx.fillStyle = backgroundColor;
  ctx.fillRect(0, 0, finalWidth, finalHeight);

  // 7. 绘制图片
  images.forEach((img, index) => {
    if (index >= totalRows * totalCols) {
      return; // 超出布局范围的图片不绘制
    }

    const row = Math.floor(index / totalCols);
    const col = index % totalCols;
    const x = col * (scaledWidth + scaledBorder);
    const y = row * (scaledHeight + scaledBorder);

    try {
      ctx.drawImage(img, x, y, scaledWidth, scaledHeight);
    } catch (error) {
      console.error(`[stitchImages] 绘制图片 ${index} 失败:`, error);
    }
  });

  // 8. 转换为Base64
  return canvas.toDataURL('image/png');
}

/**
 * 下载拼接后的图片
 * @param dataUrl Base64格式的图片数据URL
 * @param filename 文件名（不含扩展名）
 */
export function downloadStitchedImage(dataUrl: string, filename: string = 'stitched-grid'): void {
  // 将Base64转换为Blob
  const arr = dataUrl.split(',');
  const mime = arr[0].match(/:(.*?);/)?.[1] || 'image/png';
  const bstr = atob(arr[1]);
  let n = bstr.length;
  const u8arr = new Uint8Array(n);
  while (n--) {
    u8arr[n] = bstr.charCodeAt(n);
  }
  const blob = new Blob([u8arr], { type: mime });

  // 创建下载链接
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filename}_${new Date().toISOString().slice(0, 10)}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

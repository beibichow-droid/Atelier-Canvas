/**
 * 标记蒙版生成工具
 * 根据标记点生成精确的蒙版图片，用于 AI 图像编辑
 */

import type { ImageMarker } from '../types';

/**
 * 生成标记蒙版图片
 * @param imageWidth 图片宽度（像素）
 * @param imageHeight 图片高度（像素）
 * @param markers 标记点数组
 * @param defaultRadius 默认影响半径（相对坐标，默认 0.05 = 5%）
 * @param makeSquare 是否强制生成正方形蒙版（OpenAI 要求）
 * @returns base64 编码的蒙版图片（黑底白色标记区域）
 */
export function generateMarkerMask(
  imageWidth: number,
  imageHeight: number,
  markers: ImageMarker[],
  defaultRadius: number = 0.05,
  makeSquare: boolean = true
): string {
  // 【关键】OpenAI 要求图片必须是正方形
  let canvasWidth = imageWidth;
  let canvasHeight = imageHeight;
  let offsetX = 0;
  let offsetY = 0;
  
  if (makeSquare) {
    const maxDim = Math.max(imageWidth, imageHeight);
    canvasWidth = maxDim;
    canvasHeight = maxDim;
    offsetX = (maxDim - imageWidth) / 2;
    offsetY = (maxDim - imageHeight) / 2;
    
    console.log('[MarkerMask] 调整为正方形:', {
      original: `${imageWidth}×${imageHeight}`,
      square: `${canvasWidth}×${canvasHeight}`,
      offset: `(${offsetX}, ${offsetY})`
    });
  }
  
  const canvas = document.createElement('canvas');
  canvas.width = canvasWidth;
  canvas.height = canvasHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建Canvas上下文');

  // 填充黑色背景
  ctx.fillStyle = 'black';
  ctx.fillRect(0, 0, canvasWidth, canvasHeight);

  // 绘制白色标记区域
  ctx.fillStyle = 'white';
  
  console.log('[MarkerMask] 开始生成蒙版:', {
    canvasSize: `${canvasWidth}×${canvasHeight}`,
    imageSize: `${imageWidth}×${imageHeight}`,
    markerCount: markers.length
  });
  
  for (const marker of markers) {
    // 只处理 point 类型的标记（已移除 area 类型）
    // 【关键】坐标系统：marker.x 和 marker.y 是 0-1 的相对坐标
    // 需要考虑偏移量
    const centerX = marker.x * imageWidth + offsetX;
    const centerY = marker.y * imageHeight + offsetY;
    const radius = (marker.radius || defaultRadius) * Math.min(imageWidth, imageHeight);
    
    console.log('[MarkerMask] 绘制标记点:', {
      label: marker.label,
      relativePos: `(${(marker.x * 100).toFixed(1)}%, ${(marker.y * 100).toFixed(1)}%)`,
      absolutePos: `(${Math.round(centerX)}, ${Math.round(centerY)})`,
      radius: Math.round(radius)
    });
    
    ctx.beginPath();
    ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  const base64 = canvas.toDataURL('image/png').split(',')[1];
  console.log('[MarkerMask] ✅ 蒙版生成完成:', {
    size: `${canvasWidth}×${canvasHeight}`,
    dataSize: `${(base64.length / 1024).toFixed(2)} KB`
  });
  
  return base64;
}

const MARKER_PLACEHOLDER_LABELS = new Set([
  '未分析',
  '图片',
  '部件',
  '细节',
  'Region',
  'Content',
  'Overall',
  'Part',
]);

/** 占位标签 / 删除后的序号，不能当作用户提示词 */
export function isMarkerPlaceholderLabel(text: string | undefined | null): boolean {
  const t = String(text || '').trim();
  if (!t) return true;
  if (MARKER_PLACEHOLDER_LABELS.has(t)) return true;
  return /^\d+$/.test(t);
}

/** 从三层级字段里取出真正的修改说明（跳过「未分析」等占位） */
export function resolveMarkerInstruction(marker: ImageMarker): string {
  const ordered =
    marker.activeLevel === 'main'
      ? [marker.mainLabel, marker.label, marker.detailLabel, marker.partLabel]
      : marker.activeLevel === 'part'
        ? [marker.partLabel, marker.label, marker.detailLabel, marker.mainLabel]
        : [marker.detailLabel, marker.label, marker.partLabel, marker.mainLabel];
  for (const raw of ordered) {
    const t = String(raw || '').trim();
    if (!isMarkerPlaceholderLabel(t)) return t;
  }
  return '';
}

export function hasPromptableMarkers(markers: ImageMarker[] | undefined | null): boolean {
  return Array.isArray(markers) && markers.some((m) => !m.isAnalyzing);
}

/**
 * 构建标记修改提示词
 * @param markers 标记点数组
 * @param imageWidth 图片宽度（像素）
 * @param imageHeight 图片高度（像素）
 * @returns 提示词字符串
 */
export function buildMarkerPrompt(
  markers: ImageMarker[],
  imageWidth: number,
  imageHeight: number,
  language: 'zh' | 'en' = 'zh'
): string {
  const list = markers.filter((m) => !m.isAnalyzing);
  if (list.length === 0) return '';

  const descriptions = list
    .map((m, i) => {
      const pixelX = Math.round((m.x / 100) * imageWidth);
      const pixelY = Math.round((m.y / 100) * imageHeight);
      const instruction = resolveMarkerInstruction(m);
      let levelInfo = '';
      if (instruction) {
        if (m.activeLevel === 'main') {
          levelInfo = language === 'zh' ? `整体: ${instruction}` : `Overall: ${instruction}`;
        } else if (m.activeLevel === 'part') {
          levelInfo = language === 'zh' ? `部件: ${instruction}` : `Part: ${instruction}`;
        } else {
          levelInfo = language === 'zh' ? `细节: ${instruction}` : `Detail: ${instruction}`;
        }
      } else {
        levelInfo =
          language === 'zh' ? '请根据蒙版白色区域进行局部修改' : 'Modify only the white mask region';
      }
      return language === 'zh'
        ? `标记${i + 1} [位置: (${pixelX}, ${pixelY})px / (${Math.round(m.x)}%, ${Math.round(m.y)}%)] - ${levelInfo}`
        : `Mark${i + 1} [Position: (${pixelX}, ${pixelY})px / (${Math.round(m.x)}%, ${Math.round(m.y)}%)] - ${levelInfo}`;
    })
    .join('\n');

  const header =
    language === 'zh'
      ? `【重要】图片局部修改指令 - 使用蒙版精确定位：\n\n参考图片尺寸：${imageWidth}×${imageHeight}像素\n\n修改要求：`
      : `【Important】Image Local Modification Instructions - Using Mask for Precise Positioning:\n\nReference Image Size: ${imageWidth}×${imageHeight}px\n\nModification Requirements:`;

  const footer =
    language === 'zh'
      ? `\n\n蒙版说明：\n- 已提供黑白蒙版图（mask），白色区域表示需要修改的位置\n- 请严格按照蒙版白色区域进行修改，黑色区域必须保持完全不变\n- 蒙版白色区域已精确标记了每个修改点的位置和影响范围\n\n修改规则：\n1. 只修改蒙版白色区域内的内容\n2. 保持图片整体风格、光影、色调和构图不变\n3. 确保修改后的内容与周围环境自然融合\n4. 黑色蒙版区域的内容必须保持原样，不做任何改动`
      : `\n\nMask Instructions:\n- A black and white mask image (mask) is provided, white areas indicate positions to be modified\n- Please strictly modify according to the white areas of the mask, black areas must remain completely unchanged\n- The white areas of the mask have precisely marked the position and influence range of each modification point\n\nModification Rules:\n1. Only modify content within the white areas of the mask\n2. Maintain the overall style, lighting, tone and composition of the image\n3. Ensure modified content blends naturally with the surrounding environment\n4. Content in black mask areas must remain unchanged`;

  return `${header}\n${descriptions}${footer}`;
}

/**
 * Base64 转 Blob
 */
export function base64ToBlob(base64: string, mimeType: string = 'image/png'): Blob {
  const byteString = atob(base64);
  const ab = new ArrayBuffer(byteString.length);
  const ia = new Uint8Array(ab);
  
  for (let i = 0; i < byteString.length; i++) {
    ia[i] = byteString.charCodeAt(i);
  }
  
  return new Blob([ab], { type: mimeType });
}

/**
 * 预览蒙版（开发调试用）
 * 在新窗口中打开蒙版图片
 */
export function previewMask(base64: string): void {
  const dataUrl = `data:image/png;base64,${base64}`;
  const win = window.open('', '_blank');
  if (win) {
    win.document.write(`
      <html>
        <head><title>蒙版预览</title></head>
        <body style="margin:0;background:#000;display:flex;align-items:center;justify-content:center;">
          <img src="${dataUrl}" style="max-width:100%;max-height:100vh;" />
        </body>
      </html>
    `);
  }
}

/**
 * 将图片转换为正方形（OpenAI 要求）
 * @param imageBlob 原始图片 Blob
 * @returns 正方形图片 Blob
 */
export async function makeImageSquare(imageBlob: Blob): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(imageBlob);
    
    img.onload = () => {
      const maxDim = Math.max(img.width, img.height);
      const canvas = document.createElement('canvas');
      canvas.width = maxDim;
      canvas.height = maxDim;
      
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('无法创建Canvas上下文'));
        return;
      }
      
      // 填充黑色背景
      ctx.fillStyle = 'black';
      ctx.fillRect(0, 0, maxDim, maxDim);
      
      // 居中绘制图片
      const offsetX = (maxDim - img.width) / 2;
      const offsetY = (maxDim - img.height) / 2;
      ctx.drawImage(img, offsetX, offsetY);
      
      canvas.toBlob((blob) => {
        URL.revokeObjectURL(url);
        if (blob) {
          console.log('[MarkerMask] 图片已转换为正方形:', {
            original: `${img.width}×${img.height}`,
            square: `${maxDim}×${maxDim}`
          });
          resolve(blob);
        } else {
          reject(new Error('转换为Blob失败'));
        }
      }, 'image/png');
    };
    
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('加载图片失败'));
    };
    
    img.src = url;
  });
}

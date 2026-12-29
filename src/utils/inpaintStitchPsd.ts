import { getBlobFromUrl } from '../hooks/useGeneration/helpers';
import { encodeLayeredPsd } from '../app/studioShell/toolboxPsd';

/** 压缩 PNG 快照随节点保存，不依赖之后可能改变的上游图片或选区。 */
export type InpaintStitchPsdLayers = {
  width: number;
  height: number;
  original: string;
  patch: string;
  x: number;
  y: number;
};

export async function exportInpaintStitchPsd(layers: InpaintStitchPsdLayers): Promise<Blob> {
  const images: ImageBitmap[] = [];
  try {
    for (const url of [layers.original, layers.patch]) {
      images.push(await createImageBitmap(await getBlobFromUrl(url, { compressForApi: false })));
    }
    const canvas = document.createElement('canvas');
    const { width, height } = layers;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('无法创建 PSD 画布');
    ctx.drawImage(images[0], 0, 0, width, height);
    const original = ctx.getImageData(0, 0, width, height);
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(images[1], layers.x, layers.y);
    const patch = ctx.getImageData(0, 0, width, height);
    ctx.putImageData(original, 0, 0);
    ctx.drawImage(images[1], layers.x, layers.y);
    return encodeLayeredPsd(width, height, [
      { name: '原图', pixels: original.data, opacity: 1, visible: true },
      { name: '重绘覆盖', pixels: patch.data, opacity: 1, visible: true },
    ], ctx.getImageData(0, 0, width, height).data);
  } finally {
    images.forEach(image => image.close());
  }
}

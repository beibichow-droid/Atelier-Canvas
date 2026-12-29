import type { CanvasNode } from '../../types';
import { createNode } from '../nodeFactory';
import { assetStore } from '../assetStore';

/** 将全景当前视角截图落盘并创建图片输入节点 */
export async function buildPanoramaExportNode(options: {
  dataUrl: string;
  pixelW: number;
  pixelH: number;
  nodeName: string;
  baseX: number;
  baseY: number;
  sourceNodeId: string;
  generateId: () => string;
  prevNodesForName?: CanvasNode[];
}): Promise<CanvasNode> {
  const {
    dataUrl,
    pixelW,
    pixelH,
    nodeName,
    baseX,
    baseY,
    sourceNodeId,
    generateId,
    prevNodesForName = [],
  } = options;

  const blob = await (await fetch(dataUrl)).blob();
  const pngBlob = blob.type.startsWith('image/') ? blob : new Blob([blob], { type: 'image/png' });
  const assetId = `pano-${sourceNodeId}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  const ok = await assetStore.saveBlobAsset(
    assetId,
    pngBlob as Blob,
    `panorama:${sourceNodeId}/${nodeName}`,
    'local',
  );
  if (!ok) {
    throw new Error('写入资源缓存失败');
  }
  const contentUrl = await assetStore.getAssetUrl(assetId);
  if (!contentUrl) {
    throw new Error('无法生成展示 URL');
  }

  const aspect = pixelW / Math.max(1, pixelH);
  const maxW = 360;
  const maxH = 300;
  let nodeW = aspect >= 1 ? Math.min(maxW, pixelW) : Math.min(maxW * aspect, pixelW);
  let nodeH = aspect >= 1 ? Math.min(maxH / aspect, pixelH) : Math.min(maxH, pixelH);
  nodeW = Math.max(120, Math.round(nodeW));
  nodeH = Math.max(90, Math.round(nodeH));

  const id = generateId();
  const newNode = createNode(id, 'input-image', baseX, baseY, nodeName, undefined, prevNodesForName);
  newNode.width = nodeW;
  newNode.height = nodeH;
  newNode.content = contentUrl;
  newNode.settings = {
    ...(newNode.settings || {}),
    mediaType: 'image',
    _contentAssetId: assetId,
    hasCustomSize: true,
    imageSize: `${pixelW}×${pixelH}`,
  };
  return newNode;
}

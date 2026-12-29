/**
 * 从画布节点解析可作为 gen-image/gen-video 参考图的 URL（与 useNodeQueries / imageSourceMap 一致）
 */
import type { CanvasNode } from '../types';
import type { ThreedMeta } from '../features/threeD/threeDModel';
import { resolveInputImageUrlForDownstream } from './globalOssMaterial';
import {
  getGenImageVideoOutputUrlAndAssetId,
  getGenImageVideoOutputUrlsForConnection,
} from './genNodeOutputUrl';

/** 与 GenImageVideoNodeInline.merge 过滤一致 */
export function isValidReferenceUrl(url: string): boolean {
  if (!url) return false;
  const t = String(url).trim();
  if (!t || t === 'undefined' || t === 'null') return false;
  return true;
}

export function hasCanvasGenerationOutput(node?: CanvasNode) {
  if (node?.type !== 'gen-3d') return collectReferenceUrlsFromSourceNode(node).length > 0;
  // The model can be ready before a thumbnail exists. Never use its URL as an image reference.
  const meta = node.settings?.threedMeta as ThreedMeta | undefined;
  return Boolean(meta?.source_url || meta?.source_asset_id || meta?.pano_url ||
    (Array.isArray(meta?.lod_assets) && meta.lod_assets.some(asset => asset.url)));
}

/**
 * 收集上游节点可引用的图片 URL 列表（单条连线可能对应多图，如 MJ 多图仅取当前选中逻辑在 genNodeOutputUrl）
 */
export function collectReferenceUrlsFromSourceNode(
  sourceNode: CanvasNode | undefined | null
): string[] {
  if (!sourceNode) return [];
  // 文本连线只提供提示词，正文及本节点的分析附件都不是下游媒体参考。
  if (sourceNode.type === 'text-node') return [];
  if (sourceNode.type === 'camera-movement' || sourceNode.type === 'professional-camera') {
    return [];
  }

  if (sourceNode.type === 'preview') {
    if (sourceNode.selectedPreviewImage) return [String(sourceNode.selectedPreviewImage)];
    const mj = sourceNode.previewMjImages as string[] | undefined;
    if (mj?.[0]) return [mj[0]];
    if (typeof sourceNode.content === 'string' && sourceNode.content.trim()) {
      return [sourceNode.content.trim()];
    }
    return [];
  }

  if (sourceNode.type === 'canvas-node') {
    if (sourceNode.content) return [sourceNode.content as string];
    if (sourceNode.settings?.canvasData) return [`canvas-node:${sourceNode.id}`];
    return [];
  }

  if (sourceNode.type === 'inpaint-crop' || sourceNode.type === 'inpaint-stitch') {
    if (sourceNode.content) return [sourceNode.content as string];
    return [];
  }

  if (sourceNode.type === 'rh-app') {
    const genImages = sourceNode.settings?.generatedImages as Array<{ fullUrl: string }> | undefined;
    if (genImages?.length) return genImages.map((img) => img.fullUrl).filter(isValidReferenceUrl);
    if (typeof sourceNode.content === 'string' && sourceNode.content.trim()) {
      return [sourceNode.content.trim()];
    }
    return [];
  }

  if (sourceNode.type === 'input-image') {
    const url = resolveInputImageUrlForDownstream(sourceNode);
    return url && isValidReferenceUrl(url) ? [url] : [];
  }

  if (sourceNode.type === 'gen-image' || sourceNode.type === 'gen-video') {
    return getGenImageVideoOutputUrlsForConnection(sourceNode).filter(isValidReferenceUrl);
  }

  if (sourceNode.type === 'gen-music' || sourceNode.type === 'gen-speech') {
    const audioUrl = sourceNode.settings?.audioUrl as string | undefined;
    if (audioUrl && isValidReferenceUrl(audioUrl)) return [audioUrl.trim()];
    if (typeof sourceNode.content === 'string' && sourceNode.content.trim()) {
      return [sourceNode.content.trim()];
    }
    return [];
  }

  if (typeof sourceNode.content === 'string' && sourceNode.content.trim()) {
    return [sourceNode.content.trim()];
  }

  return [];
}

/** 解析主参考 URL（本地桥接 syncReference 与本地上传参考图共用） */
export function resolveNodeReferenceUrl(sourceNode: CanvasNode | undefined | null): string | null {
  const urls = collectReferenceUrlsFromSourceNode(sourceNode);
  return urls[0] || null;
}

export function resolveNodeReferenceAssetId(sourceNode: CanvasNode | undefined | null): string | undefined {
  if (!sourceNode) return undefined;
  if (sourceNode.type === 'gen-image' || sourceNode.type === 'gen-video') {
    return getGenImageVideoOutputUrlAndAssetId(sourceNode)?.assetId;
  }
  const st = (sourceNode.settings || {}) as Record<string, unknown>;
  const aid =
    (typeof sourceNode._contentAssetId === 'string' && sourceNode._contentAssetId.trim()) ||
    (typeof st._assetId === 'string' && String(st._assetId).trim()) ||
    (typeof st._contentAssetId === 'string' && String(st._contentAssetId).trim()) ||
    '';
  return aid || undefined;
}

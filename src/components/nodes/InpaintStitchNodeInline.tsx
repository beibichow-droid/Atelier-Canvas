/**
 * Inpaint Stitch 无缝拼回节点
 * 将重绘后的裁剪块按 stitcher 元数据拼回原图
 * 【优先从本地缓存/assetStore 读取原图，避免使用缩略图】
 */

import React, { useState, useCallback } from 'react';
import { Merge, Loader2, AlertCircle, Download } from 'lucide-react';
import type { CanvasNode, Connection } from '../../types';
import { contentStore } from '../../utils/contentStore';
import { getBlobFromUrl } from '../../hooks/useGeneration/helpers';
import type { CropStitcher } from './InpaintCropNodeInline';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import type { InpaintStitchPsdLayers } from '../../utils/inpaintStitchPsd';


/** 重绘图始终对应实际导出的完整裁剪块，模型改变尺寸时也不能二次裁掉内容。 */
export function resolveInpaintPlacement(
  inpW: number,
  inpH: number,
  stitcher: CropStitcher
): {
  destX: number;
  destY: number;
  destW: number;
  destH: number;
  srcX: number;
  srcY: number;
  srcW: number;
  srcH: number;
  mode: 'full-patch';
} {
  return {
    destX: stitcher.x0,
    destY: stitcher.y0,
    destW: stitcher.outWidth,
    destH: stitcher.outHeight,
    srcX: 0,
    srcY: 0,
    srcW: inpW,
    srcH: inpH,
    mode: 'full-patch',
  };
}

/** 只在选区外的上下文内羽化，贴到原图边界的一侧保持完整覆盖。 */
export function resolveInpaintFeatherEdges(stitcher: CropStitcher, featherPx: number) {
  const { x0, y0, outWidth, outHeight, sourceWidth, sourceHeight,
    cropX = x0, cropY = y0, cropWidth = outWidth, cropHeight = outHeight } = stitcher;
  return {
    left: x0 > 0 ? Math.min(featherPx, Math.max(0, cropX - x0)) : 0,
    top: y0 > 0 ? Math.min(featherPx, Math.max(0, cropY - y0)) : 0,
    right: x0 + outWidth < sourceWidth ? Math.min(featherPx, Math.max(0, x0 + outWidth - cropX - cropWidth)) : 0,
    bottom: y0 + outHeight < sourceHeight ? Math.min(featherPx, Math.max(0, y0 + outHeight - cropY - cropHeight)) : 0,
  };
}

function getImageUrlAndAssetId(node: CanvasNode): { url: string | null; assetId: string | null } {
  if (node.type === 'preview') {
    const mjUrls = node.previewMjImages as string[] | undefined;
    const mjAssetIds = (node as any)._previewMjAssetIds as (string | undefined)[] | undefined;
    const selected = node.selectedPreviewImage;
    if (selected && mjUrls?.length) {
      const idx = mjUrls.findIndex((u) => u === selected);
      const aid = idx >= 0 && mjAssetIds?.[idx] ? mjAssetIds[idx] : (node as any)._contentAssetId;
      return { url: selected, assetId: aid ?? (node as any)._contentAssetId ?? null };
    }
    if (mjUrls?.length) {
      // 从预览当重绘结果时优先用最后一张（最近发送的生成图），避免取到第一张原图导致拼回无变化
      const lastIdx = mjUrls.length - 1;
      const url = mjUrls[lastIdx];
      const aid = mjAssetIds?.[lastIdx] ?? (node as any)._contentAssetId;
      return { url, assetId: aid ?? null };
    }
    return { url: node.content ?? null, assetId: (node as any)._contentAssetId ?? null };
  }
  if (node.type === 'rh-app' || node.type === 'rh-comfy' || node.type === 'gen-image') {
    const genImages = node.settings?.generatedImages as Array<{ fullUrl: string; assetId?: string }> | undefined;
    if (genImages?.length) {
      const first = genImages[0];
      return { url: first.fullUrl, assetId: first.assetId ?? null };
    }
    return { url: node.content ?? null, assetId: (node as any)._contentAssetId ?? null };
  }
  if (node.type === 'input-image') {
    return { url: node.content ?? null, assetId: (node as any)._contentAssetId ?? null };
  }
  return { url: node.content ?? null, assetId: (node as any)._contentAssetId ?? null };
}

/** 优先从本地缓存/assetStore 获取原图 Blob，避免缩略图 */
async function resolveToFullImageBlob(
  url: string | null,
  assetId: string | null
): Promise<Blob | null> {
  if (!url && !assetId) return null;

  if (assetId) {
    try {
      const { localCacheManager } = await import('../../hooks/useCacheDirectory');
      if (localCacheManager.isAvailable() && localCacheManager.hasAsset(assetId)) {
        const result = await localCacheManager.readAsset(assetId);
        if (result?.blob && result.blob.size > 0) return result.blob;
      }
      const { assetStore } = await import('../../utils/assetStore');
      const blob = await assetStore.getAssetBlob(assetId);
      if (blob && blob.size > 0) return blob;
    } catch (e) {
      console.warn('[InpaintStitch] 从 assetId 读取失败，降级为 URL:', e);
    }
  }

  if (url) {
    if (url.startsWith('content_ref:')) {
      await contentStore.init();
      const contentId = contentStore.extractId(url);
      const resolved = await contentStore.get(contentId);
      if (resolved) return await getBlobFromUrl(resolved, { compressForApi: false });
    }
    return await getBlobFromUrl(url, { compressForApi: false });
  }
  return null;
}

interface InpaintStitchNodeInlineProps {
  node: CanvasNode;
  nodes: CanvasNode[];
  connections: Connection[];
  isDark: boolean;
  updateNode: (id: string, updates: Partial<CanvasNode>) => void;
  getConnectedInputImages: (nodeId: string) => string[];
  setPreviewContextMenu?: React.Dispatch<React.SetStateAction<{ visible: boolean; x: number; y: number; item: { url: string; type: string; sourceNode?: CanvasNode } | null }>>;
}

export const InpaintStitchNodeInline: React.FC<InpaintStitchNodeInlineProps> = ({
  node,
  nodes,
  connections,
  isDark,
  updateNode,
  getConnectedInputImages,
  setPreviewContextMenu,
}) => {
    useUiLanguage();
  const [isLoading, setIsLoading] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const psdLayers = node.settings?._stitchPsdLayers as InpaintStitchPsdLayers | undefined;

  const incoming = connections.filter((c) => c.to === node.id && (!c.inputType || c.inputType === 'default'));
  const cropConn = incoming.find((c) => {
    const n = nodes.find((x) => x.id === c.from);
    return n?.type === 'inpaint-crop';
  });
  // 重绘结果：若同时连接了生成节点与预览，优先用生成节点；仅连预览时用预览（配合下方预览取图逻辑：优先最后一张/选中张）
  const inpaintedConn =
    incoming.find((c) => {
      const n = nodes.find((x) => x.id === c.from);
      return n?.type === 'gen-image' || n?.type === 'rh-app' || n?.type === 'rh-comfy';
    }) ??
    incoming.find((c) => {
      const n = nodes.find((x) => x.id === c.from);
      return n?.type === 'preview';
    });

  const cropNode = cropConn ? nodes.find((n) => n.id === cropConn.from) : null;
  const inpaintedNode = inpaintedConn ? nodes.find((n) => n.id === inpaintedConn.from) : null;

  const stitcher = cropNode?.settings?._cropStitcher as CropStitcher | undefined;

  // 原图：优先使用「直接连到拼回节点」的图片输入或预览（三条线：原图→拼回、裁剪→拼回、生成→拼回），否则用 Crop 的上游
  const originalFromStitchConn = incoming.find((c) => {
    const n = nodes.find((x) => x.id === c.from);
    return n?.type === 'input-image' || (n?.type === 'preview' && n !== inpaintedNode);
  });
  const originalConn =
    originalFromStitchConn
      ? { from: originalFromStitchConn.from, to: node.id }
      : cropNode
        ? connections.find((c) => c.to === cropNode.id && (!c.inputType || c.inputType === 'default'))
        : null;
  const originalNode = originalConn ? nodes.find((n) => n.id === originalConn.from) : null;
  const originalInfo = originalNode ? getImageUrlAndAssetId(originalNode) : { url: null, assetId: null };
  const inpaintedInfo = inpaintedNode ? getImageUrlAndAssetId(inpaintedNode) : { url: null, assetId: null };

  const handleStitch = useCallback(async () => {
    if (!stitcher) {
      setError('请连接 Inpaint Crop 节点');
      return;
    }
    if (!originalInfo.url && !originalInfo.assetId) {
      setError('请确保 Crop 节点已连接原图');
      return;
    }
    if (!inpaintedInfo.url && !inpaintedInfo.assetId) {
      setError('请连接重绘结果（gen-image / 预览 / RH 应用）');
      return;
    }
    // 若原图与重绘结果指向同一张图（例如都来自预览的原图），拼回会无变化，直接报错
    const sameUrl = !!originalInfo.url && originalInfo.url === inpaintedInfo.url;
    const sameAssetId = !!originalInfo.assetId && originalInfo.assetId === inpaintedInfo.assetId;
    if (sameUrl || sameAssetId) {
      setError('重绘结果不能与原图相同，请连接生成图片/重绘结果节点');
      return;
    }

    setError(null);
    setIsLoading(true);

    try {
      // 优先从本地缓存/assetStore 读取原图，避免缩略图
      const [originalBlob, inpaintedBlob] = await Promise.all([
        resolveToFullImageBlob(originalInfo.url, originalInfo.assetId),
        resolveToFullImageBlob(inpaintedInfo.url, inpaintedInfo.assetId),
      ]);

      if (!originalBlob || originalBlob.size === 0) {
        throw new Error('无法加载原图，请检查本地缓存或连接');
      }
      if (!inpaintedBlob || inpaintedBlob.size === 0) {
        throw new Error('无法加载重绘图，请检查预览节点的图片是否已缓存');
      }

      const [origImg, inpImg] = await Promise.all([
        createImageBitmap(originalBlob),
        createImageBitmap(inpaintedBlob),
      ]);

      if (origImg.width === 0 || origImg.height === 0) {
        throw new Error('原图加载异常，尺寸为 0');
      }
      if (inpImg.width === 0 || inpImg.height === 0) {
        throw new Error('重绘图加载异常，尺寸为 0');
      }

      // 若原图与重绘图尺寸、体积均一致，很可能是同一张图，拼回会无变化
      if (
        origImg.width === inpImg.width &&
        origImg.height === inpImg.height &&
        originalBlob.size === inpaintedBlob.size
      ) {
        throw new Error('检测到原图与重绘结果可能为同一张图，请确认「重绘结果」连接的是生成图（如 1248×832 生成图片），而非原图或预览中的原图');
      }

      const { sourceWidth, sourceHeight } = stitcher;

      const placement = resolveInpaintPlacement(inpImg.width, inpImg.height, stitcher);
      const rx0 = Math.floor(Math.max(0, placement.destX));
      const ry0 = Math.floor(Math.max(0, placement.destY));
      const drawW = Math.min(
        Math.max(1, Math.round(placement.destW)),
        Math.max(0, sourceWidth - rx0)
      );
      const drawH = Math.min(
        Math.max(1, Math.round(placement.destH)),
        Math.max(0, sourceHeight - ry0)
      );

      if (import.meta.env?.DEV) {
        console.log('[InpaintStitch] 拼回参数:', {
          原图: `${origImg.width}x${origImg.height}`,
          重绘图: `${inpImg.width}x${inpImg.height}`,
          模式: placement.mode,
          贴图区域: `(${rx0},${ry0}) ${drawW}x${drawH}`,
          源裁剪: `${placement.srcX},${placement.srcY} ${placement.srcW}x${placement.srcH}`,
        });
      }

      if (origImg.width !== sourceWidth || origImg.height !== sourceHeight) {
        console.warn(
          '[InpaintStitch] 原图尺寸与 Crop 时不一致:',
          `${origImg.width}x${origImg.height} vs ${sourceWidth}x${sourceHeight}`
        );
      }

      if (drawW <= 0 || drawH <= 0) {
        throw new Error('重绘区域尺寸异常或超出原图边界，请检查 Crop 节点');
      }

      const canvas = document.createElement('canvas');
      canvas.width = sourceWidth;
      canvas.height = sourceHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('无法创建 Canvas');

      ctx.drawImage(origImg, 0, 0, sourceWidth, sourceHeight);
      const originalLayer = canvas.toDataURL('image/png');

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';

      // 保留柔和过渡，但羽化不能侵入用户选区或让原图边界漏出旧内容。
      const minSide = Math.min(drawW, drawH);
      const scaleRatio = Math.max(
        inpImg.width / drawW,
        inpImg.height / drawH
      );
      let featherPx = scaleRatio > 1.5
        ? Math.min(80, Math.floor(minSide * 0.14))
        : Math.min(64, Math.floor(minSide * 0.10));
      featherPx = Math.min(featherPx + 4, Math.floor(minSide / 2));
      const feather = resolveInpaintFeatherEdges(stitcher, featherPx);
      const hasFeather = Object.values(feather).some((width) => width > 0);

      const patchCanvas = document.createElement('canvas');
      patchCanvas.width = drawW;
      patchCanvas.height = drawH;
      const patchCtx = patchCanvas.getContext('2d');
      if (!patchCtx) throw new Error('无法创建重绘图层');
      patchCtx.imageSmoothingEnabled = true;
      patchCtx.imageSmoothingQuality = 'high';
      patchCtx.drawImage(inpImg, placement.srcX, placement.srcY, placement.srcW, placement.srcH, 0, 0, drawW, drawH);
      if (hasFeather) {
        // 羽化遮罩：中心不透明，边缘用柔和曲线渐隐（多段渐变减轻“一刀切”的线条感）
        const maskCanvas = document.createElement('canvas');
        maskCanvas.width = drawW;
        maskCanvas.height = drawH;
        const mCtx = maskCanvas.getContext('2d', { alpha: true });
        if (mCtx) {
          mCtx.fillStyle = 'rgba(255,255,255,1)';
          mCtx.fillRect(0, 0, drawW, drawH);
          mCtx.globalCompositeOperation = 'destination-in';

          const softEdgeFade = (x1: number, y1: number, x2: number, y2: number) => {
            const gr = mCtx.createLinearGradient(x1, y1, x2, y2);
            gr.addColorStop(0, 'rgba(255,255,255,0)');
            gr.addColorStop(0.4, 'rgba(255,255,255,0.25)');
            gr.addColorStop(0.7, 'rgba(255,255,255,0.65)');
            gr.addColorStop(1, 'rgba(255,255,255,1)');
            mCtx.fillStyle = gr;
            mCtx.fillRect(0, 0, drawW, drawH);
          };
          if (feather.top > 0) softEdgeFade(0, 0, 0, feather.top);
          if (feather.bottom > 0) softEdgeFade(0, drawH, 0, drawH - feather.bottom);
          if (feather.left > 0) softEdgeFade(0, 0, feather.left, 0);
          if (feather.right > 0) softEdgeFade(drawW, 0, drawW - feather.right, 0);

          patchCtx.globalCompositeOperation = 'destination-in';
          patchCtx.drawImage(maskCanvas, 0, 0);
          patchCtx.globalCompositeOperation = 'source-over';
        }
      }
      ctx.drawImage(patchCanvas, rx0, ry0);

      const dataUrl = canvas.toDataURL('image/png');
      if (!dataUrl || dataUrl.length < 100) {
        throw new Error('拼回结果生成失败');
      }

      // 生成缩略图用于节点内显示（约 400px），原图 content 用于发送到画布
      const maxPreview = 400;
      let previewUrl = dataUrl;
      if (sourceWidth > maxPreview || sourceHeight > maxPreview) {
        const scale = Math.min(maxPreview / sourceWidth, maxPreview / sourceHeight);
        const pw = Math.round(sourceWidth * scale);
        const ph = Math.round(sourceHeight * scale);
        const thumbCanvas = document.createElement('canvas');
        thumbCanvas.width = pw;
        thumbCanvas.height = ph;
        const tCtx = thumbCanvas.getContext('2d');
        if (tCtx) {
          tCtx.drawImage(canvas, 0, 0, sourceWidth, sourceHeight, 0, 0, pw, ph);
          previewUrl = thumbCanvas.toDataURL('image/png');
        }
      }

      // 图层与合成结果一起保存，导出时不读取可能已经改变的上游。
      updateNode(node.id, {
        content: dataUrl,
        settings: {
          ...(node.settings || {}),
          _stitchPreviewUrl: previewUrl,
          _stitchPsdLayers: {
            width: sourceWidth,
            height: sourceHeight,
            original: originalLayer,
            patch: patchCanvas.toDataURL('image/png'),
            x: rx0,
            y: ry0,
          } satisfies InpaintStitchPsdLayers,
        },
      });
      if (import.meta.env?.DEV) {
        console.log('[InpaintStitch] 拼回完成，已更新节点 content 长度:', dataUrl.length);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '拼回失败');
    } finally {
      setIsLoading(false);
    }
  }, [stitcher, originalInfo.url, originalInfo.assetId, inpaintedInfo.url, inpaintedInfo.assetId, node.id, node.settings, updateNode]);

  const handleExportPsd = useCallback(async () => {
    if (!psdLayers || isLoading || isExporting) return;
    setError(null);
    setIsExporting(true);
    try {
      const { exportInpaintStitchPsd } = await import('../../utils/inpaintStitchPsd');
      const { downloadBlobToUserFolder } = await import('../../utils/lightboxDownload');
      const { generateNodeDownloadFileName } = await import('../../utils/downloadFileName');
      const blob = await exportInpaintStitchPsd(psdLayers);
      const filename = await generateNodeDownloadFileName(node, 0, undefined, 'psd');
      const result = await downloadBlobToUserFolder(blob, filename, 'image');
      if (!result.ok) throw new Error(result.error);
      const { toastCanvasNotice } = await import('../../utils/toastStore');
      toastCanvasNotice(`${tUi('PSD 已导出')} · ${result.filename}\n${result.hint}`, { duration: 6000, noticeKey: 'download' });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'PSD 导出失败');
    } finally {
      setIsExporting(false);
    }
  }, [psdLayers, isLoading, isExporting, node]);

  const hasAll = !!stitcher && (!!originalInfo.url || !!originalInfo.assetId) && (!!inpaintedInfo.url || !!inpaintedInfo.assetId);

  return (
    <div
      className={`w-full h-full flex flex-col rounded-2xl p-3 overflow-hidden min-h-0 ${
        isDark ? 'bg-transparent' : 'bg-white border border-zinc-200'
      }`}
    >
      <div className={`text-[10px] space-y-1 mb-3 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
        <div className={cropNode ? 'text-green-600' : 'text-zinc-500'}>
          {cropNode ? tUi("✓ 裁剪局部重绘") : tUi("○ 连接裁剪局部重绘")}
        </div>
        <div className={originalNode ? 'text-green-600' : 'text-zinc-500'}>
          {originalNode ? tUi("✓ 图片输入-原图") : tUi("○ 连接图片输入-原图")}
        </div>
        <div className={inpaintedNode ? 'text-green-600' : 'text-zinc-500'}>
          {inpaintedNode ? tUi("✓ 重绘结果") : tUi("○ 连接重绘结果")}
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-1.5 mb-2 text-red-500 text-[10px]">
          <AlertCircle size={12} />
          {error}
        </div>
      )}

      <div className="flex shrink-0 items-stretch gap-1.5">
        <button
          onClick={handleStitch}
          disabled={isLoading || isExporting || !hasAll}
          className={`min-w-0 flex-1 py-1.5 rounded text-xs font-medium flex items-center justify-center gap-1.5 ${
            isDark
              ? 'bg-zinc-700 hover:bg-zinc-600 text-zinc-100 disabled:opacity-50 disabled:cursor-not-allowed'
              : 'bg-zinc-200 hover:bg-zinc-300 text-zinc-800 disabled:opacity-50 disabled:cursor-not-allowed'
          }`}
        >
          {isLoading ? <Loader2 size={14} className="animate-spin" /> : <Merge size={14} />}
          {tUi("拼回原图")}</button>
        {node.content && (
          <button
            type="button"
            onClick={handleExportPsd}
            disabled={isLoading || isExporting || !psdLayers}
            title={psdLayers ? tUi('导出原图与重绘覆盖两个图层，保存到设置的下载目录') : tUi('请重新拼回一次，保存两个独立图层后导出 PSD')}
            className={`shrink-0 px-2.5 py-1.5 rounded text-xs font-medium flex items-center justify-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed ${
              isDark ? 'border border-zinc-600 bg-zinc-800 hover:bg-zinc-700 text-zinc-100' : 'border border-zinc-300 bg-white hover:bg-zinc-50 text-zinc-800'
            }`}
          >
            {isExporting ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
            {tUi('导出 PSD')}
          </button>
        )}
      </div>

      {node.content && (
        <div
          className="mt-2 flex-1 min-h-[160] rounded overflow-hidden flex items-center justify-center bg-zinc-100 dark:bg-zinc-800/50"
          onContextMenu={(e) => {
            if (!setPreviewContextMenu) return;
            e.preventDefault();
            e.stopPropagation();
            setPreviewContextMenu({
              visible: true,
              x: e.clientX,
              y: e.clientY,
              item: {
                url: node.content as string,
                type: 'image',
                sourceNode: node,
              },
            });
          }}
        >
          <img
            key={typeof node.content === 'string' ? `stitch-${node.content.length}` : 'stitch-empty'}
            src={(node.settings?._stitchPreviewUrl as string) || (node.content as string)}
            alt={tUi("拼回结果")}
            className="w-full h-full object-contain"
            draggable={false}
            onDragStart={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
          />
        </div>
      )}
    </div>
  );
};

export default InpaintStitchNodeInline;

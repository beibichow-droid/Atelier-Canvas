/**
 * Inpaint Crop 裁剪局部重绘节点
 * 选区可在图片输入节点上自由框选，自动传入；也支持手动输入
 * 支持对齐生图模型标准比例，减少拼回偏移
 */

import React, { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { Scissors, Loader2, AlertCircle, ImagePlus } from 'lucide-react';
import type { CanvasNode, Connection } from '../../types';
import { contentStore } from '../../utils/contentStore';
import { getBlobFromUrl } from '../../hooks/useGeneration/helpers';
import type { CropSelection } from './CropSelectOverlay';
import { createNode, getNodeDefaultSize } from '../../utils/nodeFactory';
import { getCurrentModelSettings } from '../../utils/modelSettingsManager';
import { getRatiosForModel } from '../../config/api.constants';
import { prepareGenRatioChange } from './genImageVideo/prepareGenSizeChange';
import { hasCompactGenDisplayedMedia } from './genImageVideo/utils/compactPreviewUtils';
import { clearCanvasNodeSizeLive } from '../../utils/canvasNodeSizeLive';
import {
  alignTo8,
  getLocalCropRecommendation,
  parseImageSizeString,
  buildCropExportMeta,
  type CropRatioRecommendResult,
  type CropExportMeta,
} from '../../utils/cropAspectRatioRecommend';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


/** Stitcher 元数据，用于 Inpaint Stitch 拼回（与 CropExportMeta 一致） */
export type CropStitcher = CropExportMeta;

interface InpaintCropNodeInlineProps {
  node: CanvasNode;
  nodes: CanvasNode[];
  connections: Connection[];
  isDark: boolean;
  updateNode: (id: string, updates: Partial<CanvasNode>) => void;
  getConnectedInputImages: (nodeId: string) => string[];
  setNodes?: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
  setConnections?: React.Dispatch<React.SetStateAction<Connection[]>>;
  generateId?: () => string;
}

function resolveDownstreamImageModelId(
  nodeId: string,
  nodes: CanvasNode[],
  connections: Connection[]
): string | undefined {
  const outConns = connections.filter(
    (c) => c.from === nodeId && (!c.inputType || c.inputType === 'default')
  );
  for (const conn of outConns) {
    const n = nodes.find((nd) => nd.id === conn.to);
    if (
      n &&
      (n.type === 'gen-image' ||
        n.type === 'generate-character-image' ||
        n.type === 'generate-scene-image')
    ) {
      return (n.settings?.model as string) || undefined;
    }
  }
  try {
    const settings = getCurrentModelSettings('Image');
    return (settings as { model?: string } | null)?.model;
  } catch {
    return undefined;
  }
}

export const InpaintCropNodeInline: React.FC<InpaintCropNodeInlineProps> = ({
  node,
  nodes,
  connections,
  isDark,
  updateNode,
  getConnectedInputImages,
  setNodes,
  setConnections,
  generateId,
}) => {
    useUiLanguage();
  const [isLoading, setIsLoading] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sourceSize, setSourceSize] = useState<{ w: number; h: number } | null>(null);
  const [selectedRecommendIdx, setSelectedRecommendIdx] = useState(0);
  /** 应用推荐 / 点选方案时跳过「坐标变化 → 重置选中项」 */
  const skipRecommendResetRef = useRef(false);
  /** 用户手动改 X/Y/W/H 时置 true，用于区分程序化更新 */
  const manualCropEditRef = useRef(false);

  const sourceConn = connections.find(
    (c) => c.to === node.id && (!c.inputType || c.inputType === 'default')
  );
  const sourceNode = sourceConn ? nodes.find((n) => n.id === sourceConn.from) : null;
  const sourceSelection =
    sourceNode?.type === 'input-image'
      ? (sourceNode.settings?.cropSelection as CropSelection | undefined)
      : undefined;

  const x = (node.settings?.cropX as number) ?? sourceSelection?.x ?? 0;
  const y = (node.settings?.cropY as number) ?? sourceSelection?.y ?? 0;
  const w = (node.settings?.cropWidth as number) ?? sourceSelection?.width ?? 256;
  const h = (node.settings?.cropHeight as number) ?? sourceSelection?.height ?? 256;
  const contextPixels = (node.settings?.contextPixels as number) ?? 32;
  const preferredRatio = (node.settings?.cropTargetRatio as string) || undefined;

  const inputImages = getConnectedInputImages(node.id);
  const inputUrl = inputImages[0] || null;

  const downstreamModelId = useMemo(
    () => resolveDownstreamImageModelId(node.id, nodes, connections),
    [node.id, nodes, connections]
  );

  const ratioOptions = useMemo(
    () => getRatiosForModel(downstreamModelId),
    [downstreamModelId]
  );

  const wAligned = alignTo8(w);
  const hAligned = alignTo8(h);

  useEffect(() => {
    const parsed = parseImageSizeString(sourceNode?.settings?.imageSize);
    if (parsed) {
      setSourceSize(parsed);
      return;
    }
    const stitcher = node.settings?._cropStitcher as CropStitcher | undefined;
    if (stitcher?.sourceWidth && stitcher?.sourceHeight) {
      setSourceSize({ w: stitcher.sourceWidth, h: stitcher.sourceHeight });
    }
  }, [sourceNode?.settings?.imageSize, node.settings?._cropStitcher]);

  useEffect(() => {
    if (!inputUrl) return;
    let cancelled = false;
    (async () => {
      try {
        let loadableUrl = inputUrl;
        if (inputUrl.startsWith('content_ref:')) {
          await contentStore.init();
          const contentId = contentStore.extractId(inputUrl);
          const resolved = await contentStore.get(contentId);
          if (!resolved) return;
          loadableUrl = resolved;
        }
        const blob = await getBlobFromUrl(loadableUrl, { compressForApi: false });
        const img = await createImageBitmap(blob);
        if (!cancelled) setSourceSize({ w: img.width, h: img.height });
        img.close();
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [inputUrl]);

  const localRecommend: CropRatioRecommendResult | null = useMemo(() => {
    const sw = sourceSize?.w ?? 0;
    const sh = sourceSize?.h ?? 0;
    return getLocalCropRecommendation(x, y, w, h, ratioOptions, sw, sh, preferredRatio);
  }, [x, y, w, h, ratioOptions, sourceSize, preferredRatio]);

  const activeRatioLabel = preferredRatio || localRecommend?.nearestRatio;

  const displayOptions = useMemo(() => {
    type Opt = {
      key: string;
      label: string;
      x: number;
      y: number;
      w: number;
      h: number;
      reason?: string;
    };

    if (!localRecommend) return [] as Opt[];

    const s = localRecommend.standard;
    const m = localRecommend.minimal;
    const sameRect =
      s.x === m.x && s.y === m.y && s.w === m.w && s.h === m.h;

    const items: Opt[] = [
      {
        key: 'standard',
        label: `标准 ${localRecommend.nearestRatio}`,
        x: s.x,
        y: s.y,
        w: s.w,
        h: s.h,
        reason: sameRect
          ? '已对齐标准比例 + 8 倍数，可直接应用'
          : '严格标准比例 + 8 倍数，拼回最稳',
      },
    ];

    if (!sameRect) {
      items.push({
        key: 'minimal',
        label: `微调 ${localRecommend.nearestRatio}`,
        x: m.x,
        y: m.y,
        w: m.w,
        h: m.h,
        reason: '尽量贴近原框，仍为标准比例',
      });
    }

    return items;
  }, [localRecommend]);

  useEffect(() => {
    // 收紧旧默认尺寸；保留用户手动调整过的节点尺寸。
    if (node.width === 340 && [480, 280].includes(node.height) && !node.settings?.hasCustomSize) {
      updateNode(node.id, { height: getNodeDefaultSize('inpaint-crop').h });
    }
  }, [node.id, node.width, node.height, node.settings?.hasCustomSize, updateNode]);

  const prevPreferredRatioRef = useRef(preferredRatio);

  useEffect(() => {
    if (skipRecommendResetRef.current) {
      skipRecommendResetRef.current = false;
      prevPreferredRatioRef.current = preferredRatio;
      return;
    }
    if (manualCropEditRef.current) {
      manualCropEditRef.current = false;
      setSelectedRecommendIdx(0);
      prevPreferredRatioRef.current = preferredRatio;
      return;
    }
    const ratioChanged = prevPreferredRatioRef.current !== preferredRatio;
    prevPreferredRatioRef.current = preferredRatio;
    if (ratioChanged) {
      setSelectedRecommendIdx(0);
      return;
    }
    // 上游框选等非手动、非应用推荐的坐标变化
    setSelectedRecommendIdx(0);
  }, [x, y, w, h, preferredRatio]);

  const applyRecommendation = useCallback(
    (opt: { x: number; y: number; w: number; h: number }) => {
      skipRecommendResetRef.current = true;
      updateNode(node.id, {
        settings: {
          ...node.settings,
          cropX: opt.x,
          cropY: opt.y,
          cropWidth: opt.w,
          cropHeight: opt.h,
          cropTargetRatio: activeRatioLabel,
        },
      });
    },
    [node.id, node.settings, updateNode, activeRatioLabel]
  );

  const selectRecommendOption = useCallback(
    (idx: number, opt: { x: number; y: number; w: number; h: number }) => {
      setSelectedRecommendIdx(idx);
      applyRecommendation(opt);
    },
    [applyRecommendation]
  );

  /** 按当前选区 + 上下文 + 标准比例对齐，裁出 PNG（应用裁剪 / 单独导出共用） */
  const renderCroppedPng = useCallback(async (): Promise<{
    dataUrl: string;
    blob: Blob;
    exportMeta: CropExportMeta;
  }> => {
    if (!inputUrl) {
      throw new Error('请先连接一张图片');
    }
    let loadableUrl = inputUrl;
    if (inputUrl.startsWith('content_ref:')) {
      await contentStore.init();
      const contentId = contentStore.extractId(inputUrl);
      const resolved = await contentStore.get(contentId);
      if (!resolved) throw new Error('无法解析图片引用');
      loadableUrl = resolved;
    }

    const sourceBlob = await getBlobFromUrl(loadableUrl, { compressForApi: false });
    const img = await createImageBitmap(sourceBlob);
    const sourceWidth = img.width;
    const sourceHeight = img.height;

    const exportMeta = buildCropExportMeta({
      x,
      y,
      w,
      h,
      contextPixels,
      sourceWidth,
      sourceHeight,
      targetRatio: activeRatioLabel,
      snapToRatio: true,
    });

    const { x0, y0, outWidth, outHeight } = exportMeta;
    const canvas = document.createElement('canvas');
    canvas.width = outWidth;
    canvas.height = outHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法创建 Canvas');

    ctx.drawImage(img, x0, y0, outWidth, outHeight, 0, 0, outWidth, outHeight);
    try {
      img.close();
    } catch {
      /* ignore */
    }

    const dataUrl = canvas.toDataURL('image/png');
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('裁剪图导出失败'))),
        'image/png'
      );
    });
    return { dataUrl, blob, exportMeta };
  }, [inputUrl, x, y, w, h, contextPixels, activeRatioLabel]);

  const handleApplyCrop = useCallback(async () => {
    setError(null);
    setIsLoading(true);
    try {
      const { dataUrl, exportMeta } = await renderCroppedPng();
      const { cropX, cropY, cropWidth, cropHeight } = exportMeta;
      const stitcher: CropStitcher = exportMeta;

      updateNode(node.id, {
        content: dataUrl,
        settings: {
          ...node.settings,
          cropX,
          cropY,
          cropWidth,
          cropHeight,
          _cropStitcher: stitcher,
          _originalNodeId: null,
          cropTargetRatio: activeRatioLabel,
        },
      });

      if (setNodes) {
        const downstreamTargets = connections
          .filter((c) => c.from === node.id && (!c.inputType || c.inputType === 'default'))
          .map((c) => c.to);
        if (downstreamTargets.length > 0) {
          setNodes((prev) =>
            prev.map((n) => {
              if (!downstreamTargets.includes(n.id)) return n;
              if (
                n.type === 'gen-image' ||
                n.type === 'generate-character-image' ||
                n.type === 'generate-scene-image'
              ) {
                const ratioChange = activeRatioLabel
                  ? prepareGenRatioChange(n, !!n.content || hasCompactGenDisplayedMedia(n), activeRatioLabel)
                  : null;
                if (ratioChange?.geometryChanged) clearCanvasNodeSizeLive(n.id);
                const next: Record<string, unknown> = { ...(ratioChange?.updates.settings || n.settings) };
                const ord = n.settings?.inputImageOrder as string[] | undefined;
                if (ord?.length) next.inputImageOrder = undefined;
                return { ...n, ...ratioChange?.updates, settings: next };
              }
              if (n.type !== 'gen-video') return n;
              const ord = n.settings?.inputImageOrder as string[] | undefined;
              if (!ord?.length) return n;
              return { ...n, settings: { ...n.settings, inputImageOrder: undefined } };
            })
          );
        }
      }

      if (setNodes && setConnections && generateId) {
        const nodeId = node.id;
        const nodeX = node.x;
        const nodeY = node.y;
        const nodeW = node.width ?? 320;
        const outConns = connections.filter((c) => c.from === nodeId);
        const downstreamIds = outConns.map((c) => c.to);
        const downstreamNodes = nodes.filter((n) => downstreamIds.includes(n.id));
        const hasGenImage = downstreamNodes.some(
          (n) =>
            n.type === 'gen-image' ||
            n.type === 'generate-character-image' ||
            n.type === 'generate-scene-image'
        );
        if (!hasGenImage) {
          let defaultSettings: Record<string, unknown> = {};
          try {
            const settings = getCurrentModelSettings('Image');
            if (settings) defaultSettings = { ...(settings as unknown as Record<string, unknown>) };
          } catch (e) {
            console.warn('Failed to load model defaults:', e);
          }
          if (activeRatioLabel) {
            defaultSettings.ratio = activeRatioLabel;
          }
          const newId = generateId();
          const newConnId = generateId();
          setTimeout(() => {
            setNodes((prev) => {
              const newNode = createNode(
                newId,
                'gen-image',
                nodeX + nodeW + 80,
                nodeY,
                undefined,
                defaultSettings,
                prev
              );
              // 工厂恢复模型记忆后，再应用本次裁剪比例，避免旧比例覆盖裁剪结果。
              const ratioUpdates = activeRatioLabel
                ? prepareGenRatioChange(newNode, false, activeRatioLabel).updates
                : {};
              return [...prev, { ...newNode, ...ratioUpdates, x: newNode.x, y: newNode.y }];
            });
            setConnections((prev) => [...prev, { id: newConnId, from: nodeId, to: newId }]);
          }, 0);
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '裁剪失败');
    } finally {
      setIsLoading(false);
    }
  }, [
    renderCroppedPng,
    node.id,
    node.settings,
    node.width,
    node.x,
    node.y,
    updateNode,
    nodes,
    connections,
    setNodes,
    setConnections,
    generateId,
    activeRatioLabel,
  ]);

  /** 单独导出裁剪图：右侧新建图片输入节点（不改写本节点 content / 不连绘画） */
  const handleExportCropToInputImage = useCallback(async () => {
    if (!setNodes || !generateId) {
      setError('无法创建图片输入节点');
      return;
    }
    setError(null);
    setIsExporting(true);
    try {
      const { blob, exportMeta } = await renderCroppedPng();
      const wPx = exportMeta.outWidth;
      const hPx = exportMeta.outHeight;

      const { calcInputImageNodeDisplaySize } = await import('../../utils/imageOptimizer');
      const {
        buildDoodleInputImageBaseSettings,
        persistDoodleBlobToInputImageNode,
      } = await import('../../utils/doodleInputImageExport');
      const { OSS_UPLOADING_SETTING_KEY } = await import('../../utils/globalOssMaterial');
      const { isGlobalOssUploadEnabled } = await import('../../utils/mediaHostingOss');

      const displaySize = calcInputImageNodeDisplaySize(wPx, hPx);
      const baseSettings = {
        ...buildDoodleInputImageBaseSettings(blob, wPx, hPx),
        ...(activeRatioLabel ? { ratio: activeRatioLabel } : {}),
        imageSize: `${wPx}×${hPx}`,
        _fromInpaintCrop: node.id,
      };
      const newId = generateId();
      const offset = 80;
      const worldX = node.x + (node.width ?? 340) + offset;
      const worldY = node.y;

      setNodes((prev) => {
        const newNode = createNode(newId, 'input-image', worldX, worldY, undefined, undefined, prev);
        newNode.width = displaySize.width;
        newNode.height = displaySize.height;
        newNode.settings = isGlobalOssUploadEnabled()
          ? { ...baseSettings, [OSS_UPLOADING_SETTING_KEY]: true }
          : baseSettings;
        return [...prev, newNode];
      });

      await persistDoodleBlobToInputImageNode({
        blob,
        nodeId: newId,
        wPx,
        hPx,
        setNodes,
        baseSettings,
        assetId: `inpaint_crop_${newId}`,
        ossFileName: `inpaint_crop_${newId}.png`,
        sourceLabel: 'file://inpaint-crop-export',
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : '导出裁剪图失败');
    } finally {
      setIsExporting(false);
    }
  }, [
    renderCroppedPng,
    setNodes,
    generateId,
    activeRatioLabel,
    node.id,
    node.x,
    node.y,
    node.width,
  ]);

  const updateSetting = useCallback(
    (key: string, value: number | string) => {
      if (key === 'cropX' || key === 'cropY' || key === 'cropWidth' || key === 'cropHeight') {
        manualCropEditRef.current = true;
      }
      updateNode(node.id, {
        settings: { ...node.settings, [key]: value },
      });
    },
    [node.id, node.settings, updateNode]
  );

  const panelClass = `w-full h-full flex flex-col rounded-2xl p-3 overflow-y-auto min-h-0 inpaint-crop-scroll ${
    isDark ? 'bg-transparent' : 'bg-white border border-zinc-200'
  }`;
  const emptyClass = `w-full h-full flex flex-col items-center justify-center rounded-2xl p-4 min-h-0 ${
    isDark ? 'bg-[#1f1f1f]/50 border border-zinc-800' : 'bg-zinc-100 border border-zinc-300'
  }`;
  const inputClass = `min-w-0 w-full h-7 px-2 rounded-md border text-[11px] tabular-nums outline-none focus:border-zinc-400 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
    isDark ? 'bg-white/5 border-white/10 text-zinc-200' : 'bg-zinc-50 border-zinc-200 text-zinc-800'
  }`;

  if (!inputUrl) {
    return (
      <div className={emptyClass}>
        <Scissors size={28} className="mb-2 text-zinc-500" />
        <span className="text-xs text-zinc-500 text-center">{tUi("连接图片输入节点")}</span>
        <span className="text-[10px] text-zinc-500 text-center mt-1">{tUi("在图片上点击 ✂️ 框选裁剪区域")}</span>
      </div>
    );
  }

  return (
    <div className={panelClass} data-inpaint-crop-panel>
      <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 mb-2 shrink-0">
        {[
          { key: 'cropX', label: 'X', value: x, min: 0 },
          { key: 'cropY', label: 'Y', value: y, min: 0 },
          { key: 'cropWidth', label: 'W', value: w, min: 8 },
          { key: 'cropHeight', label: 'H', value: h, min: 8 },
        ].map((field) => (
          <label key={field.key} onMouseDown={(e) => e.stopPropagation()} className={`flex items-center gap-1.5 min-w-0 text-[10px] ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
            <span className="w-3 shrink-0">{field.label}</span>
            <input
              type="number"
              aria-label={field.label}
              min={field.min}
              value={field.value}
              onChange={(e) => updateSetting(field.key, Math.max(field.min, parseInt(e.target.value, 10) || field.min))}
              className={inputClass}
            />
          </label>
        ))}
      </div>

      <div className={`flex items-center justify-between gap-2 mb-2 shrink-0 text-[10px] ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
        <label className="flex items-center gap-1.5 min-w-0" onMouseDown={(e) => e.stopPropagation()}>
          <span className="shrink-0">{tUi("上下文")}</span>
          <input
            type="number"
            aria-label={tUi("上下文")}
            min={0}
            value={contextPixels}
            onChange={(e) => updateSetting('contextPixels', Math.max(0, parseInt(e.target.value, 10) || 0))}
            className={`${inputClass} max-w-16`}
          />
          <span className="shrink-0" title={tUi("px 扩展")}>px</span>
        </label>
        <span className="min-w-0 truncate text-[9px] tabular-nums opacity-70" title={`W ${wAligned} · H ${hAligned}${tUi(" (8倍数)")}`}>
          {w !== wAligned || h !== hAligned ? `→ ${wAligned} × ${hAligned}` : tUi(" (8倍数)")}
        </span>
      </div>

      {localRecommend && (
        <div className={`grid gap-1.5 mb-2 shrink-0 ${displayOptions.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {displayOptions.map((opt, idx) => (
            <div
              key={opt.key}
              className={`min-w-0 flex items-stretch rounded-md text-[10px] border transition-colors focus-within:ring-1 focus-within:ring-zinc-400 ${
                selectedRecommendIdx === idx || displayOptions.length === 1
                  ? isDark
                    ? 'border-white/20 bg-white/10 text-zinc-100'
                    : 'border-zinc-300 bg-zinc-100 text-zinc-900'
                  : isDark
                    ? 'border-white/5 text-zinc-400 hover:bg-white/5'
                    : 'border-zinc-200 text-zinc-600 hover:bg-zinc-50'
              }`}
            >
              <button
                type="button"
                aria-pressed={selectedRecommendIdx === idx || displayOptions.length === 1}
                title={`${tUi(opt.label)}\nX ${opt.x} · Y ${opt.y} · W ${opt.w} · H ${opt.h}\n${opt.reason || ''}`}
                onClick={() => selectRecommendOption(idx, opt)}
                className={`min-w-0 flex-1 flex px-2 ${displayOptions.length > 1 ? 'flex-col items-start gap-0.5 py-1' : 'items-center justify-between gap-2 py-2'}`}
              >
                <span className="max-w-full truncate">{tUi(opt.label)}</span>
                <span className="shrink-0 text-[9px] tabular-nums opacity-70">{opt.w}×{opt.h}</span>
              </button>
            </div>
          ))}
        </div>
      )}

      {error && (
        <div role="alert" className="flex items-start gap-1.5 mb-2 text-red-500 text-[10px] shrink-0">
          <AlertCircle size={12} className="shrink-0 mt-0.5" />
          <span className="break-words min-w-0">{error}</span>
        </div>
      )}

      <div className="flex items-stretch gap-1.5 shrink-0">
        <button
          type="button"
          onClick={handleApplyCrop}
          disabled={isLoading || isExporting}
          className={`flex-1 min-w-0 h-8 rounded-md text-[11px] font-medium flex items-center justify-center gap-1.5 ${
            isDark
              ? 'bg-zinc-700 hover:bg-zinc-600 text-zinc-100 disabled:opacity-50'
              : 'bg-zinc-200 hover:bg-zinc-300 text-zinc-800 disabled:opacity-50'
          }`}
        >
          {isLoading ? <Loader2 size={13} className="animate-spin" /> : <Scissors size={13} />}
          {tUi("应用裁剪")}
        </button>
        <button
          type="button"
          onClick={handleExportCropToInputImage}
          disabled={isLoading || isExporting || !setNodes || !generateId}
          title={tUi("将当前裁剪区域导出到右侧图片输入节点")}
          className={`shrink-0 px-2.5 h-8 rounded-md text-[11px] flex items-center justify-center gap-1 border ${
            isDark
              ? 'border-white/10 hover:bg-white/5 text-zinc-300 disabled:opacity-50'
              : 'border-zinc-200 hover:bg-zinc-50 text-zinc-700 disabled:opacity-50'
          }`}
        >
          {isExporting ? <Loader2 size={13} className="animate-spin" /> : <ImagePlus size={13} />}
          {tUi("导出裁剪")}
        </button>
      </div>

      {(sourceSelection || node.content) && (
        <div
          className={`flex items-center gap-1.5 mt-2 text-[9px] min-w-0 shrink-0 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}
          title={node.content ? tUi("裁剪局部重绘、图片输入-原图") : undefined}
        >
          <span className={`w-1 h-1 rounded-full shrink-0 ${sourceSelection ? 'bg-green-500/80' : 'bg-current'}`} />
          <span className="truncate">{sourceSelection ? tUi("已从图片输入节点框选") : tUi("裁剪局部重绘、图片输入-原图")}</span>
        </div>
      )}
    </div>
  );
};

export default InpaintCropNodeInline;

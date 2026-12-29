/**
 * FreeCropOverlay - 画布内嵌自由裁切模式（方案 C）
 * 不弹窗，在画布上进入裁切模式：源节点上或画布中央显示图片，用户拖拽绘制一块矩形，确认后裁切并生成 1 个 input-image 节点
 * 支持常用裁切比例预设，便于直接按比例裁切后二次生图
 */

import React, { useState, useRef, useEffect, useCallback } from 'react';
import type { CanvasNode } from '../../types';
import { cropImageByRect, type CroppedImage, type CropRect } from '../../utils/helpers';
import { contentStore } from '../../utils/contentStore';
import { Check, X, RotateCcw } from 'lucide-react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


/** 跨会话持久化：上次选择的裁切比例，再次打开裁切时恢复 */
let lastFreeCropAspectRatio: number | null = null;

/** 常用裁切比例预设：label 显示名，value = width/height（宽高比） */
const CROP_ASPECT_PRESETS: { label: string; value: number | null }[] = [
  { label: '自由', value: null },
  { label: '1:1', value: 1 },
  { label: '4:3', value: 4 / 3 },
  { label: '3:2', value: 3 / 2 },
  { label: '16:9', value: 16 / 9 },
  { label: '9:16', value: 9 / 16 },
  { label: '2:3', value: 2 / 3 },
  { label: '3:4', value: 3 / 4 },
  { label: '21:9', value: 21 / 9 },
];

export interface FreeCropState {
  active: boolean;
  imageUrl: string;
  sourceNode?: CanvasNode;
}

interface FreeCropOverlayProps {
  state: FreeCropState | null;
  onClose: () => void;
  view: { x: number; y: number; zoom: number };
  canvasRef: React.RefObject<HTMLDivElement | null>;
  setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
  generateId: () => string;
  isDark: boolean;
}

export function FreeCropOverlay({
  state,
  onClose,
  view,
  canvasRef,
  setNodes,
  generateId,
  isDark,
}: FreeCropOverlayProps) {
    useUiLanguage();
  const [imgSize, setImgSize] = useState<{ w: number; h: number } | null>(null);
  const [rect, setRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [start, setStart] = useState<{ x: number; y: number } | null>(null);
  const [isCropping, setIsCropping] = useState(false);
  /** 当前选中的裁切比例，null 表示自由比例；打开时从 lastFreeCropAspectRatio 恢复 */
  const [aspectRatio, setAspectRatio] = useState<number | null>(() => lastFreeCropAspectRatio);
  const containerRef = useRef<HTMLDivElement>(null);
  const imageAreaRef = useRef<HTMLDivElement>(null); // 仅图片区域，用于坐标换算
  const imgRef = useRef<HTMLImageElement>(null);

  const active = state?.active && state?.imageUrl;
  useEffect(() => {
    if (active && lastFreeCropAspectRatio !== null) {
      setAspectRatio(lastFreeCropAspectRatio);
    }
  }, [active]);
  const imageUrl = state?.imageUrl ?? '';
  const sourceNode = state?.sourceNode;

  // 计算裁切区域在画布上的位置（覆盖源节点或居中）
  const getOverlayStyle = useCallback((): React.CSSProperties => {
    if (!canvasRef.current) return {};
    const rect = canvasRef.current.getBoundingClientRect();
    if (sourceNode) {
      const left = rect.left + view.x + sourceNode.x * view.zoom;
      const top = rect.top + view.y + sourceNode.y * view.zoom;
      const width = sourceNode.width * view.zoom;
      const height = sourceNode.height * view.zoom;
      return { position: 'fixed' as const, left, top, width, height, zIndex: 100 };
    }
    const pad = 80;
    const maxW = rect.width - pad * 2;
    const maxH = rect.height - pad * 2;
    const left = rect.left + pad;
    const top = rect.top + pad;
    return { position: 'fixed' as const, left, top, width: maxW, height: maxH, zIndex: 100 };
  }, [canvasRef, view, sourceNode]);

  // 图片尺寸由 <img> onLoad 设置

  // ESC 退出
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, onClose]);

  const imageAreaRect = imageAreaRef.current?.getBoundingClientRect();
  const overlayRect = containerRef.current?.getBoundingClientRect();
  const displayRect = (() => {
    const cr = imageAreaRect ?? overlayRect;
    if (!cr || !imgSize?.w || !imgSize.h) return null;
    const cw = cr.width;
    const ch = cr.height;
    const ar = imgSize.w / imgSize.h;
    let dw: number, dh: number;
    if (cw / ch > ar) {
      dh = ch;
      dw = ch * ar;
    } else {
      dw = cw;
      dh = cw / ar;
    }
    return {
      left: cr.left + (cw - dw) / 2,
      top: cr.top + (ch - dh) / 2,
      width: dw,
      height: dh,
    };
  })();

  const clientToImage = useCallback(
    (clientX: number, clientY: number): { x: number; y: number } | null => {
      if (!displayRect || !imgSize?.w || !imgSize.h) return null;
      const nx = (clientX - displayRect.left) / displayRect.width;
      const ny = (clientY - displayRect.top) / displayRect.height;
      if (nx < 0 || nx > 1 || ny < 0 || ny > 1) return null;
      return { x: nx * imgSize.w, y: ny * imgSize.h };
    },
    [displayRect, imgSize]
  );

  const onMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (!imgSize || isCropping) return;
      const p = clientToImage(e.clientX, e.clientY);
      if (p) {
        setDrawing(true);
        setStart(p);
        setRect({ x: p.x, y: p.y, w: 0, h: 0 });
      }
    },
    [imgSize, isCropping, clientToImage]
  );

  const onMouseMove = useCallback(
    (e: React.MouseEvent) => {
      if (!drawing || !start || !imgSize) return;
      const p = clientToImage(e.clientX, e.clientY);
      if (p) {
        const r = aspectRatio;
        let x: number, y: number, w: number, h: number;
        if (r == null) {
          x = Math.min(start.x, p.x);
          y = Math.min(start.y, p.y);
          w = Math.abs(p.x - start.x);
          h = Math.abs(p.y - start.y);
        } else {
          const dx = Math.abs(p.x - start.x);
          const dy = Math.abs(p.y - start.y);
          const x0 = Math.min(start.x, p.x);
          const y0 = Math.min(start.y, p.y);
          if (r >= 1) {
            w = Math.min(dx, dy * r);
            h = w / r;
          } else {
            h = Math.min(dy, dx / r);
            w = h * r;
          }
          x = x0;
          y = y0;
        }
        // 限制在图片范围内
        if (imgSize.w > 0 && imgSize.h > 0) {
          w = Math.min(w, imgSize.w - x);
          h = Math.min(h, imgSize.h - y);
          x = Math.max(0, x);
          y = Math.max(0, y);
          w = Math.max(0, w);
          h = Math.max(0, h);
        }
        setRect({ x, y, w, h });
      }
    },
    [drawing, start, imgSize, clientToImage, aspectRatio]
  );

  const onMouseUp = useCallback(() => {
    if (!drawing || !rect) return;
    if (rect.w < 4 || rect.h < 4) setRect(null);
    setDrawing(false);
    setStart(null);
  }, [drawing, rect]);

  const handleConfirm = useCallback(async () => {
    if (!rect || rect.w < 4 || rect.h < 4 || !imageUrl || !imgSize) return;
    setIsCropping(true);
    try {
      const cropRect: CropRect = {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        w: Math.round(Math.min(rect.w, imgSize.w - rect.x)),
        h: Math.round(Math.min(rect.h, imgSize.h - rect.y)),
      };
      const cropped: CroppedImage = await cropImageByRect(imageUrl, cropRect);
      // 转为可存储的 data URL（裁切结果可能是 blob URL），存入 contentStore，节点用 content_ref 以便画布显示缩略图、下载/灯箱用原图
      let dataUrl = cropped.url;
      if (cropped.url.startsWith('blob:')) {
        const res = await fetch(cropped.url);
        const blob = await res.blob();
        dataUrl = await new Promise<string>((resolve, reject) => {
          const fr = new FileReader();
          fr.onload = () => resolve(fr.result as string);
          fr.onerror = reject;
          fr.readAsDataURL(blob);
        });
        try { URL.revokeObjectURL(cropped.url); } catch { /* ignore */ }
      }
      const contentId = await contentStore.store(dataUrl);
      const contentRef = contentStore.createRef(contentId);
      const originX = sourceNode ? sourceNode.x + sourceNode.width + 20 : 100;
      const originY = sourceNode ? sourceNode.y : 100;
      const nodeWidth = Math.min(320, Math.max(150, cropped.width));
      const nodeHeight = Math.min(320, Math.max(150, cropped.height));
      const newNode: CanvasNode = {
        id: generateId(),
        type: 'input-image',
        x: originX,
        y: originY,
        width: nodeWidth,
        height: nodeHeight,
        content: contentRef,
        prompt: '',
        settings: { dimensions: { w: cropped.width, h: cropped.height } },
      };
      setNodes((prev) => [...prev, newNode]);
      onClose();
    } catch (e) {
      console.error('[FreeCropOverlay] crop failed:', e);
    } finally {
      setIsCropping(false);
    }
  }, [rect, imageUrl, imgSize, sourceNode, generateId, setNodes, onClose]);

  const handleRedraw = useCallback(() => {
    setRect(null);
    setStart(null);
    setDrawing(false);
  }, []);

  if (!active) return null;

  const overlayStyle = getOverlayStyle();
  const rectPx = displayRect && rect && imgSize
    ? {
        left: displayRect.left + (rect.x / imgSize.w) * displayRect.width,
        top: displayRect.top + (rect.y / imgSize.h) * displayRect.height,
        width: (rect.w / imgSize.w) * displayRect.width,
        height: (rect.h / imgSize.h) * displayRect.height,
      }
    : null;

  return (
    <>
      <div
        role="presentation"
        className="fixed inset-0 z-[99] bg-black/50"
        onClick={(e) => e.target === e.currentTarget && onClose()}
        onMouseUp={onMouseUp}
        onMouseLeave={onMouseUp}
      />
      <div
        ref={containerRef}
        className={`overflow-hidden rounded-lg border-2 shadow-2xl ${isDark ? 'border-amber-500/60 bg-zinc-900' : 'border-amber-500 bg-white'}`}
        style={overlayStyle}
        onMouseDown={onMouseDown}
        onMouseMove={onMouseMove}
        onMouseUp={onMouseUp}
      >
        <div ref={imageAreaRef} className="absolute inset-0 flex items-center justify-center bg-black/20 p-1 pb-14">
          <img
            ref={imgRef}
            src={imageUrl}
            alt={tUi("裁切源")}
            className="max-h-full max-w-full object-contain select-none"
            draggable={false}
            onLoad={(e) => {
              const img = e.currentTarget;
              setImgSize({ w: img.naturalWidth, h: img.naturalHeight });
            }}
          />
        </div>
        {rectPx && rect && rect.w >= 4 && rect.h >= 4 && overlayRect && (
          <div
            className="pointer-events-none absolute border-2 border-blue-400 bg-blue-400/20"
            style={{
              left: rectPx.left - overlayRect.left,
              top: rectPx.top - overlayRect.top,
              width: rectPx.width,
              height: rectPx.height,
            }}
          />
        )}
        <div
          className={`absolute bottom-0 left-0 right-0 flex flex-col border-t ${isDark ? 'border-zinc-700 bg-zinc-900/95' : 'border-zinc-200 bg-white/95'}`}
          onClick={(e) => e.stopPropagation()}
        >
          {/* 常用裁切比例 */}
          <div className={`flex flex-wrap items-center justify-center gap-1 border-b px-2 py-1.5 ${isDark ? 'border-zinc-700' : 'border-zinc-200'}`}>
            <span className={`mr-1 text-[10px] ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>{tUi("比例：")}</span>
            {CROP_ASPECT_PRESETS.map((preset) => (
              <button
                key={tUi(preset.label)}
                type="button"
                onClick={() => {
                  lastFreeCropAspectRatio = preset.value;
                  setAspectRatio(preset.value);
                }}
                className={`rounded px-2 py-0.5 text-[10px] font-medium transition-colors ${
                  aspectRatio === preset.value
                    ? isDark ? 'bg-amber-500/60 text-white' : 'bg-amber-500 text-white'
                    : isDark ? 'text-zinc-400 hover:bg-zinc-700 hover:text-zinc-200' : 'text-zinc-600 hover:bg-zinc-200'
                }`}
                title={preset.value == null ? tUi("自由拖拽比例") : tUi("固定比例 {0}", preset.label)}
              >
                {tUi(preset.label)}
              </button>
            ))}
          </div>
          <div className="flex items-center justify-center gap-2 py-2">
          <button
            type="button"
            onClick={handleRedraw}
            className={`flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium ${isDark ? 'text-zinc-300 hover:bg-zinc-700' : 'text-zinc-600 hover:bg-zinc-200'}`}
          >
            <RotateCcw size={14} />{tUi(" 重画")}</button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={!rect || rect.w < 4 || rect.h < 4 || isCropping}
            className="flex items-center gap-1 rounded-lg bg-blue-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-600 disabled:opacity-50"
          >
            {isCropping ? tUi("裁切中…") : <><Check size={14} />{tUi(" 确认裁切")}</>}
          </button>
          <button
            type="button"
            onClick={onClose}
            className={`flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium ${isDark ? 'text-zinc-300 hover:bg-zinc-700' : 'text-zinc-600 hover:bg-zinc-200'}`}
          >
            <X size={14} />{tUi(" 取消")}</button>
        </div>
        </div>
        <div
          className={`absolute left-0 right-0 top-0 rounded-t-lg px-2 py-1 text-center text-[10px] ${isDark ? 'bg-amber-500/20 text-amber-400' : 'bg-amber-100 text-amber-800'}`}
        >
          {tUi("自由裁切：选择比例后拖拽绘制裁切区域，确认即可二次生图")}</div>
      </div>
    </>
  );
}

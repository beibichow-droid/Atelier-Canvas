/**
 * 调色编辑全屏面板 — 与 LUT 同款圆弧窗口：毛玻璃底 + 圆角预览 + 右侧圆角栏
 */

import React, { useState, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useImageGradePreview } from '../../hooks/useImageGradePreview';
import { useCanvasContainerRect } from '../../hooks/useCanvasContainerRect';
import {
  X,
  RotateCcw,
  Loader2,
  ChevronRight,
  Eye,
  EyeOff,
  Pipette,
  Upload,
  Download,
} from 'lucide-react';
import type {
  CalibrationParams,
  ColorAdjustLutParams,
  ColorAdjustParams,
  ColorGradingParams,
  CurveChannel,
  HslMixerParams,
  LensBlurParams,
  OpticsParams,
} from '../../utils/colorAdjustProcessor';
import {
  DEFAULT_CALIBRATION,
  DEFAULT_COLOR_ADJUST_LUT,
  DEFAULT_COLOR_ADJUST_PARAMS,
  DEFAULT_COLOR_GRADE,
  DEFAULT_HSL_MIXER,
  DEFAULT_LENS_BLUR,
  DEFAULT_OPTICS,
  mergeColorAdjustParams,
  isColorAdjustDefault,
  whiteBalanceFromSample,
} from '../../utils/colorAdjustProcessor';
import { downloadColorAdjustXmp } from '../../utils/colorAdjustXmp';
import { useColorAdjustFileImport } from './colorAdjust/useColorAdjustFileImport';
import {
  evaluateCurveSpline,
  nearestPointOnCurve,
  isDefaultCurve,
  sampleCurveSpline,
  DEFAULT_CURVE_POINTS,
  type CurvePoint,
} from '../../utils/colorAdjustCurves';
import {
  BUILTIN_COLOR_PRESETS,
  getBuiltinPresetById,
  paramsMatchBuiltinPreset,
  type BuiltinColorPreset,
} from '../../utils/colorAdjustBuiltinPresets';
import { ImageComparisonSlider } from './ImageComparisonSlider';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export interface ColorAdjustPanelProps {
  imageContent: string;
  isDark: boolean;
  /** 原图解析中（本地缓存 / OSS 原图） */
  imageLoading?: boolean;
  savedParams?: ColorAdjustParams;
  onClose: (draftParams?: ColorAdjustParams) => void;
  onApply: (params: ColorAdjustParams, resultDataUrl: string) => void | Promise<void>;
  onParamsChange?: (params: ColorAdjustParams) => void;
}

interface SliderDef {
  key: keyof ColorAdjustParams;
  label: string;
  min: number;
  max: number;
  gradient?: string;
}

const LIGHT_SLIDERS: SliderDef[] = [
  { key: 'light', label: '亮度', min: -100, max: 100 },
  { key: 'exposure', label: '曝光', min: -100, max: 100 },
  { key: 'contrast', label: '对比度', min: -100, max: 100 },
  { key: 'highlights', label: '高光', min: -100, max: 100 },
  { key: 'shadows', label: '阴影', min: -100, max: 100 },
  { key: 'whites', label: '白色', min: -100, max: 100 },
  { key: 'blacks', label: '黑色', min: -100, max: 100 },
];

const COLOR_SLIDERS: SliderDef[] = [
  { key: 'temperature', label: '色温', min: -100, max: 100, gradient: 'linear-gradient(90deg,#38bdf8,#fef08a)' },
  { key: 'tint', label: '色调', min: -100, max: 100, gradient: 'linear-gradient(90deg,#4ade80,#f472b6)' },
  { key: 'vibrance', label: '自然饱和度', min: -100, max: 100 },
  { key: 'saturation', label: '饱和度', min: -100, max: 100 },
  { key: 'hue', label: '色相', min: -100, max: 100, gradient: 'linear-gradient(90deg,red,yellow,lime,cyan,blue,magenta,red)' },
];

const DETAIL_SLIDERS: SliderDef[] = [
  { key: 'sharpness', label: '锐化', min: 0, max: 100 },
  { key: 'clarity', label: '清晰度', min: -100, max: 100 },
];

const EFFECT_SLIDERS: SliderDef[] = [
  { key: 'vignette', label: '晕影', min: -100, max: 100 },
  { key: 'softLight', label: '柔光', min: 0, max: 100 },
  { key: 'glow', label: '辉光', min: 0, max: 100 },
];

type SectionId = 'light' | 'color' | 'effect' | 'curves' | 'mixer' | 'grade' | 'detail' | 'optics' | 'lensBlur' | 'calibration' | 'lut';

const SECTIONS: { id: SectionId; title: string; sliders?: SliderDef[] }[] = [
  { id: 'light', title: '光影', sliders: LIGHT_SLIDERS },
  { id: 'color', title: '颜色', sliders: COLOR_SLIDERS },
  { id: 'effect', title: '效果', sliders: EFFECT_SLIDERS },
  { id: 'curves', title: '曲线' },
  { id: 'mixer', title: '混色器' },
  { id: 'grade', title: '颜色分级' },
  { id: 'detail', title: '细节', sliders: DETAIL_SLIDERS },
  { id: 'optics', title: '光学' },
  { id: 'lensBlur', title: '镜头模糊' },
  { id: 'calibration', title: '校准' },
  { id: 'lut', title: 'LUT' },
];

const SECTION_KEYS: Record<SectionId, (keyof typeof DEFAULT_COLOR_ADJUST_PARAMS)[]> = {
  light: ['light', 'exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks'],
  color: ['temperature', 'tint', 'vibrance', 'saturation', 'hue'],
  effect: ['vignette', 'softLight', 'glow'],
  detail: ['sharpness', 'clarity'],
  curves: [],
  mixer: [],
  grade: [],
  optics: [],
  lensBlur: [],
  calibration: [],
  lut: [],
};

const OPTICS_SLIDERS: { key: keyof OpticsParams; label: string; min: number; max: number }[] = [
  { key: 'distortion', label: '畸变', min: -100, max: 100 },
  { key: 'caRed', label: '红青边', min: -100, max: 100 },
  { key: 'caBlue', label: '蓝黄边', min: -100, max: 100 },
];

const BLUR_SLIDERS: { key: keyof LensBlurParams; label: string; min: number; max: number }[] = [
  { key: 'amount', label: '数量', min: 0, max: 100 },
  { key: 'focal', label: '焦点', min: 0, max: 100 },
  { key: 'highlights', label: '高光', min: 0, max: 100 },
];

const CAL_SLIDERS: { key: keyof CalibrationParams; label: string; min: number; max: number }[] = [
  { key: 'shadowTint', label: '阴影色调', min: -100, max: 100 },
  { key: 'redHue', label: '红原色相', min: -100, max: 100 },
  { key: 'redSat', label: '红原饱和', min: -100, max: 100 },
  { key: 'greenHue', label: '绿原色相', min: -100, max: 100 },
  { key: 'greenSat', label: '绿原饱和', min: -100, max: 100 },
  { key: 'blueHue', label: '蓝原色相', min: -100, max: 100 },
  { key: 'blueSat', label: '蓝原饱和', min: -100, max: 100 },
];

const MIXER_SLIDERS: { key: keyof HslMixerParams; label: string; gradient: string }[] = [
  { key: 'red', label: '红', gradient: 'linear-gradient(90deg,#7f1d1d,#ef4444)' },
  { key: 'orange', label: '橙', gradient: 'linear-gradient(90deg,#7c2d12,#f97316)' },
  { key: 'yellow', label: '黄', gradient: 'linear-gradient(90deg,#713f12,#eab308)' },
  { key: 'green', label: '绿', gradient: 'linear-gradient(90deg,#14532d,#22c55e)' },
  { key: 'aqua', label: '青', gradient: 'linear-gradient(90deg,#155e75,#22d3ee)' },
  { key: 'blue', label: '蓝', gradient: 'linear-gradient(90deg,#1e3a8a,#3b82f6)' },
  { key: 'purple', label: '紫', gradient: 'linear-gradient(90deg,#581c87,#a855f7)' },
  { key: 'magenta', label: '品红', gradient: 'linear-gradient(90deg,#831843,#ec4899)' },
];

const GRADE_ZONES: { title: string; hue: keyof ColorGradingParams; sat: keyof ColorGradingParams; lum: keyof ColorGradingParams }[] = [
  { title: '阴影', hue: 'shadowsHue', sat: 'shadowsSat', lum: 'shadowsLum' },
  { title: '中间调', hue: 'midsHue', sat: 'midsSat', lum: 'midsLum' },
  { title: '高光', hue: 'highlightsHue', sat: 'highlightsSat', lum: 'highlightsLum' },
];

function maskBypassed(
  params: ColorAdjustParams,
  bypassed: Partial<Record<SectionId, boolean>>,
): ColorAdjustParams {
  const next: ColorAdjustParams = { ...params };
  (Object.keys(SECTION_KEYS) as SectionId[]).forEach((id) => {
    if (!bypassed[id]) return;
    SECTION_KEYS[id].forEach((k) => {
      next[k] = DEFAULT_COLOR_ADJUST_PARAMS[k];
    });
    if (id === 'curves') next.curves = undefined;
    if (id === 'mixer') next.hslMixer = undefined;
    if (id === 'grade') next.colorGrade = undefined;
    if (id === 'optics') next.optics = undefined;
    if (id === 'lensBlur') next.lensBlur = undefined;
    if (id === 'calibration') next.calibration = undefined;
    if (id === 'lut') next.lut = undefined;
  });
  return next;
}

async function sampleContainedRgb(
  src: string,
  box: HTMLElement,
  clientX: number,
  clientY: number,
): Promise<{ r: number; g: number; b: number } | null> {
  const img = new Image();
  if (!src.startsWith('blob:') && !src.startsWith('data:')) img.crossOrigin = 'anonymous';
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('sample failed'));
    img.src = src;
  });
  const rect = box.getBoundingClientRect();
  const scale = Math.min(rect.width / img.naturalWidth, rect.height / img.naturalHeight);
  const dw = img.naturalWidth * scale;
  const dh = img.naturalHeight * scale;
  const left = rect.left + (rect.width - dw) / 2;
  const top = rect.top + (rect.height - dh) / 2;
  const px = Math.round((clientX - left) / scale);
  const py = Math.round((clientY - top) / scale);
  if (px < 0 || py < 0 || px >= img.naturalWidth || py >= img.naturalHeight) return null;
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(img, px, py, 1, 1, 0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return { r, g, b };
}

function initParams(saved?: ColorAdjustParams): ColorAdjustParams {
  return mergeColorAdjustParams(DEFAULT_COLOR_ADJUST_PARAMS, saved);
}

function sectionHasEdits(id: SectionId, params: ColorAdjustParams): boolean {
  const keys = SECTION_KEYS[id];
  if (keys.length > 0) {
    return keys.some((k) => (params[k] ?? DEFAULT_COLOR_ADJUST_PARAMS[k]) !== DEFAULT_COLOR_ADJUST_PARAMS[k]);
  }
  if (id === 'curves') {
    if (!params.curves) return false;
    return Object.values(params.curves).some((pts) => pts && pts.length > 0 && !isDefaultCurve(pts));
  }
  if (id === 'mixer') {
    return Boolean(params.hslMixer && Object.values(params.hslMixer).some((v) => v !== 0));
  }
  if (id === 'grade') {
    return Boolean(params.colorGrade && Object.values(params.colorGrade).some((v) => v !== 0));
  }
  if (id === 'optics') {
    return Boolean(params.optics && Object.values(params.optics).some((v) => v !== 0));
  }
  if (id === 'lensBlur') {
    return Boolean(params.lensBlur && Object.values(params.lensBlur).some((v) => v !== 0));
  }
  if (id === 'calibration') {
    return Boolean(params.calibration && Object.values(params.calibration).some((v) => v !== 0));
  }
  if (id === 'lut') {
    return Boolean(params.lut?.customName || params.lut?.cubeText);
  }
  return false;
}

function HistogramStrip({
  rgb,
}: {
  rgb: { r: number[]; g: number[]; b: number[] } | null;
}) {
    useUiLanguage();
  const ref = useRef<HTMLCanvasElement>(null);

  useLayoutEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const draw = () => {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (w <= 0 || h <= 0) return;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      if (!rgb) return;
      ctx.globalCompositeOperation = 'lighter';
      const paint = (hist: number[], color: string) => {
        if (!hist.length) return;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(0, h);
        const step = hist.length > 1 ? w / (hist.length - 1) : w;
        for (let i = 0; i < hist.length; i++) {
          const x = i * step;
          const y = h - Math.min(1, hist[i]) * (h - 2);
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w, h);
        ctx.closePath();
        ctx.fill();
      };
      paint(rgb.r, 'rgba(255,95,87,0.48)');
      paint(rgb.g, 'rgba(52,199,89,0.44)');
      paint(rgb.b, 'rgba(64,156,255,0.48)');
      ctx.globalCompositeOperation = 'source-over';
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [rgb]);

  return <canvas ref={ref} className="block h-11 w-full" />;
}

function AdjustSlider({
  def,
  value,
  onChange,
  isDark,
  defaultValue = 0,
}: {
  def: SliderDef;
  value: number;
  onChange: (v: number) => void;
  isDark: boolean;
  defaultValue?: number;
}) {
    useUiLanguage();
  const bipolar = def.min < 0;
  const span = def.max - def.min;
  const pct = span === 0 ? 0 : ((value - def.min) / span) * 100;
  const isModified = value !== defaultValue;
  const fill = bipolar
    ? value >= 0
      ? { left: '50%', width: `${(value / def.max) * 50}%` }
      : { left: `${50 + (value / Math.abs(def.min)) * 50}%`, width: `${(-value / Math.abs(def.min)) * 50}%` }
    : { left: '0%', width: `${pct}%` };

  const handleReset = () => {
    if (value !== defaultValue) onChange(defaultValue);
  };

  return (
    <div className="group/slider flex items-center gap-2 py-[3px]">
      <span
        onDoubleClick={handleReset}
        title={tUi("双击复位")}
        className={`w-[3.5rem] shrink-0 cursor-default truncate text-[11px] transition-colors ${
          isModified
            ? isDark ? 'text-zinc-200 font-medium' : 'text-zinc-800 font-medium'
            : isDark ? 'text-zinc-400 group-hover/slider:text-zinc-300' : 'text-zinc-500 group-hover/slider:text-zinc-700'
        }`}
      >
        {tUi(def.label)}
      </span>
      <div className="relative h-4 min-w-0 flex-1" onDoubleClick={handleReset}>
        <div
          className={`pointer-events-none absolute left-0 right-0 top-1/2 h-[3.5px] -translate-y-1/2 rounded-full ${
            isDark ? 'bg-white/[0.14]' : 'bg-black/[0.14]'
          }`}
        />
        {def.gradient && (
          <div
            className="pointer-events-none absolute left-0 right-0 top-1/2 h-[3.5px] -translate-y-1/2 rounded-full opacity-80"
            style={{ background: def.gradient }}
          />
        )}
        {!def.gradient && (
          <div
            className={`pointer-events-none absolute top-1/2 h-[3.5px] -translate-y-1/2 rounded-full transition-colors ${
              isDark ? 'bg-white/80' : 'bg-zinc-800/80'
            }`}
            style={fill}
          />
        )}
        {bipolar && (
          <div
            className={`pointer-events-none absolute left-1/2 top-1/2 h-[7px] w-px -translate-x-1/2 -translate-y-1/2 rounded-full ${
              isDark ? 'bg-white/30' : 'bg-black/25'
            }`}
          />
        )}
        <input
          type="range"
          min={def.min}
          max={def.max}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          onDoubleClick={handleReset}
          className={`absolute inset-0 w-full cursor-pointer appearance-none bg-transparent [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:transition-transform [&::-webkit-slider-thumb]:duration-100 hover:[&::-webkit-slider-thumb]:scale-110 active:[&::-webkit-slider-thumb]:scale-115 ${
            isDark
              ? '[&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:shadow-[0_1px_4px_rgba(0,0,0,0.5),0_0_0_0.5px_rgba(0,0,0,0.2)]'
              : '[&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:shadow-[0_1px_4px_rgba(0,0,0,0.28),0_0_0_0.5px_rgba(0,0,0,0.16)]'
          }`}
        />
      </div>
      <span
        onDoubleClick={handleReset}
        className={`w-7 shrink-0 text-right text-[10.5px] tabular-nums transition-colors ${
          isModified
            ? isDark ? 'font-medium text-zinc-100' : 'font-medium text-zinc-900'
            : isDark ? 'text-zinc-400' : 'text-zinc-500'
        }`}
      >
        {value}
      </span>
    </div>
  );
}

function CurvesEditor({
  channel,
  points,
  onChange,
  onChannelChange,
  onResetChannel,
  isDark,
  histogram,
}: {
  channel: CurveChannel;
  points: CurvePoint[];
  onChange: (pts: CurvePoint[]) => void;
  onChannelChange: (ch: CurveChannel) => void;
  onResetChannel: () => void;
  isDark: boolean;
  histogram: number[];
}) {
    useUiLanguage();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  const sorted = useMemo(
    () => [...points].sort((a, b) => a[0] - b[0]),
    [points],
  );

  const isLinear = useMemo(() => isDefaultCurve(sorted), [sorted]);
  const histogramData = histogram.length === 256 ? histogram : [];

  const clientToNorm = useCallback((clientX: number, clientY: number): [number, number] => {
    const container = containerRef.current;
    if (!container) return [0, 0];
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return [0, 0];
    const x = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, 1 - (clientY - rect.top) / rect.height));
    return [x, y];
  }, []);

  const updatePoint = useCallback(
    (idx: number, nx: number, ny: number) => {
      const next = sorted.map((p) => [...p] as CurvePoint);
      const last = next.length - 1;
      if (idx === 0) {
        next[0] = [0, ny];
      } else if (idx === last) {
        next[last] = [1, ny];
      } else {
        const minX = next[idx - 1][0] + 0.01;
        const maxX = next[idx + 1][0] - 0.01;
        next[idx] = [Math.max(minX, Math.min(maxX, nx)), ny];
      }
      onChange(next);
    },
    [onChange, sorted],
  );

  // Canvas 绘制
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);

    const w = rect.width;
    const h = rect.height;

    // 清空画布
    ctx.fillStyle = isDark ? 'rgba(0,0,0,0.38)' : 'rgba(255,255,255,0.85)';
    ctx.fillRect(0, 0, w, h);

    // 网格线
    ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      const pos = (i / 4) * w;
      ctx.beginPath();
      ctx.moveTo(pos, 0);
      ctx.lineTo(pos, h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, pos);
      ctx.lineTo(w, pos);
      ctx.stroke();
    }

    // 绘制直方图
    ctx.fillStyle = isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.07)';
    const barW = w / histogramData.length;
    histogramData.forEach((val, i) => {
      const barH = val * h;
      ctx.fillRect(i * barW, h - barH, barW, barH);
    });

    // 对角线参考
    ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.18)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(w, 0);
    ctx.stroke();
    ctx.setLineDash([]);

    // 绘制曲线
    const curveColor =
      channel === 'r' ? '#ff5f57' : channel === 'g' ? '#34c759' : channel === 'b' ? '#409cff' : isDark ? '#ffffff' : '#18181b';
    if (sorted.length >= 2) {
      ctx.strokeStyle = curveColor;
      ctx.lineWidth = isLinear ? 1.5 : 2;
      ctx.globalAlpha = isLinear ? 0.55 : 0.95;
      ctx.beginPath();

      const samples = sampleCurveSpline(sorted, 100);
      samples.forEach((pt, i) => {
        const px = pt[0] * w;
        const py = (1 - pt[1]) * h;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // macOS 风格圆形控制点（端点内缩避免被画布边缘裁切）
    sorted.forEach((pt, idx) => {
      const r = dragIdx === idx ? 5.5 : 4;
      const pad = r + 1.5;
      const px = Math.max(pad, Math.min(w - pad, pt[0] * w));
      const py = Math.max(pad, Math.min(h - pad, (1 - pt[1]) * h));

      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fillStyle = isDark ? '#ffffff' : '#18181b';
      ctx.fill();
      ctx.lineWidth = dragIdx === idx ? 2 : 1.25;
      ctx.strokeStyle = isDark ? 'rgba(0,0,0,0.45)' : 'rgba(255,255,255,0.9)';
      ctx.stroke();
    });
  }, [sorted, dragIdx, isDark, isLinear, histogramData, channel]);

  // 拖动逻辑
  useEffect(() => {
    if (dragIdx === null) return;

    const onMove = (e: PointerEvent) => {
      const [nx, ny] = clientToNorm(e.clientX, e.clientY);
      updatePoint(dragIdx, nx, ny);
    };
    const onUp = () => setDragIdx(null);

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);

    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [dragIdx, sorted, clientToNorm, updatePoint]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (dragIdx !== null || sorted.length >= 14) return;

    const [x, y] = clientToNorm(e.clientX, e.clientY);
    const nearest = nearestPointOnCurve(sorted, x, y);

    if (nearest.dist <= 0.06) {
      const newY = evaluateCurveSpline(sorted, x);
      onChange([...sorted, [x, newY] as CurvePoint].sort((a, b) => a[0] - b[0]));
    }
  };

  const handlePointDown = (pt: CurvePoint, idx: number) => {
    setDragIdx(idx);
  };

  const handlePointDoubleClick = (idx: number) => {
    if (idx === 0 || idx === sorted.length - 1) return;
    onChange(sorted.filter((_, i) => i !== idx));
  };

  return (
    <div className="flex w-full flex-col pt-1">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className={`flex flex-1 items-center rounded-[8px] p-0.5 ${isDark ? 'bg-white/[0.07]' : 'bg-black/[0.05]'}`}>
          {(['c', 'r', 'g', 'b'] as CurveChannel[]).map((ch) => (
            <button
              key={ch}
              type="button"
              onClick={() => onChannelChange(ch)}
              className={`flex-1 rounded-[6px] py-0.5 text-[10px] font-semibold uppercase transition-all ${
                channel === ch
                  ? isDark
                    ? 'bg-white/[0.18] text-white shadow-[0_1px_2px_rgba(0,0,0,0.28)]'
                    : 'bg-white text-zinc-900 shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
                  : isDark
                    ? 'text-zinc-400 hover:text-zinc-200'
                    : 'text-zinc-500 hover:text-zinc-800'
              }`}
            >
              {ch === 'c' ? 'RGB' : ch}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={onResetChannel}
          className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10.5px] transition-colors ${
            isDark ? 'text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-200' : 'text-zinc-500 hover:bg-black/[0.05] hover:text-zinc-800'
          }`}
        >
          {tUi("重置")}
        </button>
      </div>

      {/* Canvas 曲线编辑器 */}
      <div
        ref={containerRef}
        className={`relative aspect-square w-full overflow-hidden rounded-xl border cursor-crosshair ${
          isDark ? 'border-white/[0.08]' : 'border-black/[0.08]'
        }`}
      >
        <canvas
          ref={canvasRef}
          className="absolute inset-0 h-full w-full"
          onClick={handleCanvasClick}
        />

        {/* 控制点交互热区 */}
        {sorted.map((pt, idx) => (
          <div
            key={`pt-${idx}`}
            className="absolute w-6 h-6 -translate-x-1/2 -translate-y-1/2 cursor-grab active:cursor-grabbing"
            style={{
              left: `${pt[0] * 100}%`,
              top: `${(1 - pt[1]) * 100}%`,
              pointerEvents: 'auto',
            }}
            onPointerDown={() => handlePointDown(pt, idx)}
            onDoubleClick={() => handlePointDoubleClick(idx)}
          />
        ))}
      </div>

      <p className={`mt-2 text-center text-[10px] ${isDark ? 'text-zinc-400/90' : 'text-zinc-500'}`}>
        {tUi("点击曲线添加 · 拖动调整 · 双击删除")}</p>
    </div>
  );
}

export const ColorAdjustPanel: React.FC<ColorAdjustPanelProps> = ({
  imageContent,
  isDark,
  imageLoading = false,
  savedParams = {},
  onClose,
  onApply,
  onParamsChange,
}) => {
    useUiLanguage();
  const [params, setParams] = useState<ColorAdjustParams>(() => initParams(savedParams));
  const [activePresetId, setActivePresetId] = useState<string>(() => paramsMatchBuiltinPreset(initParams(savedParams)) ?? 'custom');
  const [curveChannel, setCurveChannel] = useState<CurveChannel>('c');
  const [isProcessing, setIsProcessing] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [histogram, setHistogram] = useState<number[]>([]);
  const [rgbHist, setRgbHist] = useState<{ r: number[]; g: number[]; b: number[] } | null>(null);
  const [openSections, setOpenSections] = useState<Record<SectionId, boolean>>({
    light: true,
    color: false,
    effect: false,
    curves: false,
    mixer: false,
    grade: false,
    detail: false,
    optics: false,
    lensBlur: false,
    calibration: false,
    lut: false,
  });
  const [bypassed, setBypassed] = useState<Partial<Record<SectionId, boolean>>>({});
  const [pickWb, setPickWb] = useState(false);
  const presetStripRef = useRef<HTMLDivElement>(null);
  const previewBoxRef = useRef<HTMLDivElement>(null);
  const xmpInputRef = useRef<HTMLInputElement>(null);
  const cubeInputRef = useRef<HTMLInputElement>(null);
  const effectiveParams = useMemo(() => maskBypassed(params, bypassed), [params, bypassed]);
  const { previewUrl, previewing } = useImageGradePreview(imageContent, effectiveParams);

  useEffect(() => {
    onParamsChange?.(effectiveParams);
  }, [effectiveParams, onParamsChange]);

  useEffect(() => {
    const el = presetStripRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth) return;
      if (e.deltaY === 0 && e.deltaX === 0) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY + e.deltaX;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  useEffect(() => {
    setHistogram([]);
    setRgbHist(null);
    if (!imageContent) return;
    let cancelled = false;
    void import('../../utils/colorAdjustProcessor').then(async ({ loadImageToCanvas, computeRgbHistogram }) => {
      try {
        const { canvas, ctx } = await loadImageToCanvas(imageContent, 320);
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        if (cancelled) return;
        const rgb = computeRgbHistogram(data);
        setRgbHist(rgb);
        setHistogram(rgb.y);
      } catch {
        /* 直方图失败不挡预览 */
      }
    });
    return () => {
      cancelled = true;
    };
  }, [imageContent]);


  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (pickWb) {
        setPickWb(false);
        return;
      }
      onClose(params);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pickWb, onClose, params]);

  const applyBuiltinPreset = useCallback((preset: BuiltinColorPreset) => {
    setParams({
      ...DEFAULT_COLOR_ADJUST_PARAMS,
      ...preset.params,
      curves: undefined,
      colorGrade: undefined,
      hslMixer: undefined,
      optics: undefined,
      lensBlur: undefined,
      calibration: undefined,
      lut: undefined,
    });
    setActivePresetId(preset.id);
    setBypassed({});
  }, []);

  const applyQuickPreset = useCallback((id: string) => {
    const preset = getBuiltinPresetById(id);
    if (preset) applyBuiltinPreset(preset);
  }, [applyBuiltinPreset]);

  const handleSliderChange = useCallback((key: keyof ColorAdjustParams, value: number) => {
    setParams((prev) => ({ ...prev, [key]: value }));
    setActivePresetId('custom');
  }, []);

  const handleMixerChange = useCallback((key: keyof HslMixerParams, value: number) => {
    setParams((prev) => ({
      ...prev,
      hslMixer: { ...DEFAULT_HSL_MIXER, ...prev.hslMixer, [key]: value },
    }));
    setActivePresetId('custom');
  }, []);

  const handleGradeChange = useCallback((key: keyof ColorGradingParams, value: number) => {
    setParams((prev) => ({
      ...prev,
      colorGrade: { ...DEFAULT_COLOR_GRADE, ...prev.colorGrade, [key]: value },
    }));
    setActivePresetId('custom');
  }, []);

  const handleOpticsChange = useCallback((key: keyof OpticsParams, value: number) => {
    setParams((prev) => ({ ...prev, optics: { ...DEFAULT_OPTICS, ...prev.optics, [key]: value } }));
    setActivePresetId('custom');
  }, []);

  const handleBlurChange = useCallback((key: keyof LensBlurParams, value: number) => {
    setParams((prev) => ({ ...prev, lensBlur: { ...DEFAULT_LENS_BLUR, ...prev.lensBlur, [key]: value } }));
    setActivePresetId('custom');
  }, []);

  const handleCalChange = useCallback((key: keyof CalibrationParams, value: number) => {
    setParams((prev) => ({ ...prev, calibration: { ...DEFAULT_CALIBRATION, ...prev.calibration, [key]: value } }));
    setActivePresetId('custom');
  }, []);

  const handleLutPatch = useCallback((patch: ColorAdjustLutParams) => {
    setParams((prev) => ({ ...prev, lut: { ...DEFAULT_COLOR_ADJUST_LUT, ...prev.lut, ...patch } }));
    setActivePresetId('custom');
  }, []);

  const handleExportXmp = useCallback(() => {
    downloadColorAdjustXmp(effectiveParams);
  }, [effectiveParams]);

  const applyImportedXmp = useCallback((next: ColorAdjustParams) => {
    setParams(next);
    setActivePresetId(paramsMatchBuiltinPreset(next) ?? 'custom');
    setBypassed({});
  }, []);

  const applyImportedCube = useCallback((name: string, text: string) => {
    handleLutPatch({ presetId: 'custom', customName: name, cubeText: text, strength: params.lut?.strength ?? 100 });
  }, [handleLutPatch, params.lut?.strength]);

  const { handleImportXmp, handleUploadCube } = useColorAdjustFileImport({
    imageContent, applyXmp: applyImportedXmp, applyCube: applyImportedCube, onError: setApplyError,
  });

  const handlePickPreview = useCallback(async (e: React.MouseEvent<HTMLDivElement>) => {
    if (!pickWb || !previewBoxRef.current || !imageContent) return;
    e.stopPropagation();
    try {
      const rgb = await sampleContainedRgb(imageContent, previewBoxRef.current, e.clientX, e.clientY);
      if (!rgb) return;
      const wb = whiteBalanceFromSample(rgb.r, rgb.g, rgb.b);
      setParams((prev) => ({ ...prev, ...wb }));
      setActivePresetId('custom');
    } catch {
      /* 取样失败不挡操作 */
    } finally {
      setPickWb(false);
    }
  }, [imageContent, pickWb]);

  const handleReset = useCallback(() => {
    setParams({
      ...DEFAULT_COLOR_ADJUST_PARAMS,
      curves: undefined,
      colorGrade: undefined,
      hslMixer: undefined,
      optics: undefined,
      lensBlur: undefined,
      calibration: undefined,
      lut: undefined,
    });
    setActivePresetId('original');
    setBypassed({});
  }, []);

  const resetSection = useCallback((id: SectionId) => {
    setParams((prev) => {
      const next = { ...prev };
      SECTION_KEYS[id].forEach((k) => {
        next[k] = DEFAULT_COLOR_ADJUST_PARAMS[k];
      });
      if (id === 'curves') next.curves = undefined;
      if (id === 'mixer') next.hslMixer = undefined;
      if (id === 'grade') next.colorGrade = undefined;
      if (id === 'optics') next.optics = undefined;
      if (id === 'lensBlur') next.lensBlur = undefined;
      if (id === 'calibration') next.calibration = undefined;
      if (id === 'lut') next.lut = undefined;
      return next;
    });
    setActivePresetId('custom');
  }, []);

  const toggleSection = useCallback((id: SectionId) => {
    setOpenSections((prev) => ({ ...prev, [id]: !prev[id] }));
  }, []);

  const toggleBypass = useCallback((id: SectionId) => {
    setBypassed((prev) => ({ ...prev, [id]: !prev[id] }));
  }, []);

  const handleApply = useCallback(async () => {
    if (isColorAdjustDefault(effectiveParams)) {
      onClose(undefined);
      return;
    }
    setIsProcessing(true);
    setApplyError(null);
    try {
      const { applyColorAdjust } = await import('../../utils/colorAdjustProcessor');
      const result = await applyColorAdjust(imageContent, effectiveParams);
      await onApply(effectiveParams, result);
      onClose(undefined);
    } catch (err) {
      console.error('[ColorAdjustPanel] 应用调色失败:', err);
      setApplyError('调色应用失败，请重试');
    } finally {
      setIsProcessing(false);
    }
  }, [effectiveParams, imageContent, onApply, onClose]);

  const curvePoints =
    params.curves?.[curveChannel] ?? DEFAULT_CURVE_POINTS;

  const handleCurveChange = useCallback(
    (pts: CurvePoint[]) => {
      setParams((prev) => ({
        ...prev,
        curves: { ...prev.curves, [curveChannel]: pts },
      }));
      setActivePresetId('custom');
    },
    [curveChannel],
  );

  const handleResetCurve = useCallback(() => {
    setParams((prev) => {
      const nextCurves = { ...prev.curves };
      delete nextCurves[curveChannel];
      return { ...prev, curves: Object.keys(nextCurves).length ? nextCurves : undefined };
    });
    setActivePresetId('custom');
  }, [curveChannel]);

  const shellCls = isDark
    ? 'border-white/[0.09] bg-[#141416] text-zinc-100'
    : 'border-black/[0.08] bg-[#f2f2f4] text-zinc-900';

  const inspectorCls = isDark
    ? 'border-white/[0.08] bg-[#1e1e20] shadow-[0_12px_36px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.06)]'
    : 'border-black/[0.07] bg-white shadow-[0_4px_20px_rgba(0,0,0,0.06)]';

  const iconBtnCls = isDark
    ? 'text-zinc-400 hover:bg-white/[0.09] hover:text-zinc-100'
    : 'text-zinc-500 hover:bg-black/[0.06] hover:text-zinc-900';

  // 限定在画布区域内显示，而不是覆盖整个窗口
  const canvasRect = useCanvasContainerRect();
  const compactLayout = canvasRect ? canvasRect.width < 640 : false;

  const panel = (
    <div
      className={`fixed z-[10050] flex select-none overflow-hidden ${canvasRect ? 'rounded-2xl' : 'inset-0'}`}
      style={canvasRect ?? undefined}
      data-color-adjust-panel
      onClick={() => onClose(params)}
      onMouseDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <div
        className={`absolute inset-0 backdrop-blur-sm ${isDark ? 'bg-black/55' : 'bg-zinc-900/18'}`}
        aria-hidden
      />

      <div
        className={`relative z-10 m-3 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-[20px] border shadow-[0_24px_64px_rgba(0,0,0,0.45)] ${shellCls}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={`relative flex min-h-0 flex-1 ${compactLayout ? 'flex-col' : 'items-stretch'}`}>
          <div className="relative h-full min-h-0 min-w-0 flex-1 overflow-hidden p-4">
            {!imageContent ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 text-zinc-500">
                <Loader2 className="h-6 w-6 animate-spin opacity-70" />
                <span className="text-[12px]">{imageLoading ? tUi("正在加载原图…") : tUi("暂无可用图片")}</span>
              </div>
            ) : (
              <div ref={previewBoxRef} className="relative h-full w-full">
                {previewing && (
                  <div className="pointer-events-none absolute left-1/2 top-3 z-20 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-white/[0.12] bg-black/45 px-2.5 py-1 text-[10.5px] font-medium text-white/90 backdrop-blur-md">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    {tUi("预览更新中")}
                  </div>
                )}
                <ImageComparisonSlider
                  originalImage={imageContent}
                  adjustedImage={previewUrl || imageContent}
                  blurBackground={false}
                  objectFit="contain"
                  showLabels
                  appearance="mac"
                />
                {pickWb && (
                  <div
                    className="absolute inset-0 z-30 cursor-crosshair"
                    onClick={(e) => void handlePickPreview(e)}
                  />
                )}
              </div>
            )}
          </div>

          <aside
            className={`flex min-h-0 shrink-0 flex-col overflow-hidden rounded-[16px] border ${inspectorCls} ${
              compactLayout ? 'mx-2.5 mb-2.5 h-[48%]' : 'm-2.5 ml-0 w-[min(100%,296px)]'
            }`}
          >
            {/* macOS 风格统一检查器顶栏 */}
            <div className="flex shrink-0 items-center justify-between px-3 py-2.5">
              <span className={`text-[13px] font-semibold tracking-tight ${isDark ? 'text-zinc-100' : 'text-zinc-900'}`}>
                {tUi("调色")}
              </span>
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => xmpInputRef.current?.click()}
                  className={`rounded-md p-1.5 transition-colors ${iconBtnCls}`}
                  title={tUi("导入 XMP")}
                >
                  <Upload size={13} strokeWidth={1.9} />
                </button>
                <button
                  type="button"
                  onClick={handleExportXmp}
                  className={`rounded-md p-1.5 transition-colors ${iconBtnCls}`}
                  title={tUi("导出 XMP")}
                >
                  <Download size={13} strokeWidth={1.9} />
                </button>
                <input
                  ref={xmpInputRef}
                  type="file"
                  accept=".xmp,.xml,application/rdf+xml,text/xml"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleImportXmp(f);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={handleReset}
                  className={`rounded-md p-1.5 transition-colors ${iconBtnCls}`}
                  title={tUi("全部复位")}
                >
                  <RotateCcw size={13} strokeWidth={1.9} />
                </button>
                <div className={`mx-1 h-3.5 w-px ${isDark ? 'bg-white/[0.12]' : 'bg-black/[0.1]'}`} aria-hidden />
                <button
                  type="button"
                  onClick={() => onClose(params)}
                  title={tUi("关闭")}
                  aria-label={tUi("关闭")}
                  className={`flex h-6 w-6 items-center justify-center rounded-full transition-colors ${
                    isDark
                      ? 'bg-white/[0.08] text-zinc-300 hover:bg-white/[0.16] hover:text-white'
                      : 'bg-black/[0.06] text-zinc-600 hover:bg-black/[0.12] hover:text-zinc-900'
                  }`}
                >
                  <X size={13} strokeWidth={2.1} />
                </button>
              </div>
            </div>

            {/* 圆角内凹直方图 */}
            <div className={`mx-2.5 mb-2 shrink-0 overflow-hidden rounded-xl border px-1.5 py-1.5 ${
              isDark ? 'border-white/[0.05] bg-black/25' : 'border-black/[0.05] bg-black/[0.035]'
            }`}>
              <HistogramStrip rgb={rgbHist} />
            </div>

            {/* macOS 分段快速预设（Auto / B&W / HDR） */}
            <div className="mx-2.5 mb-2 shrink-0">
              <div className={`flex items-center rounded-[10px] p-0.5 ${isDark ? 'bg-white/[0.07]' : 'bg-black/[0.05]'}`}>
                {[
                  { id: 'portrait', label: 'Auto' },
                  { id: 'bw', label: 'B&W' },
                  { id: 'hdr', label: 'HDR' },
                ].map((item) => {
                  const active = activePresetId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => applyQuickPreset(item.id)}
                      className={`flex-1 rounded-[8px] py-1 text-[11px] font-medium transition-all ${
                        active
                          ? isDark
                            ? 'bg-white/[0.18] text-white shadow-[0_1px_2px_rgba(0,0,0,0.3)]'
                            : 'bg-white text-zinc-900 shadow-[0_1px_3px_rgba(0,0,0,0.1)]'
                          : isDark
                            ? 'text-zinc-400 hover:text-zinc-200'
                            : 'text-zinc-500 hover:text-zinc-800'
                      }`}
                    >
                      {tUi(item.label)}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 无滚动条轻量预设条 */}
            <div
              ref={presetStripRef}
              className="color-adjust-no-scrollbar mx-2.5 mb-2 shrink-0 overflow-x-auto"
              style={{
                maskImage: 'linear-gradient(90deg, #000 90%, transparent 100%)',
                WebkitMaskImage: 'linear-gradient(90deg, #000 90%, transparent 100%)',
              }}
            >
              <div className="flex w-max gap-1 pr-3">
                {BUILTIN_COLOR_PRESETS.map((preset) => {
                  const selected = activePresetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyBuiltinPreset(preset)}
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[10.5px] font-medium transition-colors ${
                        selected
                          ? isDark
                            ? 'bg-white/[0.16] text-white'
                            : 'bg-zinc-900 text-white'
                          : isDark
                            ? 'bg-white/[0.045] text-zinc-400 hover:bg-white/[0.09] hover:text-zinc-200'
                            : 'bg-black/[0.04] text-zinc-600 hover:bg-black/[0.08] hover:text-zinc-900'
                      }`}
                    >
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: preset.dot }} />
                      {preset.name}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* macOS 内嵌分组折叠卡片 */}
            <div className="minimal-scrollbar min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain px-2.5 pb-2.5">
              {SECTIONS.map((section) => {
                const open = openSections[section.id];
                const off = Boolean(bypassed[section.id]);
                const edited = sectionHasEdits(section.id, params);
                const showActions = open || edited || off;
                return (
                  <div
                    key={section.id}
                    className={`group/sec rounded-xl border transition-colors ${
                      open
                        ? isDark
                          ? 'border-white/[0.06] bg-white/[0.045]'
                          : 'border-black/[0.05] bg-black/[0.025]'
                        : isDark
                          ? 'border-transparent hover:bg-white/[0.035]'
                          : 'border-transparent hover:bg-black/[0.025]'
                    }`}
                  >
                    <div className="flex items-center px-2">
                      <button
                        type="button"
                        onClick={() => toggleSection(section.id)}
                        className={`flex min-w-0 flex-1 items-center gap-1.5 py-2 text-left text-[12px] font-medium transition-colors ${
                          open
                            ? isDark ? 'text-zinc-100' : 'text-zinc-900'
                            : isDark ? 'text-zinc-300' : 'text-zinc-700'
                        }`}
                      >
                        <ChevronRight
                          size={12}
                          strokeWidth={2.2}
                          className={`shrink-0 opacity-60 transition-transform duration-150 ${open ? 'rotate-90' : ''}`}
                        />
                        <span className="truncate">{section.title}</span>
                        {edited && (
                          <span
                            className={`h-1.5 w-1.5 shrink-0 rounded-full transition-opacity ${
                              off ? 'opacity-30' : 'opacity-85'
                            } ${isDark ? 'bg-white' : 'bg-zinc-800'}`}
                            aria-hidden
                          />
                        )}
                      </button>
                      <div className={`flex items-center gap-0.5 transition-opacity ${showActions ? 'opacity-100' : 'opacity-0 group-hover/sec:opacity-100'}`}>
                        <button
                          type="button"
                          title={tUi("复位此组")}
                          onClick={() => resetSection(section.id)}
                          className={`rounded-md p-1 transition-colors ${
                            isDark ? 'text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100' : 'text-zinc-500 hover:bg-black/[0.06] hover:text-zinc-800'
                          }`}
                        >
                          <RotateCcw size={11.5} />
                        </button>
                        <button
                          type="button"
                          title={off ? tUi("启用此组") : tUi("暂时关闭此组")}
                          onClick={() => toggleBypass(section.id)}
                          className={`rounded-md p-1 transition-colors ${
                            off
                              ? isDark ? 'text-zinc-200 bg-white/[0.1]' : 'text-zinc-800 bg-black/[0.08]'
                              : isDark ? 'text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100' : 'text-zinc-500 hover:bg-black/[0.06] hover:text-zinc-800'
                          }`}
                        >
                          {off ? <EyeOff size={12} /> : <Eye size={12} />}
                        </button>
                      </div>
                    </div>
                    {open && (
                      <div className={`px-2.5 pb-2.5 pt-0.5 ${off ? 'opacity-40' : ''}`}>
                        {section.sliders?.map((def) => (
                          <AdjustSlider
                            key={def.key}
                            def={def}
                            value={(params[def.key] as number) ?? 0}
                            onChange={(v) => handleSliderChange(def.key, v)}
                            isDark={isDark}
                          />
                        ))}
                        {section.id === 'color' && (
                          <button
                            type="button"
                            onClick={() => setPickWb((v) => !v)}
                            className={`mt-1.5 flex w-full items-center justify-center gap-1.5 rounded-[9px] py-1.5 text-[11px] font-medium transition-colors ${
                              pickWb
                                ? isDark ? 'bg-white/[0.2] text-white' : 'bg-zinc-900 text-white'
                                : isDark
                                  ? 'bg-white/[0.07] text-zinc-300 hover:bg-white/[0.12]'
                                  : 'bg-black/[0.05] text-zinc-700 hover:bg-black/[0.09]'
                            }`}
                          >
                            <Pipette size={12.5} />
                            {pickWb ? tUi("点击画面取样白平衡") : tUi("白平衡吸管")}
                          </button>
                        )}
                        {section.id === 'curves' && (
                          <CurvesEditor
                            channel={curveChannel}
                            points={curvePoints}
                            onChange={handleCurveChange}
                            onChannelChange={setCurveChannel}
                            onResetChannel={handleResetCurve}
                            isDark={isDark}
                            histogram={histogram}
                          />
                        )}
                        {section.id === 'mixer' && (
                          <>
                            <div className={`mb-1.5 text-[10px] ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                              {tUi("按色相调整饱和度")}
                            </div>
                            {MIXER_SLIDERS.map((def) => (
                              <AdjustSlider
                                key={def.key}
                                def={{ key: 'saturation', label: def.label, min: -100, max: 100, gradient: def.gradient }}
                                value={(params.hslMixer?.[def.key] as number) ?? 0}
                                onChange={(v) => handleMixerChange(def.key, v)}
                                isDark={isDark}
                              />
                            ))}
                          </>
                        )}
                        {section.id === 'grade' && (
                          <>
                            {GRADE_ZONES.map((zone) => (
                              <div key={zone.title} className="mb-2">
                                <div className={`mb-1 flex items-center gap-1.5 text-[10.5px] font-medium ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                                  <span
                                    className="h-2 w-2 rounded-full ring-1 ring-white/20"
                                    style={{
                                      background: `hsl(${(((params.colorGrade?.[zone.hue] as number) ?? 0) / 100) * 360}, ${Math.abs((params.colorGrade?.[zone.sat] as number) ?? 0)}%, 55%)`,
                                    }}
                                  />
                                  {zone.title}
                                </div>
                                <AdjustSlider
                                  def={{ key: 'hue', label: '色相', min: -100, max: 100, gradient: 'linear-gradient(90deg,red,yellow,lime,cyan,blue,magenta,red)' }}
                                  value={(params.colorGrade?.[zone.hue] as number) ?? 0}
                                  onChange={(v) => handleGradeChange(zone.hue, v)}
                                  isDark={isDark}
                                />
                                <AdjustSlider
                                  def={{ key: 'saturation', label: '饱和', min: -100, max: 100 }}
                                  value={(params.colorGrade?.[zone.sat] as number) ?? 0}
                                  onChange={(v) => handleGradeChange(zone.sat, v)}
                                  isDark={isDark}
                                />
                                <AdjustSlider
                                  def={{ key: 'light', label: '明度', min: -100, max: 100 }}
                                  value={(params.colorGrade?.[zone.lum] as number) ?? 0}
                                  onChange={(v) => handleGradeChange(zone.lum, v)}
                                  isDark={isDark}
                                />
                              </div>
                            ))}
                            <AdjustSlider
                              def={{ key: 'contrast', label: '平衡', min: -100, max: 100 }}
                              value={params.colorGrade?.balance ?? 0}
                              onChange={(v) => handleGradeChange('balance', v)}
                              isDark={isDark}
                            />
                          </>
                        )}
                        {section.id === 'optics' &&
                          OPTICS_SLIDERS.map((def) => (
                            <AdjustSlider
                              key={def.key}
                              def={{ key: 'vignette', label: def.label, min: def.min, max: def.max }}
                              value={(params.optics?.[def.key] as number) ?? 0}
                              onChange={(v) => handleOpticsChange(def.key, v)}
                              isDark={isDark}
                            />
                          ))}
                        {section.id === 'lensBlur' &&
                          BLUR_SLIDERS.map((def) => (
                            <AdjustSlider
                              key={def.key}
                              def={{ key: 'clarity', label: def.label, min: def.min, max: def.max }}
                              value={(params.lensBlur?.[def.key] as number) ?? 0}
                              onChange={(v) => handleBlurChange(def.key, v)}
                              isDark={isDark}
                            />
                          ))}
                        {section.id === 'calibration' &&
                          CAL_SLIDERS.map((def) => (
                            <AdjustSlider
                              key={def.key}
                              def={{ key: 'tint', label: def.label, min: def.min, max: def.max }}
                              value={(params.calibration?.[def.key] as number) ?? 0}
                              onChange={(v) => handleCalChange(def.key, v)}
                              isDark={isDark}
                            />
                          ))}
                        {section.id === 'lut' && (
                          <>
                            <div className={`mb-2 text-[10px] leading-relaxed ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                              {tUi("叠在本次调色烘焙里；完整滤镜库仍用独立 LUT 面板")}
                            </div>
                            <button
                              type="button"
                              onClick={() => cubeInputRef.current?.click()}
                              className={`mb-2 flex w-full items-center justify-center gap-1.5 rounded-[9px] py-1.5 text-[11.5px] font-medium transition-colors ${
                                isDark
                                  ? 'bg-white/[0.07] text-zinc-200 hover:bg-white/[0.12]'
                                  : 'bg-black/[0.05] text-zinc-700 hover:bg-black/[0.09]'
                              }`}
                            >
                              <Upload size={13} />
                              {tUi("上传 .cube")}
                            </button>
                            <input
                              ref={cubeInputRef}
                              type="file"
                              accept=".cube,.CUBE"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) void handleUploadCube(f);
                                e.target.value = '';
                              }}
                            />
                            {params.lut?.customName && (
                              <div className={`mb-1.5 truncate text-[10.5px] ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                                {params.lut.customName}
                              </div>
                            )}
                            <AdjustSlider
                              def={{ key: 'saturation', label: '强度', min: 0, max: 100 }}
                              value={params.lut?.strength ?? 100}
                              defaultValue={100}
                              onChange={(v) => handleLutPatch({ strength: v })}
                              isDark={isDark}
                            />
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* macOS 底部轻量操作栏 */}
            <div className={`flex shrink-0 flex-col gap-1.5 border-t px-2.5 py-2.5 ${isDark ? 'border-white/[0.06]' : 'border-black/[0.06]'}`}>
              {applyError && <p className="text-center text-[10.5px] text-rose-400">{applyError}</p>}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => onClose(params)}
                  className={`flex-1 rounded-[10px] py-1.5 text-[12px] font-medium transition-colors ${
                    isDark
                      ? 'bg-white/[0.08] text-zinc-200 hover:bg-white/[0.13]'
                      : 'bg-black/[0.05] text-zinc-700 hover:bg-black/[0.09]'
                  }`}
                >
                  {tUi("取消")}
                </button>
                <button
                  type="button"
                  onClick={handleApply}
                  disabled={isProcessing}
                  className={`flex flex-1 items-center justify-center gap-1 rounded-[10px] py-1.5 text-[12px] font-medium transition-colors disabled:opacity-40 ${
                    isDark
                      ? 'bg-white text-zinc-900 hover:bg-zinc-100'
                      : 'bg-zinc-900 text-white hover:bg-black'
                  }`}
                >
                  {isProcessing ? tUi("应用中...") : tUi("确定")}
                </button>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(panel, document.body);
};

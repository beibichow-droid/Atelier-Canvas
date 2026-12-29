import React from 'react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface CanvasWatermarkProps {
  isDark: boolean;
  isHidden: boolean;
  zoneLeftPx?: number;
  zoneRightPx?: number;
}

const MIN_ZONE_WIDTH = 48;

export const CanvasWatermark: React.FC<CanvasWatermarkProps> = ({
  isDark,
  isHidden,
  zoneLeftPx,
  zoneRightPx,
}) => {
    useUiLanguage();
  if (isHidden) {
    return null;
  }

  // 顶栏区带未测到或过窄时回退到视口水平居中，避免打包后水印因测量失败整段不渲染
  const hasZone =
    zoneLeftPx != null &&
    zoneRightPx != null &&
    zoneRightPx - zoneLeftPx >= MIN_ZONE_WIDTH;
  const centerStyle: React.CSSProperties = hasZone
    ? { left: (zoneLeftPx + zoneRightPx) / 2, transform: 'translateX(-50%)' }
    : { left: '50%', transform: 'translateX(-50%)' };

  const tone = isDark
    ? {
        brand: 'text-sky-300',
        plain: 'text-zinc-200',
        forbid: 'text-rose-300',
        free: 'text-emerald-300',
        dot: 'text-zinc-500',
        rule: 'bg-white/25',
        version: 'text-violet-300',
      }
    : {
        brand: 'text-blue-700',
        plain: 'text-zinc-700',
        forbid: 'text-red-600',
        free: 'text-emerald-700',
        dot: 'text-zinc-400',
        rule: 'bg-zinc-400/70',
        version: 'text-violet-700',
      };

  return (
    <div
      className="pointer-events-none fixed top-[10px] z-[9999] flex select-none flex-col items-center gap-1 transition-[left] duration-300"
      data-canvas-watermark
      style={centerStyle}
      aria-hidden
    >
      <div className="flex items-center gap-2 text-[13px] font-semibold leading-none tracking-[0.01em]">
        <span className={tone.brand}>{tUi("@桥豆麻衣酱")}</span>
        <span className={`h-3 w-px ${tone.rule}`} />
        <span className="flex items-center gap-1.5 text-[12px] font-medium">
          <span className={tone.plain}>{tUi("全平台同名")}</span>
          <span className={tone.dot}>·</span>
          <span className={tone.forbid}>{tUi("禁商用")}</span>
          <span className={tone.dot}>·</span>
          <span className={tone.free}>{tUi("画布免费")}</span>
        </span>
      </div>
      <div className={`flex items-center gap-2 text-[10px] font-medium leading-none tracking-[0.22em] ${tone.version}`}>
        <span className={`h-px w-4 ${tone.rule}`} />
        <span>Atelier 1.4</span>
        <span className={`h-px w-4 ${tone.rule}`} />
      </div>
    </div>
  );
};

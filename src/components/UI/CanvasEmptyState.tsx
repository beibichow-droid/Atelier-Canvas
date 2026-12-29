// 空画布居中提示：品牌行 + 画布真实操作
// 用户在画布双击、进入涂鸦模式或落笔后整条开屏 UI 消失（App 通过 emptyStateDismissed 控制挂载）

import React, { useMemo } from 'react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import {
    canvasModLabel,
    emptyCanvasGestureHints,
    useCanvasInteractionBindings,
} from '../../app/canvasInteraction/canvasInteractionProfile';


const BRAND_TITLE = 'Qiaodoumayi Atelier';
const BRAND_THEME = '为守护设计师的肝和钱包而生';

interface CanvasEmptyStateProps {
  isDark: boolean;
  /** 兼容旧接线；开屏不再展示项目快捷栏 */
  showCapsule?: boolean;
  projectBar?: React.ReactNode;
}

function WaveText({
  text,
  className,
  from = 0,
}: {
  text: string;
  className: string;
  from?: number;
}) {
  return (
    <p className={className} aria-label={text}>
      {Array.from(text).map((char, index) => (
        <span
          key={`${char}-${index}`}
          className="canvas-empty-char"
          style={{ animationDelay: `${(from + index) * 70}ms` }}
          aria-hidden
        >
          {char === ' ' ? '\u00A0' : char}
        </span>
      ))}
    </p>
  );
}

function MapPinMark({ isDark }: { isDark: boolean }) {
  return (
    <span className={`canvas-empty-pin${isDark ? ' is-dark' : ''}`} aria-hidden>
      <svg viewBox="0 0 24 24" width="22" height="22">
        <path
          d="M12 2.4c-3.6 0-6.5 2.9-6.5 6.5 0 5.1 6.5 12.7 6.5 12.7s6.5-7.6 6.5-12.7c0-3.6-2.9-6.5-6.5-6.5zm0 8.8a2.3 2.3 0 1 1 0-4.6 2.3 2.3 0 0 1 0 4.6z"
          fill="currentColor"
        />
      </svg>
    </span>
  );
}

export const CanvasEmptyState: React.FC<CanvasEmptyStateProps> = ({
  isDark,
}) => {
    useUiLanguage();
  const interaction = useCanvasInteractionBindings();
  const hints = useMemo(
    () => emptyCanvasGestureHints(interaction, canvasModLabel()),
    [interaction],
  );

  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-none">
      <div className="pointer-events-none flex flex-col items-center gap-7 select-none">
        <div className="canvas-empty-brand">
          <MapPinMark isDark={isDark} />
          <WaveText className={`canvas-empty-title${isDark ? ' is-dark' : ''}`} text={BRAND_TITLE} />
          <WaveText
            className={`canvas-empty-theme${isDark ? ' is-dark' : ''}`}
            text={BRAND_THEME}
            from={BRAND_TITLE.length}
          />
        </div>
        <p className={`canvas-empty-hints${isDark ? ' is-dark' : ''}`}>
          {hints.map((item) => (
            <span key={item.label} className="canvas-empty-hint">
              <kbd className="canvas-empty-key">{tUi(item.keys)}</kbd>
              <span>{tUi(item.label)}</span>
            </span>
          ))}
        </p>
      </div>
    </div>
  );
};

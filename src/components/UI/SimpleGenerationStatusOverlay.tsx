import React from 'react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export interface SimpleGenerationStatusOverlayProps {
    /** 默认「生成中...」；也可传「正在扩图...」等 */
    label?: string;
    /** 0–100；有值时显示百分比 */
    progress?: number | null;
    isDark?: boolean;
    /** 底下已有图/视频时不盖实色灰底，只保留中间状态 */
    hasUnderlyingContent?: boolean;
    onCancel?: (e: React.MouseEvent) => void;
    className?: string;
}

// 全局只注入一次；只有一条 transform 动画，走合成层，不触发布局/重绘
const STYLE_ID = 'sgso-style';
if (typeof document !== 'undefined' && !document.getElementById(STYLE_ID)) {
    const el = document.createElement('style');
    el.id = STYLE_ID;
    el.textContent =
        // 一条 keyframe 同时转 + 呼吸：快转一段、停顿收缩，节奏像 Claude 的思考星芒
        '@keyframes sgso-spin{0%{transform:rotate(0) scale(1)}40%{transform:rotate(150deg) scale(.78)}100%{transform:rotate(360deg) scale(1)}}' +
        '.sgso-spin{animation:sgso-spin 2.2s cubic-bezier(.65,0,.35,1) infinite;will-change:transform;transform-origin:50% 50%}' +
        '@media (prefers-reduced-motion:reduce){.sgso-spin{animation:none}}';
    document.head.appendChild(el);
}

// Claude 标志式星芒：10 道锥形光线，长度/角度略不规则，带手绘感
const RAYS = [
    [0, 8.6], [35, 7.2], [74, 8.2], [108, 6.6], [143, 8.4],
    [180, 7.4], [214, 8.6], [250, 6.8], [287, 8.0], [322, 7.0],
].map(([angle, len]) => ({ angle, len }));
const rayPath = (len: number) => `M-0.95 -1.2 L0.95 -1.2 L0.35 ${-len} Q0 ${-len - 0.6} -0.35 ${-len} Z`;

/**
 * 「生成动画」关闭时的轻量占位：中性灰底 + 旋转星芒 + 文字。
 */
export const SimpleGenerationStatusOverlay: React.FC<SimpleGenerationStatusOverlayProps> = ({
    label = '生成中...',
    progress,
    isDark = true,
    hasUnderlyingContent = false,
    onCancel,
    className = '',
}) => {
    useUiLanguage();
    const pct =
        typeof progress === 'number' && Number.isFinite(progress)
            ? Math.min(100, Math.max(0, Math.round(progress)))
            : null;
    const statusText = pct != null ? `生成中 ${pct}%` : label;

    return (
        <div
            className={`absolute inset-0 z-0 flex items-center justify-center ${className}`}
            aria-live="polite"
            aria-busy
        >
            {!hasUnderlyingContent ? (
                <div
                    className={`absolute inset-0 ${isDark ? 'bg-[#1f1f1f]' : 'bg-zinc-200'}`}
                    aria-hidden
                />
            ) : null}
            <div
                className={`relative z-10 flex items-center gap-2 ${
                    onCancel ? 'pointer-events-auto' : 'pointer-events-none'
                }`}
            >
                <svg className="sgso-spin flex-none" width="16" height="16" viewBox="-9.5 -9.5 19 19" aria-hidden>
                    <circle r="1.6" fill="#D97757" />
                    {RAYS.map((r) => (
                        <path
                            key={r.angle}
                            d={rayPath(r.len)}
                            fill="#D97757"
                            transform={`rotate(${r.angle})`}
                        />
                    ))}
                </svg>
                <span
                    className={`text-xs whitespace-nowrap tabular-nums ${
                        isDark ? 'text-[#a8a29e]' : 'text-[#57534e]'
                    }`}
                >
                    {statusText}
                </span>
                {onCancel ? (
                    <>
                        <span className={isDark ? 'text-zinc-700' : 'text-zinc-300'} aria-hidden>·</span>
                        <button
                            type="button"
                            className={`text-xs whitespace-nowrap transition-colors ${
                                isDark
                                    ? 'text-zinc-500 hover:text-zinc-200'
                                    : 'text-zinc-400 hover:text-zinc-700'
                            }`}
                            onClick={(e) => {
                                e.stopPropagation();
                                onCancel(e);
                            }}
                            onPointerDown={(e) => e.stopPropagation()}
                        >
                            {tUi("取消")}</button>
                    </>
                ) : null}
            </div>
        </div>
    );
};

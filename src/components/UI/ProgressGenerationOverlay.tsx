import React from 'react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';

export interface ProgressGenerationOverlayProps {
    label?: string;
    /** 0–100；有值时进度条按真实进度走，否则按轮询节奏缓慢逼近 92% */
    progress?: number | null;
    isDark?: boolean;
    hasUnderlyingContent?: boolean;
    onCancel?: (e: React.MouseEvent) => void;
    className?: string;
}

const ACCENT = '#D97757';
const BAR_W = 168;

// 全局只注入一次；进度条用 translateX 推进（不改 width），头部光点只做 opacity 呼吸，全部走合成层
const STYLE_ID = 'pgo-style';
if (typeof document !== 'undefined' && !document.getElementById(STYLE_ID)) {
    const el = document.createElement('style');
    el.id = STYLE_ID;
    el.textContent =
        // 无真实进度：前几秒走得快、之后越来越慢，90s 后停在 92%，等结果返回
        '@keyframes pgo-creep{0%{transform:translateX(-100%)}100%{transform:translateX(-8%)}}' +
        '.pgo-creep{animation:pgo-creep 90s cubic-bezier(.08,.7,.15,1) forwards}' +
        '.pgo-real{transition:transform .7s cubic-bezier(.22,1,.36,1)}' +
        '@keyframes pgo-head{0%,100%{opacity:.35}50%{opacity:1}}' +
        '.pgo-head{animation:pgo-head 1.6s ease-in-out infinite}' +
        '@media (prefers-reduced-motion:reduce){.pgo-head{animation:none;opacity:1}}';
    document.head.appendChild(el);
}

/**
 * 「进度」生成动画：衬线标题 + 一根发丝细线进度条，陶土色填充，头部一颗呼吸光点。
 */
export const ProgressGenerationOverlay: React.FC<ProgressGenerationOverlayProps> = ({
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
    const ink = isDark ? '#e8e4dc' : '#3d3929';
    const mute = isDark ? '#7a756c' : '#a39e93';
    const track = isDark ? 'rgba(232,228,220,.1)' : 'rgba(61,57,41,.1)';

    return (
        <div
            className={`absolute inset-0 z-0 flex items-center justify-center ${className}`}
            aria-live="polite"
            aria-busy
        >
            {!hasUnderlyingContent ? (
                <div
                    className={`absolute inset-0 ${isDark ? 'bg-[#1f1e1d]' : 'bg-[#f5f4ef]'}`}
                    aria-hidden
                />
            ) : null}
            <div
                className={`relative z-10 flex flex-col gap-2.5 ${
                    onCancel ? 'pointer-events-auto' : 'pointer-events-none'
                }`}
                style={{ width: BAR_W }}
            >
                <div className="flex items-baseline justify-between whitespace-nowrap">
                    <span
                        className="text-[14px] tracking-[0.02em]"
                        style={{ color: ink, fontFamily: 'Georgia, "Songti SC", "Noto Serif SC", serif' }}
                    >
                        {tUi(label.replace(/(\.\.\.|…)$/, ''))}
                    </span>
                    <span className="text-[11px] tabular-nums" style={{ color: pct != null ? ACCENT : mute }}>
                        {pct != null ? `${pct}%` : '···'}
                    </span>
                </div>
                <div
                    className="relative h-[2px] overflow-hidden rounded-full"
                    style={{ background: track }}
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={pct ?? undefined}
                >
                    <div
                        className={`absolute inset-0 rounded-full ${pct != null ? 'pgo-real' : 'pgo-creep'}`}
                        style={{
                            background: ACCENT,
                            transform: pct != null ? `translateX(${pct - 100}%)` : undefined,
                        }}
                    />
                </div>
                <div className="flex items-center justify-between text-[10px] tracking-[0.12em]" style={{ color: mute }}>
                    <span className="inline-flex items-center gap-1.5">
                        <span className="pgo-head inline-block h-1 w-1 rounded-full" style={{ background: ACCENT }} />
                        {tUi('正在等待结果')}
                    </span>
                    {onCancel ? (
                        <button
                            type="button"
                            className="transition-colors"
                            style={{ color: mute }}
                            onMouseEnter={(e) => (e.currentTarget.style.color = ink)}
                            onMouseLeave={(e) => (e.currentTarget.style.color = mute)}
                            onClick={(e) => {
                                e.stopPropagation();
                                onCancel(e);
                            }}
                            onPointerDown={(e) => e.stopPropagation()}
                        >
                            {tUi("取消")}</button>
                    ) : null}
                </div>
            </div>
        </div>
    );
};

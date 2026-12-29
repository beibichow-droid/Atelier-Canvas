import React from 'react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';

export interface ThinkingGenerationOverlayProps {
    label?: string;
    /** 0–100；有值时底线按进度伸长，否则底线做往返扫光 */
    progress?: number | null;
    isDark?: boolean;
    hasUnderlyingContent?: boolean;
    onCancel?: (e: React.MouseEvent) => void;
    className?: string;
}

const ACCENT = '#D97757';

// 星芒逐帧：点 → 四芒 → 六芒 → 八芒 → 长八芒 → 十二芒，再原路收回（同 Claude Code 思考符号的节奏）
const FRAMES: ReadonlyArray<ReadonlyArray<[number, number]>> = [
    [],
    [0, 90, 180, 270].map((a) => [a, 3.4] as [number, number]),
    [0, 60, 120, 180, 240, 300].map((a) => [a, 4.8] as [number, number]),
    [0, 45, 90, 135, 180, 225, 270, 315].map((a, i) => [a, i % 2 ? 4.4 : 5.8] as [number, number]),
    [0, 45, 90, 135, 180, 225, 270, 315].map((a) => [a, 6.6] as [number, number]),
    Array.from({ length: 12 }, (_, i) => [i * 30, i % 2 ? 4.6 : 7] as [number, number]),
];
const SEQUENCE = [0, 1, 2, 3, 4, 5, 4, 3, 2, 1];
const FRAME_MS = 120;

// 全局只注入一次。所有动画只改 opacity / transform，走合成层；没有 JS 定时器，React 不会因动画重渲染
const STYLE_ID = 'tgo-style';
if (typeof document !== 'undefined' && !document.getElementById(STYLE_ID)) {
    const slot = 100 / SEQUENCE.length;
    const frameKeyframes = FRAMES.map((_, f) => {
        const stops = SEQUENCE.map((s, k) => `${(k * slot).toFixed(2)}%{opacity:${s === f ? 1 : 0}}`).join('');
        return `@keyframes tgo-f${f}{${stops}100%{opacity:${SEQUENCE[0] === f ? 1 : 0}}}` +
            `.tgo-f${f}{opacity:0;animation:tgo-f${f} ${SEQUENCE.length * FRAME_MS}ms step-end infinite}`;
    }).join('');
    const el = document.createElement('style');
    el.id = STYLE_ID;
    el.textContent =
        frameKeyframes +
        // 文字：亮度从左到右缓慢流过
        '@keyframes tgo-wave{0%,100%{opacity:.42}50%{opacity:1}}' +
        '.tgo-ch{display:inline-block;animation:tgo-wave 1.8s ease-in-out infinite}' +
        // 底线：无进度时一段暖色短线来回扫过
        '@keyframes tgo-sweep{0%{transform:translateX(-100%)}100%{transform:translateX(340%)}}' +
        '.tgo-sweep{width:30%;animation:tgo-sweep 2.4s cubic-bezier(.45,0,.25,1) infinite}' +
        '.tgo-fill{width:100%;transform-origin:left;transition:transform .6s cubic-bezier(.22,1,.36,1)}' +
        '@media (prefers-reduced-motion:reduce){' +
        '[class^="tgo-f"]{animation:none}.tgo-f5{opacity:1}.tgo-ch,.tgo-sweep{animation:none}.tgo-ch{opacity:1}.tgo-sweep{transform:translateX(120%)}}';
    document.head.appendChild(el);
}

const Glyph: React.FC = () => (
    <span className="relative inline-block h-4 w-4 flex-none" aria-hidden>
        {FRAMES.map((rays, f) => (
            <svg key={f} className={`tgo-f${f} absolute inset-0`} width="16" height="16" viewBox="-8 -8 16 16">
                {rays.length === 0 ? (
                    <circle r="1.7" fill={ACCENT} />
                ) : (
                    rays.map(([angle, len]) => (
                        <line
                            key={angle}
                            x1="0"
                            y1="-1.3"
                            x2="0"
                            y2={-len}
                            stroke={ACCENT}
                            strokeWidth="1.7"
                            strokeLinecap="round"
                            transform={`rotate(${angle})`}
                        />
                    ))
                )}
            </svg>
        ))}
    </span>
);

/**
 * 「思考」生成动画：Claude 式逐帧星芒 + 文字亮度流动 + 底部细线进度。
 */
export const ThinkingGenerationOverlay: React.FC<ThinkingGenerationOverlayProps> = ({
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
    const text = tUi(label.replace(/(\.\.\.|…)$/, '')) + '…';
    const chars = Array.from(text);

    return (
        <div
            className={`absolute inset-0 z-0 flex items-center justify-center overflow-hidden ${className}`}
            aria-live="polite"
            aria-busy
            aria-label={pct != null ? `${text} ${pct}%` : text}
        >
            {!hasUnderlyingContent ? (
                <div
                    className={`absolute inset-0 ${isDark ? 'bg-[#1f1e1d]' : 'bg-[#f5f4ef]'}`}
                    aria-hidden
                />
            ) : null}
            <div
                className={`relative z-10 flex items-center gap-2.5 ${
                    onCancel ? 'pointer-events-auto' : 'pointer-events-none'
                }`}
            >
                <Glyph />
                <span
                    className={`text-[13px] tracking-[0.04em] whitespace-nowrap ${
                        isDark ? 'text-[#e8e4dc]' : 'text-[#3d3929]'
                    }`}
                    aria-hidden
                >
                    {chars.map((ch, i) => (
                        <span key={i} className="tgo-ch" style={{ animationDelay: `${i * 0.12}s` }}>
                            {ch}
                        </span>
                    ))}
                </span>
                {pct != null ? (
                    <span className="text-[11px] tabular-nums" style={{ color: ACCENT }} aria-hidden>
                        {pct}%
                    </span>
                ) : null}
                {onCancel ? (
                    <button
                        type="button"
                        className={`ml-1 text-[11px] whitespace-nowrap transition-colors ${
                            isDark ? 'text-[#7a756c] hover:text-[#e8e4dc]' : 'text-[#9a958a] hover:text-[#3d3929]'
                        }`}
                        onClick={(e) => {
                            e.stopPropagation();
                            onCancel(e);
                        }}
                        onPointerDown={(e) => e.stopPropagation()}
                    >
                        {tUi("取消")}</button>
                ) : null}
            </div>
            <div
                className={`absolute inset-x-0 bottom-0 h-[2px] overflow-hidden ${
                    isDark ? 'bg-white/[0.05]' : 'bg-black/[0.05]'
                }`}
                aria-hidden
            >
                {pct != null ? (
                    <div className="tgo-fill h-full" style={{ background: ACCENT, transform: `scaleX(${pct / 100})` }} />
                ) : (
                    <div
                        className="tgo-sweep h-full"
                        style={{ background: `linear-gradient(90deg, transparent, ${ACCENT}, transparent)` }}
                    />
                )}
            </div>
        </div>
    );
};

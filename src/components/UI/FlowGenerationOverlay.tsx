import React, { useEffect, useMemo, useRef } from 'react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { useNodeRuntimeTask } from '../../stores/taskRuntimeStore';
import { getGenerationVisualElapsedSeconds } from '../../utils/canvasNodeGeneratingVisual';
import { useCanvasGenerationDecorationVisibility } from '../../utils/canvasGenerationDecorationVisibility';
import { useFlowGenerationPalette, type FlowGenerationPalette } from '../../utils/flowGenerationPalette';

export interface FlowGenerationOverlayProps {
    /** 决定流动轨迹的种子，一般传节点 id：同一画布上多个节点各走各的 */
    seed?: string;
    label?: string;
    /** 0–100；不传时读节点运行时进度，再没有就按耗时估算 */
    progress?: number | null;
    isDark?: boolean;
    hasUnderlyingContent?: boolean;
    onCancel?: (e: React.MouseEvent) => void;
    className?: string;
    /** 指定配色；不传用全局选择 */
    palette?: FlowGenerationPalette;
    /** 节点提示词：显示在底部一行，单行截断，悬停看全文 */
    prompt?: string;
}

// 五组对角焦点（百分比坐标）
const FOCI: ReadonlyArray<readonly [readonly [number, number], readonly [number, number]]> = [
    [[25, 25], [75, 75]],
    [[75, 25], [25, 75]],
    [[30, 70], [70, 30]],
    [[20, 50], [80, 50]],
    [[50, 20], [50, 80]],
];

function hashSeed(input: string): number {
    let h = 2166136261;
    for (let i = 0; i < input.length; i += 1) {
        h ^= input.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

function createRng(seed: number): () => number {
    let a = seed;
    return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export interface FlowMotionSpec {
    angle0: number;
    angle1: number;
    dir0: 1 | -1;
    dir1: 1 | -1;
    spin0: number;
    spin1: number;
    focus0: readonly [number, number];
    focus1: readonly [number, number];
}

/** 同一个种子永远得到同一套运动，重渲染 / 重挂载都不会跳变 */
export function resolveFlowMotion(seed: string): FlowMotionSpec {
    const rand = createRng(hashSeed(seed || 'flow'));
    const angle0 = rand() * 360;
    const angle1 = (angle0 + 120 + rand() * 120) % 360; // 第二层与第一层相距 120–240°
    const dir0: 1 | -1 = rand() < 0.5 ? 1 : -1;
    const dir1: 1 | -1 = dir0 === 1 ? -1 : 1; // 两层反向转，轨迹交叉而不是平行
    const spin0 = 4.5 + rand() * 1.5;
    const spin1 = 6.5 + rand() * 2;
    const pair = FOCI[Math.floor(rand() * FOCI.length)];
    return { angle0, angle1, dir0, dir1, spin0, spin1, focus0: pair[0], focus1: pair[1] };
}

/** 无真实进度时的估算：前段走得快，越往后越慢，最多停在 92% 等结果 */
export function estimateFlowProgress(elapsedSec: number): number {
    const t = Math.max(0, elapsedSec);
    return Math.min(92, Math.round(92 * (1 - Math.exp(-t / 28))));
}

/**
 * 性能：
 * - 光层只做 transform 旋转，交给合成层；不在旋转层的父级挂 filter:blur，否则每帧都要重新栅格化模糊。
 *   原版的 blur(24px) 柔边改为渐变多段衰减实现，视觉接近但零滤镜开销。
 * - 节点离开视口（含 64px 缓冲）时暂停动画、停掉百分比计时器。
 * - 百分比直接写 DOM 文本，不触发 React 重渲染。
 */
const STYLE_ID = 'gfo-style';
/** 圆按长边的 140% 取直径，竖版和横版都能铺到边缘；位移放进旋转，避免百分比 margin 只按宽度居中 */
const FLOW_LAYER_STYLE =
    '@keyframes gfo-spin{from{transform:translate(-50%,-50%) rotate(var(--gfo-a))}to{transform:translate(-50%,-50%) rotate(calc(var(--gfo-a) + var(--gfo-dir) * 360deg))}}' +
    '.gfo-stage{container-type:size}' +
    '.gfo-layer{position:absolute;top:50%;left:50%;width:max(140cqw,140cqh);aspect-ratio:1;border-radius:50%;' +
    'will-change:transform;contain:strict;pointer-events:none;backface-visibility:hidden;animation:gfo-spin var(--gfo-spin) linear infinite}' +
    '.gfo-root[data-gfo-paused="true"] .gfo-layer,body.canvas-interacting .gfo-layer{animation-play-state:paused}' +
    '@media (prefers-reduced-motion:reduce){.gfo-layer{animation:none;transform:translate(-50%,-50%) rotate(var(--gfo-a))}}';
if (typeof document !== 'undefined') {
    let el = document.getElementById(STYLE_ID);
    if (!el) {
        el = document.createElement('style');
        el.id = STYLE_ID;
        document.head.appendChild(el);
    }
    if (el.textContent !== FLOW_LAYER_STYLE) el.textContent = FLOW_LAYER_STYLE;
}

/** 用多段衰减模拟 blur(24px) 的柔边，避免实时滤镜 */
function softGlow(focus: readonly [number, number], color: string): string {
    return `radial-gradient(circle at ${focus[0]}% ${focus[1]}%, ${color} 0%, color-mix(in oklab, ${color} 70%, transparent) 18%, color-mix(in oklab, ${color} 32%, transparent) 34%, color-mix(in oklab, ${color} 10%, transparent) 46%, transparent 58%)`;
}

/** 百分比：可见时每秒写一次 DOM 文本 */
function useFlowPercentText(
    seed: string,
    explicit: number | null | undefined,
    visible: boolean,
    textRef: React.RefObject<HTMLSpanElement | null>,
): void {
    const runtime = useNodeRuntimeTask(seed);
    const realRef = useRef(0);
    realRef.current = runtime.status === 'generating' ? runtime.progress : 0;
    const explicitRef = useRef(explicit);
    explicitRef.current = explicit;
    const shownRef = useRef(0);

    useEffect(() => {
        const write = () => {
            const el = textRef.current;
            if (!el) return;
            const ex = explicitRef.current;
            const next =
                typeof ex === 'number' && Number.isFinite(ex) && ex > 0
                    ? Math.min(100, Math.max(0, Math.round(ex)))
                    : Math.max(
                          shownRef.current, // 数字不倒退
                          Math.round(realRef.current),
                          estimateFlowProgress(getGenerationVisualElapsedSeconds(seed)),
                      );
            shownRef.current = next;
            const text = `${next}%`;
            if (el.textContent !== text) el.textContent = text;
        };
        write();
        if (!visible) return undefined;
        const timer = window.setInterval(write, 1000);
        return () => window.clearInterval(timer);
    }, [seed, visible, textRef, explicit, runtime.progress, runtime.status]);
}

/**
 * 「流光」生成动画：两层径向渐变以不同速度、不同方向旋转并 screen 叠加，底部一行提示词 + 百分比。
 * 渐变纯装饰（aria-hidden）；颜色由配色决定，种子只决定起始角度、方向、转速与焦点。
 */
export const FlowGenerationOverlay: React.FC<FlowGenerationOverlayProps> = React.memo(({
    seed = 'flow',
    label = '生成中...',
    progress,
    onCancel,
    className = '',
    palette: paletteProp,
    prompt,
}) => {
    useUiLanguage();
    const globalPalette = useFlowGenerationPalette();
    const palette = paletteProp ?? globalPalette;
    const motion = useMemo(() => resolveFlowMotion(seed), [seed]);
    const decoration = useCanvasGenerationDecorationVisibility();
    const pctRef = useRef<HTMLSpanElement>(null);
    useFlowPercentText(seed, progress, decoration.visible, pctRef);

    const light = palette.tone === 'light';
    const ink = light ? 'rgba(24,24,28,0.85)' : 'rgba(244,242,248,0.9)';
    const mute = light ? 'rgba(24,24,28,0.5)' : 'rgba(244,242,248,0.55)';
    const scrim = light
        ? 'linear-gradient(to top, rgba(255,255,255,0.85), rgba(255,255,255,0.35) 55%, transparent)'
        : 'linear-gradient(to top, rgba(10,10,14,0.78), rgba(10,10,14,0.3) 55%, transparent)';
    const promptText = String(prompt || '').replace(/\s+/g, ' ').trim();

    const layer = (angle: number, dir: 1 | -1, spin: number, focus: readonly [number, number], color: string) => (
        <div
            className='gfo-layer'
            style={{
                background: softGlow(focus, color),
                ['--gfo-a' as string]: `${angle.toFixed(1)}deg`,
                ['--gfo-dir' as string]: String(dir),
                ['--gfo-spin' as string]: `${spin.toFixed(2)}s`,
            } as React.CSSProperties}
        />
    );

    return (
        <div
            ref={decoration.ref}
            className={`gfo-root absolute inset-0 z-0 overflow-hidden ${className}`}
            style={{ borderRadius: 'inherit', background: palette.base, contain: 'strict' }}
            data-gfo-paused={decoration.visible ? 'false' : 'true'}
            aria-busy
        >
            <div className='gfo-stage absolute inset-0 overflow-hidden' aria-hidden>
                {layer(motion.angle0, motion.dir0, motion.spin0, motion.focus0, palette.a)}
                {layer(motion.angle1, motion.dir1, motion.spin1, motion.focus1, palette.b)}
            </div>
            {/* 底部提示词行：对齐原版，渐隐底 + 单行截断，右侧百分比 */}
            <div
                className={`absolute inset-x-0 bottom-0 z-10 rounded-b-[inherit] px-4 pt-12 pb-4 ${
                    onCancel ? 'pointer-events-auto' : 'pointer-events-none'
                }`}
                style={{ background: scrim }}
            >
                <div className='flex min-w-0 items-baseline gap-3 text-[12px]' style={{ color: ink }}>
                    <p className='min-w-0 flex-1 truncate' title={promptText || undefined}>
                        {promptText || tUi(label.replace(/(\.\.\.|…)$/, ''))}
                    </p>
                    <span
                        ref={pctRef}
                        className='shrink-0 tabular-nums text-[12px] font-medium'
                        style={{ color: mute }}
                        aria-label={tUi('生成进度')}
                    />
                    {onCancel ? (
                        <button
                            type='button'
                            className='shrink-0 opacity-60 transition-opacity hover:opacity-100'
                            onClick={(e) => {
                                e.stopPropagation();
                                onCancel(e);
                            }}
                            onPointerDown={(e) => e.stopPropagation()}
                        >
                            {tUi('取消')}
                        </button>
                    ) : null}
                </div>
            </div>
        </div>
    );
});

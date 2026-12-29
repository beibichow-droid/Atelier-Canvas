import React, { useEffect, useId, useRef, useState } from 'react';
import { Camera, ChevronLeft, Eye, EyeOff, Home, RefreshCw, Sun, X } from 'lucide-react';
import { ActivityOverlay, THREE_D_CHROME, ThreeDToaster } from './sessionUi';
import { parseAspectRatio } from './threeDDisplay';
import type { PreviewStatus } from './threeDPreviewTypes';
import { DEFAULT_3D_PREVIEW_LIGHTS, type ThreeDPreviewLights } from './useThreeDViewers';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const DRAG_THRESHOLD = 4;

export interface PhotographyState {
    viewfinderActive: boolean;
    capturing: boolean;
    ratio: string;
    ratios: string[];
    setRatio: (ratio: string) => void;
    toggleViewfinder: () => void;
    capture: () => void;
}

export function ThreeDPreviewChrome({
    title,
    subtitle,
    instructions,
    status,
    canCreateStudio,
    createStudioPending,
    onClose,
    onRetry,
    onResetCamera,
    onCreateStudio,
    photography,
    lighting,
    meshLoading = false,
    environmentControls,
    children,
}: {
    title: string;
    subtitle: string;
    instructions: string;
    status: PreviewStatus;
    canCreateStudio?: boolean;
    createStudioPending?: boolean;
    onClose: () => void;
    onRetry?: () => void;
    onResetCamera?: () => void;
    onCreateStudio?: () => void;
    photography?: PhotographyState;
    lighting?: {
        value: ThreeDPreviewLights;
        onChange: (next: ThreeDPreviewLights) => void;
    };
    meshLoading?: boolean;
    environmentControls?: React.ReactNode;
    children: React.ReactNode;
}) {
    useUiLanguage();
    const containerRef = useRef<HTMLElement>(null);
    const dragRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);
    const [dragging, setDragging] = useState(false);
    const [hintVisible, setHintVisible] = useState(false);
    const [lightOpen, setLightOpen] = useState(false);
    const lightPanelRef = useRef<HTMLDivElement>(null);
    const guideId = useId();
    const isReady = status === 'ready';
    const chromeVisible = isReady || status === 'presenting';
    const viewfinderActive = photography?.viewfinderActive ?? false;

    useEffect(() => {
        containerRef.current?.focus({ preventScroll: true });
    }, []);

    useEffect(() => {
        const el = containerRef.current;
        if (!el) return;
        const onPointerDown = (event: PointerEvent) => {
            const target = event.target;
            if (!(target instanceof HTMLCanvasElement) || !el.contains(target) || event.button !== 0) return;
            dragRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
        };
        const onPointerMove = (event: PointerEvent) => {
            const drag = dragRef.current;
            if (!drag || drag.pointerId !== event.pointerId) return;
            if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < DRAG_THRESHOLD) return;
            dragRef.current = null;
            setDragging(true);
        };
        const onPointerUp = (event: PointerEvent) => {
            if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null;
            setDragging(false);
        };
        document.addEventListener('pointerdown', onPointerDown, true);
        document.addEventListener('pointermove', onPointerMove, true);
        document.addEventListener('pointerup', onPointerUp, true);
        document.addEventListener('pointercancel', onPointerUp, true);
        return () => {
            document.removeEventListener('pointerdown', onPointerDown, true);
            document.removeEventListener('pointermove', onPointerMove, true);
            document.removeEventListener('pointerup', onPointerUp, true);
            document.removeEventListener('pointercancel', onPointerUp, true);
        };
    }, []);

    useEffect(() => {
        setHintVisible(false);
        if (!isReady) return;
        const timer = window.setTimeout(() => setHintVisible(true), 1000);
        return () => window.clearTimeout(timer);
    }, [isReady, instructions]);

    useEffect(() => {
        if (!lightOpen) return;
        const onPointerDown = (event: PointerEvent) => {
            const target = event.target;
            if (!(target instanceof Node)) return;
            if (lightPanelRef.current?.contains(target)) return;
            if (target instanceof Element && target.closest('[data-three-d-light-toggle]')) return;
            if (document.activeElement instanceof HTMLInputElement && document.activeElement.type === 'color') return;
            setLightOpen(false);
        };
        document.addEventListener('pointerdown', onPointerDown, true);
        return () => document.removeEventListener('pointerdown', onPointerDown, true);
    }, [lightOpen]);

    const handleClose = () => {
        if (viewfinderActive) {
            photography?.toggleViewfinder();
            return;
        }
        onClose();
    };

    return (
        <section
            ref={containerRef}
            tabIndex={-1}
            aria-label={`${subtitle}: ${title}`}
            aria-describedby={guideId}
            className="absolute inset-0 overflow-hidden text-white outline-none [&_button]:cursor-pointer"
            style={{ background: lighting?.value.background || '#050505' }}
            onMouseDown={(event) => event.stopPropagation()}
        >
            <p id={guideId} className="sr-only">
                {instructions}
            </p>
            <div className="absolute inset-0">{children}</div>

            {viewfinderActive && photography ? (
                <ThreeDViewfinderFrame ratio={photography.ratio} />
            ) : null}

            <ActivityOverlay visible={status === 'loading'} detail="正在加载 3D 预览" />
            {chromeVisible && meshLoading ? (
                <div className="pointer-events-none absolute inset-x-0 top-16 z-30 flex justify-center">
                    <div className={`px-3 py-1.5 text-xs ${THREE_D_CHROME.statusBubble}`}>{tUi("模型加载中…")}</div>
                </div>
            ) : null}
            <ActivityOverlay
                visible={status === 'error'}
                failed
                baseVisualReady
                detail="预览无法加载"
                actions={
                    <div className="flex items-center gap-2">
                        {onRetry ? (
                            <button type="button" className={THREE_D_CHROME.pillButton} onClick={onRetry}>
                                <RefreshCw size={16} />
                                {tUi("重试")}</button>
                        ) : null}
                        <button type="button" className={THREE_D_CHROME.iconButton} aria-label={tUi("关闭")} onClick={onClose}>
                            <X size={18} />
                        </button>
                    </div>
                }
            />

            {chromeVisible ? (
                <>
                    <header className="pointer-events-none absolute inset-x-3 top-3 z-30 flex items-center justify-between">
                        <button
                            type="button"
                            className={`pointer-events-auto ${THREE_D_CHROME.iconButton}`}
                            aria-label={viewfinderActive ? tUi("关闭取景器") : tUi("关闭")}
                            onClick={handleClose}
                        >
                            <ChevronLeft size={20} strokeWidth={1.75} />
                        </button>
                        {hintVisible && !dragging ? (
                            <div className={`pointer-events-none max-w-[min(420px,70%)] px-4 py-2 text-center text-sm ${THREE_D_CHROME.statusBubble}`}>
                                {instructions}
                            </div>
                        ) : (
                            <div />
                        )}
                        <div className="w-10" />
                    </header>

                    <div className="pointer-events-none absolute inset-x-3 bottom-32 z-30 flex justify-center">
                        <ThreeDToaster />
                    </div>

                    <div className="pointer-events-none absolute inset-x-0 bottom-3 z-40 px-3">
                        {lighting && lightOpen ? (
                            <ThreeDLightPanel
                                panelRef={lightPanelRef}
                                value={lighting.value}
                                onChange={lighting.onChange}
                                onClose={() => setLightOpen(false)}
                            />
                        ) : null}

                        {!viewfinderActive && onResetCamera ? (
                            <div className="absolute bottom-0 left-3">
                                <button
                                    type="button"
                                    className={`pointer-events-auto ${THREE_D_CHROME.iconButton}`}
                                    aria-label={tUi("恢复默认视角")}
                                    onClick={onResetCamera}
                                >
                                    <Home size={20} />
                                </button>
                            </div>
                        ) : null}

                        {viewfinderActive && photography ? (
                            <div className="absolute inset-x-3 bottom-16 flex h-12 items-center justify-center">
                                <div className={`pointer-events-auto flex items-center gap-2 rounded-full p-1 ${THREE_D_CHROME.bar}`}>
                                    {photography.ratios.map((ratio) => (
                                        <button
                                            key={ratio}
                                            type="button"
                                            className={`h-8 rounded-full px-3 text-xs ${
                                                photography.ratio === ratio ? 'bg-white text-black' : 'text-white/80'
                                            }`}
                                            onClick={() => photography.setRatio(ratio)}
                                        >
                                            {ratio}
                                        </button>
                                    ))}
                                    <button
                                        type="button"
                                        className={THREE_D_CHROME.iconButton}
                                        aria-label={tUi("拍照到画布")}
                                        disabled={photography.capturing || !isReady}
                                        onClick={photography.capture}
                                    >
                                        <Camera size={18} />
                                    </button>
                                </div>
                            </div>
                        ) : null}

                        <div className="flex h-12 items-center justify-center">
                            <div className="pointer-events-auto flex max-w-[calc(100%-7rem)] items-center gap-2">
                                {photography ? (
                                    <button
                                        type="button"
                                        className={THREE_D_CHROME.pillButton}
                                        aria-pressed={viewfinderActive}
                                        onClick={photography.toggleViewfinder}
                                    >
                                        {viewfinderActive ? <EyeOff size={16} /> : <Eye size={16} />}
                                        {tUi("取景器")}</button>
                                ) : null}
                                {lighting ? (
                                    <button
                                        type="button"
                                        data-three-d-light-toggle=""
                                        className={`${THREE_D_CHROME.pillButton} ${lightOpen ? 'bg-white/12 text-white' : ''}`}
                                        aria-pressed={lightOpen}
                                        onClick={() => setLightOpen((current) => !current)}
                                    >
                                        <Sun size={16} />
                                        {tUi("光源")}</button>
                                ) : null}
                                {environmentControls}
                                {onCreateStudio ? (
                                    <button
                                        type="button"
                                        className={THREE_D_CHROME.pillButton}
                                        disabled={!canCreateStudio || createStudioPending}
                                        onClick={onCreateStudio}
                                    >
                                        {createStudioPending ? tUi("正在导入导演台") : tUi("导入3D导演台")}
                                    </button>
                                ) : null}
                            </div>
                        </div>
                    </div>
                </>
            ) : null}
        </section>
    );
}

function ThreeDViewfinderFrame({ ratio }: { ratio: string }) {
    useUiLanguage();
    const aspect = parseAspectRatio(ratio);
    return (
        <div className="pointer-events-none absolute inset-0 z-[2] flex items-center justify-center px-[8%] py-[12%]">
            <div
                className="relative max-h-full max-w-full border border-white/85"
                style={{
                    aspectRatio: `${aspect}`,
                    width: aspect >= 1 ? 'min(78%, calc((100dvh - 12rem) * ' + aspect + '))' : 'auto',
                    height: aspect < 1 ? 'min(68%, calc((100dvw - 8rem) / ' + aspect + '))' : 'auto',
                    boxShadow: '0 0 0 9999px rgba(0,0,0,0.58)',
                }}
            >
                <span className="absolute -left-px -top-px h-6 w-6 border-l-2 border-t-2 border-white" />
                <span className="absolute -right-px -top-px h-6 w-6 border-r-2 border-t-2 border-white" />
                <span className="absolute -bottom-px -left-px h-6 w-6 border-b-2 border-l-2 border-white" />
                <span className="absolute -bottom-px -right-px h-6 w-6 border-b-2 border-r-2 border-white" />
            </div>
        </div>
    );
}

const LIGHT_PRESETS: Array<{ id: string; label: string; value: Omit<ThreeDPreviewLights, 'background'> }> = [
    { id: 'soft', label: '柔和', value: { ambient: 1.8, key: 1.2, fill: 1.1, exposure: 1.15 } },
    { id: 'standard', label: '标准', value: DEFAULT_3D_PREVIEW_LIGHTS },
    { id: 'bright', label: '明亮', value: { ambient: 1.7, key: 3.1, fill: 1.4, exposure: 1.55 } },
    { id: 'studio', label: '影棚', value: { ambient: 0.55, key: 3.4, fill: 0.35, exposure: 1.2 } },
];

const BACKGROUND_PRESETS = [
    { id: 'black', label: '纯黑', value: '#000000' },
    { id: 'dark', label: '深灰', value: '#1a1a1a' },
    { id: 'studio', label: '影棚', value: '#2b2b30' },
    { id: 'gray', label: '浅灰', value: '#d6d6d6' },
    { id: 'white', label: '纯白', value: '#ffffff' },
    { id: 'warm', label: '暖灰', value: '#e8e2d6' },
];

function ThreeDLightPanel({
    panelRef,
    value,
    onChange,
    onClose,
}: {
    panelRef: React.RefObject<HTMLDivElement>;
    value: ThreeDPreviewLights;
    onChange: (next: ThreeDPreviewLights) => void;
    onClose: () => void;
}) {
    useUiLanguage();
    const patch = (key: keyof ThreeDPreviewLights, nextValue: number) => {
        onChange({ ...value, [key]: nextValue });
    };
    return (
        <div
            ref={panelRef}
            className={`pointer-events-auto absolute bottom-16 left-1/2 z-50 w-[min(18rem,calc(100vw-2rem))] -translate-x-1/2 rounded-2xl px-3 py-2.5 ${THREE_D_CHROME.bar}`}
            onMouseDown={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
        >
            <div className="mb-2 flex items-center justify-between">
                <div className="text-[12px] text-white/80">{tUi("光源调节")}</div>
                <button type="button" className="text-[11px] text-white/45 hover:text-white/80" onClick={onClose}>
                    {tUi("收起")}</button>
            </div>
            <div className="mb-2 flex gap-1">
                {LIGHT_PRESETS.map((preset) => (
                    <button
                        key={preset.id}
                        type="button"
                        className="h-6 rounded-full px-2 text-[10px] text-white/55 hover:bg-white/8 hover:text-white/85"
                        onClick={() => onChange({ ...value, ...preset.value })}
                    >
                        {tUi(preset.label)}
                    </button>
                ))}
                <button
                    type="button"
                    className="h-6 rounded-full px-2 text-[10px] text-white/45 hover:bg-white/8 hover:text-white/80"
                    onClick={() => onChange({ ...DEFAULT_3D_PREVIEW_LIGHTS })}
                >
                    {tUi("重置")}</button>
            </div>
            <LightSlider label={tUi("环境")} value={value.ambient} min={0} max={4} onChange={(next) => patch('ambient', next)} />
            <LightSlider label={tUi("主光")} value={value.key} min={0} max={5} onChange={(next) => patch('key', next)} />
            <LightSlider label={tUi("补光")} value={value.fill} min={0} max={3} onChange={(next) => patch('fill', next)} />
            <LightSlider label={tUi("曝光")} value={value.exposure} min={0.4} max={2.4} onChange={(next) => patch('exposure', next)} />
            <div className="mt-2 flex items-center gap-2">
                <span className="w-8 shrink-0 text-[11px] text-white/50">{tUi("背景")}</span>
                <div className="flex min-w-0 flex-1 items-center gap-1.5">
                    {BACKGROUND_PRESETS.map((preset) => (
                        <button
                            key={preset.id}
                            type="button"
                            title={tUi(preset.label)}
                            className={`h-4 w-4 rounded-full border ${
                                value.background.toLowerCase() === preset.value
                                    ? 'border-white'
                                    : 'border-white/25'
                            }`}
                            style={{ background: preset.value }}
                            onClick={() => onChange({ ...value, background: preset.value })}
                        />
                    ))}
                    <label className="relative ml-auto h-5 w-5 overflow-hidden rounded-full border border-white/30">
                        <span className="absolute inset-0" style={{ background: value.background }} />
                        <input
                            type="color"
                            value={value.background}
                            className="absolute inset-0 cursor-pointer opacity-0"
                            onChange={(event) => onChange({ ...value, background: event.target.value })}
                        />
                    </label>
                </div>
            </div>
            <style>{LIGHT_SLIDER_STYLE}</style>
        </div>
    );
}

const LIGHT_SLIDER_STYLE = `
.three-d-light-slider {
    -webkit-appearance: none;
    appearance: none;
    height: 2px;
    border-radius: 999px;
    background: rgba(255,255,255,0.18);
    outline: none;
}
.three-d-light-slider::-webkit-slider-runnable-track {
    height: 2px;
    border-radius: 999px;
    background: rgba(255,255,255,0.18);
}
.three-d-light-slider::-webkit-slider-thumb {
    -webkit-appearance: none;
    appearance: none;
    width: 10px;
    height: 10px;
    margin-top: -4px;
    border-radius: 999px;
    border: 0;
    background: #fff;
    box-shadow: none;
}
.three-d-light-slider::-moz-range-track {
    height: 2px;
    border: 0;
    border-radius: 999px;
    background: rgba(255,255,255,0.18);
}
.three-d-light-slider::-moz-range-thumb {
    width: 10px;
    height: 10px;
    border: 0;
    border-radius: 999px;
    background: #fff;
    box-shadow: none;
}
`;

function LightSlider({
    label,
    value,
    min,
    max,
    onChange,
}: {
    label: string;
    value: number;
    min: number;
    max: number;
    onChange: (value: number) => void;
}) {
    useUiLanguage();
    return (
        <label className="mb-1.5 flex items-center gap-2 last:mb-0">
            <span className="w-8 shrink-0 text-[11px] text-white/50">{label}</span>
            <input
                type="range"
                min={min}
                max={max}
                step={0.05}
                value={value}
                className="three-d-light-slider min-w-0 flex-1"
                onChange={(event) => onChange(Number(event.target.value))}
            />
            <span className="w-7 shrink-0 text-right text-[10px] tabular-nums text-white/40">{value.toFixed(1)}</span>
        </label>
    );
}

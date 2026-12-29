import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowUp, ChevronRight, Download, Loader2, Lock, Maximize, Maximize2, RotateCcw, Shuffle, Square, Unlock, X } from 'lucide-react';
import type { NodeContentProps } from './NodeContent';
import { ImageComparisonSlider } from '../UI/ImageComparisonSlider';
import { GenerationNodeOverlay } from '../UI/GenerationNodeOverlay';
import { NodeParamDropdown, type NodeDropdownActive } from '../UI/NodeParamDropdown';
import { useLazyContent } from '../../hooks/useLazyContent';
import { useFloatingPromptPanelBoundary } from '../../hooks/useFloatingPromptPanelBoundary';
import { useApplyCanvasLockedUiScale } from '../../hooks/useApplyCanvasLockedUiScale';
import { GEN_FLOATING_PROMPT_PANEL_COMPACT_OUTER_CLASS } from '../../constants/genPromptComposerLayout';
import { setGenPromptPanelOpen } from '../../utils/genPromptPanelOpenStore';
import { selectCanvasNodeForInteraction } from '../../utils/canvasSelectionGuard';
import { getLatestCanvasView, subscribeCanvasView } from '../../utils/canvasDragState';
import { getViewportMediaShellClass } from '../../utils/viewportMediaShell';
import { useNodeRuntimeTask } from '../../stores/taskRuntimeStore';
import { useGenerationNodeAnimationMode } from '../../hooks/useGenerationNodeAnimationMode';
import { localModelCommand, type LocalModelStatus } from '../../services/localModels';
import { washImageSize } from '../../features/imageWash/imageWash';
import {
    UPSCALE_CONFIG,
    UPSCALE_DEFAULTS,
    UPSCALE_MODES,
    UPSCALE_PRESETS,
    UPSCALE_SIZES,
    UPSCALE_STYLES,
    upscaleTarget,
    upscaleUnavailable,
    type UpscaleOptions,
} from '../../features/imageUpscale/imageUpscale';
import { runCanvasImageUpscale, upscaleNodeOptions } from '../../features/imageUpscale/imageUpscaleNode';
import { useCompactMediaResultActions } from './compactMedia/useCompactMediaResultActions';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';

type Props = Pick<
    NodeContentProps,
    | 'node'
    | 'nodes'
    | 'connections'
    | 'getConnectedInputItems'
    | 'setNodes'
    | 'updateNode'
    | 'setHistory'
    | 'selectedNodeId'
    | 'setSelectedNodeId'
    | 'setSelectedNodeIds'
    | 'onGenPromptPanelUiChange'
    | 'documentSession'
    | 'setLightboxItem'
    | 'setLightboxOpen'
    | 'onDownloadSelected'
> & { isDark: boolean };

const QUICK_SCALES = ['2x', '3x', '4x'] as const;

export function ImageUpscaleNodeInline(props: Props) {
    useUiLanguage();
    const { node, isDark, setNodes, updateNode, setHistory, selectedNodeId, onGenPromptPanelUiChange } = props;
    const task = useNodeRuntimeTask(node.id);
    const animationMode = useGenerationNodeAnimationMode();
    const busy = task.status === 'generating';
    const options = upscaleNodeOptions(node.settings);
    const inputs = (props.getConnectedInputItems?.(node.id) || []).filter(item => item.type === 'image');
    const input = inputs[0];
    const [open, setOpen] = useState(false);
    const [showMore, setShowMore] = useState(false);
    const [mode, setMode] = useState<'compare' | 'original' | 'result'>('compare');
    const [stageMsg, setStageMsg] = useState('');
    const [inputSize, setInputSize] = useState<{ width: number; height: number } | null>(null);
    const [status, setStatus] = useState<LocalModelStatus | null>(null);
    const [statusError, setStatusError] = useState('');
    const [activeDropdown, setActiveDropdown] = useState<NodeDropdownActive>(null);
    const [zoom, setZoom] = useState(() => getLatestCanvasView().zoom || 1);
    const root = useRef<HTMLDivElement>(null);
    const host = useRef<HTMLDivElement>(null);
    const card = useRef<HTMLDivElement>(null);
    const progressFillRef = useRef<HTMLDivElement | null>(null);
    const progressThinBarRef = useRef<HTMLDivElement | null>(null);
    const selected = selectedNodeId === node.id;

    const inputAssetIds = useMemo(() => input?.assetId ? [input.assetId] : [], [input?.assetId]);
    const resultAssetIds = useMemo(() => node._contentAssetId ? [node._contentAssetId] : [], [node._contentAssetId]);
    const originalAssetIds = useMemo(
        () => node.settings?.upscaleOriginalAssetId ? [String(node.settings.upscaleOriginalAssetId)] : [],
        [node.settings?.upscaleOriginalAssetId],
    );
    const { content: inputUrl } = useLazyContent(input?.url, {
        nodeType: 'input-image',
        allowDirectOssUrl: true,
        blobRecoveryAssetIds: inputAssetIds,
    });
    const { content: resultUrl } = useLazyContent(node.content, {
        nodeType: 'input-image',
        allowDirectOssUrl: true,
        blobRecoveryAssetIds: resultAssetIds,
    });
    const { content: originalUrl } = useLazyContent(node.settings?.upscaleOriginalUrl as string | undefined, {
        nodeType: 'input-image',
        allowDirectOssUrl: true,
        blobRecoveryAssetIds: originalAssetIds,
    });
    const actions = useCompactMediaResultActions({
        node,
        resultUrl: resultUrl || null,
        mediaType: 'image',
        onDownloadSelected: props.onDownloadSelected,
        setLightboxItem: props.setLightboxItem,
        setLightboxOpen: props.setLightboxOpen,
    });

    useEffect(() => setOpen(selected), [selected]);
    useEffect(() => subscribeCanvasView(view => setZoom(view.zoom || 1)), []);
    useEffect(() => {
        setGenPromptPanelOpen(node.id, open);
        onGenPromptPanelUiChange?.(node.id, open);
        return () => {
            setGenPromptPanelOpen(node.id, false);
            onGenPromptPanelUiChange?.(node.id, false);
        };
    }, [node.id, open, onGenPromptPanelUiChange]);
    useEffect(() => {
        if (!open) {
            setActiveDropdown(null);
            return;
        }
        let alive = true;
        setStatusError('');
        void localModelCommand<LocalModelStatus>('local_models_status', { providerId: UPSCALE_CONFIG.id })
            .then(value => { if (alive) setStatus(value); })
            .catch(err => { if (alive) setStatusError(err instanceof Error ? err.message : String(err)); });
        const outside = (event: MouseEvent) => {
            const target = event.target as HTMLElement | null;
            if (target?.closest?.('.node-dropdown-menu, [data-gen-node-portal-dropdown="true"]')) return;
            if (!root.current?.contains(target)) setOpen(false);
        };
        const escape = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setOpen(false);
        };
        window.addEventListener('mousedown', outside, true);
        window.addEventListener('keydown', escape);
        return () => {
            alive = false;
            window.removeEventListener('mousedown', outside, true);
            window.removeEventListener('keydown', escape);
        };
    }, [open]);

    useEffect(() => {
        if (!inputUrl) {
            setInputSize(null);
            return;
        }
        let alive = true;
        const img = new Image();
        img.onload = () => {
            if (alive && img.naturalWidth > 0 && img.naturalHeight > 0) {
                setInputSize({ width: img.naturalWidth, height: img.naturalHeight });
            }
        };
        img.onerror = () => {
            if (!alive) return;
            void fetch(inputUrl)
                .then(res => res.blob())
                .then(blob => washImageSize(new File([blob], 'source.png', { type: blob.type || 'image/png' })))
                .then(size => { if (alive) setInputSize(size); })
                .catch(() => { if (alive) setInputSize(null); });
        };
        img.src = inputUrl;
        return () => { alive = false; };
    }, [inputUrl]);

    const compatibilityOnly = status?.imageUpscaleCreativeSupported === false;
    const creative = options.engine === 'creative' && options.optimization !== 'poster' && !compatibilityOnly;
    const redraw = creative && options.creativity > -10;
    const unavailable = statusError || (status ? upscaleUnavailable(status) : '');

    const targetInfo = useMemo(() => {
        if (!inputSize) return { target: null, error: '' };
        try {
            return { target: upscaleTarget(inputSize.width, inputSize.height, options.scale), error: '' };
        } catch (err) {
            return { target: null, error: err instanceof Error ? err.message : String(err) };
        }
    }, [inputSize, options.scale]);

    const boundary = useFloatingPromptPanelBoundary({
        hostRef: host,
        open,
        zoom,
        remeasureKey: `${open}:${showMore}:${options.engine}:${task.status}:${resultUrl ? 1 : 0}`,
        stabilizeNodeId: node.id,
    });
    useApplyCanvasLockedUiScale(card, '50% 0%', open);

    const select = () =>
        selectCanvasNodeForInteraction(node.id, props.setSelectedNodeId, props.setSelectedNodeIds, 500, { forceSingle: true });
    const patchOptions = (patch: Partial<UpscaleOptions>) => {
        const next: UpscaleOptions = { ...options, ...patch };
        updateNode(node.id, { settings: { ...node.settings, upscaleOptions: next } });
    };
    const run = () => {
        if (!input || inputs.length !== 1 || busy || !setHistory || targetInfo.error || unavailable) return;
        setMode('compare');
        void runCanvasImageUpscale({
            node,
            nodes: props.nodes,
            connections: props.connections,
            input,
            options: compatibilityOnly && options.engine === 'creative'
                ? { ...options, engine: 'faithful', optimization: ['repair', 'smart'].includes(options.optimization) ? 'balanced' : options.optimization }
                : options,
            documentSession: props.documentSession,
            setNodes,
            setHistory,
            onStageChange: setStageMsg,
        });
    };

    const muted = isDark ? 'text-zinc-400' : 'text-zinc-500';
    const border = isDark ? 'border-white/12' : 'border-zinc-200';
    const active = isDark ? 'bg-white text-zinc-950 border-white' : 'bg-zinc-900 text-white border-zinc-900';
    const idle = isDark ? 'bg-transparent text-zinc-300 border-white/12 hover:bg-white/5' : 'bg-white text-zinc-600 border-zinc-200 hover:bg-zinc-50';
    const softField = isDark ? 'bg-white/[0.05] hover:bg-white/[0.08] text-zinc-100' : 'bg-zinc-100 hover:bg-zinc-200/70 text-zinc-800';
    const softTrack = isDark ? 'bg-white/[0.04]' : 'bg-zinc-100';
    const softPillOn = isDark ? 'bg-white/15 text-white' : 'bg-white text-zinc-900 shadow-sm';
    const softPillOff = isDark ? 'text-zinc-400 hover:text-zinc-200' : 'text-zinc-500 hover:text-zinc-800';
    const sliderCls = `h-[2px] min-w-0 flex-1 cursor-pointer appearance-none rounded-full outline-none ${
        isDark
            ? 'bg-white/15 [&::-webkit-slider-thumb]:h-2.5 [&::-webkit-slider-thumb]:w-2.5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white'
            : 'bg-zinc-300 [&::-webkit-slider-thumb]:h-2.5 [&::-webkit-slider-thumb]:w-2.5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-zinc-900'
    }`;
    const isCustomScale = !(QUICK_SCALES as readonly string[]).includes(options.scale);
    const hintText = inputs.length > 1
        ? '请只连接一张图片'
        : !input
            ? '从图片节点连线接入'
            : unavailable
                ? ''
                : resultUrl
                    ? '拖动对比线查看细节'
                    : status?.hardware.gpuName
                        ? `本地 GPU · ${options.upscaler === 'anime' ? '动漫超分' : '通用超分'}`
                        : '本地处理 · 最大 32MP';

    const dropdownBase = {
        scopeId: `image-upscale-node-${node.id}`,
        isDark,
        activeDropdown,
        setActiveDropdown,
        menuPlacement: 'auto' as const,
        maxMenuHeight: 240,
        buttonVariant: 'bare' as const,
        disabled: busy,
        menuClassName: 'image-upscale-param-menu',
    };

    const previewSrc = mode === 'original' && resultUrl ? originalUrl : resultUrl || inputUrl;
    const progressLabel = tUi(stageMsg || (task.progress ? '正在放大图片' : '正在准备本地模型'));
    const showOverlayCaption = animationMode === 'default' || animationMode === 'starfield';

    useEffect(() => {
        if (!busy) return;
        const pct = `${Math.min(100, Math.max(0, task.progress || 0))}%`;
        if (progressFillRef.current) progressFillRef.current.style.width = pct;
        if (progressThinBarRef.current) progressThinBarRef.current.style.width = pct;
    }, [busy, task.progress]);

    return (
        <div ref={root} className="relative h-full w-full" data-image-upscale-node>
            <div
                className={`relative h-full w-full overflow-hidden rounded-2xl border ${getViewportMediaShellClass(isDark)}`}
                onClick={() => { select(); setOpen(true); }}
            >
                {resultUrl && originalUrl && mode === 'compare' ? (
                    <div
                        className={`h-full w-full transition-[filter,transform,opacity] duration-300 ${busy ? 'pointer-events-none scale-105 opacity-60 blur-xl' : ''}`}
                        onPointerDown={event => { event.stopPropagation(); select(); }}
                        onClick={event => { event.stopPropagation(); setOpen(true); }}
                    >
                        <ImageComparisonSlider key={resultUrl} originalImage={originalUrl} adjustedImage={resultUrl} blurBackground={false} />
                    </div>
                ) : previewSrc ? (
                    <img
                        src={previewSrc}
                        alt={tUi(mode === 'original' ? '原图' : '图像放大预览')}
                        draggable={false}
                        className={`h-full w-full object-contain transition-[filter,transform,opacity] duration-300 ${busy ? 'scale-105 opacity-60 blur-xl' : ''}`}
                    />
                ) : (
                    <div className={`flex h-full flex-col items-center justify-center gap-2.5 text-xs ${muted}`}>
                        <Maximize size={23} strokeWidth={1.4} />
                        <span>{tUi('连接图片，放大细节')}</span>
                    </div>
                )}
                {busy && (
                    <div
                        role="status"
                        aria-live="polite"
                        data-compact-gen-preview
                        className="pointer-events-none absolute inset-0 z-[60] overflow-hidden rounded-2xl"
                    >
                        <div data-compact-gen-progress-layer className="absolute inset-0">
                            <GenerationNodeOverlay
                                seed={node.id}
                                src={previewSrc || undefined}
                                mediaType="image"
                                className={previewSrc ? 'qiaodoumayi-generation-overlay--poster' : ''}
                                isDark={isDark}
                                progress={task.progress}
                                label={progressLabel}
                                hasUnderlyingContent={Boolean(previewSrc)}
                                progressFillRef={progressFillRef}
                                progressThinBarRef={progressThinBarRef}
                            />
                        </div>
                        {showOverlayCaption && (
                            <div className="pointer-events-none absolute inset-x-3 bottom-3 z-[80] flex items-center gap-2 rounded-xl bg-black/55 px-2.5 py-2 text-white backdrop-blur-md">
                                <Loader2 size={12} className="shrink-0 animate-spin" />
                                <span className="truncate text-[11px]">{progressLabel}</span>
                                <span className="ml-auto shrink-0 text-[11px] tabular-nums">{Math.round(task.progress)}%</span>
                            </div>
                        )}
                    </div>
                )}
            </div>

            <div
                ref={host}
                data-gen-prompt-panel="true"
                className={open ? GEN_FLOATING_PROMPT_PANEL_COMPACT_OUTER_CLASS : 'hidden'}
                style={{ width: 'min(388px, 90vw)', maxWidth: 'min(388px, 90vw)', boxSizing: 'border-box', ...boundary.style }}
                onPointerDown={event => event.stopPropagation()}
                onMouseDown={event => { event.stopPropagation(); select(); }}
                onWheel={event => { if (showMore) event.stopPropagation(); }}
                onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') setOpen(false); }}
            >
                <div ref={card} className={`rounded-2xl border p-3.5 shadow-sm ${border} ${isDark ? 'bg-[#1f1f1f] text-white' : 'bg-white text-zinc-900'}`}>
                    <div className={`${showMore ? 'mb-2' : 'mb-3'} flex items-center gap-2`}>
                        {showMore ? (
                            <>
                                <button
                                    type="button"
                                    aria-label={tUi('返回基础参数')}
                                    className={`inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-xs transition-colors ${isDark ? 'text-zinc-300 hover:bg-white/[0.06] hover:text-white' : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900'}`}
                                    onClick={() => setShowMore(false)}
                                >
                                    <ArrowLeft size={13} />
                                    <span>{tUi('更多参数')}</span>
                                </button>
                                <button
                                    type="button"
                                    disabled={busy}
                                    className={`ml-auto inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] transition-colors ${muted} ${isDark ? 'hover:bg-white/[0.06] hover:text-zinc-200' : 'hover:bg-zinc-100 hover:text-zinc-800'}`}
                                    onClick={() => patchOptions({ ...UPSCALE_DEFAULTS })}
                                >
                                    <RotateCcw size={11} />
                                    {tUi('恢复默认')}
                                </button>
                            </>
                        ) : (
                            <>
                                <span className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium ${border}`}>
                                    <Maximize size={13} strokeWidth={1.7} />
                                    {tUi('图像放大')}
                                </span>
                                {inputUrl && (
                                    <img src={inputUrl} alt={tUi('输入图片')} draggable={false} className={`h-8 w-8 rounded-lg border object-cover ${border}`} />
                                )}
                                <span className={`ml-auto text-[11px] tabular-nums ${muted}`}>
                                    {targetInfo.target && inputSize
                                        ? `${inputSize.width}×${inputSize.height} → ${targetInfo.target.width}×${targetInfo.target.height}`
                                        : inputSize
                                            ? `${inputSize.width}×${inputSize.height}`
                                            : tUi('最大 32MP')}
                                </span>
                            </>
                        )}
                        <button type="button" aria-label={tUi('收起参数')} className={`rounded-md p-1 transition-colors hover:bg-white/10 ${muted}`} onClick={() => setOpen(false)}>
                            <X size={14} />
                        </button>
                    </div>

                    {!showMore ? (
                        <>
                            <div className="mb-3 flex items-center gap-3">
                                <span className={`w-12 shrink-0 text-[11px] ${muted}`}>{tUi('方式')}</span>
                                <div role="group" aria-label={tUi('放大方式')} className="flex flex-1 gap-1.5">
                                    {(['creative', 'faithful'] as const).map(engine => (
                                        <button
                                            key={engine}
                                            type="button"
                                            disabled={busy || (compatibilityOnly && engine === 'creative')}
                                            aria-pressed={options.engine === engine && !(compatibilityOnly && engine === 'creative')}
                                            className={`h-8 min-w-0 flex-1 rounded-lg border text-xs transition-colors disabled:opacity-40 ${
                                                (options.engine === engine && !(compatibilityOnly && engine === 'creative')) || (compatibilityOnly && engine === 'faithful')
                                                    ? active
                                                    : idle
                                            }`}
                                            onClick={() => patchOptions({
                                                engine,
                                                optimization: engine === 'faithful' && ['repair', 'smart'].includes(options.optimization) ? 'balanced' : options.optimization,
                                            })}
                                        >
                                            {tUi(engine === 'creative' ? '创意放大' : '保真放大')}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div className="mb-3 flex items-center gap-3">
                                <span className={`w-12 shrink-0 text-[11px] ${muted}`}>{tUi('尺寸')}</span>
                                <div className="flex flex-1 items-center gap-1.5">
                                    {QUICK_SCALES.map(scale => (
                                        <button
                                            key={scale}
                                            type="button"
                                            disabled={busy}
                                            aria-pressed={options.scale === scale}
                                            className={`h-8 flex-1 rounded-lg border text-xs tabular-nums transition-colors disabled:opacity-40 ${options.scale === scale ? active : idle}`}
                                            onClick={() => patchOptions({ scale })}
                                        >
                                            {scale.replace('x', '×')}
                                        </button>
                                    ))}
                                    <div className={`flex h-8 items-center rounded-lg border px-1 ${isCustomScale ? active : idle}`}>
                                        <NodeParamDropdown
                                            {...dropdownBase}
                                            dropdownType="scale"
                                            ariaLabel={tUi('更多输出尺寸')}
                                            value={isCustomScale ? options.scale : ''}
                                            unmatchedLabel={tUi('更多')}
                                            options={UPSCALE_SIZES.map(scale => ({
                                                value: scale,
                                                label: `${scale.replace('x', '×')}${scale.endsWith('MP') ? ` · ${tUi('目标像素')}` : ''}`,
                                            }))}
                                            translateLabels={false}
                                            onSelect={scale => patchOptions({ scale: scale as UpscaleOptions['scale'] })}
                                            minMenuWidth={150}
                                            buttonClassName="text-xs px-1.5 py-0.5 tabular-nums"
                                        />
                                    </div>
                                </div>
                            </div>

                            {creative ? (
                                <div className="mb-3 flex items-center gap-3">
                                    <span className={`w-12 shrink-0 text-[11px] ${muted}`}>{tUi('预设')}</span>
                                    <div role="group" aria-label={tUi('效果预设')} className="flex flex-1 gap-1.5">
                                        {UPSCALE_PRESETS.map(preset => {
                                            const pressed = options.creativity === preset.creativity && options.similarity === preset.similarity && options.structure === preset.structure;
                                            return (
                                                <button
                                                    key={preset.label}
                                                    type="button"
                                                    disabled={busy}
                                                    aria-pressed={pressed}
                                                    className={`h-8 min-w-0 flex-1 rounded-lg border text-[11px] transition-colors disabled:opacity-40 ${pressed ? active : idle}`}
                                                    onClick={() => patchOptions({ creativity: preset.creativity, similarity: preset.similarity, structure: preset.structure })}
                                                >
                                                    {tUi(preset.label)}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            ) : (
                                <label className="mb-3 flex items-center gap-3">
                                    <span className={`w-12 shrink-0 text-[11px] ${muted}`}>{tUi('强度')}</span>
                                    <input
                                        aria-label={tUi('增强强度')}
                                        type="range"
                                        min="0"
                                        max="100"
                                        step="5"
                                        value={Math.round(options.strength * 100)}
                                        disabled={busy}
                                        className={`h-1 min-w-0 flex-1 cursor-pointer ${isDark ? 'accent-white' : 'accent-zinc-900'}`}
                                        onChange={event => patchOptions({ strength: Number(event.target.value) / 100 })}
                                    />
                                    <span className="w-9 text-right text-[11px] tabular-nums">{Math.round(options.strength * 100)}%</span>
                                </label>
                            )}

                            <button
                                type="button"
                                aria-expanded={showMore}
                                className={`mb-2.5 flex w-full items-center justify-between border-t pt-2.5 text-[11px] transition-colors hover:opacity-100 ${border} ${muted}`}
                                onClick={() => setShowMore(true)}
                            >
                                <span>{tUi('更多参数')}</span>
                                <ChevronRight size={13} />
                            </button>
                        </>
                    ) : (
                        <div
                            className="mb-2 max-h-[268px] space-y-1.5 overflow-y-auto overscroll-contain text-xs"
                            style={{ scrollbarWidth: 'thin' }}
                            onWheel={event => event.stopPropagation()}
                        >
                            <div className="grid grid-cols-2 gap-1.5">
                                <label className={`flex h-7 items-center gap-2 rounded-lg px-2.5 transition-colors ${softField}`}>
                                    <span className={`shrink-0 text-[11px] ${muted}`}>{tUi('优化')}</span>
                                    <NodeParamDropdown
                                        {...dropdownBase}
                                        dropdownType="optimization"
                                        ariaLabel={tUi('优化模式')}
                                        value={options.optimization}
                                        options={Object.entries(UPSCALE_MODES).map(([value, label]) => ({
                                            value,
                                            label: tUi(label),
                                            disabled: !creative && ['repair', 'smart'].includes(value),
                                        }))}
                                        translateLabels={false}
                                        onSelect={value => patchOptions({ optimization: value as UpscaleOptions['optimization'] })}
                                        className="min-w-0 flex-1"
                                        buttonClassName="w-full justify-between text-[11.5px] py-0"
                                    />
                                </label>
                                <label className={`flex h-7 items-center gap-2 rounded-lg px-2.5 transition-colors ${softField}`}>
                                    <span className={`shrink-0 text-[11px] ${muted}`}>{tUi('超分')}</span>
                                    <NodeParamDropdown
                                        {...dropdownBase}
                                        dropdownType="upscaler"
                                        ariaLabel={tUi('超分模型')}
                                        value={options.upscaler}
                                        options={[
                                            { value: 'general', label: tUi('通用') },
                                            { value: 'anime', label: tUi('动漫') },
                                        ]}
                                        translateLabels={false}
                                        onSelect={value => patchOptions({ upscaler: value as UpscaleOptions['upscaler'] })}
                                        className="min-w-0 flex-1"
                                        buttonClassName="w-full justify-between text-[11.5px] py-0"
                                    />
                                </label>
                            </div>

                            {creative && (
                                <div className="grid grid-cols-2 gap-1.5">
                                    <label className={`flex h-7 items-center gap-2 rounded-lg px-2.5 transition-colors ${softField} ${!redraw ? 'opacity-45' : ''}`}>
                                        <span className={`shrink-0 text-[11px] ${muted}`}>{tUi('引擎')}</span>
                                        <NodeParamDropdown
                                            {...dropdownBase}
                                            disabled={busy || !redraw}
                                            dropdownType="model"
                                            ariaLabel={tUi('创意引擎')}
                                            value={options.model}
                                            options={[
                                                { value: 'klein4b', label: 'Klein 4B' },
                                                { value: 'klein9b', label: 'Klein 9B' },
                                            ]}
                                            translateLabels={false}
                                            onSelect={value => patchOptions({ model: value as UpscaleOptions['model'] })}
                                            className="min-w-0 flex-1"
                                            buttonClassName="w-full justify-between text-[11.5px] py-0"
                                        />
                                    </label>
                                    <label className={`flex h-7 items-center gap-2 rounded-lg px-2.5 transition-colors ${softField} ${!redraw ? 'opacity-45' : ''}`}>
                                        <span className={`shrink-0 text-[11px] ${muted}`}>{tUi('风格')}</span>
                                        <NodeParamDropdown
                                            {...dropdownBase}
                                            disabled={busy || !redraw}
                                            dropdownType="style"
                                            ariaLabel={tUi('风格倾向')}
                                            value={options.style}
                                            options={Object.entries(UPSCALE_STYLES).map(([value, label]) => ({ value, label: tUi(label) }))}
                                            translateLabels={false}
                                            onSelect={value => patchOptions({ style: value as UpscaleOptions['style'] })}
                                            className="min-w-0 flex-1"
                                            buttonClassName="w-full justify-between text-[11.5px] py-0"
                                        />
                                    </label>
                                </div>
                            )}

                            <div className="space-y-1 py-0.5">
                                {creative && ([
                                    ['创意性', 'creativity', -10, 10],
                                    ['相似性', 'similarity', -10, 10],
                                    ['结构修复', 'structure', 0, 3],
                                ] as const).map(([label, key, min, max]) => (
                                    <label key={key} className="flex h-4 items-center gap-3">
                                        <span className={`w-12 shrink-0 text-[11px] ${muted}`}>{tUi(label)}</span>
                                        <input
                                            aria-label={tUi(label)}
                                            type="range"
                                            min={min}
                                            max={max}
                                            step={1}
                                            value={options[key]}
                                            disabled={busy}
                                            className={sliderCls}
                                            onChange={event => patchOptions({ [key]: Number(event.target.value) })}
                                        />
                                        <span className={`w-7 text-right text-[11px] tabular-nums ${muted}`}>{options[key]}</span>
                                    </label>
                                ))}
                                <label className="flex h-4 items-center gap-3">
                                    <span className={`w-12 shrink-0 text-[11px] ${muted}`}>{tUi('锐化')}</span>
                                    <input
                                        aria-label={tUi('细节锐化')}
                                        type="range"
                                        min="0"
                                        max="100"
                                        step="5"
                                        value={Math.round(options.detail * 100)}
                                        disabled={busy}
                                        className={sliderCls}
                                        onChange={event => patchOptions({ detail: Number(event.target.value) / 100 })}
                                    />
                                    <span className={`w-7 text-right text-[11px] tabular-nums ${muted}`}>{Math.round(options.detail * 100)}%</span>
                                </label>
                            </div>

                            {creative && (
                                <>
                                    <div className="flex items-center gap-3">
                                        <span className={`w-12 shrink-0 text-[11px] ${muted}`}>{tUi('分块')}</span>
                                        <div className={`flex flex-1 gap-0.5 rounded-lg p-0.5 ${softTrack}`}>
                                            {([512, 768, 1024] as const).map(tile => (
                                                <button
                                                    key={tile}
                                                    type="button"
                                                    disabled={busy}
                                                    aria-pressed={options.tile === tile}
                                                    className={`h-6 flex-1 rounded-md text-[11px] tabular-nums transition-colors ${options.tile === tile ? softPillOn : softPillOff}`}
                                                    onClick={() => patchOptions({ tile })}
                                                >
                                                    {tile}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-3">
                                        <span className={`w-12 shrink-0 text-[11px] ${muted}`}>{tUi('种子')}</span>
                                        <div className={`flex h-7 min-w-0 flex-1 items-center gap-1 rounded-lg px-2 transition-colors ${softTrack}`}>
                                            <input
                                                aria-label={tUi('随机种子')}
                                                type="number"
                                                min={0}
                                                max={4294967295}
                                                disabled={busy}
                                                value={options.seed}
                                                onChange={event => patchOptions({ seed: Math.min(4294967295, Math.max(0, Math.floor(Number(event.target.value) || 0))) })}
                                                className="min-w-0 flex-1 bg-transparent text-[11px] tabular-nums outline-none"
                                            />
                                            <button
                                                type="button"
                                                disabled={busy}
                                                aria-label={tUi('锁定随机种子')}
                                                aria-pressed={options.seedLocked}
                                                className={`grid h-5 w-5 place-items-center rounded transition-colors ${options.seedLocked ? softPillOn : softPillOff}`}
                                                onClick={() => patchOptions({ seedLocked: !options.seedLocked })}
                                            >
                                                {options.seedLocked ? <Lock size={11} /> : <Unlock size={11} />}
                                            </button>
                                            <button
                                                type="button"
                                                disabled={busy}
                                                aria-label={tUi('更换随机种子')}
                                                className={`grid h-5 w-5 place-items-center rounded transition-colors ${softPillOff}`}
                                                onClick={() => patchOptions({ seed: crypto.getRandomValues(new Uint32Array(1))[0] })}
                                            >
                                                <Shuffle size={11} />
                                            </button>
                                        </div>
                                    </div>
                                    <input
                                        type="text"
                                        aria-label={tUi('辅助描述')}
                                        maxLength={2000}
                                        disabled={busy}
                                        value={options.prompt}
                                        onChange={event => patchOptions({ prompt: event.target.value })}
                                        placeholder={tUi('辅助描述（可选）…')}
                                        className={`h-7 w-full rounded-lg px-2.5 text-[11px] outline-none placeholder:text-[11px] transition-colors ${softTrack} ${isDark ? 'placeholder:text-zinc-500' : 'placeholder:text-zinc-400'}`}
                                    />
                                </>
                            )}
                        </div>
                    )}

                    {resultUrl && !showMore && (
                        <div className={`mb-2.5 flex items-center gap-1 border-t pt-2.5 ${border}`}>
                            {(['original', 'compare', 'result'] as const).map((value, index) => (
                                <button
                                    type="button"
                                    key={value}
                                    disabled={value !== 'result' && !originalUrl}
                                    aria-pressed={mode === value}
                                    className={`rounded-md px-2.5 py-1 text-xs disabled:opacity-40 ${
                                        mode === value ? (isDark ? 'bg-white/10 text-white' : 'bg-zinc-100 text-zinc-900') : muted
                                    }`}
                                    onClick={() => setMode(value)}
                                >
                                    {tUi(['原图', '对比', '结果'][index])}
                                </button>
                            ))}
                            <button type="button" className={`ml-auto rounded-md p-1.5 ${muted} hover:opacity-100`} aria-label={tUi('下载结果')} onClick={actions.handleDownload}>
                                <Download size={14} />
                            </button>
                            <button type="button" className={`rounded-md p-1.5 ${muted} hover:opacity-100`} aria-label={tUi('放大查看结果')} onClick={actions.handleFullscreen}>
                                <Maximize2 size={14} />
                            </button>
                        </div>
                    )}

                    {(targetInfo.error || unavailable) && (
                        <p role="alert" className="mb-2.5 break-words text-[11px] leading-relaxed text-amber-500">
                            {tUi(targetInfo.error || unavailable)}
                        </p>
                    )}
                    {task.status === 'failed' && task.errorMsg && (
                        <p role="alert" className="mb-2.5 break-words text-[11px] leading-relaxed text-red-500">
                            {task.errorMsg}
                        </p>
                    )}

                    <div className="flex items-center justify-between gap-3">
                        <span className={`truncate text-[11px] ${muted}`}>
                            {tUi(hintText)}
                        </span>
                        <button
                            type="button"
                            disabled={!busy && (!input || inputs.length !== 1 || Boolean(targetInfo.error) || Boolean(unavailable))}
                            aria-label={tUi(busy ? '停止放大' : '开始图像放大')}
                            title={tUi(busy ? '停止放大' : '开始图像放大')}
                            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition-opacity disabled:opacity-30 ${active}`}
                            onClick={() =>
                                busy
                                    ? window.dispatchEvent(new CustomEvent('cancelPolling', { detail: { taskId: task.taskId, nodeId: node.id } }))
                                    : run()
                            }
                        >
                            {busy ? <Square size={11} fill="currentColor" /> : <ArrowUp size={17} />}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Download, ImagePlus, Loader2, Maximize2, Sparkles, Square, X } from 'lucide-react';
import type { NodeContentProps } from './NodeContent';
import { ImageComparisonSlider } from '../UI/ImageComparisonSlider';
import { useLazyContent } from '../../hooks/useLazyContent';
import { useFloatingPromptPanelBoundary } from '../../hooks/useFloatingPromptPanelBoundary';
import { useApplyCanvasLockedUiScale } from '../../hooks/useApplyCanvasLockedUiScale';
import { GEN_FLOATING_PROMPT_PANEL_COMPACT_OUTER_CLASS } from '../../constants/genPromptComposerLayout';
import { setGenPromptPanelOpen } from '../../utils/genPromptPanelOpenStore';
import { selectCanvasNodeForInteraction } from '../../utils/canvasSelectionGuard';
import { getLatestCanvasView, subscribeCanvasView } from '../../utils/canvasDragState';
import { getViewportMediaShellClass } from '../../utils/viewportMediaShell';
import { useNodeRuntimeTask } from '../../stores/taskRuntimeStore';
import { WASH_STYLES } from '../../features/imageWash/imageWash';
import { runCanvasImageWash, washNodeOptions } from '../../features/imageWash/imageWashNode';
import { useCompactMediaResultActions } from './compactMedia/useCompactMediaResultActions';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';

type Props = Pick<NodeContentProps, 'node' | 'nodes' | 'connections' | 'getConnectedInputItems' | 'setNodes' | 'updateNode' | 'setHistory' | 'selectedNodeId' | 'setSelectedNodeId' | 'setSelectedNodeIds' | 'onGenPromptPanelUiChange' | 'apiConfigs' | 'documentSession' | 'setLightboxItem' | 'setLightboxOpen' | 'onDownloadSelected'> & { isDark: boolean };

export function ImageWashNodeInline(props: Props) {
    useUiLanguage();
    const { node, isDark, setNodes, updateNode, setHistory, selectedNodeId, onGenPromptPanelUiChange } = props;
    const task = useNodeRuntimeTask(node.id);
    const busy = task.status === 'generating';
    const options = washNodeOptions(node.settings);
    const inputs = (props.getConnectedInputItems?.(node.id) || []).filter(item => item.type === 'image');
    const input = inputs[0];
    const [open, setOpen] = useState(false);
    const [mode, setMode] = useState<'compare' | 'original' | 'result'>('compare');
    const [zoom, setZoom] = useState(() => getLatestCanvasView().zoom || 1);
    const root = useRef<HTMLDivElement>(null);
    const host = useRef<HTMLDivElement>(null);
    const card = useRef<HTMLDivElement>(null);
    const selected = selectedNodeId === node.id;
    const inputAssetIds = useMemo(() => input?.assetId ? [input.assetId] : [], [input?.assetId]);
    const resultAssetIds = useMemo(() => node._contentAssetId ? [node._contentAssetId] : [], [node._contentAssetId]);
    const originalAssetIds = useMemo(() => node.settings?.washOriginalAssetId ? [String(node.settings.washOriginalAssetId)] : [], [node.settings?.washOriginalAssetId]);
    const { content: inputUrl } = useLazyContent(input?.url, { nodeType: 'input-image', allowDirectOssUrl: true, blobRecoveryAssetIds: inputAssetIds });
    const { content: resultUrl } = useLazyContent(node.content, { nodeType: 'input-image', allowDirectOssUrl: true, blobRecoveryAssetIds: resultAssetIds });
    const { content: originalUrl } = useLazyContent(node.settings?.washOriginalUrl as string | undefined, {
        nodeType: 'input-image', allowDirectOssUrl: true,
        blobRecoveryAssetIds: originalAssetIds,
    });
    const actions = useCompactMediaResultActions({ node, resultUrl: resultUrl || null, mediaType: 'image',
        onDownloadSelected: props.onDownloadSelected, setLightboxItem: props.setLightboxItem, setLightboxOpen: props.setLightboxOpen });
    useEffect(() => setOpen(selected), [selected]);
    useEffect(() => subscribeCanvasView(view => setZoom(view.zoom || 1)), []);
    useEffect(() => {
        setGenPromptPanelOpen(node.id, open);
        onGenPromptPanelUiChange?.(node.id, open);
        return () => { setGenPromptPanelOpen(node.id, false); onGenPromptPanelUiChange?.(node.id, false); };
    }, [node.id, open, onGenPromptPanelUiChange]);
    useEffect(() => {
        if (!open) return;
        const outside = (event: MouseEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
        const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
        window.addEventListener('mousedown', outside, true);
        window.addEventListener('keydown', escape);
        return () => { window.removeEventListener('mousedown', outside, true); window.removeEventListener('keydown', escape); };
    }, [open]);
    const boundary = useFloatingPromptPanelBoundary({ hostRef: host, open, zoom, remeasureKey: `${open}:${task.status}`, stabilizeNodeId: node.id });
    useApplyCanvasLockedUiScale(card, '50% 0%', open);
    const select = () => selectCanvasNodeForInteraction(node.id, props.setSelectedNodeId, props.setSelectedNodeIds, 500, { forceSingle: true });
    const updateOptions = (patch: Record<string, unknown>) => updateNode(node.id, { settings: { ...node.settings, ...patch } });
    const run = () => {
        if (!input || inputs.length !== 1 || busy || !setHistory) return;
        setMode('compare');
        void runCanvasImageWash({ node, nodes: props.nodes, connections: props.connections, input, options, setNodes, setHistory, documentSession: props.documentSession,
            config: props.apiConfigs?.find(config => config.enabled !== false && config.localComfy?.model === 'image-wash') });
    };
    const muted = isDark ? 'text-zinc-400' : 'text-zinc-500';
    const border = isDark ? 'border-white/15' : 'border-zinc-200';
    const active = isDark ? 'bg-white text-zinc-950 border-white' : 'bg-zinc-900 text-white border-zinc-900';
    const idle = isDark ? 'bg-transparent text-zinc-300 border-white/15 hover:bg-white/5' : 'bg-white text-zinc-600 border-zinc-200 hover:bg-zinc-50';
    return <div ref={root} className="relative h-full w-full" data-image-wash-node>
        <div className={`relative h-full w-full overflow-hidden rounded-2xl border ${getViewportMediaShellClass(isDark)}`}
            onClick={() => { select(); setOpen(true); }}>
            {resultUrl && originalUrl && mode === 'compare' ? (
                <div className="h-full w-full" onPointerDown={event => { event.stopPropagation(); select(); }} onClick={event => { event.stopPropagation(); setOpen(true); }}>
                    <ImageComparisonSlider key={resultUrl} originalImage={originalUrl} adjustedImage={resultUrl} blurBackground={false} />
                </div>
            ) : (mode === 'original' && resultUrl ? originalUrl : resultUrl || inputUrl) ? (
                <img src={(mode === 'original' && resultUrl ? originalUrl : resultUrl || inputUrl) || ''} alt={tUi(mode === 'original' ? '原图' : '质感增强预览')}
                    draggable={false} className="h-full w-full object-contain" />
            ) : <div className={`flex h-full flex-col items-center justify-center gap-3 text-xs ${muted}`}>
                <ImagePlus size={25} strokeWidth={1.4} /><span>{tUi('连接图片，增强质感')}</span>
            </div>}
            {busy && <div role="status" className="absolute inset-x-3 bottom-3 rounded-xl bg-black/70 p-3 text-white backdrop-blur-sm">
                <div className="mb-2 flex items-center gap-2 text-xs"><Loader2 size={13} className="animate-spin" />{tUi(task.progress ? '正在增强质感' : '正在准备本地增强组件')}<span className="ml-auto">{Math.round(task.progress)}%</span></div>
                <div className="h-0.5 overflow-hidden rounded bg-white/20"><div className="h-full bg-white transition-all" style={{ width: `${task.progress}%` }} /></div>
            </div>}
        </div>
        <div ref={host} data-gen-prompt-panel="true" className={open ? GEN_FLOATING_PROMPT_PANEL_COMPACT_OUTER_CLASS : 'hidden'}
            style={{ width: 'min(400px, 90vw)', maxWidth: 'min(400px, 90vw)', boxSizing: 'border-box', ...boundary.style }}
            onPointerDown={event => event.stopPropagation()} onMouseDown={event => { event.stopPropagation(); select(); }} onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') setOpen(false); }}>
            <div ref={card} className={`rounded-2xl border p-4 shadow-sm ${border} ${isDark ? 'bg-[#1f1f1f] text-white' : 'bg-white text-zinc-900'}`}>
                <div className="mb-5 flex items-center gap-2.5">
                    <span className={`inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-sm ${border}`}><Sparkles size={15} />{tUi('质感增强')}</span>
                    {inputUrl && <img src={inputUrl} alt={tUi('输入图片')} draggable={false} className={`h-9 w-9 rounded-lg border object-cover ${border}`} />}
                    <span className={`ml-auto text-[11px] ${muted}`}>{tUi('原尺寸输出')}</span>
                    <button type="button" aria-label={tUi('收起参数')} className={`rounded-md p-1 ${muted}`} onClick={() => setOpen(false)}><X size={14} /></button>
                </div>
                <div className="mb-4 flex items-center gap-4">
                    <span className={`w-16 shrink-0 text-xs ${muted}`}>{tUi('质感风格')}</span>
                    <div role="group" aria-label={tUi('质感风格')} className="flex flex-1 gap-2">
                        {WASH_STYLES.map(style => <button key={style.value} type="button" aria-pressed={options.style === style.value} disabled={busy}
                            className={`h-9 min-w-0 flex-1 rounded-lg border text-xs transition-colors disabled:opacity-60 ${options.style === style.value ? active : idle}`}
                            onClick={() => updateOptions({ washStyle: style.value })}>{tUi(style.label)}</button>)}
                    </div>
                </div>
                <label className="mb-4 flex items-center gap-4">
                    <span className={`w-16 shrink-0 text-xs ${muted}`}>{tUi('增强强度')}</span>
                    <input aria-label={tUi('增强强度')} type="range" min="0" max="100" step="1" value={Math.round(options.intensity * 100)} disabled={busy}
                        className={`h-1 min-w-0 flex-1 cursor-pointer ${isDark ? 'accent-white' : 'accent-zinc-900'}`} onChange={event => updateOptions({ washIntensity: Number(event.target.value) / 100 })} />
                    <span className="w-9 text-right text-xs tabular-nums">{Math.round(options.intensity * 100)}%</span>
                </label>
                {resultUrl && <div className={`mb-3 flex items-center gap-1 border-t pt-3 ${border}`}>
                    {(['original', 'compare', 'result'] as const).map((value, index) => <button type="button" key={value} disabled={value !== 'result' && !originalUrl} aria-pressed={mode === value}
                        className={`rounded-md px-2.5 py-1.5 text-xs disabled:opacity-40 ${mode === value ? isDark ? 'bg-white/10' : 'bg-zinc-100' : muted}`} onClick={() => setMode(value)}>{tUi(['原图', '对比', '结果'][index])}</button>)}
                    <button type="button" className={`ml-auto rounded-md p-2 ${muted}`} aria-label={tUi('下载结果')} onClick={actions.handleDownload}><Download size={15} /></button>
                    <button type="button" className={`rounded-md p-2 ${muted}`} aria-label={tUi('放大查看结果')} onClick={actions.handleFullscreen}><Maximize2 size={15} /></button>
                </div>}
                {task.status === 'failed' && <p role="alert" className="mb-3 break-words text-xs leading-relaxed text-red-500">{task.errorMsg}</p>}
                <div className="flex items-center justify-between gap-3">
                    <span className={`text-[11px] ${muted}`}>{tUi(inputs.length > 1 ? '请只连接一张图片' : !input ? '从图片节点连线接入' : resultUrl ? '拖动对比线查看前后效果' : '本地处理 · 保留画面细节')}</span>
                    <button type="button" disabled={!busy && (!input || inputs.length !== 1)}
                        aria-label={tUi(busy ? '停止处理' : '开始质感增强')} title={tUi(busy ? '停止处理' : '开始质感增强')}
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border disabled:opacity-30 ${active}`}
                        onClick={() => busy ? window.dispatchEvent(new CustomEvent('cancelPolling', { detail: { taskId: task.taskId, nodeId: node.id } })) : run()}>
                        {busy ? <Square size={13} fill="currentColor" /> : <ArrowUp size={19} />}
                    </button>
                </div>
            </div>
        </div>
    </div>;
}

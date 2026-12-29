import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowUp, Eye, EyeOff, FlipHorizontal2, FlipVertical2, Layers, Lock, Maximize2, Redo2, RotateCcw, RotateCw, Trash2, Undo2, Unlock, X } from 'lucide-react';
import type { InputImageNodeProps } from '../inputImage/inputImageNodeTypes';
import { detachSplitBoardLayer, reattachSplitBoardLayer, pointInsideSplitBoard, readSplitBoard, moveSplitBoardLayer, type SplitBoardLayer } from '../../../utils/layerSplitBoard';
import { composeSplitBoard, renderDetachedSplitLayer } from '../../../services/layerSplitBoard';
import { canvasPointerEventToWorld } from '../../../utils/canvasRenderScale';
import { getLatestCanvasView } from '../../../utils/canvasDragState';
import { placeLayerSplitBlobs } from '../../../services/layerSplitApi';
import { acquireLayerPicture, releaseLayerPicture } from './layerPictureCache';
import { captureRefreshCanvasWrites } from '../../../app/generation/generationDocumentCanvasWrites';
import { showAppToast } from '../../../utils/appToastBridge';
import './layerSplitBoard.css';

function LayerPicture({ content, name }: { content: string; name: string }) {
    const [src, setSrc] = useState('');
    useEffect(() => {
        let live = true;
        void acquireLayerPicture(content).then(url => { if (live) setSrc(url); }).catch(() => { if (live) setSrc(''); });
        return () => { live = false; releaseLayerPicture(content); };
    }, [content]);
    return src ? <img src={src} alt={name} draggable={false} decoding="async" /> : <span className="split-board-image-loading" role="status">加载中</span>;
}

/** 连续调整（拖动、显隐、翻转）只在停手后合成一次预览，避免每一步都整图重绘 + 编码 + 入库 */
const COMPOSE_DEBOUNCE_MS = 600;

export function LayerSplitBoardNode({ node, setNodes, setConnections, updateNode, documentSession, generateId = () => crypto.randomUUID(), isDark, selectedNodeId, setSelectedNodeId, setSelectedNodeIds, canvasRef }: InputImageNodeProps) {
    const board = readSplitBoard(node)!;
    const [selected, setSelected] = useState<string | null>(null);
    const [listOpen, setListOpen] = useState(false), [fullscreen, setFullscreen] = useState(false);
    const [preview, setPreview] = useState<SplitBoardLayer | null>(null), [busy, setBusy] = useState(false);
    const [zoom, setZoom] = useState(1), [historyVersion, setHistoryVersion] = useState(0);
    const past = useRef<SplitBoardLayer[][]>([]), future = useRef<SplitBoardLayer[][]>([]);
    const current = useRef(board); current.current = board;
    const editor = useRef<HTMLDivElement>(null), fullscreenButton = useRef<HTMLButtonElement>(null);
    const [canvasBox, setCanvasBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
    const [ghost, setGhost] = useState<{ x: number; y: number; layer: SplitBoardLayer; cx: number; cy: number; w: number; h: number } | null>(null);
    const [reattaching, setReattaching] = useState(false);
    const gesture = useRef<{ id: number; x: number; y: number; width: number; height: number; left: number; top: number; layer: SplitBoardLayer; corner?: string; next: SplitBoardLayer; escaped: boolean; outside: boolean } | null>(null);
    const active = board.layers.find(layer => layer.id === selected);
    const focused = selectedNodeId === undefined || selectedNodeId === node.id || fullscreen;
    const selectBoard = () => { setSelectedNodeId?.(node.id); setSelectedNodeIds?.(new Set([node.id])); };
    useLayoutEffect(() => {
        if (!fullscreen) return;
        const host = canvasRef?.current || document.getElementById('canvas-bg');
        const measure = () => {
            const rect = host?.getBoundingClientRect();
            setCanvasBox(rect ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
                : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight });
        };
        measure(); editor.current?.focus();
        const observer = new ResizeObserver(measure); if (host) observer.observe(host);
        window.addEventListener('resize', measure); window.addEventListener('scroll', measure, true);
        return () => { observer.disconnect(); window.removeEventListener('resize', measure); window.removeEventListener('scroll', measure, true); fullscreenButton.current?.focus(); };
    }, [fullscreen, canvasRef]);

    const composedLayers = useRef(board.layers);
    const composing = useRef(false), composeAgain = useRef(false);
    useEffect(() => {
        if (board.status !== 'ready' || composedLayers.current === board.layers || !setNodes) return;
        const timer = setTimeout(() => {
            const run = () => {
                const latest = current.current;
                if (composedLayers.current === latest.layers) return;
                if (composing.current) { composeAgain.current = true; return; }
                composing.current = true; composedLayers.current = latest.layers;
                const writes = captureRefreshCanvasWrites(setNodes, documentSession), layers = latest.layers;
                void composeSplitBoard(latest).then(result => {
                    writes.setNodes(previous => previous.map(item => item.id === node.id && readSplitBoard(item)?.layers === layers
                        ? { ...item, content: result.contentRef } : item));
                }).catch(error => showAppToast('error', `图层预览合成失败：${error.message}`))
                    .finally(() => { composing.current = false; if (composeAgain.current) { composeAgain.current = false; run(); } });
            };
            run();
        }, COMPOSE_DEBOUNCE_MS);
        return () => clearTimeout(timer);
    }, [board, node.id, setNodes, documentSession]);
    useEffect(() => {
        // Topology changes also move a canvas node; don't restore a duplicate through the local layer-only undo stack.
        past.current = []; future.current = []; setHistoryVersion(value => value + 1);
    }, [board.detached]);

    const commit = (layers: SplitBoardLayer[], record = true) => {
        const original = current.current;
        if (layers === original.layers) return;
        if (record) { past.current = [...past.current.slice(-39), original.layers]; future.current = []; }
        setHistoryVersion(value => value + 1);
        const next = { ...original, layers }; current.current = next;
        updateNode(node.id, { settings: { ...node.settings, layerSplitBoard: next } });
    };
    const change = (id: string, patch: Partial<SplitBoardLayer>) => commit(current.current.layers.map(layer => layer.id === id ? { ...layer, ...patch } : layer));
    const undo = (redo: boolean) => {
        const source = redo ? future : past, destination = redo ? past : future;
        const layers = source.current.pop(); if (!layers) return;
        destination.current.push(current.current.layers); commit(layers, false);
    };
    const merge = async () => {
        if (!setNodes || busy) return;
        const writes = captureRefreshCanvasWrites(setNodes, documentSession), snapshot = current.current;
        setBusy(true);
        try {
            const result = await composeSplitBoard(snapshot);
            const mergedId = generateId();
            await placeLayerSplitBlobs({ blobs: [result.blob], sourceNode: node, setNodes: writes.setNodes,
                generateId: () => mergedId, names: [`${node.nodeName || '图片'}_合并`] });
            if (writes.isCurrent()) setConnections?.(previous => [...previous, { id: generateId(), from: node.id, to: mergedId }]);
            showAppToast('success', '已合并为新图片，原图层仍可编辑');
        } catch (error) { showAppToast('error', error instanceof Error ? error.message : '合并失败'); }
        finally { setBusy(false); }
    };
    const start = (event: PointerEvent<HTMLElement>, layer: SplitBoardLayer, corner?: string) => {
        if (event.button !== 0 || busy) return;
        if (layer.locked && !fullscreen) { setSelected(null); return; }
        event.stopPropagation();
        selectBoard();
        setSelected(layer.id);
        if (layer.locked) return;
        event.preventDefault();
        const rect = event.currentTarget.closest('[data-split-board-stage]')!.getBoundingClientRect();
        event.currentTarget.setPointerCapture(event.pointerId);
        gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, width: rect.width, height: rect.height, left: rect.left, top: rect.top, layer, corner, next: layer, escaped: false, outside: false };
    };
    /** Client-space placement of a layer, so the ghost and the dropped node keep the grabbed position. */
    const clientRect = (drag: NonNullable<typeof gesture.current>, layer: SplitBoardLayer) => {
        const unit = drag.width / board.width, b = layer.bounds;
        return { cx: drag.left + (b.x + b.width / 2) * unit, cy: drag.top + (b.y + b.height / 2) * unit, w: b.width * unit, h: b.height * unit };
    };
    const move = (event: PointerEvent<HTMLElement>) => {
        const drag = gesture.current; if (!drag || drag.id !== event.pointerId) return;
        drag.outside = !drag.corner && !pointInsideSplitBoard({ x: event.clientX, y: event.clientY }, { x: drag.left, y: drag.top, width: drag.width, height: drag.height });
        drag.escaped ||= drag.outside;
        setReattaching(drag.escaped && !drag.outside);
        const dx = (event.clientX - drag.x) * board.width / drag.width, dy = (event.clientY - drag.y) * board.height / drag.height;
        const b = drag.layer.bounds;
        let bounds = { ...b, x: b.x + dx, y: b.y + dy };
        if (drag.corner) {
            const angle = drag.layer.rotation * Math.PI / 180, c = Math.cos(angle), s = Math.sin(angle);
            const sx = drag.corner.includes('w') ? -1 : 1, sy = drag.corner.includes('n') ? -1 : 1;
            const localDx = sx * (dx * c + dy * s), localDy = sy * (-dx * s + dy * c);
            const scale = Math.max(4 / Math.min(b.width, b.height), 1 + (localDx * b.width + localDy * b.height) / (b.width * b.width + b.height * b.height));
            const width = b.width * scale, height = b.height * scale;
            const cx = sx * (width - b.width) / 2, cy = sy * (height - b.height) / 2;
            bounds = { x: b.x + (b.width - width) / 2 + c * cx - s * cy, y: b.y + (b.height - height) / 2 + s * cx + c * cy, width, height };
        }
        drag.next = { ...drag.layer, bounds }; setPreview(drag.next);
        setGhost(drag.outside ? { x: event.clientX, y: event.clientY, layer: drag.layer, ...clientRect(drag, drag.next) } : null);
    };
    const end = (event: PointerEvent<HTMLElement>, cancel = false) => {
        const drag = gesture.current; if (!drag || drag.id !== event.pointerId) return;
        gesture.current = null; setPreview(null); setReattaching(false);
        if (!cancel && drag.outside && setNodes && board.layers.length > 1) {
            const writes = captureRefreshCanvasWrites(setNodes, documentSession);
            const center = clientRect(drag, drag.next);
            const point = canvasPointerEventToWorld(center.cx, center.cy, getLatestCanvasView(), canvasRef?.current);
            if (!point) { setGhost(null); return; }
            setBusy(true);
            void renderDetachedSplitLayer(drag.layer).then(async result => {
                await placeLayerSplitBlobs({ blobs: [result.blob], sourceNode: node, generateId, names: [drag.layer.name],
                    setNodes: action => {
                        const image = (typeof action === 'function' ? action([]) : action)[0];
                        const scale = Math.min(node.width / board.width, node.height / board.height);
                        const width = result.width * scale, height = result.height * scale;
                        writes.setNodes(previous => detachSplitBoardLayer(previous, node.id, drag.layer,
                            { ...image, width, height, x: point.x - width / 2, y: point.y - height / 2,
                                settings: { ...image.settings, imageSize: `${result.width}×${result.height}` } }));
                    } });
                if (writes.isCurrent()) { setFullscreen(false); setSelected(null); }
            }).catch(error => showAppToast('error', `移出图层失败：${error.message}`))
                .finally(() => { setBusy(false); setGhost(null); });
        } else {
            setGhost(null);
            if (!cancel && !drag.escaped && drag.next !== drag.layer) change(drag.layer.id, { bounds: drag.next.bounds });
        }
    };
    const restoreDetached = (id: string) => {
        setNodes?.(previous => reattachSplitBoardLayer(previous, id));
        setConnections?.(previous => previous.filter(connection => connection.from !== id && connection.to !== id));
    };
    const restoreLayout = () => {
        const ids = Object.values(board.detached || {}).map(item => item.nodeId);
        if (!ids.length) { commit(board.originalLayers); return; }
        setNodes?.(previous => {
            const restored = ids.reduce((result, id) => reattachSplitBoardLayer(result, id), previous);
            return restored.map(item => item.id === node.id ? { ...item, settings: { ...item.settings,
                layerSplitBoard: { ...readSplitBoard(item), layers: board.originalLayers, detached: {} } } } : item);
        });
        setConnections?.(previous => previous.filter(connection => !ids.includes(connection.from) && !ids.includes(connection.to)));
    };
    const layerList = <div className="split-board-list" data-testid="split-board-list">
        <div className="split-board-list-title">图层 {board.layers.length}</div>
        {[...board.layers].reverse().map(layer => <div key={layer.id} className={`split-board-row ${selected === layer.id ? 'selected' : ''}`}>
            <button className="split-board-row-main" onClick={() => setSelected(layer.id)} aria-pressed={selected === layer.id}>
                <span className="split-board-thumb"><LayerPicture content={layer.content} name={layer.name} /></span><span>{layer.name}</span>
            </button>
            <button title={layer.visible === false ? '显示图层' : '隐藏图层'} aria-label={`${layer.visible === false ? '显示' : '隐藏'}${layer.name}`} onClick={() => change(layer.id, { visible: layer.visible === false })}>{layer.visible === false ? <EyeOff size={15} /> : <Eye size={15} />}</button>
            <button title={layer.locked ? '解锁图层' : '锁定图层'} aria-label={`${layer.locked ? '解锁' : '锁定'}${layer.name}`} onClick={() => change(layer.id, { locked: !layer.locked })}>{layer.locked ? <Lock size={14} /> : <Unlock size={14} />}</button>
        </div>)}
        {Object.values(board.detached || {}).map(item => <div key={item.nodeId} className="split-board-row split-board-detached-row"><span>{item.layer.name} · 已移出</span><button onClick={() => restoreDetached(item.nodeId)}>取回</button></div>)}
    </div>;
    const toolbar = <div className="split-board-toolbar" role="toolbar" aria-label="图层操作">
        <button title="撤销" aria-label="撤销" disabled={!past.current.length || busy} onClick={() => undo(false)}><Undo2 size={16} /></button>
        <button title="重做" aria-label="重做" disabled={!future.current.length || busy} onClick={() => undo(true)}><Redo2 size={16} /></button>
        <span className="split-board-divider" />
        <button title="旋转 90°" aria-label="旋转 90°" disabled={!active || active.locked || busy} onClick={() => active && change(active.id, { rotation: (active.rotation + 90) % 360 })}><RotateCw size={16} /></button>
        <button title="水平翻转" aria-label="水平翻转" disabled={!active || active.locked || busy} onClick={() => active && change(active.id, { flipX: !active.flipX })}><FlipHorizontal2 size={16} /></button>
        <button title="垂直翻转" aria-label="垂直翻转" disabled={!active || active.locked || busy} onClick={() => active && change(active.id, { flipY: !active.flipY })}><FlipVertical2 size={16} /></button>
        <button title="上移一层" aria-label="上移一层" disabled={!active || active.locked || busy} onClick={() => active && commit(moveSplitBoardLayer(board.layers, active.id, 1))}><ArrowUp size={16} /></button>
        <button title="下移一层" aria-label="下移一层" disabled={!active || active.locked || busy} onClick={() => active && commit(moveSplitBoardLayer(board.layers, active.id, -1))}><ArrowDown size={16} /></button>
        <button title="删除图层" aria-label="删除图层" disabled={!active || active.locked || board.layers.length < 2 || busy} onClick={() => active && commit(board.layers.filter(layer => layer.id !== active.id))}><Trash2 size={16} /></button>
        <button title="恢复拆分布局" aria-label="恢复拆分布局" disabled={busy} onClick={restoreLayout}><RotateCcw size={16} /></button>
    </div>;
    const stage = <div data-split-board-stage className={`split-board-stage ${reattaching ? 'split-board-attach-target' : ''}`} style={{ aspectRatio: `${board.width} / ${board.height}` }} onPointerDown={() => setSelected(null)}>
        {board.layers.map(saved => {
            const layer = preview?.id === saved.id ? preview : saved, b = layer.bounds;
            if (layer.visible === false) return null;
            return <div key={layer.id} className={`split-board-layer ${selected === layer.id ? 'selected' : ''} ${layer.locked ? 'locked' : ''}`}
                data-edit-image-move-surface={!layer.locked ? 'true' : undefined}
                style={{ left: `${b.x / board.width * 100}%`, top: `${b.y / board.height * 100}%`, width: `${b.width / board.width * 100}%`, height: `${b.height / board.height * 100}%`, transform: `rotate(${layer.rotation}deg)` }}
                onPointerDown={event => start(event, layer)} onPointerMove={move} onPointerUp={event => end(event)} onPointerCancel={event => end(event, true)}>
                <div style={{ width: '100%', height: '100%', opacity: layer.opacity / 100, transform: `scale(${layer.flipX ? -1 : 1}, ${layer.flipY ? -1 : 1})` }}><LayerPicture content={layer.content} name={layer.name} /></div>
                {selected === layer.id && !layer.locked && ['nw', 'ne', 'sw', 'se'].map(corner => <button key={corner} className={`split-board-handle ${corner}`} aria-label={`缩放${layer.name} ${corner}`} onPointerDown={event => start(event, layer, corner)} />)}
            </div>;
        })}
    </div>;
    const footer = <div className="split-board-footer"><span>调整图层后合并为新图片</span><button disabled={busy} onClick={() => void merge()}>{busy ? '处理中…' : '合并'}</button></div>;
    const stop = (event: { stopPropagation(): void }) => event.stopPropagation();
    const interactiveHit = (target: EventTarget) => !!(target as HTMLElement).closest('button, [data-edit-image-move-surface], .split-board-popover, .split-board-inline-tools');
    return <div className={`split-board ${isDark ? '' : 'light'}`} data-layer-split-board data-history-version={historyVersion} onDoubleClick={stop}
        onMouseDown={event => { if (event.button === 0 && interactiveHit(event.target)) stop(event); }}
        onPointerDown={event => { if (event.button === 0 && interactiveHit(event.target)) { stop(event); selectBoard(); } }}>
        <div className="split-board-return-hint">松开恢复图层原位置</div>
        {board.status !== 'ready' ? <div className="split-board-status" role="status"><Layers size={28} /><strong>{board.status === 'pending' ? '正在拆分图层' : '图层拆分失败'}</strong><span>{board.status === 'pending' ? `${board.progress || 0}% · 完成后图层将在这里显示` : board.error}</span></div> : <>
            {stage}
            <div className="split-board-badges"><button ref={fullscreenButton} title="全屏编辑" aria-label="全屏编辑" onClick={() => setFullscreen(true)}><Maximize2 size={16} /></button><button aria-label="显示图层列表" aria-expanded={listOpen} onClick={() => setListOpen(!listOpen)}><Layers size={16} />{board.layers.length}</button></div>
            {listOpen && focused && <div className="split-board-popover">{layerList}</div>}
            {focused && <div className="split-board-inline-tools">{toolbar}{footer}</div>}
            {fullscreen && createPortal(<div ref={editor} role="dialog" tabIndex={-1} className={`split-board-dialog split-board canvas-fullscreen-tool-modal ${isDark ? '' : 'light'}`} aria-label="图层编辑"
                style={canvasBox ? { ...canvasBox, '--board-stage-height': `${Math.max(100, canvasBox.height - 230)}px` } as CSSProperties : { visibility: 'hidden' }}
                onPointerDown={stop} onMouseDown={stop} onClick={stop} onWheel={stop} onContextMenu={event => { event.preventDefault(); event.stopPropagation(); }} onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') { event.preventDefault(); setFullscreen(false); } }}>
                <header><strong>图层编辑</strong><span>修改自动保存</span><button aria-label="关闭全屏编辑" onClick={() => setFullscreen(false)}><X size={20} /></button></header>
                <div className="split-board-workspace"><aside>{layerList}</aside><main style={{ '--board-ratio': board.width / board.height } as CSSProperties}>
                    {toolbar}<div className="split-board-full-stage" style={{ transform: `scale(${zoom})` }}>{stage}</div>
                    <div className="split-board-zoom"><button aria-label="缩小" onClick={() => setZoom(value => Math.max(.25, value - .25))}>−</button><button onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</button><button aria-label="放大" onClick={() => setZoom(value => Math.min(2, value + .25))}>＋</button></div>
                </main></div>{footer}
            </div>, document.body)}
        </>}
        {ghost && createPortal(<>
            <div className="split-board-drag-ghost-layer" style={{ left: ghost.cx - ghost.w / 2, top: ghost.cy - ghost.h / 2, width: ghost.w, height: ghost.h, transform: `rotate(${ghost.layer.rotation}deg)` }}>
                <div style={{ width: '100%', height: '100%', transform: `scale(${ghost.layer.flipX ? -1 : 1}, ${ghost.layer.flipY ? -1 : 1})` }}><LayerPicture content={ghost.layer.content} name={ghost.layer.name} /></div>
            </div>
            <div className="split-board-drag-ghost" style={{ left: ghost.x + 16, top: ghost.y + 16 }}>{busy ? '正在移出…' : '松开移出为图片节点'}</div>
        </>, document.body)}
    </div>;
}

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type CSSProperties, type DragEvent } from 'react';
import { getCanvasNodeDragLivePosition } from '../../../utils/canvasNodeDragLive';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowUp, Eye, EyeOff, FlipHorizontal2, FlipVertical2, Layers, Maximize, RotateCw, Trash2, X } from 'lucide-react';
import type { InputImageNodeProps } from '../inputImage/inputImageNodeTypes';
import { useFusionBoardState } from './useFusionBoardState';
import { useFusionRun } from './useFusionRun';
import { FusionBoardStage, type FusionDragOut, type FusionSelection } from './FusionBoardStage';
import { FusionAnnotationToolbar, FusionComposer } from './FusionComposer';
import { LayerPicture } from './LayerPicture';
import type { FusionTool } from './FusionAnnotationLayer';
import { placeLayerSplitBlobs } from '../../../services/layerSplitApi';
import { applyFusionSnapshot, importFusionImages, publishFusionSnapshot, readImageFileSize, renderFusionMember } from '../../../services/imageFusionBoard';
import { captureRefreshCanvasWrites } from '../../../app/generation/generationDocumentCanvasWrites';
import { canvasPointerEventToWorld } from '../../../utils/canvasRenderScale';
import { getLatestCanvasView } from '../../../utils/canvasDragState';
import { useApplyCanvasLockedUiScale } from '../../../hooks/useApplyCanvasLockedUiScale';
import { canvasFloatToolbarBtnClass, canvasFloatToolbarClass, canvasFloatToolbarDividerClass } from '../../../utils/selectionFrameStyles';
import { showAppToast } from '../../../utils/appToastBridge';
import { isGlobalOssUploadEnabled } from '../../../utils/mediaHostingOss';
import {
    canDeleteFusionMember, FUSION_TEXT, FUSION_ZOOM_MAX, moveFusionMember, placeFusionMember, readFusionBoard, syncFusionBoardFrame,
    type FusionMember,
} from '../../../utils/imageFusionBoard';
import './imageFusionBoard.css';

const ZOOM_STEPS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, FUSION_ZOOM_MAX];

export function ImageFusionBoardNode({ node, setNodes, setConnections, updateNode, documentSession,
    generateId = () => crypto.randomUUID(), isDark, selectedNodeId, setSelectedNodeId, setSelectedNodeIds, canvasRef }: InputImageNodeProps) {
    const state = useFusionBoardState(node, updateNode);
    const { commit, setPreference } = state;
    // 渲染时就按当前节点外框换算画板：节点新坐标和画板换算永远在同一帧，不会有一帧图层偏移再弹回
    const board = useMemo(() => syncFusionBoardFrame(state.board, { x: node.x, y: node.y, width: node.width, height: node.height }) ?? state.board,
        [state.board, node.x, node.y, node.width, node.height]);
    // 编辑一律基于换算后的画板，避免成员坐标与外框不同步时被平移两次
    state.current.current = board;
    const run = useFusionRun({ node, documentSession, setNodes, setConnections, setSelectedNodeId, setSelectedNodeIds, generateId });
    const busy = run.busy;
    const [selection, setSelection] = useState<FusionSelection | null>(null);
    const [tool, setTool] = useState<FusionTool>('move');
    const [color, setColor] = useState('#ff3b30');
    const [listOpen, setListOpen] = useState(false), [fullscreen, setFullscreen] = useState(false);
    const [zoom, setZoom] = useState(1), [importing, setImporting] = useState(false);
    const [canvasBox, setCanvasBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
    const fileInput = useRef<HTMLInputElement>(null), editor = useRef<HTMLDivElement>(null);
    const bottomTools = useRef<HTMLDivElement>(null), topTools = useRef<HTMLDivElement>(null), listTools = useRef<HTMLDivElement>(null);
    const active = selection?.kind === 'member' ? board.members.find(member => member.id === selection.id) : undefined;
    const activeMark = selection?.kind === 'annotation' ? board.annotations.find(a => a.id === selection.id) : undefined;
    const selectMember = (id: string | null) => setSelection(id ? { kind: 'member', id } : null);
    const focused = selectedNodeId === undefined || selectedNodeId === node.id || fullscreen;
    const inlineChrome = focused && !fullscreen;
    const selectNode = () => { setSelectedNodeId?.(node.id); setSelectedNodeIds?.(new Set([node.id])); };
    // 与原生节点浮层一致：工具条按屏幕像素显示，不随画布缩放变大变小
    useApplyCanvasLockedUiScale(bottomTools, '50% 0%', inlineChrome);
    useApplyCanvasLockedUiScale(topTools, '50% 100%', inlineChrome && Boolean(active));
    useApplyCanvasLockedUiScale(listTools, '0% 0%', inlineChrome && listOpen);

    useEffect(() => { if (selection && !active && !activeMark) setSelection(null); }, [selection, active, activeMark]);
    useEffect(() => { if (!focused) { setTool('move'); setListOpen(false); } }, [focused]);

    // 节点外框（画布原生手柄）→ 画板尺寸：同一像素密度换算，拖左/上边时成员原地不动。
    // 用 layout effect：节点新外框和画板换算在同一帧提交，中间态不会被画出来
    useLayoutEffect(() => {
        // 渲染时已换算好；这里只把新外框写回存档（存档里的 frame 还是旧的才写）
        if (board !== state.board) state.replace(board);
    }, [board, state]);

    // 画板变化后重算节点输出（content，含标注），下游连线拿到的是当前构图。签名不变（例如只是拖动节点）不重算。
    // 本地模式写本地快照；OSS 模式等编辑停下来再上传一张新快照——本地 content_ref 在 OSS 模式下
    // 会被显示成会话 blob，回收后下游参考图就裂了。上传完成前节点保留上一张可用的快照。
    useEffect(() => {
        if (!setNodes) return;
        if (!board.members.length) return;
        const writes = captureRefreshCanvasWrites(setNodes, documentSession), snapshot = board, oss = isGlobalOssUploadEnabled();
        const timer = window.setTimeout(() => void publishFusionSnapshot(snapshot, { upload: oss }).then(patch => {
            if (node.settings?.imageFusionSnapshot === patch.settings.imageFusionSnapshot && node.content === patch.content) return;
            writes.setNodes(previous => previous.map(item => {
                const saved = readFusionBoard(item);
                return item.id === node.id && saved?.members === snapshot.members && saved.annotations === snapshot.annotations
                    && saved.width === snapshot.width && saved.height === snapshot.height ? applyFusionSnapshot(item, patch) : item;
            }));
        }).catch(error => showAppToast('error', `画板预览合成失败：${error.message}`)), oss ? 1200 : 400);
        return () => window.clearTimeout(timer);
    }, [board.members, board.annotations, board.width, board.height, node.id, setNodes, documentSession]);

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
        window.addEventListener('resize', measure);
        return () => { observer.disconnect(); window.removeEventListener('resize', measure); };
    }, [fullscreen, canvasRef]);

    const addFiles = async (files: File[]) => {
        const images = files.filter(file => file.type.startsWith('image/'));
        if (!images.length || busy) return;
        setImporting(true);
        try {
            const sizes = await Promise.all(images.map(readImageFileSize));
            const names = images.map(file => file.name.replace(/\.[^.]+$/, '') || '图片');
            const stored = await importFusionImages(images, names, node.id);
            const base = state.current.current, start = base.members.length;
            const added: FusionMember[] = images.map((_, i) => ({ id: generateId(), name: names[i], ...stored[i],
                ...placeFusionMember(base, sizes[i].width, sizes[i].height, start + i), rotation: 0, flipX: false, flipY: false, visible: true }));
            commit({ members: [...base.members, ...added] });
            selectMember(added[added.length - 1].id);
        } catch (error) { showAppToast('error', error instanceof Error ? error.message : '添加图片失败'); }
        finally { setImporting(false); }
    };
    const onFile = (event: ChangeEvent<HTMLInputElement>) => { void addFiles(Array.from(event.target.files || [])); event.target.value = ''; };
    const onDrop = (event: DragEvent<HTMLDivElement>) => {
        if (!event.dataTransfer.files.length) return;
        event.preventDefault(); event.stopPropagation(); void addFiles(Array.from(event.dataTransfer.files));
    };
    const openImport = () => fileInput.current?.click();

    const change = (id: string, patch: Partial<FusionMember>) =>
        commit({ members: state.current.current.members.map(member => member.id === id ? { ...member, ...patch } : member) });
    const remove = (id: string) => {
        if (!canDeleteFusionMember(board.members.length)) { showAppToast('warning', FUSION_TEXT.keepOne); return; }
        commit({ members: board.members.filter(member => member.id !== id) });
    };
    /** 删除当前选中的图层或注释（Delete / Backspace） */
    const deleteSelection = () => {
        if (busy) return;
        if (activeMark) { commit({ annotations: board.annotations.filter(a => a.id !== activeMark.id) }); setSelection(null); return; }
        if (active) remove(active.id);
    };
    const deleteRef = useRef(deleteSelection); deleteRef.current = deleteSelection;
    const hasSelection = Boolean(active || activeMark) && focused;
    // 画布在 window 上监听 Delete 删节点；选中画板里的内容时在捕获阶段先拦下，只删选中项
    useEffect(() => {
        if (!hasSelection) return;
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== 'Delete' && event.key !== 'Del' && event.key !== 'Backspace') return;
            const target = event.target as HTMLElement | null;
            if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
            event.preventDefault(); event.stopImmediatePropagation();
            deleteRef.current();
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [hasSelection]);
    const fitToBoard = (member: FusionMember) => {
        const scale = Math.min(board.width / member.width, board.height / member.height);
        const width = member.width * scale, height = member.height * scale;
        change(member.id, { width, height, x: (board.width - width) / 2, y: (board.height - height) / 2, rotation: 0 });
    };
    /** 把图层拖出画板：烘焙旋转/翻转后放成图片节点，落在松手点（与图层拆分板一致） */
    const dragOut = (drop: FusionDragOut) => {
        if (!setNodes || busy) return;
        if (!canDeleteFusionMember(state.current.current.members.length)) { showAppToast('warning', FUSION_TEXT.keepOne); return; }
        const view = getLatestCanvasView(), point = canvasPointerEventToWorld(drop.centerX, drop.centerY, view, canvasRef?.current);
        if (!point) return;
        const writes = captureRefreshCanvasWrites(setNodes, documentSession), member = drop.member;
        void renderFusionMember(member).then(async result => {
            await placeLayerSplitBlobs({ blobs: [result.blob], sourceNode: node, generateId, names: [member.name],
                setNodes: action => {
                    const image = (typeof action === 'function' ? action([]) : action)[0];
                    const scale = frameRef.current.width / board.width, width = result.width * scale, height = result.height * scale;
                    writes.setNodes(previous => [...previous, { ...image, width, height, x: point.x - width / 2, y: point.y - height / 2,
                        settings: { ...image.settings, hasCustomSize: true, imageSize: `${result.width}×${result.height}` } }]);
                } });
            if (writes.isCurrent()) {
                commit({ members: state.current.current.members.filter(item => item.id !== member.id) });
                setSelection(null);
            }
        }).catch(error => showAppToast('error', `移出图层失败：${error.message}`));
    };
    const runExport = () => {
        if (board.mode === 'merge') { void run.merge(board); return; }
        void run.fuse(board);
    };

    const btn = (on = false) => canvasFloatToolbarBtnClass(isDark, on);
    const memberTools = active && <div data-canvas-float-toolbar="" className={canvasFloatToolbarClass(isDark)} role="toolbar" aria-label="图层操作">
        <button type="button" className={btn()} data-tip="旋转 90°" aria-label="旋转 90°" disabled={busy} onClick={() => change(active.id, { rotation: (active.rotation + 90) % 360 })}><RotateCw size={16} /></button>
        <button type="button" className={btn()} data-tip="水平翻转" aria-label="水平翻转" disabled={busy} onClick={() => change(active.id, { flipX: !active.flipX })}><FlipHorizontal2 size={16} /></button>
        <button type="button" className={btn()} data-tip="垂直翻转" aria-label="垂直翻转" disabled={busy} onClick={() => change(active.id, { flipY: !active.flipY })}><FlipVertical2 size={16} /></button>
        <button type="button" className={btn()} data-tip="适应画板" aria-label="适应画板" disabled={busy} onClick={() => fitToBoard(active)}><Maximize size={16} /></button>
        <span data-toolbar-divider="" className={canvasFloatToolbarDividerClass(isDark)} />
        <button type="button" className={btn()} data-tip="上移一层" aria-label="上移一层" disabled={busy} onClick={() => commit({ members: moveFusionMember(board.members, active.id, 1) })}><ArrowUp size={16} /></button>
        <button type="button" className={btn()} data-tip="下移一层" aria-label="下移一层" disabled={busy} onClick={() => commit({ members: moveFusionMember(board.members, active.id, -1) })}><ArrowDown size={16} /></button>
        <button type="button" className={btn()} data-tip={canDeleteFusionMember(board.members.length) ? '删除图层' : FUSION_TEXT.keepOne} aria-label="删除图层"
            disabled={busy || !canDeleteFusionMember(board.members.length)} onClick={() => remove(active.id)}><Trash2 size={16} /></button>
    </div>;

    const layerList = <div className="fusion-layer-list" data-testid="fusion-layer-list">
        <div className="fusion-layer-title">图层 {board.members.length}</div>
        {[...board.members].reverse().map(member => <div key={member.id} className={`fusion-layer-row ${active?.id === member.id ? 'selected' : ''}`}>
            <button type="button" className="fusion-layer-main" aria-pressed={active?.id === member.id} onClick={() => { selectMember(member.id); setTool('move'); }}>
                <span className="fusion-layer-thumb"><LayerPicture content={member.localRef || member.content} name={member.name} /></span><span>{member.name}</span>
            </button>
            <button type="button" title={member.visible === false ? '显示图层' : '隐藏图层'} aria-label={`${member.visible === false ? '显示' : '隐藏'}${member.name}`}
                disabled={busy} onClick={() => change(member.id, { visible: member.visible === false })}>{member.visible === false ? <EyeOff size={14} /> : <Eye size={14} />}</button>
        </div>)}
        {!board.members.length && <div className="fusion-layer-empty">还没有图片</div>}
    </div>;

    // 内容按上次同步的外框铺在世界坐标里（不跟着 node.width 现算），改尺寸的中途和松手那一帧图层都不动
    const frame = board.frame ?? { x: node.x, y: node.y, width: node.width, height: node.height };
    const frameRef = useRef(frame); frameRef.current = frame;
    const posRef = useRef({ x: node.x, y: node.y }); posRef.current = { x: node.x, y: node.y };
    const root = useRef<HTMLDivElement>(null);
    /**
     * 内容相对节点的偏移只在这里写 DOM：原生手柄拖左/上边时节点 DOM 实时移动但 React 不重渲染，
     * 按实时坐标反向偏移；松手提交后再按新坐标写一次。不交给 React style，免得两边各写一份留下旧值。
     */
    const applyOffset = () => {
        const content = root.current?.querySelector<HTMLElement>(':scope > .fusion-board > .fusion-board-content');
        if (!content || fullscreen) return;
        const f = frameRef.current, at = getCanvasNodeDragLivePosition(node.id) ?? wrapperPosition() ?? posRef.current;
        content.style.left = `${f.x - at.x}px`; content.style.top = `${f.y - at.y}px`;
    };
    /** 松手瞬间实时坐标已清、React 还没提交新 node.x：以节点外壳 DOM 上的实际 transform 为准 */
    const wrapperPosition = () => {
        const wrapper = root.current?.closest<HTMLElement>(`[data-node-id="${node.id}"]`);
        const m = wrapper?.style.transform.match(/translate3d\(\s*(-?[\d.]+)px,\s*(-?[\d.]+)px/);
        return m ? { x: Number(m[1]), y: Number(m[2]) } : null;
    };
    const applyOffsetRef = useRef(applyOffset); applyOffsetRef.current = applyOffset;
    useLayoutEffect(() => applyOffsetRef.current());
    useEffect(() => {
        const el = root.current; if (!el || fullscreen) return;
        const observer = new ResizeObserver(() => applyOffsetRef.current());
        observer.observe(el);
        return () => observer.disconnect();
    }, [fullscreen]);
    const stageFor = (editable: boolean, inline: boolean) => <FusionBoardStage board={board} selected={selection} tool={tool} color={color} size={4}
        busy={busy || importing} editable={editable} generateId={generateId} onSelect={setSelection} allowDragOut={inline}
        // 内嵌时内容按节点像素铺开：原生手柄改尺寸的过程中图层不被拉伸，松手后画板再换算
        contentStyle={inline ? { width: frame.width, height: frame.height, right: 'auto', bottom: 'auto' } : undefined}
        onMemberChange={member => change(member.id, member)} onDragOut={dragOut}
        onAnnotations={annotations => commit({ annotations })} onImport={openImport}>
        {busy && <div className="fusion-busy" role="status">{board.mode === 'fusion' ? '正在生成画板快照…' : '正在合并…'}</div>}
    </FusionBoardStage>;
    const toolbar = (full: boolean) => <FusionAnnotationToolbar state={state} tool={tool} setTool={setTool} color={color} setColor={setColor}
        isDark={isDark} busy={busy || importing} onImport={openImport} onFullscreen={full ? undefined : () => setFullscreen(true)} />;
    const composer = <FusionComposer board={board} busy={busy} isDark={isDark} setPreference={setPreference} onRun={runExport} />;
    const stop = (event: { stopPropagation(): void }) => event.stopPropagation();
    const interactiveHit = (target: EventTarget) => !!(target as HTMLElement).closest('button, input, textarea, canvas, [data-edit-image-move-surface], .fusion-popover, .fusion-inline-tools, .fusion-member-float');

    return <div ref={root} className={`fusion-node ${isDark ? '' : 'light'}`} data-image-fusion-board onDoubleClick={stop}
        onDragOver={event => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); event.stopPropagation(); } }} onDrop={onDrop}
        onMouseDown={event => { if (event.button === 0 && interactiveHit(event.target)) stop(event); }}
        onPointerDown={event => { if (event.button === 0 && interactiveHit(event.target)) { stop(event); selectNode(); } }}>
        <input ref={fileInput} type="file" accept="image/*" multiple hidden onChange={onFile} />
        {stageFor(inlineChrome, true)}
        <button type="button" className="fusion-layer-badge" aria-label="显示图层列表" aria-expanded={listOpen}
            data-testid="image-layer-board-layer-count-trigger" onClick={() => setListOpen(!listOpen)}>
            <Layers size={13} />{board.members.length}</button>
        {inlineChrome && active && <div className="fusion-member-float"><div ref={topTools}>{memberTools}</div></div>}
        {inlineChrome && listOpen && <div className="fusion-popover"><div ref={listTools}>{layerList}</div></div>}
        {inlineChrome && <div className="fusion-inline-tools" data-testid="fusion-inline-footer">
            <div ref={bottomTools} className="fusion-inline-stack">{toolbar(false)}{composer}</div></div>}
        {fullscreen && createPortal(<div ref={editor} role="dialog" tabIndex={-1} aria-label={FUSION_TEXT.title}
            className={`fusion-dialog fusion-node canvas-fullscreen-tool-modal ${isDark ? '' : 'light'}`} data-testid="image-fusion-fullscreen"
            style={canvasBox ? { ...canvasBox, '--fusion-stage-height': `${Math.max(120, canvasBox.height - 60 - 140)}px`,
                '--fusion-ratio': board.width / board.height } as CSSProperties : { visibility: 'hidden' }}
            onPointerDown={stop} onMouseDown={stop} onClick={stop} onWheel={event => {
                event.stopPropagation();
                if (event.ctrlKey || event.metaKey) setZoom(value => Math.min(FUSION_ZOOM_MAX, Math.max(.25, value * (event.deltaY < 0 ? 1.1 : 1 / 1.1))));
            }}
            onDragOver={event => { event.preventDefault(); event.stopPropagation(); }} onDrop={onDrop}
            onContextMenu={event => { event.preventDefault(); event.stopPropagation(); }}
            onKeyDown={event => {
                event.stopPropagation();
                if ((event.target as HTMLElement).closest('input, textarea')) return;
                if (event.key === 'Escape') { event.preventDefault(); setFullscreen(false); }
                if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); if (event.shiftKey) state.redo(); else state.undo(); }
            }}>
            <header><strong>{FUSION_TEXT.title}</strong><span>多图一键融合，统一光影色调 · 修改自动保存</span>
                <button type="button" aria-label="关闭全屏编辑" onClick={() => setFullscreen(false)}><X size={18} /></button></header>
            <div className="fusion-workspace"><aside>{layerList}</aside>
                <main>
                    {memberTools && <div className="fusion-full-member-tools">{memberTools}</div>}
                    <div className="fusion-full-stage" style={{ transform: `scale(${zoom})`, aspectRatio: `${board.width} / ${board.height}` }}>{stageFor(true, false)}</div>
                    <div className="fusion-zoom">
                        <button type="button" aria-label="缩小" onClick={() => setZoom(value => ZOOM_STEPS.slice().reverse().find(step => step < value - 1e-3) ?? value)}>−</button>
                        <button type="button" onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</button>
                        <button type="button" aria-label="放大" onClick={() => setZoom(value => ZOOM_STEPS.find(step => step > value + 1e-3) ?? value)}>＋</button>
                    </div>
                </main></div>
            <footer>{toolbar(true)}{composer}</footer>
        </div>, document.body)}
    </div>;
}

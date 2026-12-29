import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { ImagePlus, Minus, Plus, Scan, SquareDashed, MousePointer2, RotateCcw } from 'lucide-react';
import { normalizeRepairBox, resizeRepairBox, repairPreviewLayers, zoomRepairCamera, type RepairBox, type RepairBoxHandle, type RepairProject, type RepairView, type RepairOffset } from './cutoutRepair';
import { loadRepairImage } from './repairMedia';

type Drag = { pointer: number; x: number; y: number } & (
    { kind: 'pan'; camera: RepairOffset & { zoom: number } } |
    { kind: 'layer'; id: string; offset: RepairOffset } |
    { kind: 'add' | 'move' | 'resize'; id: string; box: RepairBox; handle: RepairBoxHandle });

const BOX_HANDLES: { value: RepairBoxHandle; label: string; x: number; y: number; cursor: string }[] = [
    { value: 'nw', label: '左上角', x: 0, y: 0, cursor: 'nwse-resize' },
    { value: 'n', label: '上边', x: 50, y: 0, cursor: 'ns-resize' },
    { value: 'ne', label: '右上角', x: 100, y: 0, cursor: 'nesw-resize' },
    { value: 'e', label: '右边', x: 100, y: 50, cursor: 'ew-resize' },
    { value: 'se', label: '右下角', x: 100, y: 100, cursor: 'nwse-resize' },
    { value: 's', label: '下边', x: 50, y: 100, cursor: 'ns-resize' },
    { value: 'sw', label: '左下角', x: 0, y: 100, cursor: 'nesw-resize' },
    { value: 'w', label: '左边', x: 0, y: 50, cursor: 'ew-resize' },
];

export function RepairStage({ project, selected, busy, view, onView, onSelect, onBox, onOffset, onAdd, onImport }: {
    project: RepairProject | null; selected: string; busy: boolean; view: RepairView;
    onView: (view: RepairView) => void; onSelect: (id: string) => void; onBox: (id: string, box: RepairBox) => void;
    onOffset: (id: string, offset: RepairOffset) => void; onAdd: (box: RepairBox) => void; onImport: (file: File) => void;
}) {
    const stage = useRef<HTMLDivElement>(null), media = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null);
    const picker = useRef<HTMLInputElement>(null);
    const [tool, setTool] = useState<'select' | 'box'>('select');
    const [camera, setCamera] = useState({ zoom: 1, x: 0, y: 0 });
    const [size, setSize] = useState({ width: 800, height: 600 });
    const [drawError, setDrawError] = useState('');
    const [draft, setDraft] = useState<RepairBox | null>(null);
    const [offsetDraft, setOffsetDraft] = useState<{ id: string; offset: RepairOffset } | null>(null);
    const [plates, setPlates] = useState<Map<string, HTMLCanvasElement>>(new Map());
    const drag = useRef<Drag | null>(null), boxRef = useRef(draft), offsetRef = useRef(offsetDraft);
    boxRef.current = draft; offsetRef.current = offsetDraft;
    const fit = project ? Math.max(.01, Math.min((size.width - 64) / project.width, (size.height - 100) / project.height, 1)) * camera.zoom : 1;
    useEffect(() => {
        if (!stage.current) return;
        const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
        observer.observe(stage.current); return () => observer.disconnect();
    }, []);
    useEffect(() => { setCamera({ zoom: 1, x: 0, y: 0 }); setDraft(null); setOffsetDraft(null); drag.current = null; }, [project?.id]);
    const imageKey = JSON.stringify([project?.id, project?.source, project?.background, project?.layers.map(l => [l.id, l.output])]);
    useEffect(() => {
        let current = true;
        setDrawError(''); setPlates(new Map());
        if (project) void (async () => {
            const sources = [['source', project.source], ['background', project.background], ...project.layers.map(l => [l.id, l.output] as const)] as const;
            const loaded = await Promise.all(sources.filter(([, value]) => value).map(async ([id, value]) => [id, await loadRepairImage(value!)] as const));
            if (current) setPlates(new Map(loaded));
        })().catch(e => { if (current) setDrawError(e instanceof Error ? e.message : '预览加载失败'); });
        return () => { current = false; };
    }, [imageKey]);
    const renderKey = JSON.stringify([view, selected, project?.backgroundVisible, project?.layers.map(l => [l.id, l.enabled, l.visible, l.offset]), offsetDraft]);
    useEffect(() => {
        const target = canvas.current;
        if (!project || !target) return;
        target.width = project.width; target.height = project.height;
        const ctx = target.getContext('2d')!;
        const ids = repairPreviewLayers(project, view, selected);
        for (const id of ids) {
            const image = plates.get(id);
            const offset = offsetDraft?.id === id ? offsetDraft.offset : project.layers.find(l => l.id === id)?.offset;
            if (image) ctx.drawImage(image, offset?.x || 0, offset?.y || 0);
        }
    }, [plates, renderKey, project?.width, project?.height]);
    useEffect(() => {
        const el = stage.current;
        if (!el) return;
        const wheel = (e: WheelEvent) => {
            if (!media.current || (e.target as HTMLElement).closest('button,input') || drag.current) return;
            e.preventDefault();
            const rect = el.getBoundingClientRect(), delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? rect.height : 1);
            setCamera(c => zoomRepairCamera(c, { x: e.clientX - rect.left - rect.width / 2, y: e.clientY - rect.top - rect.height / 2 }, Math.exp(-Math.max(-300, Math.min(300, delta)) * .002)));
        };
        el.addEventListener('wheel', wheel, { passive: false }); return () => el.removeEventListener('wheel', wheel);
    }, []);
    const position = (event: PointerEvent) => {
        const rect = media.current!.getBoundingClientRect();
        return { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height };
    };
    const capture = (event: PointerEvent) => { event.preventDefault(); event.stopPropagation(); stage.current!.focus({ preventScroll: true }); stage.current!.setPointerCapture(event.pointerId); };
    const startBox = (event: PointerEvent, kind: 'add' | 'move' | 'resize', id = '', handle: RepairBoxHandle = 'se') => {
        if (busy || event.button !== 0 || view !== 'source' || drag.current) return;
        const point = position(event), box = project?.layers.find(l => l.id === id)?.box || [point.x, point.y, point.x, point.y] as RepairBox;
        if (id) onSelect(id);
        drag.current = { pointer: event.pointerId, ...point, kind, id, box: [...box], handle }; setDraft(box); capture(event);
    };
    const start = (event: PointerEvent) => {
        if (!project || drag.current || (event.target as HTMLElement).closest('.cr-stage-tools')) return;
        if (event.button === 2) {
            drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, kind: 'pan', camera }; capture(event); return;
        }
        if (event.button !== 0 || busy) return;
        if (view === 'source' && tool === 'select') { onSelect(''); return; }
        if (!media.current?.contains(event.target as Node)) return;
        if (view === 'source') { if (tool === 'box') startBox(event, 'add'); return; }
        const p = position(event);
        const hit = project.layers.find(l => {
            if (!l.output || !l.visible || (view === 'layer' ? l.id !== selected : !l.enabled)) return false;
            const image = plates.get(l.id), x = Math.floor(p.x * project.width - (l.offset?.x || 0)), y = Math.floor(p.y * project.height - (l.offset?.y || 0));
            return image && x >= 0 && y >= 0 && x < image.width && y < image.height && image.getContext('2d')!.getImageData(x, y, 1, 1).data[3] > 16;
        });
        if (hit) {
            onSelect(hit.id);
            drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, kind: 'layer', id: hit.id, offset: hit.offset || { x: 0, y: 0 } };
            setOffsetDraft({ id: hit.id, offset: hit.offset || { x: 0, y: 0 } }); capture(event);
        }
    };
    const move = (event: PointerEvent) => {
        const action = drag.current;
        if (!action || action.pointer !== event.pointerId) return;
        if (action.kind === 'pan') { setCamera({ ...action.camera, x: action.camera.x + event.clientX - action.x, y: action.camera.y + event.clientY - action.y }); return; }
        if (action.kind === 'layer') { setOffsetDraft({ id: action.id, offset: { x: Math.round(action.offset.x + (event.clientX - action.x) / fit), y: Math.round(action.offset.y + (event.clientY - action.y) / fit) } }); return; }
        const point = position(event), p = { x: Math.max(0, Math.min(1, point.x)), y: Math.max(0, Math.min(1, point.y)) }, b = action.box;
        if (action.kind === 'add') setDraft([Math.min(action.x, p.x), Math.min(action.y, p.y), Math.max(action.x, p.x), Math.max(action.y, p.y)]);
        else if (action.kind === 'resize') setDraft(resizeRepairBox(b, action.handle, p));
        else {
            const dx = Math.max(-b[0], Math.min(1 - b[2], p.x - action.x)), dy = Math.max(-b[1], Math.min(1 - b[3], p.y - action.y));
            setDraft([b[0] + dx, b[1] + dy, b[2] + dx, b[3] + dy]);
        }
    };
    const finish = (cancel = false) => {
        const action = drag.current;
        if (!action) return;
        if (cancel) { if (action.kind === 'pan') setCamera(action.camera); }
        else if (action.kind === 'layer') { const value = offsetRef.current; if (value) onOffset(action.id, value.offset); }
        else if (action.kind !== 'pan') {
            const box = normalizeRepairBox(boxRef.current);
            if (box && action.kind === 'add') { onAdd(box); setTool('select'); }
            else if (box && box.some((value, i) => value !== action.box[i])) onBox(action.id, box);
        }
        drag.current = null; setDraft(null); setOffsetDraft(null);
        if (stage.current?.hasPointerCapture(action.pointer)) stage.current.releasePointerCapture(action.pointer);
    };
    const activeLayer = project?.layers.find(l => l.id === selected);
    const activeOffset = offsetDraft?.id === selected ? offsetDraft.offset : activeLayer?.offset;
    return <div className="cr-stage" ref={stage} tabIndex={0} aria-label="图片编辑区域" onPointerDown={start} onPointerMove={move}
        onPointerUp={() => finish()} onPointerCancel={() => finish(true)} onLostPointerCapture={() => finish(true)}
        onContextMenu={e => e.preventDefault()} onKeyDown={e => {
            if (e.key === 'Escape') { finish(true); setTool('select'); }
            if (e.target !== stage.current || busy || view === 'source' || !activeLayer?.output || !activeLayer.visible || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
            e.preventDefault(); const step = e.shiftKey ? 10 : 1;
            onOffset(selected, { x: (activeLayer.offset?.x || 0) + (e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0), y: (activeLayer.offset?.y || 0) + (e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0) });
        }} onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; }} onDrop={e => { e.preventDefault(); if (!busy && e.dataTransfer.files[0]) onImport(e.dataTransfer.files[0]); }}>
        <input ref={picker} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={e => { if (e.target.files?.[0]) onImport(e.target.files[0]); e.target.value = ''; }} />
        {!project ? <button className="cr-empty" onClick={() => picker.current?.click()} disabled={busy}><span><ImagePlus size={30} strokeWidth={1.3} /></span><strong>把一张图，拆成可用的图层</strong><p>拖入图片，或点击上传</p><small>LLM 识别目标 · GPT 抠图补图 · 分层 PSD</small></button> : <>
            <div className="cr-media" ref={media} style={{ width: project.width * fit, height: project.height * fit, transform: `translate(-50%, -50%) translate(${camera.x}px, ${camera.y}px)` }}>
                <canvas ref={canvas} aria-label="抠补图片预览" />
                {view === 'source' && project.layers.map((layer, index) => {
                    const b = drag.current && 'id' in drag.current && drag.current.id === layer.id && draft ? draft : layer.box;
                    return <div key={layer.id} className={`cr-box ${selected === layer.id ? 'is-selected' : ''} ${!layer.enabled ? 'is-disabled' : ''}`}
                        style={{ left: `${b[0] * 100}%`, top: `${b[1] * 100}%`, width: `${(b[2] - b[0]) * 100}%`, height: `${(b[3] - b[1]) * 100}%`, pointerEvents: tool === 'box' ? 'none' : undefined }} onPointerDown={e => startBox(e, 'move', layer.id)}>
                        <button className="cr-box-label" onClick={() => onSelect(layer.id)}>{index + 1} · {layer.name}</button>
                        {selected === layer.id && BOX_HANDLES.map(handle => <button key={handle.value} className="cr-box-handle" aria-label={`调整目标框${handle.label}`} disabled={busy}
                            style={{ left: `${handle.x}%`, top: `${handle.y}%`, cursor: handle.cursor }} onPointerDown={e => startBox(e, 'resize', layer.id, handle.value)}
                            onKeyDown={e => {
                                if (busy || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
                                e.preventDefault(); e.stopPropagation(); const step = e.shiftKey ? 10 : 1;
                                const next = resizeRepairBox(layer.box, handle.value, {
                                    x: (handle.value.includes('w') ? layer.box[0] : layer.box[2]) + (e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0) / project.width,
                                    y: (handle.value.includes('n') ? layer.box[1] : layer.box[3]) + (e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0) / project.height,
                                });
                                if (next.some((value, i) => value !== layer.box[i])) onBox(layer.id, next);
                            }} />)}
                    </div>;
                })}
                {drag.current?.kind === 'add' && draft && <div className="cr-box is-selected" style={{ left: `${draft[0] * 100}%`, top: `${draft[1] * 100}%`, width: `${(draft[2] - draft[0]) * 100}%`, height: `${(draft[3] - draft[1]) * 100}%`, pointerEvents: 'none' }} />}
                {view !== 'source' && activeLayer?.output && activeLayer.visible && (view === 'layer' || activeLayer.enabled) && <div className="cr-layer-outline" style={{ left: `${(activeLayer.box[0] + (activeOffset?.x || 0) / project.width) * 100}%`, top: `${(activeLayer.box[1] + (activeOffset?.y || 0) / project.height) * 100}%`, width: `${(activeLayer.box[2] - activeLayer.box[0]) * 100}%`, height: `${(activeLayer.box[3] - activeLayer.box[1]) * 100}%` }} />}
            </div>
            <div className="cr-stage-hint">滚轮缩放 · 右键拖动画面{view !== 'source' ? ' · 左键移动图层' : ' · 拖动控制点调整框选'}</div>
            <div className="cr-stage-tools">
                <button aria-label="选择与移动" title="选择与移动" aria-pressed={tool === 'select'} onClick={() => setTool('select')}><MousePointer2 size={16} /></button>
                <button aria-pressed={tool === 'box' && view === 'source'} onClick={() => { setTool('box'); onView('source'); }} disabled={busy || project.layers.length >= 8}><SquareDashed size={16} />框选目标</button>
                <i /><button aria-label="缩小" onClick={() => setCamera(c => zoomRepairCamera(c, { x: 0, y: 0 }, 1 / 1.25))}><Minus size={15} /></button><span>{Math.round(camera.zoom * 100)}%</span>
                <button aria-label="放大" onClick={() => setCamera(c => zoomRepairCamera(c, { x: 0, y: 0 }, 1.25))}><Plus size={15} /></button><button aria-label="适应画面" onClick={() => setCamera({ zoom: 1, x: 0, y: 0 })}><Scan size={16} /></button>
                {view !== 'source' && activeLayer?.output && <button aria-label="图层归位" title="图层归位" disabled={busy || (!activeOffset?.x && !activeOffset?.y)} onClick={() => onOffset(selected, { x: 0, y: 0 })}><RotateCcw size={15} /></button>}
            </div>
        </>}
        {drawError && <div className="cr-stage-error" role="alert">{drawError}</div>}
    </div>;
}

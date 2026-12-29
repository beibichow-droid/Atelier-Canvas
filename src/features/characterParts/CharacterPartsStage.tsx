import { useLayoutEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { Box, FolderOpen, ImagePlus, Layers2, LayoutGrid, Maximize, Minus, Plus, ScanLine, Trash2, Upload } from 'lucide-react';
import { CharacterPartsExplode } from './CharacterPartsExplode';
import { tUi } from '../../i18n/uiLanguage';
import { zoomDualAlphaPreview } from '../dualAlpha/DualAlphaPreview';
import { REMAINDER, hasPartArea, type CharacterPart, type PartGroup, type Point } from './characterParts';
import { changePartOutline, movePartControl, nearestPartEdge, partControlIndices } from './characterPartControls';
import type { PartImage } from './characterPartsRuntime';

export type PartsView = 'source' | 'assembled' | 'explode' | 'sheet';

export function PartThumbnail({ image }: { image: PartImage }) {
    const ref = useRef<HTMLCanvasElement>(null);
    useLayoutEffect(() => {
        const c = ref.current!, src = image.canvas, scale = Math.min(1, 240 / Math.max(src.width, src.height));
        c.width = Math.max(1, Math.round(src.width * scale)); c.height = Math.max(1, Math.round(src.height * scale));
        c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height);
    }, [image]);
    return <canvas ref={ref} aria-hidden="true" />;
}

type Handle = number | 'pivot';
const constrain = (n: number) => Math.max(0, Math.min(1000, n));
function moveHandle(part: CharacterPart, controls: number[], handle: Handle, point: Point): CharacterPart {
    if (handle !== 'pivot') return movePartControl(part, controls, handle, point);
    return point[0] === part.pivot[0] && point[1] === part.pivot[1] ? part : { ...part, pivot: point };
}

function PartOutlines({ w, h, scale, parts, groups, selected, editing, adding, onAdded, onSelect, onChange }: {
    w: number; h: number; scale: number; parts: CharacterPart[]; groups: PartGroup[]; selected: string; editing: boolean; adding: boolean;
    onAdded: () => void; onSelect: (id: string) => void; onChange: (part: CharacterPart, geometryUnchanged?: boolean) => void;
}) {
    const svg = useRef<SVGSVGElement>(null);
    const [drag, setDrag] = useState<{ handle: Handle; pointer: number; start: Point; original: Point; point: Point } | null>(null);
    const [hover, setHover] = useState<Handle | null>(null);
    const selectedPart = parts.find(p => p.id === selected);
    const controls = useMemo(() => selectedPart && editing ? partControlIndices(selectedPart, w, h) : [], [selectedPart, editing, w, h]);
    const preview = selectedPart && editing && drag ? moveHandle(selectedPart, controls, drag.handle, drag.point) : selectedPart;
    function position(e: ReactMouseEvent): Point {
        const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.current!.getScreenCTM()!.inverse());
        return [p.x * 1000 / w, p.y * 1000 / h];
    }
    function dragPoint(e: ReactPointerEvent): Point {
        const p = position(e);
        return [constrain(drag!.original[0] + p[0] - drag!.start[0]), constrain(drag!.original[1] + p[1] - drag!.start[1])];
    }
    function nearest(at: Point): Handle {
        const part = selectedPart!;
        const distance = (p: Point) => ((p[0] - at[0]) * w) ** 2 + ((p[1] - at[1]) * h) ** 2;
        let best: Handle = 'pivot', closest = distance(part.pivot);
        controls.forEach(i => {
            const d = distance(part.polygon[i]);
            if (d < closest) { best = i; closest = d; }
        });
        return best;
    }
    function addControl(event: ReactMouseEvent) {
        if (!adding || !selectedPart) return;
        event.stopPropagation();
        const { polygon } = selectedPart;
        const edge = nearestPartEdge(polygon, position(event), w, h);
        if (!edge || edge.distance * scale > 14) return;
        const { index, point, fraction } = edge;
        const endpoint = fraction < 1e-5 ? index : fraction > 1 - 1e-5 ? (index + 1) % polygon.length : null;
        if (endpoint === null) {
            const at = index + 1;
            const next = [...polygon.slice(0, at), point, ...polygon.slice(at)];
            onChange({ ...selectedPart, polygon: next, editPoints: [...controls.map(i => i >= at ? i + 1 : i), at].sort((a, b) => a - b) }, true);
        } else if (!controls.includes(endpoint)) {
            onChange({ ...selectedPart, editPoints: [...controls, endpoint].sort((a, b) => a - b) });
        }
        onAdded();
    }
    function deleteControl(index: number) {
        const part = selectedPart!;
        if (controls.length <= 3) return;
        const polygon = part.polygon.filter((_, i) => i !== index);
        if (!hasPartArea(polygon)) return;
        onChange(changePartOutline(part, polygon, controls.filter(i => i !== index).map(i => i > index ? i - 1 : i)));
        setHover(null);
    }
    function handle(handle: Handle, p: Point) {
        const center = { cx: p[0] * w / 1000, cy: p[1] * h / 1000 };
        return <g key={handle} className={'cp-handle' + ((drag?.handle ?? hover) === handle ? ' is-near' : '')}
            onPointerDown={e => {
                if (!e.isPrimary || e.button !== 0 || adding) return;
                e.preventDefault(); e.stopPropagation();
                const start = position(e), picked = nearest(start);
                const original = picked === 'pivot' ? selectedPart!.pivot : selectedPart!.polygon[picked];
                const dot = svg.current!.querySelector<SVGCircleElement>(`[data-handle="${picked}"]`)!;
                dot.focus({ preventScroll: true }); (e.target as Element).setPointerCapture(e.pointerId);
                setHover(picked); setDrag({ handle: picked, pointer: e.pointerId, start, original, point: original });
            }} onContextMenu={e => {
                e.preventDefault(); e.stopPropagation();
                const picked = nearest(position(e));
                if (picked !== 'pivot') deleteControl(picked);
            }}>
            <circle className="cp-hit" {...center} r={14 / scale} aria-hidden="true" />
            <circle data-handle={handle} className={handle === 'pivot' ? 'cp-pivot' : 'cp-vertex'} {...center}
            r={(handle === 'pivot' ? 5.5 : 4) / scale} tabIndex={0} role="button" aria-label={handle === 'pivot' ? tUi('旋转中心，方向键微调') : tUi('轮廓点 {0}，方向键微调', handle + 1)}
            onKeyDown={e => {
                if (e.key === 'Delete' && handle !== 'pivot') { e.preventDefault(); e.stopPropagation(); deleteControl(handle); return; }
                if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
                e.preventDefault(); e.stopPropagation(); const step = e.shiftKey ? 8 : 1;
                const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0, dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
                onChange(moveHandle(selectedPart!, controls, handle, [constrain(p[0] + dx * 1000 / w), constrain(p[1] + dy * 1000 / h)]));
            }} /></g>;
    }
    return <svg ref={svg} className={'cp-outlines' + (editing ? ' is-editing' : '') + (adding ? ' is-adding' : '')} viewBox={`0 0 ${w} ${h}`} aria-hidden={editing ? undefined : true}
        onClickCapture={addControl}
        onPointerMove={e => {
            if (editing && drag?.pointer === e.pointerId) setDrag({ ...drag, point: dragPoint(e) });
            else if (editing && !e.buttons) setHover((e.target as Element).closest('.cp-handle') ? nearest(position(e)) : null);
        }}
        onPointerLeave={() => setHover(null)}
        onPointerUp={e => { if (editing && selectedPart && drag?.pointer === e.pointerId) { onChange(moveHandle(selectedPart, controls, drag.handle, dragPoint(e))); setDrag(null); } }}
        onPointerCancel={() => setDrag(null)} onLostPointerCapture={e => { if (drag?.pointer === e.pointerId) setDrag(null); }}>
        {parts.map(original => {
            const p = original.id === selected && preview ? preview : original, g = groups.find(group => group.members.includes(p.id));
            return g && <polygon key={p.id} className={g.id === selected ? 'is-active' : ''} opacity={g.enabled ? 1 : .25}
                points={p.polygon.map(([x, y]) => `${x * w / 1000},${y * h / 1000}`).join(' ')} onClick={() => { if (!editing || g.id !== selected) onSelect(g.id); }}><title>{g.name}</title></polygon>;
        })}
        {preview && (editing ? <>{controls.map(i => handle(i, preview.polygon[i]))}{handle('pivot', preview.pivot)}</> :
            <circle cx={preview.pivot[0] * w / 1000} cy={preview.pivot[1] * h / 1000} r={5 / scale} />)}
    </svg>;
}

const centered = { zoom: 1, x: 0, y: 0 };
function viewportPoint(element: HTMLElement, event: { clientX: number; clientY: number }) {
    const rect = element.getBoundingClientRect();
    return {
        x: ((event.clientX - rect.left) / rect.width - .5) * element.clientWidth,
        y: ((event.clientY - rect.top) / rect.height - .5) * element.clientHeight,
    };
}

export function CharacterPartsStage({ source, name, parts, groups, images, selected, view, remainder, busy, editing, onShape, onView, onSelect, onUpload, onAssets, onDrop, onClear }: {
    source: HTMLCanvasElement | null; name: string; parts: CharacterPart[]; groups: PartGroup[]; images: PartImage[];
    selected: string; view: PartsView; remainder: boolean; busy: boolean; onView: (v: PartsView) => void; onSelect: (id: string) => void;
    editing: boolean; onShape: (part: CharacterPart, geometryUnchanged?: boolean) => void;
    onUpload: () => void; onAssets: () => void; onDrop: (file: File) => void; onClear?: () => void;
}) {
    const ref = useRef<HTMLCanvasElement>(null), w = source?.width || 1, h = source?.height || 1;
    const viewport = useRef<HTMLDivElement>(null);
    const [camera, setCamera] = useState(centered), [fit, setFit] = useState(1);
    const [adding, setAdding] = useState(false);
    const gesture = useRef<{ pointer: number; handle: boolean; start: { x: number; y: number }; x: number; y: number } | null>(null);
    const didPan = useRef(false);
    const showArt = !!source && view !== 'sheet' && view !== 'explode', scale = fit * camera.zoom;
    useLayoutEffect(() => { setCamera(centered); gesture.current = null; didPan.current = false; }, [source]);
    useLayoutEffect(() => { setAdding(false); }, [selected, editing, view]);
    useLayoutEffect(() => {
        const element = viewport.current;
        if (!element) return;
        const fitScale = () => Math.min(Math.max(1, element.clientWidth - 30) / w, Math.max(1, element.clientHeight - 30) / h);
        const measure = () => setFit(fitScale());
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        const wheel = (event: WheelEvent) => {
            event.preventDefault(); event.stopPropagation();
            if (gesture.current) return;
            const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? element.clientHeight : 1);
            const anchor = viewportPoint(element, event), factor = Math.exp(-Math.max(-300, Math.min(300, delta)) * .002);
            setCamera(current => zoomDualAlphaPreview(current, anchor, factor, fitScale()));
        };
        element.addEventListener('wheel', wheel, { passive: false });
        return () => { observer.disconnect(); element.removeEventListener('wheel', wheel); gesture.current = null; };
    }, [showArt, w, h]);

    function beginGesture(event: ReactPointerEvent<HTMLDivElement>) {
        if (!event.isPrimary || gesture.current || (event.button !== 0 && event.button !== 1)) return;
        const target = event.target as Element;
        const handle = event.button === 0 && !adding && !!target.closest('.cp-handle');
        didPan.current = false;
        gesture.current = { pointer: event.pointerId, handle, start: viewportPoint(event.currentTarget, event), x: camera.x, y: camera.y };
        if (!handle) {
            event.preventDefault();
            target.setPointerCapture(event.pointerId);
        }
    }
    function pan(event: ReactPointerEvent<HTMLDivElement>) {
        const drag = gesture.current;
        if (!drag || drag.pointer !== event.pointerId || drag.handle) return;
        const point = viewportPoint(event.currentTarget, event), dx = point.x - drag.start.x, dy = point.y - drag.start.y;
        if (!didPan.current && Math.hypot(dx, dy) < 3) return;
        didPan.current = true;
        setCamera(current => ({ ...current, x: drag.x + dx, y: drag.y + dy }));
    }
    function endGesture(event: ReactPointerEvent<HTMLDivElement>) {
        if (gesture.current?.pointer === event.pointerId) gesture.current = null;
    }

    useLayoutEffect(() => {
        const c = ref.current;
        if (!c || !source) return;
        const ctx = c.getContext('2d')!;
        ctx.clearRect(0, 0, w, h);
        if (view === 'source') ctx.drawImage(source, 0, 0);
        else for (const im of images) {
            if (im.cut.id === REMAINDER ? remainder : groups.find(g => g.id === im.cut.id)?.visible) ctx.drawImage(im.canvas, im.bounds.x, im.bounds.y);
        }
    }, [source, w, h, images, groups, view, remainder]);
    const tiles = images.filter(im => im.cut.id !== REMAINDER);
    const smaller = zoomDualAlphaPreview(camera, { x: 0, y: 0 }, .8, fit), larger = zoomDualAlphaPreview(camera, { x: 0, y: 0 }, 1.25, fit);
    return <main className="cp-main">
        <div className="ed-stage-head cp-toolbar"><div className="ed-segment" role="group" aria-label={tUi('预览方式')}>
            {([['source', '原图', ScanLine], ['assembled', '原位拼合', Layers2], ['explode', '3D 分层', Box], ['sheet', '部件平铺', LayoutGrid]] as const).map(([id, label, Icon]) =>
                <button key={id} type="button" aria-pressed={view === id} disabled={id !== 'source' && !images.length} onClick={() => onView(id)}><Icon size={14} />{tUi(label)}</button>)}
        </div><div className="cp-source-actions">
            {editing && view === 'source' && <button type="button" className="ed-icon cp-add-control" disabled={busy} aria-pressed={adding} onClick={() => setAdding(!adding)}><Plus size={15} />{tUi(adding ? '点击轮廓线加点' : '添加轮廓点')}</button>}
            {source && <button type="button" className="ed-icon" disabled={busy} onClick={onAssets}><FolderOpen size={15} />{tUi('更换原图')}</button>}
            {onClear && <button type="button" className="ed-icon" disabled={busy} onClick={onClear} aria-description={tUi('清除本次原图、部件和补图，返回选图。')}><Trash2 size={15} />{tUi('清空本次拆件')}</button>}
        </div></div>
        <div className={'cp-stage' + (source ? ' has-art' : '') + (view === 'sheet' ? ' is-sheet' : '')} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const file = e.dataTransfer.files[0]; if (!busy && file) onDrop(file); }}>
            {!source ? <div className="cp-welcome"><span className="cp-source-icon"><ImagePlus size={32} strokeWidth={1.3} /></span>
                <h2>{tUi('导入角色立绘')}</h2><p>{tUi('将角色图拖到这里，或从画布和生成历史中选择。')}</p>
                <div><button className="cp-upload-button" disabled={busy} onClick={onUpload}><Upload size={15} />{tUi('上传图片')}</button><button disabled={busy} onClick={onAssets}><FolderOpen size={15} />{tUi('选择素材')}</button></div>
                <small>PNG · JPG · WebP</small></div>
                : view === 'sheet' ? <div className="cp-tiles">{tiles.map(im => { const group = groups.find(g => g.id === im.cut.id)!; return <button key={group.id}
                    aria-pressed={selected === group.id} onClick={() => onSelect(group.id)}><span className="cp-tile-art"><PartThumbnail image={im} /></span><strong>{group.name}</strong><small>{im.bounds.width} × {im.bounds.height}</small></button>; })}</div>
                : view === 'explode' ? <CharacterPartsExplode width={w} height={h} images={images} groups={groups} selected={selected} onSelect={onSelect} />
                : <div className="cp-viewport" ref={viewport} onPointerDownCapture={beginGesture} onPointerMove={pan} onPointerUp={endGesture}
                    onPointerCancel={endGesture} onLostPointerCapture={endGesture} onClickCapture={e => { if (didPan.current) e.stopPropagation(); }}>
                    <div className="cp-art" style={{ width: w * scale, height: h * scale, transform: `translate(-50%, -50%) translate(${camera.x}px, ${camera.y}px)` }}>
                        <canvas ref={ref} width={w} height={h} aria-label={tUi(view === 'source' ? '角色原图' : '原位拼合预览')} />
                        {view === 'source' && parts.length > 0 && <PartOutlines key={selected} w={w} h={h} scale={scale} parts={parts} groups={groups} selected={selected}
                            editing={editing && !busy} adding={editing && !busy && adding} onAdded={() => setAdding(false)} onSelect={onSelect} onChange={onShape} />}
                    </div>
                </div>}
        </div>
        <footer className="cp-caption"><span className="cp-filename" title={name}>{source ? name : tUi('角色原图')}</span>
            {showArt && <><small className="cp-view-hint">{tUi('滚轮缩放 · 拖动画布')}</small><div className="cp-zoom" role="group" aria-label={tUi('缩放')}>
                <button type="button" className="ed-icon" aria-label={tUi('缩小')} title={tUi('缩小')} disabled={smaller.zoom === camera.zoom} onClick={() => setCamera(smaller)}><Minus size={14} /></button>
                <button type="button" className="ed-icon cp-scale" title={tUi('实际像素（100%）')} onClick={() => setCamera({ ...centered, zoom: 1 / fit })}>{Math.round(scale * 100)}%</button>
                <button type="button" className="ed-icon" aria-label={tUi('放大')} title={tUi('放大')} disabled={larger.zoom === camera.zoom} onClick={() => setCamera(larger)}><Plus size={14} /></button>
                <button type="button" className="ed-icon cp-fit" onClick={() => setCamera(centered)}><Maximize size={13} />{tUi('适应画布')}</button>
            </div></>}
            <span className="cp-size">{source ? `${w} × ${h} px` : tUi('未导入图片')}</span></footer>
    </main>;
}

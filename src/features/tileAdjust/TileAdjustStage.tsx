import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Hand, Minus, Plus, Maximize, Eraser, Brush } from 'lucide-react';
import { tUi } from '../../i18n/uiLanguage';
import { paintTileLine, tileMask, tilePointAt, type TileDraft, type TilePoint } from './tileAdjust';
import { drawTileMap, type TileImage } from './tileAdjustRender';
type Camera = { x: number; y: number; zoom: number };
type Drag = { id: number; x: number; y: number; camera: Camera; cells?: number[]; previous: TilePoint | null; terrain: number; base: TileDraft };
export default function TileAdjustStage({ draft, images, disabled, tool, setTool, brush, grid, onPaint, onInspect }: {
    draft: TileDraft; images: (TileImage | null)[]; disabled: boolean; tool: number; setTool: (tool: number) => void; brush: number; grid: boolean; onPaint: (cells: number[]) => void; onInspect: (mask: number) => void;
}) {
    const stage = useRef<HTMLDivElement>(null), frame = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), drag = useRef<Drag | null>(null), raf = useRef(0);
    const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, zoom: 1 }), cameraRef = useRef(camera); cameraRef.current = camera;
    const [box, setBox] = useState({ width: 600, height: 400 }), [revision, setRevision] = useState(0), [cursor, setCursor] = useState({ x: 0, y: 0 });
    const ratio = Math.min(1, 768 / Math.max(draft.width * draft.tileSize, draft.height * draft.tileSize)), width = Math.round(draft.width * draft.tileSize * ratio), height = Math.round(draft.height * draft.tileSize * ratio), fit = Math.max(.01, Math.min((box.width - 40) / width, (box.height - 70) / height, 4)), scale = fit * camera.zoom;
    const redraw = () => { if (!raf.current) raf.current = requestAnimationFrame(() => { raf.current = 0; setRevision(value => value + 1); }); };
    useEffect(() => { const element = stage.current!, observer = new ResizeObserver(() => setBox({ width: element.clientWidth, height: element.clientHeight })); observer.observe(element); return () => { observer.disconnect(); cancelAnimationFrame(raf.current); drag.current = null; }; }, []);
    useEffect(() => { setCamera({ x: 0, y: 0, zoom: 1 }); setCursor({ x: 0, y: 0 }); }, [draft.width, draft.height]);
    useEffect(() => { if (disabled) finish(true); }, [disabled]);
    useEffect(() => { if (drag.current && drag.current.base !== draft) finish(true); }, [draft]);
    useEffect(() => {
        const element = canvas.current!; element.width = width; element.height = height;
        const context = element.getContext('2d')!, current = drag.current?.cells ? { ...draft, cells: drag.current.cells } : draft; drawTileMap(context, current, images, width, height, grid);
        context.strokeStyle = '#f6b753'; context.lineWidth = 1; context.strokeRect(cursor.x * width / draft.width + .5, cursor.y * height / draft.height + .5, width / draft.width - 1, height / draft.height - 1);
    }, [draft, images, width, height, grid, revision, cursor]);
    const zoom = (factor: number, x = 0, y = 0) => setCamera(value => { const next = Math.max(.25, Math.min(8, value.zoom * factor)), ratio = next / value.zoom; return { zoom: next, x: x - (x - value.x) * ratio, y: y - (y - value.y) * ratio }; });
    useEffect(() => {
        const element = stage.current!, wheel = (event: WheelEvent) => { if (drag.current || (event.target as HTMLElement).closest('button,input')) return; event.preventDefault(); const rect = element.getBoundingClientRect(); zoom(Math.exp(-Math.max(-300, Math.min(300, event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1))) * .002), event.clientX - rect.left - rect.width / 2, event.clientY - rect.top - rect.height / 2); };
        element.addEventListener('wheel', wheel, { passive: false }); return () => element.removeEventListener('wheel', wheel);
    }, []);
    const point = (event: PointerEvent) => { const rect = frame.current!.getBoundingClientRect(); return tilePointAt(draft.width, draft.height, (event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height); };
    const paint = (d: Drag, p: TilePoint | null) => { if (p && d.cells) { paintTileLine(d.cells, draft.width, draft.height, d.previous || p, p, d.terrain, brush); setCursor(p); redraw(); } d.previous = p; };
    const start = (event: PointerEvent) => {
        if (disabled || ![0, 1].includes(event.button) || drag.current || (event.target as HTMLElement).closest('button,input,label')) return;
        event.preventDefault(); stage.current!.focus({ preventScroll: true }); const p = point(event), pan = event.button === 1 || tool === -2 || !p;
        drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, camera: cameraRef.current, previous: p, terrain: tool, base: draft, cells: pan ? undefined : [...draft.cells] }; stage.current!.setPointerCapture(event.pointerId); if (!pan) paint(drag.current, p);
    };
    const move = (event: PointerEvent) => { const d = drag.current; if (!d || d.id !== event.pointerId) return; if (!d.cells) setCamera({ ...d.camera, x: d.camera.x + event.clientX - d.x, y: d.camera.y + event.clientY - d.y }); else paint(d, point(event)); };
    const finish = (cancel = false) => {
        const d = drag.current; if (!d) return; drag.current = null;
        if (!cancel && d.cells && d.cells.some((cell, i) => cell !== draft.cells[i])) { onPaint(d.cells); if (d.previous) onInspect(tileMask({ ...draft, cells: d.cells }, d.previous.x, d.previous.y)); }
        if (stage.current?.hasPointerCapture(d.id)) stage.current.releasePointerCapture(d.id); redraw();
    };
    return <div className={`ta-stage im-bg-checker ${tool === -2 ? 'is-pan' : ''}`} ref={stage} tabIndex={0} aria-label={tUi('瓦片地图编辑画布')} onPointerDown={start} onPointerMove={move} onPointerUp={() => finish()} onPointerCancel={() => finish(true)} onLostPointerCapture={() => finish(true)} onKeyDown={event => {
        if (event.key === 'Escape') { finish(true); return; } if (event.target !== stage.current || disabled || event.ctrlKey || event.metaKey || drag.current) return;
        const offset = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[event.key];
        if (offset) { event.preventDefault(); setCursor(value => ({ x: Math.max(0, Math.min(draft.width - 1, value.x + offset[0])), y: Math.max(0, Math.min(draft.height - 1, value.y + offset[1])) })); }
        if ((event.key === 'Enter' || event.key === ' ') && tool >= -1) { event.preventDefault(); const cells = [...draft.cells]; paintTileLine(cells, draft.width, draft.height, cursor, cursor, tool, brush); onPaint(cells); onInspect(tileMask({ ...draft, cells }, cursor.x, cursor.y)); }
    }}>
        <div className="ta-map-frame" ref={frame} style={{ width: width * scale, height: height * scale, transform: `translate(-50%, -50%) translate(${camera.x}px, ${camera.y}px)` }}><canvas ref={canvas} aria-label={tUi('瓦片地图缩略图')} /></div>
        <div className="ta-stage-tools">{([[-2, '移动地图', Hand], [0, '绘制地形 A', Brush], [1, '绘制地形 B', Brush], [-1, '擦除地形', Eraser]] as const).map(([value, label, Icon]) => <button key={value} aria-label={tUi(label)} title={tUi(label)} aria-pressed={tool === value} disabled={disabled} onClick={() => setTool(value)}><Icon size={14} />{value >= 0 && (value ? 'B' : 'A')}</button>)}<i /><button aria-label={tUi('缩小地图')} onClick={() => zoom(.8)}><Minus size={14} /></button><button aria-label={tUi('放大地图')} onClick={() => zoom(1.25)}><Plus size={14} /></button><button aria-label={tUi('适应地图')} onClick={() => setCamera({ x: 0, y: 0, zoom: 1 })}><Maximize size={14} /></button></div>
        <small className="ta-stage-note">{cursor.x}, {cursor.y} · {tUi('拖动绘制 · 滚轮缩放 · 方向键定位，空格绘制')}</small>
    </div>;
}

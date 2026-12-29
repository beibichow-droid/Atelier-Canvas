import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Brush, Hand, ImagePlus, Maximize, Minus, Plus, SquareDashed } from 'lucide-react';
import { zoomDualAlphaPreview } from '../dualAlpha/DualAlphaPreview';
import { ensureLocalPreviewDisplayUrl } from '../../utils/historyLocalAssetResolve';
import { tUi } from '../../i18n/uiLanguage';
import type { MapDocument, MapMark } from './mapStitch';
import { paintMapCollision } from './mapStitchPaint';

type Camera = { x: number; y: number; zoom: number };
type Tool = 'pan' | 'rect' | 'brush';
type Drag = { id: number; x: number; y: number; camera: Camera; start: { x: number; y: number }; points: { x: number; y: number }[]; tool: Tool };
export default function MapStitchStage({ document: map, disabled, onMark, onUndo, onUpload }: { document?: MapDocument; disabled: boolean; onMark: (mark: MapMark) => void; onUndo: () => void; onUpload: () => void }) {
    const stage = useRef<HTMLDivElement>(null), frame = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null);
    const [image, setImage] = useState<HTMLImageElement | null>(null), [error, setError] = useState(''), [tool, setTool] = useState<Tool>('pan'), [erase, setErase] = useState(false), [show, setShow] = useState(true), [brush, setBrush] = useState(24);
    const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, zoom: 1 }), cameraRef = useRef(camera); cameraRef.current = camera;
    const [size, setSize] = useState({ width: 600, height: 400 }), [temporary, setTemporary] = useState<MapMark | null>(null), temporaryRef = useRef(temporary); temporaryRef.current = temporary;
    const drag = useRef<Drag | null>(null), width = map?.media.width || 1, height = map?.media.height || 1;
    const fit = Math.max(.001, Math.min((size.width - 48) / width, (size.height - 90) / height, 8)), scale = fit * camera.zoom;
    useEffect(() => {
        let active = true; setImage(null); setError(''); setCamera({ x: 0, y: 0, zoom: 1 });
        if (map) void (async () => {
            const src = (map.media.assetId ? await ensureLocalPreviewDisplayUrl(map.media.assetId, { maxDim: 512, allowVideoOriginal: false }).catch(() => null) : '') || map.media.thumbnailUrl;
            if (!src) throw new Error('缩略图不可用，请重新选择地图。');
            const bitmap = new Image(); bitmap.crossOrigin = 'anonymous';
            await new Promise<void>((resolve, reject) => { bitmap.onload = () => resolve(); bitmap.onerror = () => reject(new Error('地图缩略图读取失败。')); bitmap.src = src; });
            if (active) setImage(bitmap);
        })().catch(e => { if (active) setError(e.message); });
        return () => { active = false; };
    }, [map?.media.assetId, map?.media.thumbnailUrl]);
    useEffect(() => { const element = stage.current!; const observer = new ResizeObserver(() => setSize({ width: element.clientWidth, height: element.clientHeight })); observer.observe(element); return () => observer.disconnect(); }, []);
    useEffect(() => {
        const element = canvas.current; if (!element || !image || !map) return;
        const ratio = Math.min(1, 512 / Math.max(width, height)); element.width = Math.max(1, Math.round(width * ratio)); element.height = Math.max(1, Math.round(height * ratio));
        const context = element.getContext('2d')!; context.imageSmoothingEnabled = false; context.drawImage(image, 0, 0, element.width, element.height);
        if (!show) return;
        const overlay = Object.assign(window.document.createElement('canvas'), { width: element.width, height: element.height }), mask = overlay.getContext('2d')!;
        mask.scale(overlay.width / width, overlay.height / height); paintMapCollision(mask, temporary ? [...map.marks, temporary] : map.marks);
        mask.setTransform(1, 0, 0, 1, 0, 0); mask.globalCompositeOperation = 'source-in'; mask.fillStyle = '#ed715c'; mask.fillRect(0, 0, overlay.width, overlay.height);
        context.globalAlpha = .45; context.drawImage(overlay, 0, 0); context.globalAlpha = 1; overlay.width = overlay.height = 1;
    }, [map, image, temporary, show, width, height]);
    const zoom = (factor: number, x = 0, y = 0) => setCamera(value => zoomDualAlphaPreview(value, { x, y }, factor, fit));
    useEffect(() => {
        const element = stage.current!, wheel = (event: WheelEvent) => {
            if (drag.current || (event.target as HTMLElement).closest('button,input,label')) return;
            event.preventDefault(); const rect = element.getBoundingClientRect(); zoom(Math.exp(-Math.max(-300, Math.min(300, event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1))) * .002), event.clientX - rect.left - rect.width / 2, event.clientY - rect.top - rect.height / 2);
        };
        element.addEventListener('wheel', wheel, { passive: false }); return () => element.removeEventListener('wheel', wheel);
    }, [fit]);
    const point = (event: PointerEvent) => { const rect = frame.current!.getBoundingClientRect(); return { x: Math.max(0, Math.min(width, Math.round((event.clientX - rect.left) / rect.width * width))), y: Math.max(0, Math.min(height, Math.round((event.clientY - rect.top) / rect.height * height))) }; };
    const start = (event: PointerEvent) => {
        if (disabled || !image || !frame.current || ![0, 1].includes(event.button) || (event.target as HTMLElement).closest('button,input,label')) return;
        const mode = event.button === 1 || !frame.current.contains(event.target as Node) ? 'pan' : tool;
        if (mode !== 'pan' && (map?.marks.length || 0) >= 128) return;
        event.preventDefault(); stage.current!.focus({ preventScroll: true }); stage.current!.setPointerCapture(event.pointerId);
        const p = point(event); drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, start: p, points: [p], camera: cameraRef.current, tool: mode };
    };
    const move = (event: PointerEvent) => {
        const d = drag.current; if (!d || d.id !== event.pointerId) return;
        if (d.tool === 'pan') { setCamera({ ...d.camera, x: d.camera.x + event.clientX - d.x, y: d.camera.y + event.clientY - d.y }); return; }
        const p = point(event);
        if (d.points.length < 256 && Math.hypot(p.x - d.points[d.points.length - 1].x, p.y - d.points[d.points.length - 1].y) >= 1) d.points.push(p);
        const mark: MapMark = d.tool === 'rect' ? { kind: 'rect', erase, x: Math.min(p.x, d.start.x), y: Math.min(p.y, d.start.y), width: Math.max(1, Math.abs(p.x - d.start.x)), height: Math.max(1, Math.abs(p.y - d.start.y)) } : { kind: 'brush', erase, size: brush, points: [...d.points] };
        temporaryRef.current = mark; setTemporary(mark);
    };
    const finish = (cancel = false) => {
        const d = drag.current; if (!d) return; drag.current = null;
        if (cancel && d.tool === 'pan') setCamera(d.camera);
        if (!cancel && !disabled && d.tool !== 'pan') {
            const mark = temporaryRef.current || (d.tool === 'brush' ? { kind: 'brush' as const, erase, size: brush, points: [d.start] } : null); if (mark) onMark(mark);
        }
        setTemporary(null); temporaryRef.current = null; if (stage.current?.hasPointerCapture(d.id)) stage.current.releasePointerCapture(d.id);
    };
    return <div className={`ms-stage im-bg-checker ms-tool-${tool}`} ref={stage} tabIndex={0} aria-label={tUi('地图与碰撞编辑画布')} onPointerDown={start} onPointerMove={move} onPointerUp={() => finish()} onPointerCancel={() => finish(true)} onLostPointerCapture={() => finish(true)} onKeyDown={event => {
        if (event.key === 'Escape') { finish(true); setTool('pan'); }
        if (!disabled && event.target === stage.current && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); onUndo(); }
    }}>
        {!map ? <button className="ms-empty" onClick={onUpload} disabled={disabled}><ImagePlus size={38} strokeWidth={1} /><strong>{tUi('从一张地图，慢慢拓展一个世界')}</strong><small>{tUi('导入已有地图，或描述环境生成第一张')}</small></button> : image ? <div className="ms-frame" ref={frame} style={{ width: width * scale, height: height * scale, transform: `translate(-50%, -50%) translate(${camera.x}px, ${camera.y}px)` }}><canvas ref={canvas} aria-label={tUi('地图缩略图与碰撞预览')} /></div> : <p className="ms-loading" role="status">{tUi(error || '正在读取地图缩略图…')}</p>}
        {map && <><div className="ms-stage-tools">{([['pan', '移动地图', Hand], ['rect', '矩形碰撞', SquareDashed], ['brush', '画笔碰撞', Brush]] as const).map(([id, label, Icon]) => <button key={id} aria-label={tUi(label)} title={tUi(label)} aria-pressed={tool === id} disabled={disabled} onClick={() => setTool(id)}><Icon size={15} /></button>)}<i /><button aria-label={tUi('缩小地图')} onClick={() => zoom(.8)}><Minus size={14} /></button><button aria-label={tUi('放大地图')} onClick={() => zoom(1.25)}><Plus size={14} /></button><button aria-label={tUi('适应地图')} onClick={() => setCamera({ x: 0, y: 0, zoom: 1 })}><Maximize size={15} /></button></div><div className="ms-stage-bottom"><label><input type="checkbox" checked={show} onChange={e => setShow(e.target.checked)} />{tUi('显示碰撞')}</label><label><input type="checkbox" disabled={disabled} checked={erase} onChange={e => setErase(e.target.checked)} />{tUi('擦除模式')}</label>{tool === 'brush' && <label>{tUi('画笔')}<input type="number" aria-label={tUi('碰撞画笔大小')} min={1} max={512} value={brush} onChange={e => setBrush(Math.max(1, Math.min(512, Number(e.target.value) || 1)))} /></label>}<span>{tUi('红色为不可通行 · 滚轮缩放')}</span></div></>}
    </div>;
}

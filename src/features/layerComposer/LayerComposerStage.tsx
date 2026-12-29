import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Brush, Hand, ImagePlus, Maximize, Minus, Move, Plus, SquareDashed } from 'lucide-react';
import { zoomDualAlphaPreview } from '../dualAlpha/DualAlphaPreview';
import { ensureLocalPreviewDisplayUrl } from '../../utils/historyLocalAssetResolve';
import { tUi } from '../../i18n/uiLanguage';
import { COMPOSER_SLOTS, composerFrame, composerGrid, composerLayout, composerMatrix, type ComposerDraft, type ComposerFrame, type ComposerMark, type ComposerPoint } from './layerComposer';
import { paintComposerFrame, type ComposerImages } from './layerComposerPaint';

type Tool = 'pan' | 'weapon' | 'effect' | 'rect' | 'brush';
type Camera = { x: number; y: number; zoom: number };
type Drag = { id: number; x: number; y: number; start: ComposerPoint; camera: Camera; edit: ComposerFrame; tool: Tool; points: ComposerPoint[] };
export default function LayerComposerStage({ draft, index, disabled, onChange, onPause, onUpload }: {
    draft: ComposerDraft; index: number; disabled: boolean; onChange: (edit: ComposerFrame) => void; onPause: () => void; onUpload: () => void;
}) {
    const stage = useRef<HTMLDivElement>(null), frame = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null);
    const [images, setImages] = useState<ComposerImages>({}), [error, setError] = useState(''), [tool, setTool] = useState<Tool>('pan'), [brushSize, setBrushSize] = useState(6), [guides, setGuides] = useState(true);
    const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, zoom: 1 }), cameraRef = useRef(camera); cameraRef.current = camera;
    const [size, setSize] = useState({ width: 600, height: 400 }), [temporary, setTemporary] = useState<ComposerFrame | null>(null), temporaryRef = useRef(temporary); temporaryRef.current = temporary;
    const drag = useRef<Drag | null>(null), layout = composerLayout(draft), box = layout.box, character = composerGrid(draft.inputs.character);
    const fit = Math.min((size.width - 48) / box.width, (size.height - 82) / box.height, 8), scale = Math.max(.001, fit) * camera.zoom;
    const thumbnailKey = COMPOSER_SLOTS.map(slot => { const m = draft.inputs[slot].media; return `${m?.assetId}|${m?.thumbnailUrl}`; }).join(';');
    useEffect(() => {
        let active = true; setImages({}); setError('');
        void Promise.all(COMPOSER_SLOTS.map(async slot => {
            const media = draft.inputs[slot].media; if (!media) return null;
            const url = (media.assetId ? await ensureLocalPreviewDisplayUrl(media.assetId, { maxDim: 512, allowVideoOriginal: false }).catch(() => null) : '') || media.thumbnailUrl;
            if (!url) throw new Error('素材缩略图不可用，请重新选择图片。');
            const image = new Image(); image.crossOrigin = 'anonymous';
            await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error('缩略图读取失败，请重新选择素材。')); image.src = url; });
            return [slot, image] as const;
        })).then(entries => { if (active) setImages(Object.fromEntries(entries.filter(entry => entry !== null))); }).catch(e => { if (active) setError(e.message); });
        return () => { active = false; };
    }, [thumbnailKey]);
    useEffect(() => { const element = stage.current!; const observer = new ResizeObserver(() => setSize({ width: element.clientWidth, height: element.clientHeight })); observer.observe(element); return () => observer.disconnect(); }, []);
    useEffect(() => { setCamera({ x: 0, y: 0, zoom: 1 }); }, [draft.inputs.character.media?.assetId, draft.inputs.character.columns, draft.inputs.character.rows]);
    useEffect(() => {
        const element = canvas.current; if (!element || !images.character || character.width < 1 || character.height < 1) return;
        const ratio = Math.min(1, 512 / Math.max(box.width, box.height)); element.width = Math.max(1, Math.ceil(box.width * ratio)); element.height = Math.max(1, Math.ceil(box.height * ratio));
        const context = element.getContext('2d')!; context.scale(ratio, ratio); context.translate(-box.x, -box.y);
        const live = temporary ? { ...draft, edits: { ...draft.edits, [index]: temporary } } : draft;
        paintComposerFrame(context, live, index, images, 'composite', (width, height) => Object.assign(document.createElement('canvas'), { width, height }), Math.min(1, 512 / Math.max(character.width, character.height)));
        if (guides && (tool === 'weapon' || tool === 'effect') && draft.inputs[tool].media) {
            const t = composerFrame(live, index)[tool], g = composerGrid(draft.inputs[tool]);
            context.save(); context.transform(...composerMatrix(t, g.width, g.height)); context.strokeStyle = '#dfb279'; context.lineWidth = 1.5 / scale / t.scale; context.strokeRect(0, 0, g.width, g.height); context.restore();
        }
        if (guides && (tool === 'rect' || tool === 'brush')) {
            context.strokeStyle = '#dfb279'; context.lineWidth = 1.5 / scale; context.strokeRect(0, 0, character.width, character.height);
            for (const mark of composerFrame(live, index).marks) if (mark.kind === 'rect') context.strokeRect(mark.x, mark.y, mark.width, mark.height);
        }
    }, [draft, index, images, temporary, guides, tool, scale]);
    const zoomAt = (factor: number, x = 0, y = 0) => setCamera(value => zoomDualAlphaPreview(value, { x, y }, factor, fit));
    useEffect(() => {
        const element = stage.current!;
        const wheel = (event: WheelEvent) => { if ((event.target as HTMLElement).closest('button,input') || drag.current) return; event.preventDefault(); const rect = element.getBoundingClientRect(); zoomAt(Math.exp(-Math.max(-300, Math.min(300, event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1))) * .002), event.clientX - rect.left - rect.width / 2, event.clientY - rect.top - rect.height / 2); };
        element.addEventListener('wheel', wheel, { passive: false }); return () => element.removeEventListener('wheel', wheel);
    }, [fit]);
    const point = (event: PointerEvent) => { const rect = frame.current!.getBoundingClientRect(); return { x: (event.clientX - rect.left) / rect.width * box.width + box.x, y: (event.clientY - rect.top) / rect.height * box.height + box.y }; };
    const start = (event: PointerEvent) => {
        if (disabled || !images.character || !frame.current || ![0, 1].includes(event.button) || (event.target as HTMLElement).closest('button,input,label')) return;
        const mode = event.button === 1 || !frame.current.contains(event.target as Node) ? 'pan' : tool;
        if ((mode === 'rect' || mode === 'brush') && composerFrame(draft, index).marks.length >= 64) return;
        onPause(); event.preventDefault(); stage.current!.focus({ preventScroll: true }); stage.current!.setPointerCapture(event.pointerId);
        const p = point(event); drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, start: p, points: [p], camera: cameraRef.current, edit: composerFrame(draft, index), tool: mode };
    };
    const move = (event: PointerEvent) => {
        const d = drag.current; if (!d || d.id !== event.pointerId) return;
        if (d.tool === 'pan') { setCamera({ ...d.camera, x: d.camera.x + event.clientX - d.x, y: d.camera.y + event.clientY - d.y }); return; }
        const p = point(event); let next: ComposerFrame;
        if (d.tool === 'weapon' || d.tool === 'effect') next = { ...d.edit, [d.tool]: { ...d.edit[d.tool], x: Math.round(d.edit[d.tool].x + p.x - d.start.x), y: Math.round(d.edit[d.tool].y + p.y - d.start.y) } };
        else {
            if (d.points.length < 512 && Math.hypot(p.x - d.points[d.points.length - 1].x, p.y - d.points[d.points.length - 1].y) >= .5) d.points.push(p);
            const mark: ComposerMark = d.tool === 'rect' ? { kind: 'rect', x: Math.min(p.x, d.start.x), y: Math.min(p.y, d.start.y), width: Math.max(1, Math.abs(p.x - d.start.x)), height: Math.max(1, Math.abs(p.y - d.start.y)) } : { kind: 'brush', size: brushSize, points: [...d.points] };
            next = { ...d.edit, marks: [...d.edit.marks.slice(0, 63), mark] };
        }
        temporaryRef.current = next; setTemporary(next);
    };
    const finish = (cancel = false) => {
        const d = drag.current; if (!d) return; drag.current = null;
        if (cancel && d.tool === 'pan') setCamera(d.camera);
        if (!cancel && !disabled && d.tool !== 'pan') {
            const next = temporaryRef.current || (d.tool === 'brush' ? { ...d.edit, marks: [...d.edit.marks.slice(0, 63), { kind: 'brush' as const, size: brushSize, points: [d.start] }] } : null);
            if (next) onChange(next);
        }
        setTemporary(null); temporaryRef.current = null;
        if (stage.current?.hasPointerCapture(d.id)) stage.current.releasePointerCapture(d.id);
    };
    return <div className={`lc-stage im-bg-checker lc-tool-${tool}`} ref={stage} tabIndex={0} aria-label={tUi('图层合成编辑画布')} onPointerDown={start} onPointerMove={move} onPointerUp={() => finish()} onPointerCancel={() => finish(true)} onLostPointerCapture={() => finish(true)} onKeyDown={event => {
        if (event.key === 'Escape') { finish(true); setTool('pan'); }
        if (event.target !== stage.current || disabled) return;
        const edit = composerFrame(draft, index);
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); onChange({ ...edit, marks: edit.marks.slice(0, -1) }); }
        if ((tool === 'weapon' || tool === 'effect') && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) { event.preventDefault(); onPause(); const n = event.shiftKey ? 10 : 1; onChange({ ...edit, [tool]: { ...edit[tool], x: edit[tool].x + (event.key === 'ArrowLeft' ? -n : event.key === 'ArrowRight' ? n : 0), y: edit[tool].y + (event.key === 'ArrowUp' ? -n : event.key === 'ArrowDown' ? n : 0) } }); }
    }}>
        {!draft.inputs.character.media ? <button className="lc-empty" onClick={onUpload} disabled={disabled}><ImagePlus size={36} strokeWidth={1} /><strong>{tUi('先放入角色，再为动作添上武器和特效')}</strong><small>{tUi('支持透明序列图与单帧素材')}</small></button> : images.character ? <div className="lc-frame" ref={frame} style={{ width: box.width * scale, height: box.height * scale, transform: `translate(-50%, -50%) translate(${camera.x}px, ${camera.y}px)` }}><canvas ref={canvas} aria-label={tUi('当前帧缩略图')} /></div> : <p className="lc-loading" role="status">{tUi(error || '正在读取素材缩略图…')}</p>}
        <div className="lc-stage-tools">{([['pan', '移动画面', Hand], ['weapon', '移动武器', Move], ['effect', '移动特效', Move], ['rect', '矩形遮挡', SquareDashed], ['brush', '画笔遮挡', Brush]] as const).map(([id, label, Icon]) => <button key={id} aria-label={tUi(label)} title={tUi(label)} aria-pressed={tool === id} disabled={disabled || id !== 'pan' && !draft.inputs[id === 'weapon' || id === 'effect' ? id : 'character'].media} onClick={() => { onPause(); setTool(id); }}><Icon size={15} /></button>)}<i /><button aria-label={tUi('缩小画面')} onClick={() => zoomAt(.8)}><Minus size={14} /></button><button aria-label={tUi('放大画面')} onClick={() => zoomAt(1.25)}><Plus size={14} /></button><button aria-label={tUi('适应画布')} onClick={() => setCamera({ x: 0, y: 0, zoom: 1 })}><Maximize size={15} /></button></div>
        <div className="lc-stage-bottom"><label><input type="checkbox" checked={guides} onChange={e => setGuides(e.target.checked)} />{tUi('定位框')}</label>{tool === 'brush' && <label>{tUi('笔刷')}<input aria-label={tUi('遮挡画笔大小')} type="number" min={1} max={256} value={brushSize} onChange={e => setBrushSize(Math.max(1, Math.min(256, Number(e.target.value) || 1)))} /></label>}<span>{tUi('滚轮缩放 · 拖动编辑 · 方向键微调')}</span></div>
    </div>;
}

import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Hand, Maximize2, Minus, MousePointer2, Plus, RotateCcw } from 'lucide-react';
import { SettingsSlimRange } from '../../components/settings/SettingsSlimRange';
import { tUi } from '../../i18n/uiLanguage';
import type { PatternGenerator, PatternState, PatternSurface } from './engine';
import { patternAction, patternEnvironment, patternSize, renderPattern } from './patternRuntime';
import { brushDiameter } from './engine/brush';

export default function PatternPreview({ generator, state, revision, disabled, onEdit, onError }: {
    generator: PatternGenerator; state: PatternState; revision: number; disabled: boolean; onEdit: () => void; onError: (message: string) => void;
}) {
    const stage = useRef<HTMLDivElement>(null);
    const canvas = useRef<HTMLCanvasElement>(null);
    const artboard = useRef<HTMLDivElement>(null);
    const brushCursor = useRef<HTMLDivElement>(null);
    const pointer = useRef<{ x: number; y: number } | null>(null);
    const surface = useRef<PatternSurface | null>(null);
    const camera = useRef(state.__view || { x: 0, y: 0, zoom: 1 });
    const drag = useRef<{ pointerId: number; pan: boolean; x: number; y: number; ox: number; oy: number } | null>(null);
    const [zoom, setZoom] = useState(camera.current.zoom);
    const [pan, setPan] = useState(state.__pan ?? !generator.onClick);
    const space = useRef(false);
    const { width, height } = patternSize(generator, state);
    const hasBrush = generator.meta.id === 'halftone-dots' || generator.meta.id === 'dot-matrix';
    const mode = state.__mode || generator.defaultMode || 'select';
    const brushing = hasBrush && !pan && (mode === 'erase' || mode === 'paint');
    const diameter = brushDiameter(state);
    const hasErased = state.__hidden instanceof Set ? state.__hidden.size > 0 : state.__hidden instanceof Map && [...state.__hidden.values()].some((set: Set<string>) => set.size > 0);
    const transform = () => {
        const scale = Math.max(.001, Math.min((stage.current?.clientWidth || 1) / width, (stage.current?.clientHeight || 1) / height) * .88) * camera.current.zoom;
        return { scale, x: ((stage.current?.clientWidth || 1) - width * scale) / 2 + camera.current.x, y: ((stage.current?.clientHeight || 1) - height * scale) / 2 + camera.current.y };
    };
    const updateBrushCursor = () => {
        const cursor = brushCursor.current, p = pointer.current, view = transform();
        if (!cursor) return;
        const visible = brushing && !disabled && !space.current && !drag.current?.pan && p && p.x >= view.x && p.y >= view.y && p.x <= view.x + width * view.scale && p.y <= view.y + height * view.scale;
        cursor.hidden = !visible;
        if (visible && p) Object.assign(cursor.style, { width: `${diameter * view.scale}px`, height: `${diameter * view.scale}px`, left: `${p.x}px`, top: `${p.y}px` });
    };
    const draw = () => {
        const element = stage.current, output = canvas.current, board = artboard.current;
        if (!element || !output || !board || !surface.current) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = Math.max(1, Math.round(element.clientWidth * dpr)), h = Math.max(1, Math.round(element.clientHeight * dpr));
        if (output.width !== w) output.width = w;
        if (output.height !== h) output.height = h;
        const context = output.getContext('2d');
        if (!context) return;
        const view = transform();
        updateBrushCursor();
        Object.assign(board.style, { width: `${width * view.scale}px`, height: `${height * view.scale}px`, transform: `translate(${view.x}px, ${view.y}px)` });
        context.setTransform(1, 0, 0, 1, 0, 0);
        context.clearRect(0, 0, w, h);
        context.save();
        context.beginPath();
        context.rect(view.x * dpr, view.y * dpr, width * view.scale * dpr, height * view.scale * dpr);
        context.clip();
        try { surface.current.renderTo(context, { matrix: [view.scale * dpr, 0, 0, view.scale * dpr, view.x * dpr, view.y * dpr] }); }
        finally { context.restore(); }
    };
    const drawRef = useRef(draw);
    drawRef.current = draw;
    const saveView = () => { state.__view = { ...camera.current }; onEdit(); };
    const reset = () => { camera.current = { x: 0, y: 0, zoom: 1 }; setZoom(1); drawRef.current(); saveView(); };
    const changeZoom = (factor: number, x = (stage.current?.clientWidth || 0) / 2, y = (stage.current?.clientHeight || 0) / 2) => {
        const current = camera.current;
        const next = Math.min(10, Math.max(.1, current.zoom * factor));
        const ratio = next / current.zoom;
        const cx = (stage.current?.clientWidth || 0) / 2, cy = (stage.current?.clientHeight || 0) / 2;
        camera.current = { zoom: next, x: x - cx - (x - cx - current.x) * ratio, y: y - cy - (y - cy - current.y) * ratio };
        setZoom(next); drawRef.current(); saveView();
    };
    useEffect(() => { camera.current = state.__view || { x: 0, y: 0, zoom: 1 }; setZoom(camera.current.zoom); setPan(state.__pan ?? !generator.onClick); }, [state, generator, width, height]);
    useEffect(() => { updateBrushCursor(); });
    useEffect(() => {
        const frame = requestAnimationFrame(() => {
            try { surface.current = renderPattern(generator, state); drawRef.current(); }
            catch (error) { surface.current = null; onError(error instanceof Error ? error.message : '图案预览失败'); }
        });
        return () => cancelAnimationFrame(frame);
    }, [generator, state, revision, onError]);
    useEffect(() => {
        const element = stage.current;
        if (!element) return;
        const observer = new ResizeObserver(() => drawRef.current());
        observer.observe(element);
        const wheel = (event: WheelEvent) => {
            event.preventDefault(); event.stopPropagation();
            const bounds = element.getBoundingClientRect();
            changeZoom(Math.exp(-event.deltaY * .0015), event.clientX - bounds.left, event.clientY - bounds.top);
        };
        element.addEventListener('wheel', wheel, { passive: false });
        return () => { observer.disconnect(); element.removeEventListener('wheel', wheel); generator.onDragEnd?.(state); };
    }, [generator, state, width, height]);
    const point = (event: PointerEvent) => {
        const bounds = stage.current!.getBoundingClientRect(), view = transform();
        return { x: (event.clientX - bounds.left - view.x) / view.scale, y: (event.clientY - bounds.top - view.y) / view.scale };
    };
    const edit = (event: PointerEvent, moving: boolean) => {
        const position = point(event);
        if (position.x < 0 || position.y < 0 || position.x > width || position.y > height) { generator.onDragEnd?.(state); return; }
        const environment = patternEnvironment(generator, state);
        const handler = moving || environment.mode === 'erase' || environment.mode === 'paint' ? generator.onDrag : generator.onClick;
        if (handler?.call(generator, state, environment, position)) onEdit();
    };
    const stopGesture = () => {
        const active = drag.current;
        if (active?.pan) saveView();
        drag.current = null; generator.onDragEnd?.(state);
        if (active && stage.current?.hasPointerCapture(active.pointerId)) stage.current.releasePointerCapture(active.pointerId);
        updateBrushCursor();
    };
    const end = (event: PointerEvent<HTMLDivElement>) => { if (drag.current?.pointerId === event.pointerId) stopGesture(); };
    const modes: [string, string][] = generator.modes || (generator.meta.id === 'halftone-dots' ? [['select', '点选 / 恢复'], ['erase', '涂抹擦除']] : generator.meta.id === 'dot-matrix' ? [['select', '点选切换'], ['paint', '涂抹恢复'], ['erase', '涂抹擦除']] : []);
    return <div className="pt-preview">
        <div ref={stage} className={`pt-stage${pan ? ' is-pan' : ''}`} tabIndex={0} aria-label={tUi('{0}预览，可滚轮缩放', generator.meta.label)}
            onKeyDown={e => {
                if (e.target !== e.currentTarget) return;
                if (e.key === ' ') { e.preventDefault(); space.current = true; updateBrushCursor(); }
                if (e.key === '0') { e.preventDefault(); reset(); }
                if (e.key === '+' || e.key === '=') { e.preventDefault(); changeZoom(1.25); }
                if (e.key === '-') { e.preventDefault(); changeZoom(.8); }
                if (e.key === 'Escape') { space.current = false; stopGesture(); }
            }} onKeyUp={e => { if (e.key === ' ') { space.current = false; updateBrushCursor(); } }} onBlur={() => { space.current = false; pointer.current = null; stopGesture(); }}
            onPointerDown={e => {
                if (disabled || (e.button !== 0 && e.button !== 1)) return;
                e.preventDefault(); e.currentTarget.focus(); e.currentTarget.setPointerCapture(e.pointerId);
                const isPan = pan || e.button === 1 || space.current;
                drag.current = { pointerId: e.pointerId, pan: isPan, x: e.clientX, y: e.clientY, ox: camera.current.x, oy: camera.current.y };
                updateBrushCursor();
                if (!isPan) {
                    generator.onDragEnd?.(state);
                    edit(e, false);
                    if (generator.meta.id === 'hud-lines') generator.onDrag?.(state, patternEnvironment(generator, state), point(e));
                }
            }} onPointerMove={e => {
                const bounds = e.currentTarget.getBoundingClientRect();
                pointer.current = { x: e.clientX - bounds.left, y: e.clientY - bounds.top }; updateBrushCursor();
                const start = drag.current;
                if (!start || start.pointerId !== e.pointerId || disabled) return;
                if (start.pan) { camera.current.x = start.ox + e.clientX - start.x; camera.current.y = start.oy + e.clientY - start.y; drawRef.current(); }
                else if (brushing || Math.hypot(e.clientX - start.x, e.clientY - start.y) > 3) edit(e, true);
            }} onPointerLeave={() => { pointer.current = null; updateBrushCursor(); }} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}>
            <div ref={artboard} className="pt-artboard" aria-hidden /><canvas ref={canvas} aria-label={tUi('{0}图案', generator.meta.label)} />
            <div ref={brushCursor} className="pt-brush-cursor" aria-hidden hidden />
        </div>
        <div className="pt-viewbar">
            {generator.onClick && <div className="pt-segment"><button type="button" aria-label={tUi('编辑图案')} aria-pressed={!pan} onClick={() => { setPan(false); state.__pan = false; onEdit(); }}><MousePointer2 size={14} /></button><button type="button" aria-label={tUi('平移视图')} aria-pressed={pan} onClick={() => { setPan(true); state.__pan = true; onEdit(); }}><Hand size={14} /></button></div>}
            {!pan && modes.length > 0 && <div className="pt-segment pt-modes">{modes.map(([value, label]) => <button type="button" key={value} disabled={disabled} aria-pressed={mode === value} onClick={() => { generator.onDragEnd?.(state); state.__mode = value; if ('drawMode' in state) state.drawMode = value === 'erase' ? 'erase' : 'click'; onEdit(); }}>{tUi(label)}</button>)}</div>}
            {brushing && <fieldset className="pt-segment pt-brush-size" disabled={disabled} title={tUi('刷头直径按图案像素计算，以点的中心判断范围')}><span>{tUi('刷头大小')}</span><SettingsSlimRange min={4} max={400} step={1} value={diameter} ariaLabel={tUi('刷头大小')} onChange={value => { generator.onDragEnd?.(state); state.__brushSize = value; onEdit(); }} /><input type="number" aria-label={tUi('刷头大小数值')} min={4} max={400} value={diameter} onChange={e => { if (!e.target.value) return; const value = Number(e.target.value); if (Number.isFinite(value)) { generator.onDragEnd?.(state); state.__brushSize = Math.min(400, Math.max(4, value)); onEdit(); } }} /><span>px</span></fieldset>}
            {hasBrush && <div className="pt-segment"><button type="button" disabled={disabled || !hasErased} title={tUi('一键恢复所有擦除的点，保留当前参数')} onClick={() => { patternAction(generator, state, 'restoreErased'); onEdit(); }}><RotateCcw size={13} />{tUi('恢复擦除')}</button></div>}
            <div className="pt-segment"><button type="button" disabled={disabled} aria-pressed={!!state.__transparent} onClick={() => { state.__transparent = !state.__transparent; onEdit(); }}>{tUi('透明底')}</button></div>
            <div className="pt-segment"><button type="button" aria-label={tUi('缩小预览')} onClick={() => changeZoom(.8)}><Minus size={14} /></button><output>{Math.round(zoom * 100)}%</output><button type="button" aria-label={tUi('放大预览')} onClick={() => changeZoom(1.25)}><Plus size={14} /></button><button type="button" aria-label={tUi('适应画面')} title={tUi('适应画面 · 0')} onClick={reset}><Maximize2 size={14} /></button></div>
        </div>
        <p className="pt-preview-hint">{tUi(brushing ? '圆圈表示刷头直径 · 滚轮缩放 · 空格 / 中键拖动平移' : '滚轮缩放 · 空格 / 中键拖动平移')}</p>
    </div>;
}

import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Crosshair, Hand, ImagePlus, Maximize, Minus, Plus, SquareDashed } from 'lucide-react';
import { tUi } from '../../i18n/uiLanguage';
import { clamp, normalizeLocalBox, type LocalBox, type LocalMark, type LocalMedia } from './localEdit';
import { localMediaUrl } from './localEditRuntime';

export function useLocalMediaUrl(media?: LocalMedia) {
    const [url, setUrl] = useState(''), [error, setError] = useState('');
    useEffect(() => {
        let active = true; setUrl(''); setError('');
        if (media) void localMediaUrl(media).then(value => { if (active) setUrl(value); }).catch(e => { if (active) setError(e.message); });
        return () => { active = false; };
    }, [media?.url, media?.assetId]);
    return { url, error };
}

type Camera = { x: number; y: number; zoom: number };
type Drag = { pointer: number; x: number; y: number; camera: Camera; point: LocalMark['point']; kind: 'pan' | 'point' | 'box'; id?: string };
export function LocalEditStage({ media, marks, selected, disabled, canAdd, generation, onSelect, onAdd, onChange, onDelete, onImport, onUpload, onUndo, onRedo }: {
    media?: LocalMedia; marks: LocalMark[]; selected: string; disabled: boolean; canAdd: boolean;
    generation?: { label: string; progress: number };
    onSelect: (id: string) => void; onAdd: (point: LocalMark['point']) => void; onChange: (id: string, patch: Partial<LocalMark>) => void;
    onDelete: () => void; onImport: (file: File) => void; onUpload: () => void; onUndo: () => void; onRedo: () => void;
}) {
    const { url, error } = useLocalMediaUrl(media), stage = useRef<HTMLDivElement>(null), frame = useRef<HTMLDivElement>(null);
    const [size, setSize] = useState({ w: 1, h: 1 }), [natural, setNatural] = useState({ w: 1, h: 1 });
    const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, zoom: 1 }), [tool, setTool] = useState<'point' | 'pan' | 'box'>('point');
    const [draft, setDraft] = useState<{ point?: LocalMark['point']; box?: LocalBox } | null>(null);
    const draftRef = useRef(draft); draftRef.current = draft;
    const drag = useRef<Drag | null>(null), cameraRef = useRef(camera); cameraRef.current = camera;
    const fit = Math.min(1, Math.max(1, size.w - 96) / natural.w, Math.max(1, size.h - 130) / natural.h), scale = fit * camera.zoom;
    useEffect(() => { const el = stage.current!; const observer = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight })); observer.observe(el); return () => observer.disconnect(); }, []);
    useEffect(() => { setCamera({ x: 0, y: 0, zoom: 1 }); setDraft(null); drag.current = null; }, [url]);
    const zoomAt = (factor: number, x = 0, y = 0) => setCamera(c => { const zoom = clamp(c.zoom * factor, .1, 16), ratio = zoom / c.zoom; return { zoom, x: x - (x - c.x) * ratio, y: y - (y - c.y) * ratio }; });
    useEffect(() => {
        const el = stage.current!;
        const wheel = (e: WheelEvent) => {
            if (!frame.current || drag.current || (e.target as HTMLElement).closest('button')) return;
            e.preventDefault(); const rect = el.getBoundingClientRect();
            zoomAt(Math.exp(-clamp(e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? rect.height : 1), -300, 300) * .002), e.clientX - rect.left - rect.width / 2, e.clientY - rect.top - rect.height / 2);
        };
        el.addEventListener('wheel', wheel, { passive: false }); return () => el.removeEventListener('wheel', wheel);
    }, []);
    const point = (e: PointerEvent) => { const r = frame.current!.getBoundingClientRect(); return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) }; };
    const start = (e: PointerEvent) => {
        if (!frame.current || drag.current || ![0, 1, 2].includes(e.button) || (e.target as HTMLElement).closest('.le-stage-tools')) return;
        const target = (e.target as HTMLElement).closest<HTMLElement>('[data-mark-id]'), inside = frame.current.contains(e.target as Node);
        const kind = e.button !== 0 || tool === 'pan' || !inside || !canAdd ? 'pan' : tool;
        if (disabled && kind !== 'pan') return;
        if (kind === 'box' && !selected) return;
        e.preventDefault(); stage.current!.focus({ preventScroll: true }); stage.current!.setPointerCapture(e.pointerId);
        if (target) onSelect(target.dataset.markId!);
        drag.current = { pointer: e.pointerId, x: e.clientX, y: e.clientY, camera: cameraRef.current, point: point(e), kind, id: kind === 'box' ? selected : target?.dataset.markId };
    };
    const move = (e: PointerEvent) => {
        const d = drag.current; if (!d || d.pointer !== e.pointerId) return;
        if (d.kind === 'pan') { setCamera({ ...d.camera, x: d.camera.x + e.clientX - d.x, y: d.camera.y + e.clientY - d.y }); return; }
        const p = point(e);
        const next = d.kind === 'box' ? { box: { x: Math.min(d.point.x, p.x), y: Math.min(d.point.y, p.y), width: Math.abs(p.x - d.point.x), height: Math.abs(p.y - d.point.y) } } : { point: p };
        draftRef.current = next; setDraft(next);
    };
    const finish = (cancel = false, e?: PointerEvent) => {
        const d = drag.current; if (!d || (e && e.pointerId !== d.pointer)) return;
        if (cancel && d.kind === 'pan') setCamera(d.camera);
        if (!cancel && !disabled && d.kind !== 'pan') {
            const p = draftRef.current?.point || d.point;
            if (d.kind === 'box') { const box = normalizeLocalBox(draftRef.current?.box); if (box) onChange(d.id!, { box }); }
            else if (d.id) {
                if (e && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 3) onChange(d.id, { point: p, box: undefined, name: '', description: '', candidates: [], candidateId: '', status: 'pending' });
            } else if (canAdd && (!e || Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5)) onAdd(p);
        }
        drag.current = null; draftRef.current = null; setDraft(null);
        if (stage.current?.hasPointerCapture(d.pointer)) stage.current.releasePointerCapture(d.pointer);
    };
    return <div className={`le-stage le-stage--${tool}${generation ? ' is-generating' : ''}`} ref={stage} tabIndex={0} aria-label={tUi('局部修改画布')} aria-busy={!!generation}
        onPointerDown={start} onPointerMove={move} onPointerUp={e => finish(false, e)} onPointerCancel={() => finish(true)} onLostPointerCapture={() => finish(true)} onContextMenu={e => e.preventDefault()}
        onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = disabled ? 'none' : 'copy'; }} onDrop={e => { e.preventDefault(); if (!disabled && e.dataTransfer.files[0]) onImport(e.dataTransfer.files[0]); }}
        onKeyDown={e => {
            if (e.key === 'Escape') { finish(true); setTool('pan'); }
            if (e.target !== stage.current || disabled || !canAdd) return;
            if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); onDelete(); }
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? onRedo() : onUndo(); }
        }}>
        {error && <p role="alert" className="le-stage-error">{tUi(error)}</p>}
        {!media ? <button className="le-empty" onClick={onUpload} disabled={disabled}><span><ImagePlus size={32} strokeWidth={1.3} /></span><strong>{tUi('只改你想改的地方')}</strong><p>{tUi('拖入图片，或点击上传')}</p><small>{tUi('标记目标 · 编辑材质 · 局部替换')}</small></button> : url && <>
            <div className="le-image-frame" ref={frame} style={{ width: natural.w * scale, height: natural.h * scale, transform: `translate(-50%, -50%) translate(${camera.x}px, ${camera.y}px)` }}>
                <img src={url} alt={tUi('局部修改图片')} draggable={false} onLoad={e => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />
                {marks.map(mark => {
                    const active = selected === mark.id, b = active && drag.current?.kind === 'box' && draft?.box ? draft.box : mark.box;
                    const p = drag.current?.id === mark.id && draft?.point ? draft.point : mark.point;
                    return <div key={mark.id}>
                        {active && b && <span className="le-target-box" style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.width * 100}%`, height: `${b.height * 100}%` }} />}
                        <button className={`le-mark ${active ? 'is-selected' : ''}`} data-mark-id={mark.id} aria-label={`${tUi('标记')} ${mark.id} ${mark.name}`} aria-pressed={active} disabled={disabled}
                            style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }} onClick={() => onSelect(mark.id)}>{mark.id}</button>
                    </div>;
                })}
                {generation && <div className="le-generation-effect" aria-hidden="true"><div className="le-scan-sweep" />{marks.filter(mark => mark.mode).map(mark => <span key={mark.id} className={`le-processing-region${mark.box ? '' : ' is-point'}`} style={mark.box ? {
                    left: `${mark.box.x * 100}%`, top: `${mark.box.y * 100}%`, width: `${mark.box.width * 100}%`, height: `${mark.box.height * 100}%`,
                } : { left: `${mark.point.x * 100}%`, top: `${mark.point.y * 100}%` }} />)}</div>}
            </div>
            {generation && <div className="le-generation-status" role="status"><span className="le-generation-orbit" aria-hidden="true" /><span><strong>{tUi(generation.label)}</strong><small>{tUi('正在融合选中区域的细节')}</small></span>{generation.progress > 0 && <output>{generation.progress}%</output>}</div>}
            <div className="le-stage-hint">{tUi('点击标记 · 拖动标记重新定位 · 滚轮缩放 · 空白处拖动画面')}</div>
            <div className="le-stage-tools">
                <button aria-label={tUi('标记目标')} title={tUi('标记目标')} aria-pressed={tool === 'point'} disabled={disabled || !canAdd} onClick={() => setTool('point')}><Crosshair size={16} /></button>
                <button aria-label={tUi('移动画面')} title={tUi('移动画面')} aria-pressed={tool === 'pan'} onClick={() => setTool('pan')}><Hand size={16} /></button>
                <button aria-label={tUi('重画目标范围')} title={tUi('重画目标范围')} aria-pressed={tool === 'box'} disabled={disabled || !selected || !marks.length} onClick={() => setTool('box')}><SquareDashed size={16} /></button>
                <i /><button aria-label={tUi('缩小')} onClick={() => zoomAt(1 / 1.25)}><Minus size={15} /></button>
                <button className="le-zoom" aria-label={tUi('原始大小 100%')} onClick={() => setCamera({ x: 0, y: 0, zoom: 1 / fit })}>{Math.round(scale * 100)}%</button>
                <button aria-label={tUi('放大')} onClick={() => zoomAt(1.25)}><Plus size={15} /></button>
                <button aria-label={tUi('适应窗口')} title={tUi('适应窗口')} onClick={() => setCamera({ x: 0, y: 0, zoom: 1 })}><Maximize size={16} /></button>
            </div>
        </>}
    </div>;
}

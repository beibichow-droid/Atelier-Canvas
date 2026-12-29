import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { putSpineKey, spineKeyAt, type SpineKey, type SpineProject, type SpineSourceBone } from './spineLab';
import { createSpineSourceRenderer } from './spineSourceRuntime';
import { spineSourceDragKey } from './spineSourcePose';

export default function SpineSourceStage({ project, clipId, time, animate, selected, bones, zoom, disabled, onBones, onSelect, onStart, onChange, onFinish }: {
    project: SpineProject; clipId: string; time: number; animate: boolean; selected: string; bones: boolean; zoom: number; disabled: boolean;
    onBones: (bones: SpineSourceBone[]) => void; onSelect: (id: string) => void; onStart: () => void; onChange: (project: SpineProject) => void; onFinish: (cancelled: boolean) => void;
}) {
    const canvas = useRef<HTMLCanvasElement>(null), renderer = useRef<Awaited<ReturnType<typeof createSpineSourceRenderer>>>();
    const source = project.source!, clip = project.clips.find(c => c.id === clipId);
    const state = useRef({ clip, time, animate, bones, zoom, onBones }); state.current = { clip, time, animate, bones, zoom, onBones };
    const drag = useRef<{ pointer: number; id: string; start: { x: number; y: number }; matrix: { a: number; b: number; c: number; d: number }; key: SpineKey; project: SpineProject; clipId: string }>();
    const [error, setError] = useState(''), [ready, setReady] = useState(false);
    const [handles, setHandles] = useState<{ id: string; x: number; y: number }[]>([]), [viewport, setViewport] = useState({ width: 1, height: 1 });
    const draw = () => { const s = state.current, r = renderer.current; if (!r) return; r.draw(s.animate ? s.clip?.name : undefined, s.time, s.bones, s.zoom, s.animate ? s.clip?.tracks : undefined); setHandles(s.bones ? r.handles() : []); };
    useEffect(() => {
        const controller = new AbortController(), node = canvas.current!; let current: typeof renderer.current;
        setError(''); setReady(false);
        const resize = () => { const box = node.getBoundingClientRect(), ratio = Math.min(2, window.devicePixelRatio || 1); node.width = Math.max(1, Math.round(box.width * ratio)); node.height = Math.max(1, Math.round(box.height * ratio)); setViewport({ width: box.width || 1, height: box.height || 1 }); draw(); };
        const observer = new ResizeObserver(resize); observer.observe(node); resize();
        void createSpineSourceRenderer(node, source, controller.signal).then(value => {
            if (controller.signal.aborted) { value.dispose(); return; } current = value; renderer.current = value; state.current.onBones(value.bones); draw(); setReady(true);
        }).catch(error => { if (!controller.signal.aborted) setError(error instanceof Error ? error.message : String(error)); });
        return () => { controller.abort(); observer.disconnect(); renderer.current = undefined; current?.dispose(); };
    }, [source]);
    useEffect(draw, [clip, time, animate, bones, zoom, ready]);
    const start = (event: PointerEvent, boneId?: string) => {
        const r = renderer.current; if (disabled || !animate || !clip || !r || event.button !== 0) return;
        const id = boneId || r.hit(event.clientX, event.clientY); if (!id) return;
        event.preventDefault(); event.stopPropagation(); onSelect(id); onStart(); canvas.current!.focus(); canvas.current!.setPointerCapture(event.pointerId);
        drag.current = { pointer: event.pointerId, id, start: r.worldPoint(event.clientX, event.clientY), matrix: r.parentMatrix(id), key: spineKeyAt(clip.tracks[id], time), project, clipId: clip.id };
    };
    const move = (event: PointerEvent) => {
        const d = drag.current, r = renderer.current; if (!d || !r || d.pointer !== event.pointerId) return;
        const p = r.worldPoint(event.clientX, event.clientY), key = spineSourceDragKey(d.key, d.matrix, p.x - d.start.x, p.y - d.start.y);
        onChange(putSpineKey(d.project, d.clipId, d.id, key));
    };
    const finish = (cancelled: boolean) => {
        const d = drag.current; if (!d) return; drag.current = undefined;
        if (canvas.current?.hasPointerCapture(d.pointer)) canvas.current.releasePointerCapture(d.pointer); onFinish(cancelled);
    };
    return <div className="sl-stage sl-source-stage" onPointerDown={start} onPointerMove={move} onPointerUp={event => { if (drag.current?.pointer === event.pointerId) finish(false); }} onPointerCancel={event => { if (drag.current?.pointer === event.pointerId) finish(true); }} onLostPointerCapture={event => { if (drag.current?.pointer === event.pointerId) finish(true); }} onKeyDown={event => { if (event.key === 'Escape' && drag.current) { event.preventDefault(); event.stopPropagation(); finish(true); } }}>
        <canvas ref={canvas} tabIndex={0} aria-label="Spine 原始动画预览" data-ready={ready} onBlur={() => finish(true)} style={{ cursor: disabled || !animate ? 'default' : 'move' }} />
        <svg aria-label="导入骨骼控制点" viewBox={`0 0 ${viewport.width} ${viewport.height}`} style={{ pointerEvents: 'none' }}>{[...handles].sort((a, b) => Number(a.id === selected) - Number(b.id === selected)).map(h => <circle key={h.id} data-spine-source-joint={h.id} cx={h.x} cy={h.y} r={h.id === selected ? 6 : 3.5} fill={h.id === selected ? '#e7cd91' : '#91b8ac'} stroke="#20272a" strokeWidth="1.5" style={{ pointerEvents: disabled || !animate ? 'none' : 'all', cursor: 'move' }} onPointerDown={event => start(event, h.id)} />)}</svg>
        {(!ready || error) && <p className="sl-source-status" role="status">{error || '正在载入 Spine 动画…'}</p>}
    </div>;
}

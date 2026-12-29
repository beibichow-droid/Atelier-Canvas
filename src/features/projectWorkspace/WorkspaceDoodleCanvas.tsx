import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { doodleStrokeWidth, isMeaningfulDoodle, renderDoodle, type DoodleElement, type DoodlePoint, type DoodleTool } from './workspaceDoodle';
import type { DoodleStyle } from './WorkspaceDoodleToolbar';

type View = { zoom: number; x: number; y: number };

/**
 * 涂鸦画布：底层是原图，上面一层 canvas 画标注。所有坐标换算成原图像素保存，
 * 缩放、平移只改变显示，不改变标注本身。空格或抓手工具拖动画面，滚轮缩放。
 */
export function WorkspaceDoodleCanvas({ image, elements, tool, style, view, onView, onAdd }: {
    image: HTMLImageElement;
    elements: readonly DoodleElement[];
    tool: DoodleTool;
    style: DoodleStyle;
    view: View;
    onView: (update: (current: View) => View) => void;
    onAdd: (element: DoodleElement) => void;
}) {
    useUiLanguage();
    const host = useRef<HTMLDivElement>(null);
    const canvas = useRef<HTMLCanvasElement>(null);
    const [draft, setDraft] = useState<DoodleElement | null>(null);
    const [text, setText] = useState<{ at: DoodlePoint; value: string } | null>(null);
    const [spaceDown, setSpaceDown] = useState(false);
    const pan = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);
    const width = image.naturalWidth, height = image.naturalHeight;
    const stroke = doodleStrokeWidth(style.size, width, height);
    const panning = tool === 'pan' || spaceDown;

    // 标注层用原图分辨率绘制，再由 CSS 缩放到显示尺寸，导出与所见一致。
    useLayoutEffect(() => {
        const el = canvas.current;
        const ctx = el?.getContext('2d');
        if (!el || !ctx) return;
        if (el.width !== width) el.width = width;
        if (el.height !== height) el.height = height;
        ctx.clearRect(0, 0, width, height);
        renderDoodle(ctx, draft ? [...elements, draft] : elements);
    }, [elements, draft, width, height]);

    useEffect(() => {
        const down = (event: KeyboardEvent) => { if (event.code === 'Space' && !(event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement)) { event.preventDefault(); setSpaceDown(true); } };
        const up = (event: KeyboardEvent) => { if (event.code === 'Space') setSpaceDown(false); };
        window.addEventListener('keydown', down);
        window.addEventListener('keyup', up);
        return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
    }, []);

    useEffect(() => {
        const el = host.current;
        if (!el) return;
        const wheel = (event: WheelEvent) => {
            event.preventDefault();
            const rect = el.getBoundingClientRect();
            const px = event.clientX - rect.left - rect.width / 2, py = event.clientY - rect.top - rect.height / 2;
            onView(current => {
                const zoom = Math.min(4, Math.max(0.1, current.zoom * Math.exp(-event.deltaY * 0.0015)));
                const ratio = zoom / current.zoom;
                return { zoom, x: px - (px - current.x) * ratio, y: py - (py - current.y) * ratio };
            });
        };
        el.addEventListener('wheel', wheel, { passive: false });
        return () => el.removeEventListener('wheel', wheel);
    }, [onView]);

    const toImage = (clientX: number, clientY: number): DoodlePoint => {
        const rect = canvas.current!.getBoundingClientRect();
        return {
            x: Math.min(width, Math.max(0, ((clientX - rect.left) / rect.width) * width)),
            y: Math.min(height, Math.max(0, ((clientY - rect.top) / rect.height) * height)),
        };
    };
    const base = () => ({ id: crypto.randomUUID(), color: style.color, width: stroke, opacity: style.opacity });

    const commitText = () => {
        if (text?.value.trim()) onAdd({ ...base(), width: stroke * 1.6, type: 'text', at: text.at, text: text.value });
        setText(null);
    };

    return (
        <div ref={host} className={`pw-doodle-stage${panning ? ' is-panning' : ''}`}
            onPointerDown={event => {
                if (event.button !== 0 && event.button !== 1) return;
                event.preventDefault();
                if (text) { commitText(); return; }
                event.currentTarget.setPointerCapture(event.pointerId);
                if (panning || event.button === 1) { pan.current = { x: event.clientX, y: event.clientY, vx: view.x, vy: view.y }; return; }
                if (!(event.target instanceof HTMLCanvasElement)) return;
                const point = toImage(event.clientX, event.clientY);
                if (tool === 'text') { setText({ at: point, value: '' }); return; }
                if (tool === 'brush') setDraft({ ...base(), type: 'brush', points: [point] });
                else if (tool === 'arrow') setDraft({ ...base(), type: 'arrow', start: point, end: point });
                else if (tool === 'circle' || tool === 'rect') setDraft({ ...base(), type: tool, start: point, end: point });
            }}
            onPointerMove={event => {
                const start = pan.current;
                if (start) { onView(current => ({ ...current, x: start.vx + event.clientX - start.x, y: start.vy + event.clientY - start.y })); return; }
                if (!draft) return;
                const point = toImage(event.clientX, event.clientY);
                setDraft(current => {
                    if (!current) return current;
                    if (current.type === 'brush') return { ...current, points: [...current.points, point] };
                    if (current.type === 'text') return current;
                    return { ...current, end: point };
                });
            }}
            onPointerUp={() => {
                pan.current = null;
                if (draft && isMeaningfulDoodle(draft)) onAdd(draft);
                setDraft(null);
            }}
            onPointerCancel={() => { pan.current = null; setDraft(null); }}>
            <div className="pw-doodle-stage__frame" style={{ width: width * view.zoom, height: height * view.zoom, transform: `translate(calc(-50% + ${view.x}px), calc(-50% + ${view.y}px))` }}>
                <img src={image.src} alt="" draggable={false} />
                <canvas ref={canvas} aria-label={tUi('标注画布')} />
                {text ? (
                    <textarea className="pw-doodle-stage__text" autoFocus value={text.value} rows={1} aria-label={tUi('标注文字')}
                        placeholder={tUi('输入文字，回车完成')}
                        style={{ left: text.at.x * view.zoom, top: text.at.y * view.zoom, color: style.color, fontSize: Math.max(12, stroke * 1.6 * 6 * view.zoom) }}
                        onPointerDown={event => event.stopPropagation()}
                        onChange={event => setText(current => (current ? { ...current, value: event.target.value } : current))}
                        onKeyDown={event => {
                            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); commitText(); }
                            if (event.key === 'Escape') { event.stopPropagation(); setText(null); }
                        }}
                        onBlur={commitText} />
                ) : null}
            </div>
        </div>
    );
}

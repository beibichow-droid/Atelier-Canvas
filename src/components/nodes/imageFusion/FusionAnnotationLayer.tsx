import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { drawFusionAnnotations, FUSION_TEXT_FONT } from '../../../services/imageFusionBoard';
import { eraseAnnotations, findAnnotationAt, type FusionAnnotation, type FusionBoard, type FusionPoint } from '../../../utils/imageFusionBoard';

export type FusionTool = 'move' | 'brush' | 'arrow' | 'text' | 'eraser';
export const FUSION_ANNOTATION_COLORS = ['#ff3b30', '#ffcc00', '#34c759', '#0a84ff', '#ffffff', '#111111'] as const;
type TextAnnotation = Extract<FusionAnnotation, { kind: 'text' }>;

/** 移动工具拖注释时，舞台直接让画布重绘预览，不经过 React 状态；双击文字时由舞台打开编辑 */
export type FusionAnnotationLayerHandle = {
    preview: (annotations: FusionAnnotation[] | null) => void;
    edit: (annotation: TextAnnotation) => void;
};

type Props = {
    board: FusionBoard; tool: FusionTool; color: string; size: number;
    generateId: () => string;
    onCommit: (annotations: FusionAnnotation[]) => void;
    /** 新建/编辑完的注释自动选中，方便马上移动或删除 */
    onCreated?: (id: string) => void;
};

type TextDraft = { at: FusionPoint; value: string; color: string; size: number; editId?: string };

/** 注释是一块 canvas：画笔/箭头/文字/橡皮擦都画在这里，坐标存画板单位。 */
export const FusionAnnotationLayer = forwardRef<FusionAnnotationLayerHandle, Props>(function FusionAnnotationLayer(
    { board, tool, color, size, generateId, onCommit, onCreated }, ref) {
    const canvas = useRef<HTMLCanvasElement>(null), input = useRef<HTMLInputElement>(null);
    const [draft, setDraft] = useState<FusionAnnotation | null>(null);
    const [erased, setErased] = useState<FusionAnnotation[] | null>(null);
    const [text, setText] = useState<TextDraft | null>(null);
    const [pixels, setPixels] = useState({ width: 0, height: 0 });
    const drawing = useRef<number | null>(null);
    const annotations = erased ?? board.annotations;
    // 编辑中的文字由输入框显示，画布上先不画，避免叠两层
    const visible = (list: FusionAnnotation[]) => text?.editId ? list.filter(a => a.id !== text.editId) : list;

    const paint = (list: FusionAnnotation[]) => {
        const el = canvas.current, ctx = el?.getContext('2d'); if (!el || !ctx || !pixels.width) return;
        if (el.width !== pixels.width) el.width = pixels.width;
        if (el.height !== pixels.height) el.height = pixels.height;
        ctx.clearRect(0, 0, el.width, el.height);
        drawFusionAnnotations(ctx, visible(list), el.width / board.width);
    };
    const openText = (next: TextDraft) => setText(next);
    useImperativeHandle(ref, () => ({
        preview: list => paint(list ?? annotations),
        edit: a => openText({ at: a.at, value: a.text, color: a.color, size: a.size, editId: a.id }),
    }));

    useLayoutEffect(() => {
        const el = canvas.current; if (!el) return;
        // 用布局尺寸（不含画布缩放 transform），缩放画布时不重建位图，避免闪烁
        const measure = () => {
            const ratio = Math.min(2, window.devicePixelRatio || 1);
            setPixels({ width: Math.max(1, Math.round(el.offsetWidth * ratio)), height: Math.max(1, Math.round(el.offsetHeight * ratio)) });
        };
        measure();
        const observer = new ResizeObserver(measure); observer.observe(el);
        return () => observer.disconnect();
    }, []);
    // 同步重绘：在浏览器绘制前完成，重挂载/改尺寸时不会先出一帧空白
    useLayoutEffect(() => { paint(draft ? [...annotations, draft] : annotations); });
    useLayoutEffect(() => {
        if (!text || !input.current) return;
        input.current.focus();
        if (text.editId) input.current.select();
    }, [text?.editId, Boolean(text)]);
    useEffect(() => { if (tool !== 'text' && tool !== 'move') setText(null); }, [tool]);

    const point = (event: PointerEvent<HTMLElement>): FusionPoint => {
        const rect = event.currentTarget.getBoundingClientRect();
        return [(event.clientX - rect.left) * board.width / rect.width, (event.clientY - rect.top) * board.height / rect.height];
    };
    // 画板单位下的线宽：按屏幕像素换算，缩放画布时笔触粗细在屏幕上保持一致
    const unitSize = (event: PointerEvent<HTMLElement>) => size * board.width / event.currentTarget.getBoundingClientRect().width;
    /** 画板单位 → 本层 CSS 像素（不含画布缩放），输入框字号据此与画布上的字完全一致 */
    const localScale = () => (canvas.current?.offsetWidth || board.width) / board.width;
    const commitText = () => {
        if (!text) return;
        const value = text.value.trim();
        setText(null);
        if (text.editId) {
            const others = board.annotations.filter(a => a.id !== text.editId);
            if (!value) { onCommit(others); return; }
            const original = board.annotations.find(a => a.id === text.editId);
            if (original?.kind === 'text' && original.text === value) return;
            onCommit(board.annotations.map(a => a.id === text.editId ? { ...a, text: value } as TextAnnotation : a));
            onCreated?.(text.editId);
            return;
        }
        if (!value) return;
        const id = generateId();
        onCommit([...board.annotations, { id, kind: 'text', at: text.at, text: value, color: text.color, size: text.size }]);
        onCreated?.(id);
    };

    const down = (event: PointerEvent<HTMLCanvasElement>) => {
        if (event.button !== 0 || tool === 'move') return;
        event.stopPropagation(); event.preventDefault();
        const p = point(event);
        if (tool === 'text') {
            if (text) { commitText(); return; }
            // 文字工具点到已有文字：直接进入编辑
            const hit = findAnnotationAt(board.annotations, p, 4 * board.width / event.currentTarget.getBoundingClientRect().width);
            if (hit?.kind === 'text') { openText({ at: hit.at, value: hit.text, color: hit.color, size: hit.size, editId: hit.id }); return; }
            openText({ at: p, value: '', color, size: Math.max(16, size * 6) * board.width / event.currentTarget.getBoundingClientRect().width });
            return;
        }
        event.currentTarget.setPointerCapture(event.pointerId); drawing.current = event.pointerId;
        const width = unitSize(event);
        if (tool === 'brush') setDraft({ id: generateId(), kind: 'brush', points: [p], color, size: width });
        else if (tool === 'arrow') setDraft({ id: generateId(), kind: 'arrow', from: p, to: p, color, size: width });
        else setErased(eraseAnnotations(board.annotations, p, width * 3));
    };
    const move = (event: PointerEvent<HTMLCanvasElement>) => {
        if (drawing.current !== event.pointerId) return;
        const p = point(event);
        if (tool === 'eraser') { setErased(previous => eraseAnnotations(previous ?? board.annotations, p, unitSize(event) * 3)); return; }
        setDraft(previous => !previous ? previous : previous.kind === 'brush' ? { ...previous, points: [...previous.points, p] }
            : previous.kind === 'arrow' ? { ...previous, to: p } : previous);
    };
    const up = (event: PointerEvent<HTMLCanvasElement>, cancel = false) => {
        if (drawing.current !== event.pointerId) return;
        drawing.current = null;
        if (!cancel && erased && erased !== board.annotations) onCommit(erased);
        else if (!cancel && draft && (draft.kind !== 'arrow' || Math.hypot(draft.to[0] - draft.from[0], draft.to[1] - draft.from[1]) > 4)) {
            onCommit([...board.annotations, draft]);
            if (draft.kind === 'arrow') onCreated?.(draft.id);
        }
        setDraft(null); setErased(null);
    };

    const scale = localScale(), fontSize = text ? text.size * scale : 0;
    return <div className="fusion-annotation-frame" data-tool={tool}>
        <canvas ref={canvas} className="fusion-annotation-canvas" aria-label="图片标注画布，拖动绘制"
            style={{ pointerEvents: tool === 'move' ? 'none' : 'auto' }}
            onPointerDown={down} onPointerMove={move} onPointerUp={event => up(event)} onPointerCancel={event => up(event, true)} />
        {text && <input ref={input} className="fusion-annotation-text" value={text.value} placeholder="输入标注文字" size={Math.max(4, text.value.length + 1)}
            style={{ left: `${text.at[0] / board.width * 100}%`, top: `${text.at[1] / board.height * 100}%`, color: text.color,
                font: FUSION_TEXT_FONT(fontSize), lineHeight: `${fontSize * 1.25}px`, height: fontSize * 1.25,
                WebkitTextStroke: `${Math.max(0.5, fontSize * 0.05)}px rgba(0,0,0,.65)` }}
            onChange={event => setText({ ...text, value: event.target.value })}
            onPointerDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}
            onKeyDown={event => {
                event.stopPropagation();
                if (event.key === 'Enter' && !event.nativeEvent.isComposing) commitText();
                if (event.key === 'Escape') setText(null);
            }}
            onBlur={commitText} />}
    </div>;
});

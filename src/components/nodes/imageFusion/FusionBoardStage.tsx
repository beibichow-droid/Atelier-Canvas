import { useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ImagePlus } from 'lucide-react';
import { LayerPicture } from './LayerPicture';
import { FusionAnnotationLayer, type FusionAnnotationLayerHandle, type FusionTool } from './FusionAnnotationLayer';
import {
    annotationBounds, findAnnotationAt, FUSION_TEXT, scaleFusionMember, toPercentRect, translateAnnotation,
    type FusionAnnotation, type FusionBoard, type FusionMember, type FusionPoint,
} from '../../../utils/imageFusionBoard';

const MEMBER_CORNERS = ['nw', 'ne', 'sw', 'se'] as const;
type Corner = typeof MEMBER_CORNERS[number];
/** 选中的内容：图层或注释 */
export type FusionSelection = { kind: 'member' | 'annotation'; id: string };

type MemberGesture = {
    kind: 'member'; id: number; x: number; y: number; unit: number; el: HTMLElement; member: FusionMember; corner?: Corner;
    next: FusionMember; frame: number; client: { x: number; y: number }; rect: DOMRect; outside: boolean;
    /** 按下时图层在屏幕上的中心；拖出后的残影 = 该中心 + 指针位移，与图层本身严丝合缝 */
    center: { x: number; y: number };
};
type AnnotationGesture = {
    kind: 'annotation'; id: number; x: number; y: number; unit: number; annotation: FusionAnnotation;
    next: FusionAnnotation; frame: number; client: { x: number; y: number };
};
/** 拖出画板：图层中心落在屏幕上的位置（与残影一致） */
export type FusionDragOut = { member: FusionMember; centerX: number; centerY: number };

type Props = {
    board: FusionBoard; selected: FusionSelection | null; tool: FusionTool; color: string; size: number;
    busy: boolean; editable: boolean; generateId: () => string; children?: ReactNode;
    /** 内嵌时按节点像素铺内容（改节点尺寸只裁切/露出，不拉伸图层）；全屏时按比例铺满 */
    contentStyle?: CSSProperties;
    allowDragOut: boolean;
    onSelect: (selection: FusionSelection | null) => void;
    onMemberChange: (member: FusionMember) => void;
    onAnnotations: (annotations: FusionAnnotation[]) => void;
    onImport: () => void;
    onDragOut: (drop: FusionDragOut) => void;
};

const boundsStyle = (a: FusionAnnotation, board: FusionBoard): CSSProperties => {
    const b = annotationBounds(a);
    return { left: `${b.x / board.width * 100}%`, top: `${b.y / board.height * 100}%`,
        width: `${b.width / board.width * 100}%`, height: `${b.height / board.height * 100}%` };
};

/**
 * 拖动/缩放图层、拖动注释时只直写 DOM 或重绘注释 canvas（rAF 合帧），松手才提交一次状态，
 * 整个画板在拖动期间不重渲染。
 */
export function FusionBoardStage({ board, selected, tool, color, size, busy, editable, generateId, children, contentStyle,
    allowDragOut, onSelect, onMemberChange, onAnnotations, onImport, onDragOut }: Props) {
    const stage = useRef<HTMLDivElement>(null), content = useRef<HTMLDivElement>(null);
    const layer = useRef<FusionAnnotationLayerHandle>(null), outline = useRef<HTMLDivElement>(null);
    const gesture = useRef<MemberGesture | AnnotationGesture | null>(null);
    const [ghost, setGhost] = useState<{ x: number; y: number; cx: number; cy: number; w: number; h: number; member: FusionMember } | null>(null);
    const moving = tool === 'move' && editable && !busy;
    const selectedAnnotation = selected?.kind === 'annotation' ? board.annotations.find(a => a.id === selected.id) : undefined;

    const unitOf = () => board.width / (content.current?.getBoundingClientRect().width || board.width);
    const boardPoint = (clientX: number, clientY: number): FusionPoint => {
        const rect = content.current!.getBoundingClientRect();
        return [(clientX - rect.left) * board.width / rect.width, (clientY - rect.top) * board.height / rect.height];
    };

    const paint = () => {
        const g = gesture.current; if (!g) return;
        g.frame = 0;
        const dx = (g.client.x - g.x) * g.unit, dy = (g.client.y - g.y) * g.unit;
        if (g.kind === 'annotation') {
            g.next = translateAnnotation(g.annotation, dx, dy);
            layer.current?.preview(board.annotations.map(a => a.id === g.annotation.id ? g.next : a));
            if (outline.current) Object.assign(outline.current.style, boundsStyle(g.next, board));
            return;
        }
        g.next = g.corner ? scaleFusionMember(g.member, g.corner, dx, dy) : { ...g.member, x: g.member.x + dx, y: g.member.y + dy };
        Object.assign(g.el.style, toPercentRect(g.next, board));
        const r = g.rect;
        g.outside = allowDragOut && !g.corner && (g.client.x < r.left || g.client.x > r.right || g.client.y < r.top || g.client.y > r.bottom);
        // 出了画板就由残影接管显示，画板里的原图层隐藏，避免两份叠在边缘
        g.el.style.opacity = g.outside ? '0' : '';
        const cx = g.center.x + g.client.x - g.x, cy = g.center.y + g.client.y - g.y;
        setGhost(previous => g.outside
            ? { x: g.client.x, y: g.client.y, cx, cy, w: g.member.width / g.unit, h: g.member.height / g.unit, member: g.member }
            : previous ? null : previous);
    };
    const beginMember = (event: PointerEvent<HTMLElement>, target: FusionMember, corner?: Corner) => {
        if (event.button !== 0 || !moving) return;
        event.stopPropagation(); event.preventDefault();
        onSelect({ kind: 'member', id: target.id });
        const el = (corner ? event.currentTarget.parentElement : event.currentTarget) as HTMLElement;
        event.currentTarget.setPointerCapture(event.pointerId);
        const box = el.getBoundingClientRect();
        gesture.current = { kind: 'member', id: event.pointerId, x: event.clientX, y: event.clientY, el, member: target, corner, next: target,
            frame: 0, unit: unitOf(), client: { x: event.clientX, y: event.clientY }, rect: stage.current!.getBoundingClientRect(), outside: false,
            center: { x: box.left + box.width / 2, y: box.top + box.height / 2 } };
    };
    /** 移动工具下注释在图层之上：先在捕获阶段做注释命中，命中就拦下，不再交给图层 */
    const beginAnnotation = (event: PointerEvent<HTMLDivElement>) => {
        if (event.button !== 0 || !moving || (event.target as HTMLElement).closest('.fusion-member-handle')) return;
        const unit = unitOf();
        const hit = findAnnotationAt(board.annotations, boardPoint(event.clientX, event.clientY), 6 * unit);
        if (!hit) return;
        event.stopPropagation(); event.preventDefault();
        onSelect({ kind: 'annotation', id: hit.id });
        event.currentTarget.setPointerCapture(event.pointerId);
        gesture.current = { kind: 'annotation', id: event.pointerId, x: event.clientX, y: event.clientY, unit, annotation: hit, next: hit,
            frame: 0, client: { x: event.clientX, y: event.clientY } };
    };
    const move = (event: PointerEvent<HTMLElement>) => {
        const g = gesture.current; if (!g || g.id !== event.pointerId) return;
        g.client = { x: event.clientX, y: event.clientY };
        if (!g.frame) g.frame = requestAnimationFrame(paint);
    };
    const end = (event: PointerEvent<HTMLElement>, cancel = false) => {
        const g = gesture.current; if (!g || g.id !== event.pointerId) return;
        if (g.frame) { cancelAnimationFrame(g.frame); paint(); }
        gesture.current = null;
        if (g.kind === 'annotation') {
            if (cancel || g.next === g.annotation) { layer.current?.preview(null); return; }
            onAnnotations(board.annotations.map(a => a.id === g.annotation.id ? g.next : a));
            return;
        }
        setGhost(null);
        g.el.style.opacity = '';
        if (cancel || g.outside) Object.assign(g.el.style, toPercentRect(g.member, board));
        if (cancel) return;
        if (g.outside) onDragOut({ member: g.member, centerX: g.center.x + g.client.x - g.x, centerY: g.center.y + g.client.y - g.y });
        else if (g.next !== g.member) onMemberChange(g.next);
    };
    const handlers = { onPointerMove: move, onPointerUp: (e: PointerEvent<HTMLElement>) => end(e), onPointerCancel: (e: PointerEvent<HTMLElement>) => end(e, true) };
    const clearOnBlank = (event: PointerEvent<HTMLElement>) => { if (event.button === 0 && event.target === event.currentTarget) onSelect(null); };
    /** 移动工具双击文字：继续编辑 */
    const editText = (event: MouseEvent<HTMLDivElement>) => {
        if (!moving) return;
        const hit = findAnnotationAt(board.annotations, boardPoint(event.clientX, event.clientY), 6 * unitOf());
        if (hit?.kind !== 'text') return;
        event.stopPropagation(); event.preventDefault();
        onSelect({ kind: 'annotation', id: hit.id });
        layer.current?.edit(hit);
    };

    return <div ref={stage} className={`fusion-board ${tool !== 'move' && editable ? 'annotating' : ''}`} data-testid="image-fusion-board" onPointerDown={clearOnBlank}>
        <div ref={content} className="fusion-board-content" style={contentStyle} onPointerDownCapture={beginAnnotation} onPointerDown={clearOnBlank} onDoubleClick={editText} {...handlers}>
            {board.members.map(m => {
                if (m.visible === false) return null;
                const active = selected?.kind === 'member' && selected.id === m.id && moving;
                return <div key={m.id} className={`fusion-member ${active ? 'selected' : ''}`}
                    data-edit-image-move-surface={moving ? 'true' : undefined}
                    style={toPercentRect(m, board)} onPointerDown={event => beginMember(event, m)} {...handlers}>
                    <div className="fusion-member-pixels" style={{ transform: `scale(${m.flipX ? -1 : 1}, ${m.flipY ? -1 : 1})` }}>
                        <LayerPicture content={m.localRef || m.content} name={m.name} />
                    </div>
                    {active && MEMBER_CORNERS.map(corner =>
                        <button key={corner} type="button" className={`fusion-member-handle ${corner}`} aria-label={`缩放${m.name}`}
                            onPointerDown={event => beginMember(event, m, corner)} {...handlers} />)}
                </div>;
            })}
            <FusionAnnotationLayer ref={layer} board={board} tool={editable && !busy ? tool : 'move'} color={color} size={size}
                generateId={generateId} onCommit={onAnnotations} onCreated={id => onSelect({ kind: 'annotation', id })} />
            {selectedAnnotation && moving && <div ref={outline} className="fusion-annotation-selection" style={boundsStyle(selectedAnnotation, board)} />}
        </div>
        {!board.members.length && <button type="button" className="fusion-empty-state" onClick={onImport} disabled={!editable || busy}>
            <span className="fusion-empty-icon"><ImagePlus size={22} strokeWidth={1.6} /></span>
            <span>{FUSION_TEXT.empty}</span>
            <small>也可以把画布上的图片节点拖进来</small>
        </button>}
        <div className="fusion-drop-hint">松开放入画板</div>
        {children}
        {ghost && createPortal(<>
            <div className="fusion-drag-ghost-layer" style={{ left: ghost.cx - ghost.w / 2, top: ghost.cy - ghost.h / 2, width: ghost.w, height: ghost.h,
                transform: `rotate(${ghost.member.rotation}deg)` }}>
                <div style={{ width: '100%', height: '100%', transform: `scale(${ghost.member.flipX ? -1 : 1}, ${ghost.member.flipY ? -1 : 1})` }}>
                    <LayerPicture content={ghost.member.localRef || ghost.member.content} name={ghost.member.name} />
                </div>
            </div>
            <div className="fusion-drag-ghost" style={{ left: ghost.x + 16, top: ghost.y + 16 }}>
                {board.members.length > 1 ? '松开移出为图片节点' : FUSION_TEXT.keepOne}</div>
        </>, document.body)}
    </div>;
}

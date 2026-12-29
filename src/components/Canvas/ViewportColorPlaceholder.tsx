/**
 * 视口色块占位：圆角底 + 顶栏类型名，无媒体解码。
 * 对齐参考产品「先壳后图」。
 */
import React, { memo } from 'react';
import {
    Image as ImageIcon,
    Palette,
    Video,
    Text,
    Eye,
    Sparkles,
    Upload,
} from 'lucide-react';
import { getNodeTypeName } from '../../utils/nodeFactory';
import { getDenseOverviewStubBackground } from '../../utils/denseMediaOverview';
import { sanitizeCanvasDisplayText } from '../../utils/canvasDisplayText';

export type ViewportColorPlaceholderNode = {
    id: string;
    type: string;
    x: number;
    y: number;
    width?: number;
    height?: number;
    nodeName?: string;
};

export interface ViewportColorPlaceholderProps {
    node: ViewportColorPlaceholderNode;
    isDark: boolean;
    zoom?: number;
    interactive?: boolean;
    onMouseDown?: (e: React.MouseEvent) => void;
    onMouseUp?: (e: React.MouseEvent) => void;
}

function placeholderIcon(type: string, isDark: boolean): React.ReactNode {
    const cls = isDark ? 'text-[rgba(245,245,245,0.55)]' : 'text-zinc-500';
    const s = 12;
    const sw = 1.75;
    switch (type) {
        case 'gen-video':
        case 'video-input':
        case 'motion-control':
            return <Video size={s} strokeWidth={sw} className={cls} />;
        case 'gen-image':
            return <Palette size={s} strokeWidth={sw} className={cls} />;
        case 'preview':
            return <Eye size={s} strokeWidth={sw} className={cls} />;
        case 'text-node':
            return <Text size={s} strokeWidth={sw} className={cls} />;
        case 'input-image':
            return <Upload size={s} strokeWidth={sw} className={cls} />;
        case 'jimeng-super-resolution':
        case 'topaz-upscale':
            return <Sparkles size={s} strokeWidth={sw} className={cls} />;
        default:
            return <ImageIcon size={s} strokeWidth={sw} className={cls} />;
    }
}

function ViewportColorPlaceholderComponent({
    node,
    isDark,
    zoom = 1,
    interactive = false,
    onMouseDown,
    onMouseUp,
}: ViewportColorPlaceholderProps) {
    const w = node.width ?? 260;
    const h = node.height ?? 200;
    const z = zoom > 0 ? zoom : 1;
    const labelScale = 1 / z;
    const label =
        sanitizeCanvasDisplayText(node.nodeName, '') || getNodeTypeName(node.type);
    const bg = getDenseOverviewStubBackground(node.type, isDark);

    return (
        <div
            data-viewport-color-placeholder={node.id}
            className="absolute rounded-2xl"
            style={{
                transform: `translate(${node.x}px, ${node.y}px)`,
                width: w,
                height: h,
                background: bg,
                border: isDark
                    ? '1px solid rgba(255,255,255,0.06)'
                    : '1px solid rgba(0,0,0,0.12)',
                zIndex: 1,
                pointerEvents: interactive ? 'auto' : 'none',
            }}
            onMouseDown={interactive ? onMouseDown : undefined}
            onMouseUp={interactive ? onMouseUp : undefined}
        >
            {label ? (
                <div
                    className="absolute left-0 flex max-w-[240px] items-center gap-1 overflow-hidden"
                    style={{
                        bottom: '100%',
                        marginBottom: 6,
                        transform: `scale(${labelScale})`,
                        transformOrigin: 'left bottom',
                        pointerEvents: 'none',
                    }}
                    aria-hidden
                >
                    {placeholderIcon(node.type, isDark)}
                    <span
                        className={`truncate text-[12px] leading-none ${
                            isDark ? 'text-[rgba(245,245,245,0.55)]' : 'text-zinc-500'
                        }`}
                    >
                        {label}
                    </span>
                </div>
            ) : null}
        </div>
    );
}

function areEqual(
    prev: ViewportColorPlaceholderProps,
    next: ViewportColorPlaceholderProps,
): boolean {
    return (
        prev.isDark === next.isDark &&
        prev.zoom === next.zoom &&
        prev.interactive === next.interactive &&
        prev.onMouseDown === next.onMouseDown &&
        prev.onMouseUp === next.onMouseUp &&
        prev.node.id === next.node.id &&
        prev.node.type === next.node.type &&
        prev.node.x === next.node.x &&
        prev.node.y === next.node.y &&
        prev.node.width === next.node.width &&
        prev.node.height === next.node.height &&
        prev.node.nodeName === next.node.nodeName
    );
}

export const ViewportColorPlaceholder = memo(ViewportColorPlaceholderComponent, areEqual);

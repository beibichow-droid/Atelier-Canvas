import React, { memo } from 'react';
import { CANVAS_BG_COLOR_DEFAULT_DARK, CANVAS_BG_COLOR_DEFAULT_LIGHT } from '../../constants/canvasBackground';

interface CanvasBackgroundProps {
    isDark: boolean;
    isPanning: boolean;
    /** 覆盖画布底色（不含圆点）；不传则按主题使用内置灰/黑 */
    backgroundColor?: string;
    /** 视口固定的氛围光晕，画在底色上、网格和节点下 */
    showBgGlow?: boolean;
}

export const CANVAS_BG_GLOW_DARK =
    'radial-gradient(ellipse 90% 62% at 50% -8%, rgba(255,255,255,0.18), transparent 60%), radial-gradient(ellipse 58% 42% at 82% 108%, rgba(99,102,241,0.14), transparent 56%)';
export const CANVAS_BG_GLOW_LIGHT =
    'radial-gradient(ellipse 90% 62% at 50% -8%, rgba(255,255,255,0.72), transparent 60%), radial-gradient(ellipse 58% 42% at 82% 108%, rgba(99,102,241,0.10), transparent 56%)';

/**
 * 画布底色层 - 视口固定，不随平移/缩放重渲染
 * 圆点网格在 #canvas-bg 内、canvas-world 外的 CanvasWorldGrid（CSS 视口层伪世界锁）
 */
const CanvasBackgroundComponent: React.FC<CanvasBackgroundProps> = ({
    isDark,
    backgroundColor,
    showBgGlow = false,
}) => {
    const bgColor = backgroundColor?.trim()
        ? backgroundColor.trim()
        : (isDark ? CANVAS_BG_COLOR_DEFAULT_DARK : CANVAS_BG_COLOR_DEFAULT_LIGHT);

    return (
        <div
            className="absolute inset-0"
            data-canvas-bg="true"
            data-canvas-bg-glow={showBgGlow ? 'true' : undefined}
            style={{
                backgroundColor: bgColor,
                backgroundImage: showBgGlow ? (isDark ? CANVAS_BG_GLOW_DARK : CANVAS_BG_GLOW_LIGHT) : undefined,
                backgroundRepeat: 'no-repeat',
                cursor: 'default',
                overflow: 'hidden',
                contain: 'paint',
            }}
        />
    );
};

const arePropsEqual = (prev: CanvasBackgroundProps, next: CanvasBackgroundProps): boolean =>
    prev.isDark === next.isDark &&
    prev.showBgGlow === next.showBgGlow &&
    (prev.backgroundColor || '') === (next.backgroundColor || '');

export const CanvasBackground = memo(CanvasBackgroundComponent, arePropsEqual);

export default CanvasBackground;

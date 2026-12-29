/**
 * 节点悬停 chrome（左右「+」、删除钮）只写 DOM 属性，不走 React state。
 * 生成图等重节点若 setState，悬停出现「+」会整棵重绘掉帧。
 */

export const CANVAS_NODE_HOVER_CHROME_ATTR = 'data-node-hover-chrome';

/** 紧凑绘画/视频：仅预览区悬停时显示连线「+」。 */
export const GEN_PREVIEW_HOVER_CHROME_ENTER = 'qdm-gen-preview-hover-chrome-enter';
export const GEN_PREVIEW_HOVER_CHROME_LEAVE = 'qdm-gen-preview-hover-chrome-leave';

export function writeCanvasNodeHoverChrome(
    el: HTMLElement | null | undefined,
    on: boolean,
): boolean {
    if (!el) return false;
    const isOn = el.getAttribute(CANVAS_NODE_HOVER_CHROME_ATTR) === 'true';
    if (on === isOn) return false;
    if (on) el.setAttribute(CANVAS_NODE_HOVER_CHROME_ATTR, 'true');
    else el.removeAttribute(CANVAS_NODE_HOVER_CHROME_ATTR);
    return true;
}

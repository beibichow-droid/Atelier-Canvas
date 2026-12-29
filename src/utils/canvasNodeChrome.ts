/** 画板节点顶栏 h-6(24) + 底栏 h-10(40)；编辑区/导出须扣除，否则出现黑边 */
export const CANVAS_NODE_CHROME_H = 64;

/** 取画板编辑区（不含顶底栏）尺寸，供导出与 API 传图 */
export function getCanvasNodeEditorSize(nodeWidth: number, nodeHeight: number): {
    width: number;
    height: number;
} {
    return {
        width: Math.max(1, Math.round(nodeWidth)),
        height: Math.max(1, Math.round(nodeHeight - CANVAS_NODE_CHROME_H)),
    };
}

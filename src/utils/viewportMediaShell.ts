/** 视口外媒体节点简壳样式（与「隐图」占位一致） */
export function getViewportMediaShellClass(isDark: boolean): string {
    return isDark
        // 未选中节点会切换到轻量媒体壳；这里必须与完整节点使用同一实色，
        // 否则会出现“点击后才变色”的视觉跳变。
        ? 'border-transparent bg-[#1f1f1f]'
        : 'border-zinc-200 bg-zinc-50';
}

/** 上传节点媒体层铺底：PNG 透明像素显示节点色，而不是透出画布网格 */
export function getNodeMediaFillClass(isDark: boolean): string {
    return isDark ? 'bg-[#1f1f1f]' : 'bg-white';
}

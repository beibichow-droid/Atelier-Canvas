/**
 * 菜单组件 memo 比较器（通用）：
 * - 关闭态（menu.visible=false）：输出近乎 null，只比较「菜单状态对象引用 + isDark」——
 *   画布拖拽/缩放/打字/流式等高频重渲染时，只要菜单状态对象引用稳定就跳过组件函数体。
 * - 打开态：全量浅比较所有 props，保证菜单内容与回调始终最新。
 */
export function createMenuMemoComparator<MenuState extends { visible?: boolean }>(
    getMenuState: (props: Record<string, unknown>) => MenuState | null | undefined,
): (prev: Record<string, unknown>, next: Record<string, unknown>) => boolean {
    return (prev, next) => {
        const prevMenu = getMenuState(prev);
        const nextMenu = getMenuState(next);
        const prevOpen = Boolean(prevMenu?.visible);
        const nextOpen = Boolean(nextMenu?.visible);
        if (!prevOpen && !nextOpen) {
            return prevMenu === nextMenu && prev.isDark === next.isDark;
        }
        for (const key of Object.keys(prev)) {
            if (prev[key] !== next[key]) return false;
        }
        return true;
    };
}

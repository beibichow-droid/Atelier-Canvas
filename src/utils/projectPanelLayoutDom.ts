/**
 * 项目管理侧栏开合：立刻写 documentElement data，
 * 让左侧工具栏 / 左下角视口条与生成历史一样瞬时让位，不做 300ms 平移。
 */

let projectPanelLayoutOpen = false;

/** 同步侧栏让位：开合立刻写到 documentElement，不经下一帧 CSS transition */
export function syncProjectPanelLayoutDom(open: boolean): void {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    projectPanelLayoutOpen = open;
    if (open) {
        root.dataset.projectPanelOpen = 'true';
        delete root.dataset.projectToolbarSnap;
        return;
    }
    // 关闭：先禁用侧栏工具栏 left 过渡，再撤让位，避免 300ms 滑回
    root.dataset.projectToolbarSnap = 'true';
    delete root.dataset.projectPanelOpen;
    requestAnimationFrame(() => {
        requestAnimationFrame(() => {
            if (!projectPanelLayoutOpen) {
                delete root.dataset.projectToolbarSnap;
            }
        });
    });
}

/** 展开态提示词区：最小高度、绝对上限、视口底缘安全边距（画布底栏等） */
export const PROMPT_EXPANDED_MIN_PX = 120;
/** 常用提示词库展开时占用输入区高度（约 3 行标签 + 标题栏） */
export const PROMPT_LIBRARY_EXPANDED_PX = 168;
export const PROMPT_LIBRARY_LIST_MAX_PX = 132;
export const PROMPT_EXPANDED_ABSOLUTE_MAX_PX = 960;
export const PROMPT_EXPANDED_VIEWPORT_BOTTOM_RESERVE_PX = 56;

/** 统计提示词区下方同列兄弟节点占用高度，避免展开后把模型栏/底栏挤出屏幕 */
export function measureGenPromptBelowChromePx(scrollEl: HTMLElement): number {
    const section =
        (scrollEl.closest('[class*="group/prompt"]') as HTMLElement | null) ??
        scrollEl.parentElement?.parentElement?.parentElement;
    const column = section?.parentElement;
    if (!section || !column) return PROMPT_EXPANDED_VIEWPORT_BOTTOM_RESERVE_PX;

    let below = 0;
    let seenPrompt = false;
    for (const child of Array.from(column.children)) {
        if (child === section || (child instanceof HTMLElement && child.contains(section))) {
            seenPrompt = true;
            continue;
        }
        if (!seenPrompt || !(child instanceof HTMLElement)) continue;
        if (child.classList.contains('hidden')) continue;
        const r = child.getBoundingClientRect();
        if (r.height < 1) continue;
        below += r.height;
        const cs = getComputedStyle(child);
        below += (parseFloat(cs.marginTop) || 0) + (parseFloat(cs.marginBottom) || 0);
    }
    return below + PROMPT_EXPANDED_VIEWPORT_BOTTOM_RESERVE_PX;
}

/** 按视口与节点内布局计算展开态 max-height，保证不超出当前屏幕 */
export function computeGenPromptExpandedMaxHeightPx(scrollEl: HTMLElement): number {
    const shell = scrollEl.closest<HTMLElement>('[data-prompt-shell]');
    const card = scrollEl.closest('[data-gen-prompt-panel-host]')?.firstElementChild;
    if (shell && card instanceof HTMLElement) {
        const shellRect = shell.getBoundingClientRect();
        const scale = shell.offsetHeight > 0 ? shellRect.height / shell.offsetHeight : 1;
        const canvas = scrollEl.closest('[data-canvas-container="true"]');
        const bottom = Math.min(window.innerHeight, canvas?.getBoundingClientRect().bottom ?? window.innerHeight);
        // 以整张卡片的底缘计入嵌套工具栏、内边距和边框，剩余空间只分配给提示词壳。
        const available = shellRect.height + bottom - PROMPT_EXPANDED_VIEWPORT_BOTTOM_RESERVE_PX - card.getBoundingClientRect().bottom;
        return Math.max(0, Math.min(PROMPT_EXPANDED_ABSOLUTE_MAX_PX, Math.floor(available / (scale || 1))));
    }
    const rect = scrollEl.getBoundingClientRect();
    const vh = window.innerHeight || 720;
    const belowChrome = measureGenPromptBelowChromePx(scrollEl);
    const available = vh - rect.top - belowChrome;
    return Math.min(
        PROMPT_EXPANDED_ABSOLUTE_MAX_PX,
        Math.floor(vh * 0.9),
        Math.max(PROMPT_EXPANDED_MIN_PX, Math.floor(available))
    );
}

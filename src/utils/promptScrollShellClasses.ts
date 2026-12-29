/** 提示词滚动区内层：隐藏滑杆；底部硬裁切（无雾化过渡） */
export const PROMPT_INNER_SCROLL_CLASS =
    'relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden scrollbar-hide bg-transparent';

export const PROMPT_WRAPPER_COLLAPSED_CLASS = 'relative flex w-full min-w-0 shrink-0 flex-col';

export const PROMPT_WRAPPER_EXPANDED_CLASS = 'relative flex w-full min-w-0 shrink-0 flex-col';

/** 节点正文只读预览/编辑区：隐藏滑杆 + 雾化（无顶栏放大钮） */
export const PROMPT_BODY_SCROLL_CLASS =
    'overflow-y-auto overflow-x-hidden scrollbar-hide prompt-fade-mask';

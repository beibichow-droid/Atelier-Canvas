/**
 * 自动增高提示词 textarea（外层 div 负责滚动）。
 * 测量前会短暂将 height 置 0，须保留外层 scrollTop，否则输入时视图会跳回顶部。
 */
export function syncPromptTextareaAutoHeight(
    textarea: HTMLTextAreaElement,
    scrollContainer: HTMLElement,
): void {
    const prevScrollTop = scrollContainer.scrollTop;
    textarea.style.height = '0px';
    textarea.style.height = `${textarea.scrollHeight}px`;
    const maxScroll = Math.max(0, scrollContainer.scrollHeight - scrollContainer.clientHeight);
    scrollContainer.scrollTop = Math.min(prevScrollTop, maxScroll);
}

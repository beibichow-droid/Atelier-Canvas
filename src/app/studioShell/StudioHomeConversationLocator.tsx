export function studioHomeQuestionScrollTop(scroll: Pick<HTMLElement, 'scrollTop' | 'scrollHeight' | 'clientHeight' | 'getBoundingClientRect'>, row: Pick<Element, 'getBoundingClientRect'>): number {
    const target = scroll.scrollTop + row.getBoundingClientRect().top - scroll.getBoundingClientRect().top - 24;
    return Math.max(0, Math.min(Math.max(0, scroll.scrollHeight - scroll.clientHeight), target));
}

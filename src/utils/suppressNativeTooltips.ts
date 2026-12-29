// 去掉浏览器原生白色 title 提示框：把 title 移到 aria-label（若无）后删除。
const strip = (el: Element) => {
    if (el instanceof SVGElement && el.tagName.toLowerCase() === 'title') return
    const title = el.getAttribute('title')
    if (title === null) return
    if (title && !el.hasAttribute('aria-label')) el.setAttribute('aria-label', title)
    el.removeAttribute('title')
}

let tooltipSuppressionInstalled = false

export function installNativeTooltipSuppression() {
    if (typeof document === 'undefined' || tooltipSuppressionInstalled) return
    tooltipSuppressionInstalled = true
    document.querySelectorAll('[title]').forEach(strip)
    // 用捕获期 pointerover 按需沿祖先链剥离 title，替代根级全树 MutationObserver，
    // 彻底消除画布挂节点 / 流式输出 / 列表滚动时的全子树 querySelectorAll('[title]') 主线程开销。
    const onPointerOver = (event: Event) => {
        const target = event.target
        if (!(target instanceof Element)) return
        let cur: Element | null = target.closest('[title]')
        while (cur) {
            strip(cur)
            cur = cur.parentElement ? cur.parentElement.closest('[title]') : null
        }
    }
    document.addEventListener('pointerover', onPointerOver, { capture: true, passive: true })
    document.addEventListener('focusin', onPointerOver, { capture: true, passive: true })
}

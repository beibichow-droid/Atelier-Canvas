/** 拉线预览 / 挡板：命中测试时应看其下方的真实落点 */
const WIRE_DROP_HIT_SKIP_SELECTOR =
    '.connecting-line, [data-multi-connecting-line], [data-pan-hit-shield]';

/**
 * 按屏幕坐标取松手落点。触屏 pointerup 的 event.target 仍是按下的「+」，
 * 不能用来判断是否落到空白 / 其他节点。
 */
export function resolvePointerDropTarget(
    clientX: number | undefined,
    clientY: number | undefined,
    eventTarget?: EventTarget | null,
): Element | null {
    if (
        typeof clientX === 'number' &&
        typeof clientY === 'number' &&
        Number.isFinite(clientX) &&
        Number.isFinite(clientY) &&
        typeof document !== 'undefined' &&
        typeof document.elementsFromPoint === 'function'
    ) {
        for (const el of document.elementsFromPoint(clientX, clientY)) {
            if (!(el instanceof Element)) continue;
            if (el.closest(WIRE_DROP_HIT_SKIP_SELECTOR)) continue;
            return el;
        }
    }
    return eventTarget instanceof Element ? eventTarget : null;
}

export function isClientPointInsideElement(
    el: Pick<Element, 'getBoundingClientRect'>,
    clientX: number,
    clientY: number,
): boolean {
    const r = el.getBoundingClientRect();
    return clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
}

/**
 * 命中源节点但指针已离开其盒子：视为空白处松手（弹出创建菜单），
 * 而不是「落回自身」取消拉线。
 */
export function shouldTreatWireDropAsBlank(
    hitNodeId: string | null | undefined,
    originNodeId: string,
    hitEl: Pick<Element, 'getBoundingClientRect'> | null | undefined,
    clientX: number,
    clientY: number,
): boolean {
    if (!hitNodeId || hitNodeId !== originNodeId) return false;
    if (!hitEl) return true;
    return !isClientPointInsideElement(hitEl, clientX, clientY);
}

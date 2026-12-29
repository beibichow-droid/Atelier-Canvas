/** Batch preview line cache used by the direct-DOM mousemove hot path. */
let multiConnectLineCacheSignature = '';
let multiConnectLineCache = new Map<string, SVGGElement | null>();

export function getMultiConnectingLineElement(
    id: string,
    sourceIds: string[] | null | undefined,
    targetIds: string[] | null | undefined,
): SVGGElement | null {
    const signature = `${sourceIds?.join(',') ?? ''}|${targetIds?.join(',') ?? ''}`;
    if (signature !== multiConnectLineCacheSignature) {
        multiConnectLineCacheSignature = signature;
        multiConnectLineCache = new Map();
    }
    let element = multiConnectLineCache.get(id) ?? null;
    // The first query can happen before ConnectingLinePreview commits. Never cache null.
    if (!element || !element.isConnected) {
        element = document.querySelector(
            `[data-multi-connecting-line="${id}"]`,
        ) as SVGGElement | null;
        if (element) multiConnectLineCache.set(id, element);
        else multiConnectLineCache.delete(id);
    }
    return element;
}

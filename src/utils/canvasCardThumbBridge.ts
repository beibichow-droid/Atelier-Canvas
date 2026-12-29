/** 创作台资源表登记缩略图查找。单独放这里，避免和画布展示模块循环初始化。 */
let canvasCardThumbLookup: (hint: string) => string = () => '';
let lookupRequested = false;
const listeners = new Set<() => void>();

/** 浏览器打不开的素材编号。asset://localhost 和 asset.localhost 是本机文件，不在此列。 */
export function isBrowserOpaqueAssetUrl(url: string): boolean {
    const value = String(url || '').trim();
    if (!/^(?:local-)?asset:/i.test(value)) return false;
    if (/asset\.localhost/i.test(value) || /^asset:\/\/localhost\//i.test(value)) return false;
    return true;
}

export function registerCanvasCardThumbLookup(lookup: (hint: string) => string): void {
    canvasCardThumbLookup = lookup;
    listeners.forEach(listener => listener());
}

export function subscribeCanvasCardThumbLookup(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function lookupCanvasCardThumb(hint: string): string {
    if (!lookupRequested) {
        lookupRequested = true;
        void import('../features/projectWorkspace/workspaceResourceSync');
    }
    return canvasCardThumbLookup(hint);
}

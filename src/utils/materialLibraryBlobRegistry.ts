/**
 * 素材库侧栏预览占用的 blob URL 登记册。
 * 画布节点清理时不得 revoke 这些 URL，避免浏览素材库时缩略图裂图。
 */
const protectedBlobUrls = new Set<string>();

export function protectMaterialLibraryBlobUrl(url: string): void {
    if (url.startsWith('blob:')) protectedBlobUrls.add(url);
}

export function unprotectMaterialLibraryBlobUrl(url: string): void {
    protectedBlobUrls.delete(url);
}

export function isMaterialLibraryBlobUrlProtected(url: string): boolean {
    return protectedBlobUrls.has(url);
}

export function getMaterialLibraryProtectedBlobUrls(): ReadonlySet<string> {
    return protectedBlobUrls;
}

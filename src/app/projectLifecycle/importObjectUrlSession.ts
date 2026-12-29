/** 导入/拖入请求对暂存 object URL 的所有权。提交后交给文档，取消才回收。 */
export function createImportObjectUrlSession() {
    const urls = new Set<string>();
    let adopted = false;
    let disposed = false;
    return {
        create(blob: Blob): string {
            const url = URL.createObjectURL(blob);
            if (disposed && !adopted) {
                URL.revokeObjectURL(url);
                return url;
            }
            urls.add(url);
            return url;
        },
        /** 画布已接收这些 URL，后续 dispose 不得 revoke。 */
        adopt() {
            adopted = true;
        },
        dispose() {
            if (adopted || disposed) {
                disposed = true;
                return;
            }
            disposed = true;
            for (const url of urls) {
                try { URL.revokeObjectURL(url); } catch { /* 浏览器已释放则忽略 */ }
            }
            urls.clear();
        },
        get size() { return urls.size; },
        get adopted() { return adopted; },
    };
}

export type ImportObjectUrlSession = ReturnType<typeof createImportObjectUrlSession>;

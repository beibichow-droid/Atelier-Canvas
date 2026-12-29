export interface DownloadNotificationPorts {
    loading(message: string, progress: number): string;
    update(id: string, patch: { message: string; progress: number }): void;
    remove(id: string): void;
    success(message: string, duration?: number): unknown;
    error(message: string, duration?: number): unknown;
    isCancelled(): boolean;
    cancel(): void;
    folderHint(): string;
}

export function downloadFolderHint(customDirectory: string | null, userAgent: string): string {
    if (customDirectory) return `文件已保存到「${customDirectory}」`;
    const agent = userAgent.toLowerCase();
    if (agent.includes('win')) return '文件已保存到「文档\\Qiaodoumayi_Media」文件夹';
    if (agent.includes('mac')) return '文件已保存到「文稿/Qiaodoumayi_Media」文件夹';
    if (agent.includes('linux')) return '文件已保存到「Documents/Qiaodoumayi_Media」文件夹';
    return '文件已保存到浏览器默认下载文件夹';
}

/** Owns only notification identity. Download IO/epoch remains in useNodeOperations. */
export function createDownloadNotifications(read: () => DownloadNotificationPorts) {
    let toastId: string | null = null;
    const clear = () => {
        const id = toastId;
        toastId = null;
        if (id) read().remove(id);
    };
    return {
        onDownloadStart(total: number) {
            toastId = read().loading(`正在准备下载 ${total} 个文件...`, 0);
        },
        onDownloadProgress(current: number, total: number, fileName: string) {
            if (toastId) read().update(toastId, {
                message: `正在下载 ${current}/${total}: ${fileName}`,
                progress: Math.round((current / total) * 100),
            });
        },
        onDownloadComplete(success: number, failed: number) {
            clear();
            const ports = read();
            if (ports.isCancelled()) return;
            const hint = ports.folderHint();
            if (failed === 0) ports.success(`下载完成！成功下载 ${success} 个文件\n${hint}`, 6000);
            else ports.error(`下载完成：成功 ${success} 个，失败 ${failed} 个\n${hint}`, 6000);
        },
        onDownloadError(message: string) {
            clear();
            if (message && !read().isCancelled()) read().error(message);
        },
        abort() {
            read().cancel();
            clear();
        },
        close(id?: string) {
            if (!id || id !== toastId) return;
            toastId = null;
            read().cancel();
        },
    };
}

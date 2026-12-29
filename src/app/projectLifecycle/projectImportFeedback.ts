export type ProjectImportResult = { success: boolean; cancelled?: boolean; message?: string } | null;
export function createProjectImportFeedback(ports: {
    loading(value: boolean): void;
    progress(percent: number, message: string): void;
    close(): void;
    cancelWork(): void;
    schedule(callback: () => void, delay: number): ReturnType<typeof setTimeout>;
    cancelTimer(timer: ReturnType<typeof setTimeout>): void;
}) {
    let revision = 0, timer: ReturnType<typeof setTimeout> | undefined;
    const invalidate = () => { revision++; if (timer !== undefined) ports.cancelTimer(timer); timer = undefined; };
    return {
        async run(action: (progress: (percent: number, message: string) => void) => Promise<ProjectImportResult>) {
            invalidate(); const own = revision; ports.loading(true);
            const current = () => revision === own;
            try {
                const result = await action((percent, message) => { if (current()) ports.progress(percent, message); });
                if (!current()) return;
                if (!result?.success) { ports.progress(0, result?.message ?? '导入已取消'); return; }
                ports.progress(100, '导入完成！');
                timer = ports.schedule(() => { if (current()) { timer = undefined; ports.close(); } }, 1000);
            } catch (error) {
                if (!current()) return;
                ports.progress(0, error instanceof Error && error.message === '操作已取消' ? '导入已取消' : `导入失败: ${error}`);
            } finally { if (current()) ports.loading(false); }
        },
        cancel() { invalidate(); ports.cancelWork(); ports.progress(0, '导入已取消'); ports.loading(false); },
        dispose() { invalidate(); ports.cancelWork(); },
    };
}

export interface ProjectOpenRuntime {
    open(id: string, name?: string): Promise<boolean>;
    /** Best-effort save of the outgoing canvas. Switch proceeds even if this fails. */
    flush?(): Promise<boolean>;
    download(id: string): Promise<void>;
    refreshList(): Promise<unknown>;
    cloudListFetched: boolean;
    refreshCloudList(): Promise<unknown>;
    resetInteraction(): void;
    syncName(name: string): void;
    dismissEmpty(): void;
    closePanel(): void;
    markClean(): void;
    success(message: string): void;
    error(message: string): void;
    frame(callback: () => void): number;
    cancelFrame(id: number): void;
}
export function createProjectOpenActions(read: () => ProjectOpenRuntime) {
    let sequence = 0;
    const frames = new Map<number, ProjectOpenRuntime>();
    const cancel = () => {
        sequence++;
        for (const [id, r] of frames) r.cancelFrame(id);
        frames.clear();
    };
    const frame = (r: ProjectOpenRuntime, callback: () => void) => {
        const id = r.frame(() => { frames.delete(id); callback(); });
        frames.set(id, r);
    };
    return {
        cancel,
        async open(id: string, name?: string, source: 'switcher' | 'panel' | 'cloud' = 'switcher'): Promise<boolean> {
            cancel();
            const own = sequence, r = read(), current = () => own === sequence;
            try {
                if (r.flush) {
                    try { await r.flush(); } catch { /* outgoing save must not block the switch */ }
                    if (!current()) return false;
                }
                if (source === 'cloud') {
                    await r.download(id); if (!current()) return false;
                    await r.refreshList(); if (!current()) return false;
                }
                if (!await r.open(id, name) || !current()) return false;
                r.resetInteraction();
                frame(r, () => { if (current()) frame(r, () => { if (current()) r.markClean(); }); });
                if (name) r.syncName(name);
                if (source === 'switcher') r.dismissEmpty(); else r.closePanel();
                r.success(source === 'cloud' ? '已从 OSS 同步最新版并打开' : '项目已打开');
                return true;
            } catch (error) {
                if (current()) r.error((error as Error)?.message || (source === 'cloud' ? '云端打开失败' : '打开失败'));
                return false;
            }
        },
    };
}

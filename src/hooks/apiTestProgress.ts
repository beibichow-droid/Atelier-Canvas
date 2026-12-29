/** 设置页独占的测试进度；连接结果仍由 useApiTesting 管理并共享给节点。 */
export function createApiTestProgress() {
    let snapshot = { apiTesting: null as string | null, apiTestHints: {} as Record<string, string> };
    const listeners = new Set<() => void>();
    const notify = () => listeners.forEach(listener => listener());
    return {
        getSnapshot: (): { readonly apiTesting: string | null; readonly apiTestHints: Readonly<Record<string, string>> } => snapshot,
        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        },
        setApiTesting(apiTesting: string | null) {
            if (snapshot.apiTesting === apiTesting) return;
            snapshot = { ...snapshot, apiTesting };
            notify();
        },
        setApiTestHints(update: (previous: Record<string, string>) => Record<string, string>) {
            const apiTestHints = update(snapshot.apiTestHints);
            if (apiTestHints === snapshot.apiTestHints) return;
            snapshot = { ...snapshot, apiTestHints };
            notify();
        },
    };
}

export type ApiTestProgressSource = Pick<ReturnType<typeof createApiTestProgress>, 'subscribe' | 'getSnapshot'>;

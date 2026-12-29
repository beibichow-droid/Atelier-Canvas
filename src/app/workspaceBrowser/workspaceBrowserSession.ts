import type { workspaceBrowserBridge, WorkspaceBrowserBounds } from './workspaceBrowserBridge';

type Bridge = Pick<typeof workspaceBrowserBridge, 'reset' | 'create' | 'navigate' | 'destroy' | 'hide' | 'show' | 'setBounds' | 'setOcclusion'>;
type Target = { id: string | null; bounds: WorkspaceBrowserBounds | null; occluded: boolean };

// Own native requests for one mounted host. React remains the owner of the tab list.
export function createWorkspaceBrowserSession(bridge: Bridge) {
    const ready = bridge.reset();
    const tabs = new Map<string, { closed: boolean; attempted: boolean; created: boolean; job: Promise<unknown>; closing?: Promise<void> }>();
    let disposed = false;
    let target: Target = { id: null, bounds: null, occluded: true };
    let revision = 0;
    let presenting: Promise<void> | null = null;
    let visible: string | null = null;
    let boundsKey = '';
    let occluded: boolean | undefined;

    const present = (next: Target): Promise<void> => {
        target = next;
        revision++;
        if (presenting) return presenting;
        presenting = (async () => {
            await ready;
            let applied: number;
            do {
                applied = revision;
                const current = target;
                const id = !disposed && !current.occluded && current.bounds && current.id
                    && tabs.get(current.id)?.created && !tabs.get(current.id)?.closed ? current.id : null;
                if (visible && visible !== id) {
                    const previous = visible;
                    visible = null;
                    boundsKey = '';
                    await bridge.hide(previous);
                }
                if (applied !== revision) continue;
                // Teardown owns these tabs, but a replacement host may already own scope visibility.
                if (!disposed && occluded !== current.occluded) {
                    await bridge.setOcclusion(current.occluded);
                    occluded = current.occluded;
                }
                if (applied !== revision) continue;
                if (id && current.bounds) {
                    const rect = current.bounds;
                    const punch = rect.punch;
                    const punchKey = punch && punch.width > 0 && punch.height > 0
                        ? `${punch.x},${punch.y},${punch.width},${punch.height},${punch.radius || 0}`
                        : '';
                    const key = `${id}:${rect.x},${rect.y},${rect.width},${rect.height}:${rect.clipLeft || 0}:${punchKey}`;
                    if (boundsKey !== key) {
                        await bridge.setBounds(id, rect);
                        boundsKey = key;
                    }
                    if (applied !== revision || disposed || tabs.get(id)?.closed) continue;
                    if (visible !== id) {
                        await bridge.show(id);
                        visible = id;
                    }
                }
            } while (applied !== revision);
        })().finally(() => { presenting = null; });
        return presenting;
    };

    const close = async (id: string) => {
        const tab = tabs.get(id);
        if (!tab) return;
        if (tab.closing) return tab.closing;
        tab.closed = true;
        tab.closing = (async () => {
            const hidden = present(target);
            // A create in flight must finish before destruction; it is never allowed to show itself.
            await Promise.allSettled([hidden, tab.job]);
            try {
                if (tab.attempted) await bridge.destroy(id);
            } finally {
                tabs.delete(id);
            }
        })();
        return tab.closing;
    };

    return {
        present,
        close,
        async navigate(id: string, url: string, bounds: WorkspaceBrowserBounds): Promise<boolean> {
            if (disposed) return false;
            let tab = tabs.get(id);
            if (tab?.closed) {
                await close(id);
                if (disposed) return false;
                tab = tabs.get(id);
            }
            if (!tab) {
                tab = { closed: false, attempted: false, created: false, job: ready };
                tabs.set(id, tab);
            }
            if (tab.closed) return false;
            const current = tab;
            const job = current.job.catch(() => undefined).then(async () => {
                await ready;
                if (disposed || current.closed) return false;
                if (current.created) await bridge.navigate(id, url);
                else {
                    current.attempted = true;
                    await bridge.create(id, url, bounds);
                    current.created = true;
                }
                return !disposed && !current.closed;
            });
            current.job = job;
            return job;
        },
        async dispose() {
            disposed = true;
            await Promise.allSettled([
                present({ id: null, bounds: null, occluded: true }),
                ...Array.from(tabs.keys(), close),
            ]);
        },
    };
}

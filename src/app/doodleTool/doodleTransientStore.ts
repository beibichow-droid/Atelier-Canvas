import type { DoodleDraft, DoodleFrames, DoodlePoint } from './doodleToolTypes';

/** Separate leaf subscriptions: draft publications never notify the cursor, or vice versa. */
export function createDoodleTransientStore(frames: DoodleFrames) {
    let draft: DoodleDraft | null = null, hud: DoodlePoint | null = null;
    let pendingHud: DoodlePoint | null = null, hudFrame: number | null = null;
    const draftListeners = new Set<() => void>(), hudListeners = new Set<() => void>();
    const publishHud = (next: DoodlePoint | null) => {
        if (hud === next || (hud && next && hud.x === next.x && hud.y === next.y)) return;
        hud = next; hudListeners.forEach(listener => listener());
    };
    const setHud = (next: DoodlePoint | null) => {
        pendingHud = next;
        if (!next) {
            if (hudFrame !== null) frames.cancel(hudFrame);
            hudFrame = null; publishHud(null); return;
        }
        if (hudFrame === null) hudFrame = frames.request(() => { hudFrame = null; publishHud(pendingHud); });
    };
    return {
        subscribeDraft(listener: () => void) { draftListeners.add(listener); return () => { draftListeners.delete(listener); }; },
        subscribeHud(listener: () => void) { hudListeners.add(listener); return () => { hudListeners.delete(listener); }; },
        getDraft: () => draft,
        getHud: () => hud,
        setDraft(next: DoodleDraft | null) { if (draft === next) return; draft = next; draftListeners.forEach(listener => listener()); },
        setHud,
    };
}
export type DoodleTransientStore = ReturnType<typeof createDoodleTransientStore>;

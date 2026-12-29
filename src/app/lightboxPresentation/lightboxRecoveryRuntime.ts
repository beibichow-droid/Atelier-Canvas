import type { HistoryItem } from '../../types';
import { hasReadyLightboxOriginal, wantsOssOriginal } from './lightboxOriginalPolicy';
import { recoveredLightbox, patchRecoveredHistory, normalizeLightboxResolution } from './lightboxRecoveryPatches';
import { lightboxRecoveryKey, type LightboxRecoveryBindings, type LightboxRecoveryServices } from './lightboxRecoveryTypes';

export const LIGHTBOX_RECOVERY_RETRY_MS = 8000;
/** A single preview owns one IO transaction. Unrelated canvas/history progress must not restart it. */
export function createLightboxRecoveryRuntime(read: () => LightboxRecoveryBindings, services: LightboxRecoveryServices) {
    let mounted = false, revision = 0, key = '', inFlight = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const retries = new Map<string, number>();
    const clearTimer = () => { if (timer !== undefined) { services.clear(timer); timer = undefined; } };
    const cancel = () => { revision++; key = ''; inFlight = false; clearTimer(); };
    const reset = () => { cancel(); retries.clear(); };
    const guard = () => {
        const lease = read().document.lease(), own = revision, source = lightboxRecoveryKey(read().item);
        return () => mounted && revision === own && lease.isCurrent() && read().open && lightboxRecoveryKey(read().item) === source;
    };
    const reconcile = () => {
        const r = read(), item = r.item, lease = r.document.lease();
        if (!mounted || !r.open || !item || !lease.isCurrent()) { reset(); return; }
        const nextKey = lightboxRecoveryKey(item);
        if (key !== nextKey) { cancel(); key = nextKey; }
        if (!wantsOssOriginal(item) || hasReadyLightboxOriginal(item)) { clearTimer(); return; }
        const url = String(item.url || '');
        if (url.startsWith('pending-oss:') && !url.startsWith('pending-oss://failed')) return;
        if (inFlight) return;
        const retryKey = JSON.stringify([item.id, item.type, item.selectedMjImageIndex]);
        const remaining = (retries.get(retryKey) ?? -Infinity) - services.now();
        if (url.startsWith('pending-oss://failed') && remaining > 0) {
            if (timer === undefined) timer = services.schedule(() => { timer = undefined; reconcile(); }, remaining);
            return;
        }
        clearTimer(); inFlight = true;
        retries.set(retryKey, services.now() + LIGHTBOX_RECOVERY_RETRY_MS);
        const own = revision, requestKey = key;
        const current = () => mounted && revision === own && lease.isCurrent() && read().open && lightboxRecoveryKey(read().item) === requestKey;
        void (async () => {
            let result = null;
            try { result = await services.resolve(item as HistoryItem, r.nodes); }
            catch (error) { if (current()) services.report(error); }
            if (!current()) return;
            // Reject a cover / wrong-media URL even if an upstream resolver accidentally returns one.
            result = normalizeLightboxResolution(result, item);
            inFlight = false;
            r.setItem(previous => current() && previous && lightboxRecoveryKey(previous) === requestKey ? recoveredLightbox(previous, result) : previous);
            if (result && item.id) {
                const recovered = result;
                r.setHistory(previous => current() ? patchRecoveredHistory(previous, String(item.id), recovered) : previous);
            }
        })().catch(error => { if (current()) services.report(error); }).finally(() => {
            if (revision === own) inFlight = false;
        });
    };
    return { activate() { mounted = true; }, reconcile, reset, guard, dispose() { mounted = false; reset(); } };
}

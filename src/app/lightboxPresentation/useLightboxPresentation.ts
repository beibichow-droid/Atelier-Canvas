import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useLightboxValidation } from '../../hooks/useLightboxValidation';
import { healLightboxOriginal } from './healLightboxOriginal';
import { enrichLightboxItem } from './enrichLightboxItem';
import { markPendingOssLightboxIfNeeded } from './lightboxOriginalPolicy';
import { createLightboxRecoveryRuntime } from './lightboxRecoveryRuntime';
import { browserLightboxRecoveryServices } from './lightboxRecoveryServices';
import { patchPresentedHistory } from './lightboxRecoveryPatches';
import type { LightboxRecoveryBindings, LightboxRecoveryServices } from './lightboxRecoveryTypes';

/** App supplies existing state ports; display derivation and async lifetime remain separate. */
export function useLightboxPresentation(bindings: LightboxRecoveryBindings, services: LightboxRecoveryServices = browserLightboxRecoveryServices) {
    const latest = useRef(bindings);
    useLayoutEffect(() => { latest.current = bindings; });
    const runtimeRef = useRef<ReturnType<typeof createLightboxRecoveryRuntime>>();
    if (!runtimeRef.current) runtimeRef.current = createLightboxRecoveryRuntime(() => latest.current, services);
    const runtime = runtimeRef.current;
    useLayoutEffect(() => {
        runtime.activate();
        const unsubscribe = bindings.document.subscribe(runtime.reset);
        return () => { unsubscribe(); runtime.dispose(); };
    }, [bindings.document, runtime]);
    useEffect(() => { runtime.reconcile(); }, [runtime, bindings.document, bindings.item, bindings.open, bindings.nodes, bindings.history]);
    const prepared = useMemo(() => bindings.open && bindings.item
        ? healLightboxOriginal(bindings.item, bindings.nodes, true).item : bindings.item,
    [bindings.item, bindings.open, bindings.nodes]);
    const validated = useLightboxValidation(prepared, bindings.open);
    const enriched = useMemo(
        () => markPendingOssLightboxIfNeeded(enrichLightboxItem(validated, bindings.nodes), bindings.open),
        [validated, bindings.nodes, bindings.open],
    );
    useEffect(() => {
        if (!bindings.open || !enriched) return;
        const current = runtime.guard();
        bindings.setHistory(previous => current() ? patchPresentedHistory(previous, enriched) : previous);
    }, [runtime, bindings.document, bindings.open, enriched?.id, enriched?._ossRemoteUrl, enriched?._globalOssUrlOnly, enriched?.type, bindings.setHistory]);
    return enriched;
}

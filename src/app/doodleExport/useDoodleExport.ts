import { useLayoutEffect, useRef } from 'react';
import { browserDoodleExportServices } from './doodleExportServices';
import { createDoodleExportRuntime } from './doodleExportRuntime';
import type { DoodleExportBindings, DoodleExportServices } from './doodleExportTypes';

export function useDoodleExport(bindings: DoodleExportBindings, services: DoodleExportServices = browserDoodleExportServices) {
    const latest = useRef(bindings);
    useLayoutEffect(() => { latest.current = bindings; });
    const instance = useRef<ReturnType<typeof createDoodleExportRuntime>>();
    if (!instance.current) instance.current = createDoodleExportRuntime(() => latest.current, services);
    const runtime = instance.current;
    useLayoutEffect(() => {
        runtime.activate(); const unsubscribe = bindings.document.subscribe(runtime.cancel);
        return () => { unsubscribe(); runtime.dispose(); };
    }, [bindings.document, runtime]);
    useLayoutEffect(() => { runtime.reconcile(); });
    return runtime.run;
}

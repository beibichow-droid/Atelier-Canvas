import { PRODUCTION_DELIVERY_RETRY_EVENT, type ProductionDeliveryRetryDetail } from '../../utils/productionRecovery';

export function subscribeProductionOutputs(input: {
    target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;
    queue: (listener: () => void) => () => void;
    runs: (listener: () => void) => () => void;
    changed: () => void;
    retry: (detail: ProductionDeliveryRetryDetail) => void;
    report: (error: unknown) => void;
}) {
    const retry = (event: Event) => {
        try { input.retry((event as CustomEvent<ProductionDeliveryRetryDetail>).detail); }
        catch (error) { input.report(error); }
    };
    input.target.addEventListener(PRODUCTION_DELIVERY_RETRY_EVENT, retry);
    const unsubscribeQueue = input.queue(input.changed);
    const unsubscribeRuns = input.runs(input.changed);
    return () => {
        unsubscribeQueue(); unsubscribeRuns();
        input.target.removeEventListener(PRODUCTION_DELIVERY_RETRY_EVENT, retry);
    };
}

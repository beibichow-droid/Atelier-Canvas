export const PRODUCTION_DELIVERY_RETRY_EVENT = 'productionDeliveryRetryRequested';

export type ProductionDeliveryRetryDetail = {
    runId: string;
    directory?: string;
};

export function requestProductionDeliveryRetry(runId: string, directory?: string): void {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(new CustomEvent<ProductionDeliveryRetryDetail>(PRODUCTION_DELIVERY_RETRY_EVENT, {
        detail: { runId, directory },
    }));
}

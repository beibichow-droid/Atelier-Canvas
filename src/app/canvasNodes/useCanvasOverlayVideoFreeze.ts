import { useEffect } from 'react';
import { getBatchManageOpen, subscribeBatchManageOpen } from '../../utils/batchManageModalStore';

/** 遮罩只持有自己的冻结凭据，不解除画布手势或生成任务的冻结。 */
export function useCanvasOverlayVideoFreeze(suspended: boolean, acquire: () => () => void) {
    useEffect(() => {
        let release: (() => void) | undefined;
        const apply = () => {
            if (suspended || getBatchManageOpen()) {
                if (!release) release = acquire();
            } else {
                release?.(); release = undefined;
            }
        };
        apply();
        const unsubscribe = subscribeBatchManageOpen(apply);
        return () => { unsubscribe(); release?.(); };
    }, [suspended, acquire]);
}

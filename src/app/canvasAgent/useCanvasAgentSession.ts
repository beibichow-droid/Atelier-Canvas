import { useEffect, useState } from 'react';
import type { PlatformGroupTokenItem, PricingCache } from '../../utils/platformGroupTokens';
import {
    createCanvasAgentSession,
    syncCanvasAgentCapabilityCatalog,
    type CanvasAgentSession,
} from './canvasAgentSession';

/**
 * Agent session refs + capability catalog.
 * App remains the document owner; this is not a second nodes store.
 */
export function useCanvasAgentSession(catalog: {
    platformGroupTokens: PlatformGroupTokenItem[];
    platformPricing?: PricingCache | null;
}): CanvasAgentSession {
    const [session] = useState(createCanvasAgentSession);

    useEffect(() => {
        syncCanvasAgentCapabilityCatalog(
            session,
            catalog.platformGroupTokens,
            catalog.platformPricing,
        );
    }, [session, catalog.platformGroupTokens, catalog.platformPricing]);

    return session;
}

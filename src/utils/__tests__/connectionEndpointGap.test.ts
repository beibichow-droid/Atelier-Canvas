import { describe, expect, it } from 'vitest';
import {
    CONNECTION_ENDPOINT_GAP_SCREEN_PX,
    getConnectionEndpointGapWorld,
} from '../connectionPathConfig';

describe('connection endpoint gap', () => {
    it.each([0.1, 0.25, 0.5, 1, 1.5, 3])(
        'keeps a fixed screen-space endpoint gap at zoom %s',
        (zoom) => {
            const worldGap = getConnectionEndpointGapWorld(zoom);
            expect(worldGap * zoom).toBeCloseTo(CONNECTION_ENDPOINT_GAP_SCREEN_PX, 8);
        },
    );

    it('falls back to 100% zoom for invalid values', () => {
        expect(getConnectionEndpointGapWorld(0)).toBe(CONNECTION_ENDPOINT_GAP_SCREEN_PX);
        expect(getConnectionEndpointGapWorld(Number.NaN)).toBe(CONNECTION_ENDPOINT_GAP_SCREEN_PX);
    });
});

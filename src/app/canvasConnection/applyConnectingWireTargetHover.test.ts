import { describe, expect, it } from 'vitest';
import { CONNECTING_WIRE_FINGER_OFFSET_SCREEN_PX } from '../../utils/connectingWireFingerOffset';
import { applyConnectingWireTargetHover } from './applyConnectingWireTargetHover';

describe('connecting wire target hover', () => {
    it('applies the finger offset and starts with an empty duplicate-blocked set', () => {
        const lastHoverNodeIdRef = { current: null as string | null };
        const result = applyConnectingWireTargetHover({
            worldX: 0,
            worldY: 0,
            zoom: 1,
            canvasEl: null,
            nodes: [],
            connections: [],
            sourceId: 'a',
            targetId: null,
            inputType: null,
            lastHoverNodeIdRef,
        });

        expect(result.worldX).toBe(CONNECTING_WIRE_FINGER_OFFSET_SCREEN_PX.x);
        expect(result.worldY).toBe(CONNECTING_WIRE_FINGER_OFFSET_SCREEN_PX.y);
        expect(result.blockedIds.size).toBe(0);
        expect(lastHoverNodeIdRef.current).toBeNull();
    });
});

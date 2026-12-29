import { describe, expect, it, vi } from 'vitest';
import {
    liftSettleFrames,
    liftShadow,
    nodeLiftAtCenter,
} from '../nodeDragLift';

describe('nodeDragLift', () => {
    it('uses 32% of the full lift at the grab center', () => {
        const motion = nodeLiftAtCenter();
        expect(motion.scale).toBeCloseTo(1.00768, 5);
        expect(motion.z).toBeCloseTo(7.04, 5);
        expect(liftShadow(motion)).toBe('0px 13.52px 28.336px rgba(0, 0, 0, 0.282)');
    });

    it('falls back in 26 frames because z is the slow axis', () => {
        expect(liftSettleFrames(7.04, 0)).toBe(26);
        expect(liftSettleFrames(0, 7.04)).toBe(26);
    });

    it('skips the drag surface when the saved preference is off and resumes when enabled', async () => {
        const key = 'qiaodoumayi_node_drag_lift_enabled';
        const storage = new Map([[key, 'false']]);
        vi.stubGlobal('localStorage', {
            getItem: (name: string) => storage.get(name) ?? null,
            setItem: (name: string, value: string) => storage.set(name, value),
        });
        vi.resetModules();
        try {
            const { setNodeDragLiftEnabled, syncNodeDragLift } = await import('../nodeDragLift');
            const querySelector = vi.fn(() => null);
            const wrapper = { querySelector } as unknown as HTMLElement;

            syncNodeDragLift(wrapper, 0, 0);
            expect(querySelector).not.toHaveBeenCalled();

            setNodeDragLiftEnabled(true);
            syncNodeDragLift(wrapper, 0, 0);
            expect(querySelector).toHaveBeenCalledOnce();
            expect(storage.get(key)).toBe('true');

            setNodeDragLiftEnabled(false);
            syncNodeDragLift(wrapper, 0, 0);
            expect(querySelector).toHaveBeenCalledOnce();
            expect(storage.get(key)).toBe('false');
        } finally {
            vi.unstubAllGlobals();
        }
    });
});

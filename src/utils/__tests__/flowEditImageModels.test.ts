import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiConfig } from '../../config/api.types';

const bridge = vi.hoisted(() => ({ native: true }));
vi.mock('../../app/workspaceBrowser/workspaceBrowserBridge', () => ({ workspaceBrowserBridge: bridge }));

import { FLOW_WEB_MODELS, nearestFlowRatio } from '../../config/flowWebModels';
import { withFlowEditImageModels } from '../paintToolModelIds';

const flowImageIds = FLOW_WEB_MODELS.filter(m => m.type === 'Image').map(m => m.id);

describe('nearestFlowRatio', () => {
    it('picks the closest Flow ratio for the source size', () => {
        expect(nearestFlowRatio(1920, 1080)).toBe('16:9');
        expect(nearestFlowRatio(1000, 1000)).toBe('1:1');
        expect(nearestFlowRatio(1080, 1920)).toBe('9:16');
        expect(nearestFlowRatio(1200, 1600)).toBe('3:4');
    });

    it('falls back to 1:1 when the size is unknown', () => {
        expect(nearestFlowRatio(0, 0)).toBe('1:1');
        expect(nearestFlowRatio(NaN, 100)).toBe('1:1');
    });
});

describe('withFlowEditImageModels', () => {
    beforeEach(() => { bridge.native = true; });

    it('adds Flow image models (not video) on desktop', () => {
        const base = [{ id: 'nano-banana-fal', type: 'Image' } as ApiConfig];
        const ids = withFlowEditImageModels(base).map(m => m.id);
        expect(ids[0]).toBe('nano-banana-fal');
        expect(ids).toEqual(expect.arrayContaining(flowImageIds));
        expect(ids.some(id => FLOW_WEB_MODELS.find(m => m.id === id)?.type === 'Video')).toBe(false);
    });

    it('does not duplicate Flow models already in the list', () => {
        const existing = FLOW_WEB_MODELS.find(m => m.type === 'Image')!;
        const ids = withFlowEditImageModels([existing]).map(m => m.id);
        expect(ids.filter(id => id === existing.id)).toHaveLength(1);
    });

    it('leaves the list unchanged outside the desktop app', () => {
        bridge.native = false;
        const base = [{ id: 'nano-banana-fal', type: 'Image' } as ApiConfig];
        expect(withFlowEditImageModels(base)).toBe(base);
    });
});

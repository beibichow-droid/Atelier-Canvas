import { describe, expect, it } from 'vitest';
import {
    canvasProductionMaxConcurrentJobs,
    canvasProductionNeedsDiffApproval,
} from '../canvasProductionPermission';

describe('canvasProductionPermission', () => {
    it('asks on every batch in preview mode and only once in supervised mode', () => {
        expect(canvasProductionNeedsDiffApproval({
            profile: 'preview',
            hasApprovedInitialDiff: true,
        })).toBe(true);
        expect(canvasProductionNeedsDiffApproval({
            profile: 'supervised',
            hasApprovedInitialDiff: false,
        })).toBe(true);
        expect(canvasProductionNeedsDiffApproval({
            profile: 'supervised',
            hasApprovedInitialDiff: true,
        })).toBe(false);
    });

    it('auto-runs safe actions in production profiles and raises studio concurrency', () => {
        expect(canvasProductionNeedsDiffApproval({
            profile: 'production',
            hasApprovedInitialDiff: false,
        })).toBe(false);
        expect(canvasProductionNeedsDiffApproval({
            profile: 'studio',
            hasApprovedInitialDiff: false,
        })).toBe(false);
        expect(canvasProductionMaxConcurrentJobs('production')).toBe(6);
        expect(canvasProductionMaxConcurrentJobs('studio')).toBe(8);
    });
});


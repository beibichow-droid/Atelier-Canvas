import { describe, expect, it } from 'vitest';
import { planConnectionFlowRetention } from './connectionFlowRetention';

const ids = (...values: string[]) => new Set(values);
const scope = {}, live = ids('a', 'b');

describe('connection flow retention', () => {
    it('keeps a completed edge for exactly two seconds, without mutating the committed snapshot', () => {
        const active = planConnectionFlowRetention(null, ids('a'), live, scope, 100);
        const stopped = planConnectionFlowRetention(active.snapshot, ids(), live, scope, 200);
        expect(active.snapshot.retainedUntil.size).toBe(0);
        expect(stopped.nextExpiry).toBe(2200);
        expect(planConnectionFlowRetention(stopped.snapshot, ids(), live, scope, 2199).mountedIds).toEqual(ids('a'));
        const expired = planConnectionFlowRetention(stopped.snapshot, ids(), live, scope, 2200);
        expect(expired.mountedIds.size).toBe(0);
        expect(expired.snapshot.retainedUntil.size).toBe(0);
        expect(expired.nextExpiry).toBeNull();
    });

    it('restarts retention only after a reactivated edge finishes again', () => {
        let plan = planConnectionFlowRetention(null, ids('a'), live, scope, 0);
        plan = planConnectionFlowRetention(plan.snapshot, ids(), live, scope, 100);
        plan = planConnectionFlowRetention(plan.snapshot, ids('a'), live, scope, 200);
        expect(plan.nextExpiry).toBeNull();
        plan = planConnectionFlowRetention(plan.snapshot, ids(), live, scope, 300);
        expect(plan.nextExpiry).toBe(2300);
    });

    it('expires staggered edges independently and preserves deadlines across equivalent active sets', () => {
        let plan = planConnectionFlowRetention(null, ids('a', 'b'), live, scope, 0);
        plan = planConnectionFlowRetention(plan.snapshot, ids('b'), live, scope, 100);
        plan = planConnectionFlowRetention(plan.snapshot, ids(), live, scope, 300);
        expect(plan.nextExpiry).toBe(2100);
        plan = planConnectionFlowRetention(plan.snapshot, ids(), live, scope, 2100);
        expect(plan.mountedIds).toEqual(ids('b'));
        expect(plan.nextExpiry).toBe(2300);
    });

    it('drops deleted edges, even if the generating snapshot is stale', () => {
        const active = planConnectionFlowRetention(null, ids('a', 'b'), live, scope, 0);
        const stopped = planConnectionFlowRetention(active.snapshot, ids('b'), live, scope, 100);
        const deleted = planConnectionFlowRetention(stopped.snapshot, ids('b'), ids(), scope, 200);
        expect(deleted.mountedIds.size).toBe(0);
        expect(deleted.nextExpiry).toBeNull();
    });

    it('discards previous project retention when another project reuses the same edge IDs', () => {
        const active = planConnectionFlowRetention(null, ids('a'), live, scope, 0);
        const next = planConnectionFlowRetention(active.snapshot, ids(), live, {}, 100);
        expect(next.mountedIds.size).toBe(0);
        expect(next.nextExpiry).toBeNull();
    });

    it('does not adopt an abandoned render as the baseline', () => {
        const committed = planConnectionFlowRetention(null, ids(), live, scope, 0);
        planConnectionFlowRetention(committed.snapshot, ids('a'), live, scope, 100);
        const next = planConnectionFlowRetention(committed.snapshot, ids(), live, scope, 200);
        expect(next.mountedIds.size).toBe(0);
        expect(committed.snapshot.activeIds.size).toBe(0);
    });
});

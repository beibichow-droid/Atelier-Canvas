import { describe, expect, it } from 'vitest';
import { createCanvasPickSession } from '../canvasPickSession';
describe('canvas pick session', () => {
    it('publishes synchronous event refs and a stable snapshot', () => {
        const session = createCanvasPickSession(); let calls = 0;
        session.subscribe(() => { calls++; expect(session.compactTargetRef.current).toBe('a'); });
        session.startReference('a', 'oref');
        expect(session.inputTypeRef.current).toBe('oref');
        expect(session.getSnapshot()).toBe(session.getSnapshot()); expect(calls).toBe(1);
    });
    it('keeps repeated entry active and switches the reference port without exiting', () => {
        const session = createCanvasPickSession();
        session.startReference('a', 'sref'); const first = session.getSnapshot();
        session.startReference('a', 'sref'); expect(session.getSnapshot()).toBe(first);
        session.startReference('a', 'oref');
        expect(session.inputTypeRef.current).toBe('oref');
        expect(session.compactTargetRef.current).toBe('a');
    });
    it('keeps reference and storyboard mutually exclusive in both directions', () => {
        const session = createCanvasPickSession();
        session.startReference('a');
        session.startStoryboard({ boardNodeId: 'b', shotId: 's', pickKind: 'endFrame' });
        expect(session.compactTargetRef.current).toBeNull(); expect(session.storyboardTargetRef.current?.pickKind).toBe('endFrame');
        session.startReference('a', 'oref');
        expect(session.storyboardTargetRef.current).toBeNull();
    });
    it('does not let stale completion consume a replacement session', () => {
        const session = createCanvasPickSession(); session.startReference('a'); const old = session.getSnapshot()!;
        session.startReference('b'); expect(session.consume(old)).toBe(false);
        expect(session.compactTargetRef.current).toBe('b');
        expect(session.consume(session.getSnapshot()!)).toBe(true);
        expect(session.consume(old)).toBe(false);
    });
    it('scoped cancel cannot dismiss another tool and unsubscribe releases listeners', () => {
        const session = createCanvasPickSession(); let calls = 0; const off = session.subscribe(() => { calls++; });
        session.startReference('a'); session.cancelStoryboard(); expect(calls).toBe(1);
        off(); session.cancelReference(); session.cancel(); expect(calls).toBe(1);
        expect(session.getSnapshot()).toBeNull();
    });
});


import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { applyPendingTeachingMode, isTeachingMode, isTeachingVisible, markTeachingRecords, mergeTeachingRecords, PENDING_TEACHING_MODE_KEY, TEACHING_MODE_KEY } from '../teachingMode';

const values = new Map<string, string>();
beforeEach(() => {
    values.clear();
    vi.stubGlobal('window', {});
    vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) });
});
afterEach(() => vi.unstubAllGlobals());

it('keeps hidden records on filtered edits and preserves classification and chronological data on return', () => {
    const ordinary = { id: 'old', timestamp: 10, teaching: undefined };
    const lesson = { id: 'lesson', timestamp: 20, teaching: true };
    values.set(TEACHING_MODE_KEY, '1');
    expect([ordinary, lesson].filter(isTeachingVisible)).toEqual([lesson]);
    const created = markTeachingRecords([{ id: 'new', timestamp: 30, teaching: undefined }], [ordinary, lesson]);
    const saved = mergeTeachingRecords([ordinary, lesson], created);
    expect(saved).toEqual([ordinary, { id: 'new', timestamp: 30, teaching: true }]);
    values.set(TEACHING_MODE_KEY, '0');
    expect(saved.filter(isTeachingVisible).sort((a, b) => b.timestamp - a.timestamp).map(row => row.id)).toEqual(['new', 'old']);
    expect(markTeachingRecords([{ id: 'new', timestamp: 40, teaching: undefined }], saved)[0].teaching).toBe(true);
    expect(markTeachingRecords([{ id: 'normal', timestamp: 50, teaching: undefined }], saved)[0].teaching).toBeUndefined();
});

it('commits the switch only at bootstrap, leaving previous-mode unload saves correctly scoped', () => {
    values.set(PENDING_TEACHING_MODE_KEY, '1');
    expect(isTeachingMode()).toBe(false);
    const session = { removeItem: vi.fn() } as unknown as Storage;
    applyPendingTeachingMode(localStorage, session);
    expect(isTeachingMode()).toBe(true);
    expect(values.has(PENDING_TEACHING_MODE_KEY)).toBe(false);
    expect(session.removeItem).toHaveBeenCalledWith('qiaodoumayi_studio_view');
});

it('preserves homepage records through teaching creation, deletion, reload and return', async () => {
    vi.resetModules();
    const key = 'qiaodoumayi_studio_home_threads';
    const old = { id: 'old', kind: 'chat', title: '原对话', updatedAt: 10 };
    values.set(key, JSON.stringify([old])); values.set(TEACHING_MODE_KEY, '1');
    const teaching = await import('../../app/studioShell/studioHomeThreads');
    expect(teaching.getStudioHomeThreads()).toEqual([]);
    teaching.upsertStudioHomeThread({ id: 'lesson', kind: 'chat', title: '教学对话' });
    teaching.upsertStudioHomeThread({ id: 'removed', kind: 'chat' });
    teaching.removeStudioHomeThread('removed');
    expect(teaching.getStudioHomeThreads().map(row => row.id)).toEqual(['lesson']);
    expect(JSON.parse(values.get(key)!).find((row: { id: string }) => row.id === 'old')).toMatchObject(old);
    vi.resetModules();
    expect((await import('../../app/studioShell/studioHomeThreads')).getStudioHomeThreads().map(row => row.id)).toEqual(['lesson']);
    values.set(TEACHING_MODE_KEY, '0'); vi.resetModules();
    const normal = await import('../../app/studioShell/studioHomeThreads');
    expect(normal.getStudioHomeThreads().map(row => row.id)).toEqual(['lesson', 'old']);
});

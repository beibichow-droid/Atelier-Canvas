import { expect, it, vi } from 'vitest';
import { createGenerationDocumentSession } from '../generationDocumentSession';
import { createEditImageTaskChannel, createEditImageTaskStore } from './editImageTaskStore';
import { getEditImageTaskStore } from './editImageTaskOwnership';
function fixture() { const document = createGenerationDocumentSession(); document.replace('p', false);
    return { document, store: getEditImageTaskStore(document) }; }
it('stable snapshots and per-node subscriptions do not notify unrelated nodes', () => {
    const { store } = fixture(), a = vi.fn(), b = vi.fn(), idle = store.read('a');
    store.subscribe('a', a); store.subscribe('b', b); const task = store.claim('a')!;
    expect(a).toHaveBeenCalledOnce(); expect(b).not.toHaveBeenCalled();
    task.progress(25); const snapshot = store.read('a'); task.progress(25);
    expect(store.read('a')).toBe(snapshot); expect(store.read('b')).toBe(idle);
    expect(a).toHaveBeenCalledTimes(2); expect(b).not.toHaveBeenCalled();
});
it('unmount does not cancel a task and remount reads progress plus an immutable selection snapshot', () => {
    const { store } = fixture(), listener = vi.fn(), selection = { x: 1, y: 2, width: 30, height: 40 };
    const off = store.subscribe('a', listener), task = store.claim('a', selection)!;
    selection.x = 500; off(); task.progress(65);
    const remounted = vi.fn(); store.subscribe('a', remounted);
    expect(store.read('a')).toEqual({ busy: true, progress: 65, selection: { x: 1, y: 2, width: 30, height: 40 } });
    expect(Object.isFrozen(store.read('a').selection)).toBe(true); expect(store.claim('a')).toBeNull();
    task.release(); expect(remounted).toHaveBeenCalledOnce(); expect(store.read('a').busy).toBe(false); expect(listener).toHaveBeenCalledOnce();
});
it.each(['replace', 'loading', 'dispose'] as const)('%s resets active subscriptions immediately', mode => {
    const { store, document } = fixture(), listener = vi.fn(), idleListener = vi.fn();
    store.subscribe('a', listener); store.subscribe('idle', idleListener); const task = store.claim('a')!;
    if (mode === 'dispose') document.dispose(); else document.replace(mode === 'loading' ? 'p' : 'next', mode === 'loading');
    expect(store.read('a').busy).toBe(false); expect(listener).toHaveBeenCalledTimes(2); expect(idleListener).not.toHaveBeenCalled();
    task.progress(99); task.release(); expect(listener).toHaveBeenCalledTimes(2); expect(task.valid()).toBe(false);
});
it('old release/progress cannot alter a replacement task with the same node ID', () => {
    const { store, document } = fixture(), old = store.claim('a')!; document.replace('next', false);
    const next = store.claim('a')!; next.progress(45); old.release(); old.progress(99);
    expect(store.read('a').progress).toBe(45); expect(next.current()).toBe(true); expect(old.current()).toBe(false);
});
it('release stops task progress without invalidating queued document publication', () => {
    const { store } = fixture(), task = store.claim('a')!; task.release(); task.progress(60);
    expect(task.valid()).toBe(true); expect(task.current()).toBe(false); expect(store.read('a').busy).toBe(false);
});
it('cached store adds only one document subscription, independent of claims and read frequency', () => {
    const document = createGenerationDocumentSession(); document.replace('p', false); const subscribe = vi.spyOn(document, 'subscribe');
    const store = getEditImageTaskStore(document);
    for (let i = 0; i < 100; i++) { expect(getEditImageTaskStore(document)).toBe(store); store.read('n'); store.claim('n')?.release(); }
    expect(subscribe).toHaveBeenCalledOnce();
});
it('unsubscribe/remount cleans listeners without cancelling another observer', () => {
    const { store } = fixture(), a = vi.fn(), b = vi.fn(); const offA = store.subscribe('n', a), offB = store.subscribe('n', b);
    offA(); offA(); const task = store.claim('n')!; expect(a).not.toHaveBeenCalled(); expect(b).toHaveBeenCalledOnce();
    offB(); const c = vi.fn(); store.subscribe('n', c); offB(); task.progress(2); expect(c).toHaveBeenCalledOnce();
});
it('standalone stores are isolated and reject duplicates within a single view', () => {
    const a = createEditImageTaskStore(), b = createEditImageTaskStore(); a.claim('n');
    expect(a.claim('n')).toBeNull(); expect(b.claim('n')).not.toBeNull();
});

it('progress changes keep the lifecycle snapshot stable while preserving the live numeric value', () => {
    const { store } = fixture(), channel = createEditImageTaskChannel(store, 'n');
    const idle = channel.readLifecycle();
    const task = channel.claim({ x: 1, y: 2, width: 30, height: 40 })!;
    const active = channel.readLifecycle();
    expect(active).not.toBe(idle);
    for (let progress = 1; progress <= 100; progress++) {
        task.progress(progress);
        expect(channel.readLifecycle()).toBe(active);
        expect(channel.readProgress()).toBe(progress);
    }
    task.release();
    expect(channel.readLifecycle()).toEqual({ busy: false, selection: null });
    expect(channel.readProgress()).toBe(0);
});

it('document replacement, remount and old receipts use one shared task owner', () => {
    const { store, document } = fixture(), oldChannel = createEditImageTaskChannel(store, 'n');
    const old = oldChannel.claim(null)!; old.progress(30);
    const remounted = createEditImageTaskChannel(store, 'n');
    expect(remounted.readLifecycle().busy).toBe(true);
    expect(remounted.readProgress()).toBe(30);
    expect(remounted.claim(null)).toBeNull();
    document.replace('next', false);
    expect(oldChannel.readLifecycle().busy).toBe(false);
    const next = remounted.claim({ x: 10, y: 20, width: 50, height: 60 })!;
    next.progress(42); old.progress(99); old.release();
    expect(oldChannel.readProgress()).toBe(42);
    expect(oldChannel.readLifecycle().selection?.x).toBe(10);
});

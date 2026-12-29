import { afterEach, expect, it, vi } from 'vitest';
const lifecycle = vi.hoisted(() => ({ cleanup: undefined as undefined | (() => void) }));
vi.mock('react', () => ({ useRef: (current: unknown) => ({ current }), useEffect: (effect: () => () => void) => { lifecycle.cleanup = effect(); } }));
import { useRemoteImageRetry } from './useRemoteImageRetry';
afterEach(() => { lifecycle.cleanup?.(); vi.useRealTimers(); });
function image(src: string) {
    return { isConnected: true, src, getAttribute() { return this.src; }, removeAttribute() { this.src = ''; } } as unknown as HTMLImageElement;
}
it('backs off twice, preserves signed URLs, and stops retrying', () => {
    vi.useFakeTimers();
    const url = 'https://cdn.example/result.jpg?Signature=keep';
    const el = image(url); const remove = vi.spyOn(el, 'removeAttribute');
    const retry = useRemoteImageRetry(url);
    expect(retry(el)).toBe(true); expect(retry(el)).toBe(true);
    vi.advanceTimersByTime(999); expect(remove).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1); expect(remove).toHaveBeenCalledTimes(1); expect(el.src).toBe(url);
    expect(retry(el)).toBe(true); vi.advanceTimersByTime(3000);
    expect(remove).toHaveBeenCalledTimes(2); expect(retry(el)).toBe(false);
});
it('does not resurrect an image after source replacement or unmount', () => {
    vi.useFakeTimers(); const el=image('https://cdn.example/old.jpg');
    const retry=useRemoteImageRetry(el.src); retry(el); el.src='https://cdn.example/new.jpg';
    vi.advanceTimersByTime(1000); expect(el.src).toBe('https://cdn.example/new.jpg');
    retry(el); lifecycle.cleanup?.(); vi.advanceTimersByTime(3000); expect(el.src).toBe('https://cdn.example/new.jpg');
});
it('leaves blob and local recovery to existing handlers', () => {
    for (const url of ['blob:session', 'data:image/png;base64,x', 'asset://local/test.png']) expect(useRemoteImageRetry(url)(image(url))).toBe(false);
});

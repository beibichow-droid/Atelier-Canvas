import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const bodyClasses = new Set<string>();
const classList = {
  add: (...names: string[]) => names.forEach((name) => bodyClasses.add(name)),
  remove: (...names: string[]) => names.forEach((name) => bodyClasses.delete(name)),
  contains: (name: string) => bodyClasses.has(name),
};

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  bodyClasses.clear();
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { body: { classList }, querySelector: () => null },
  });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      setTimeout,
      clearTimeout,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
      innerWidth: 1920,
      innerHeight: 1080,
      devicePixelRatio: 1,
    },
  });
  Object.defineProperty(globalThis, 'requestAnimationFrame', {
    configurable: true,
    value: (callback: FrameRequestCallback) => setTimeout(() => callback(performance.now()), 16),
  });
  Object.defineProperty(globalThis, 'cancelAnimationFrame', {
    configurable: true,
    value: (id: number) => clearTimeout(id),
  });
});

afterEach(async () => {
  const { resetCanvasInteracting } = await import('../canvasDragState');
  resetCanvasInteracting({ force: true });
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
  Reflect.deleteProperty(globalThis, 'document');
  Reflect.deleteProperty(globalThis, 'window');
  Reflect.deleteProperty(globalThis, 'requestAnimationFrame');
  Reflect.deleteProperty(globalThis, 'cancelAnimationFrame');
});

describe('canvas polling idle wake', () => {
  it('pauses background work during sidebar activity without changing canvas interaction or CSS', async () => {
    const { beginCanvasPanelInteraction, isCanvasBackgroundWorkPaused, isCanvasViewInteracting,
      deferCanvasReactUpdate, scheduleCanvasMediaUpdate, awaitCanvasViewportGestureIdle,
      resetCanvasInteracting } = await import('../canvasDragState');
    const endScroll = beginCanvasPanelInteraction(), endDrag = beginCanvasPanelInteraction();
    const progress = vi.fn(), media = vi.fn(), poll = vi.fn();
    deferCanvasReactUpdate(progress, 'background-node'); scheduleCanvasMediaUpdate(media);
    const waiting = awaitCanvasViewportGestureIdle().then(poll);
    expect(isCanvasViewInteracting()).toBe(false); expect(bodyClasses.size).toBe(0);
    expect(isCanvasBackgroundWorkPaused()).toBe(true);
    resetCanvasInteracting({ force: true }); // Dropping on the canvas must not lose sidebar ownership.
    endScroll(); endScroll();
    await vi.advanceTimersByTimeAsync(600);
    expect(progress).not.toHaveBeenCalled(); expect(media).not.toHaveBeenCalled(); expect(poll).not.toHaveBeenCalled();
    endDrag();
    await vi.advanceTimersByTimeAsync(180); await waiting;
    expect(progress).toHaveBeenCalledOnce(); expect(media).toHaveBeenCalledOnce(); expect(poll).toHaveBeenCalledOnce();
    expect(isCanvasBackgroundWorkPaused()).toBe(false);
  });
  it('treats skipBodyClass node dragging as an active canvas interaction', async () => {
    const {
      beginCanvasInteracting,
      deferCanvasReactUpdate,
      endCanvasInteracting,
      isCanvasViewInteracting,
    } = await import('../canvasDragState');
    const progressCommit = vi.fn();

    beginCanvasInteracting({ skipBodyClass: true });
    expect(bodyClasses.has('canvas-interacting')).toBe(false);
    expect(isCanvasViewInteracting()).toBe(true);
    deferCanvasReactUpdate(progressCommit);
    expect(progressCommit).not.toHaveBeenCalled();

    endCanvasInteracting();
    expect(isCanvasViewInteracting()).toBe(false);
    await vi.advanceTimersByTimeAsync(160);
    expect(progressCommit).toHaveBeenCalledTimes(1);
  });

  it('resumes from the interaction-end event without waiting for the safety timer', async () => {
    const {
      awaitCanvasViewportGestureIdle,
      beginCanvasInteracting,
      endCanvasInteracting,
    } = await import('../canvasDragState');
    beginCanvasInteracting();
    let resumed = false;
    const waiting = awaitCanvasViewportGestureIdle().then(() => {
      resumed = true;
    });

    await vi.advanceTimersByTimeAsync(100);
    expect(resumed).toBe(false);

    endCanvasInteracting();
    // 先经过 120ms 松手静默窗口，再由下一帧分批唤醒；仍远早于 500ms 安全轮询。
    await vi.advanceTimersByTimeAsync(160);
    await waiting;
    expect(resumed).toBe(true);
  });

  it('keeps a low-frequency safety wake for missed end notifications', async () => {
    const {
      awaitCanvasViewportGestureIdle,
      beginCanvasInteracting,
      resetCanvasInteracting,
    } = await import('../canvasDragState');
    beginCanvasInteracting();
    let resumed = false;
    const waiting = awaitCanvasViewportGestureIdle().then(() => {
      resumed = true;
    });

    // Simulate an external cleanup path that removes interaction state without
    // using the normal end event. The 500ms safety check must still recover.
    resetCanvasInteracting({ force: true });
    await vi.advanceTimersByTimeAsync(499);
    expect(resumed).toBe(false);
    await vi.advanceTimersByTimeAsync(17);
    await waiting;
    expect(resumed).toBe(true);
  });
});

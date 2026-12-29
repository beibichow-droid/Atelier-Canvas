import { describe, expect, it } from 'vitest';
import { taskRuntimeStore } from '../../stores/taskRuntimeStore';
import type { HistoryItem } from '../../types';
import {
  GENERATION_VISUAL_AUTO_DEGRADE_THRESHOLD,
  clearGenerationTimerStart,
  getGenerationTimerStartedAt,
  getGenerationVisualElapsedSeconds,
  isGenerationVisualAutoDegraded,
  isNodeGeneratingVisualActive,
  markGenerationTimerStart,
  resetNodeGeneratingVisualTracking,
  setNodeGeneratingVisual,
  shouldAutoDegradeGenerationVisual,
  subscribeGenerationVisualDensity,
} from '../canvasNodeGeneratingVisual';
import {
  getRememberedCanvasNodeMediaSrc,
  rememberCanvasNodeMediaSrc,
} from '../canvasNodeMediaMemory';

describe('generation visual density', () => {
  it('automatically degrades at the multi-task threshold', () => {
    expect(GENERATION_VISUAL_AUTO_DEGRADE_THRESHOLD).toBe(6);
    expect(shouldAutoDegradeGenerationVisual(5)).toBe(false);
    expect(shouldAutoDegradeGenerationVisual(6)).toBe(true);
    expect(shouldAutoDegradeGenerationVisual(20)).toBe(true);
  });

  it('notifies subscribers when the active count crosses the degrade threshold', () => {
    resetNodeGeneratingVisualTracking();
    const seen: Array<{ degraded: boolean; count: number }> = [];
    const unsubscribe = subscribeGenerationVisualDensity((degraded, activeCount) => {
      seen.push({ degraded, count: activeCount });
    });

    for (let i = 1; i <= 6; i += 1) {
      setNodeGeneratingVisual(`n-${i}`, true);
    }
    expect(isGenerationVisualAutoDegraded()).toBe(true);
    expect(seen.some((entry) => entry.degraded && entry.count === 6)).toBe(true);

    setNodeGeneratingVisual('n-6', false);
    expect(isGenerationVisualAutoDegraded()).toBe(false);
    expect(seen.at(-1)).toEqual({ degraded: false, count: 5 });

    unsubscribe();
    resetNodeGeneratingVisualTracking();
  });

  it('keeps generation timer start across remounts until visual is cleared', () => {
    resetNodeGeneratingVisualTracking();
    expect(markGenerationTimerStart('n1', 1000)).toBe(1000);
    expect(markGenerationTimerStart('n1', 9999)).toBe(1000);
    expect(getGenerationTimerStartedAt('n1')).toBe(1000);
    setNodeGeneratingVisual('n1', true);
    expect(getGenerationTimerStartedAt('n1')).toBe(1000);
    setNodeGeneratingVisual('n1', false);
    expect(getGenerationTimerStartedAt('n1')).toBeNull();
    clearGenerationTimerStart('n1');
  });

  it('reports elapsed seconds from the persisted visual start', () => {
    resetNodeGeneratingVisualTracking();
    markGenerationTimerStart('n2', 1000);
    expect(getGenerationVisualElapsedSeconds('n2', 3500)).toBe(2.5);
    expect(getGenerationVisualElapsedSeconds(undefined, 3500)).toBe(0);
    expect(getGenerationVisualElapsedSeconds('missing', 3500)).toBe(0);
    clearGenerationTimerStart('n2');
  });

  it('clears the shell animation when the task completes', () => {
    resetNodeGeneratingVisualTracking();
    taskRuntimeStore.reset();
    const nodeId = 'visual-complete-node';
    setNodeGeneratingVisual(nodeId, true);
    const item = {
      id: 'visual-complete-task',
      type: 'image',
      url: '',
      prompt: 'test',
      time: '',
      timestamp: Date.now(),
      status: 'generating',
      progress: 0,
      sourceNodeId: nodeId,
    } as HistoryItem;
    taskRuntimeStore.syncHistoryItem(item);
    expect(isNodeGeneratingVisualActive(nodeId)).toBe(true);
    taskRuntimeStore.syncHistoryItem({ ...item, status: 'completed', progress: 100 });
    expect(isNodeGeneratingVisualActive(nodeId)).toBe(false);
    expect(taskRuntimeStore.getNodeGeneratingSnapshot(nodeId)).toBe(false);
    taskRuntimeStore.reset();
    resetNodeGeneratingVisualTracking();
  });

  it('keeps the lightweight-shell last image when generation starts', () => {
    resetNodeGeneratingVisualTracking();
    rememberCanvasNodeMediaSrc('n-repeat', 'blob:https://app/old-result');
    expect(getRememberedCanvasNodeMediaSrc('n-repeat')).toBe('blob:https://app/old-result');
    setNodeGeneratingVisual('n-repeat', true);
    expect(getRememberedCanvasNodeMediaSrc('n-repeat')).toBe('blob:https://app/old-result');
    setNodeGeneratingVisual('n-repeat', false);
    resetNodeGeneratingVisualTracking();
  });
});
